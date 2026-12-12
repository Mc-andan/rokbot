import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import type { HostDatabase } from '../storage/db.js';
import { HttpError } from '../util/http.js';
import { newToken, uuid } from '../util/ids.js';

interface PendingVoiceSession {
  secret: string;
  agentId: string;
  userId: string;
  deviceId: string | null;
  audioProcessing: string;
  expiresAtMs: number;
}

export class VoiceGateway {
  private readonly wss = new WebSocketServer({ noServer: true });
  private readonly pending = new Map<string, PendingVoiceSession>();
  private readonly activeCallsByDevice = new Map<string, { callId: string; agentId: string; startedAt: number; ws: WebSocket }>();
  private readonly activeCallsByAgent = new Map<string, { callId: string; startedAt: number }>();

  constructor(private readonly db: HostDatabase) {}

  createSession(params: {
    agentId: string;
    userId: string;
    deviceId: string | null;
    audioProcessing?: string;
    origin: string;
  }) {
    const now = Date.now();
    // Prune expired pending sessions
    for (const [k, v] of this.pending) {
      if (v.expiresAtMs <= now) this.pending.delete(k);
    }
    if (this.pending.size >= 64) {
      throw new HttpError(429, 'too many pending voice sessions');
    }
    const clientSecret = newToken(); // 43-char base64url
    const expiresAtMs = now + 60_000;
    this.pending.set(clientSecret, {
      secret: clientSecret,
      agentId: params.agentId,
      userId: params.userId,
      deviceId: params.deviceId,
      audioProcessing: params.audioProcessing ?? 'native-aec-v1',
      expiresAtMs,
    });
    const wsOrigin = params.origin.replace(/^http/i, 'ws');
    return {
      clientSecret,
      websocketUrl: `${wsOrigin}/local/voice/realtime`,
      model: 'rokbot-voice-demo-1',
      expiresAtUnixSeconds: Math.floor(expiresAtMs / 1000),
    };
  }

  getStatus() {
    return {
      enabled: true,
      configured: true,
      activeSessions: this.activeCallsByDevice.size,
    };
  }

  getCallForAgent(agentId: string) {
    const call = this.activeCallsByAgent.get(agentId);
    return call ? { active: true, callId: call.callId, startedAt: call.startedAt } : { active: false };
  }

  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const protoHeader = req.headers['sec-websocket-protocol'] ?? '';
    const protocols = protoHeader
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const secretProto = protocols.find((p) => p.startsWith('xai-client-secret.'));
    if (!secretProto) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const secret = secretProto.slice('xai-client-secret.'.length);
    const session = this.pending.get(secret);
    if (!session || session.expiresAtMs <= Date.now()) {
      this.pending.delete(secret);
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    // Single-use credential
    this.pending.delete(secret);

    const deviceKey = session.deviceId ?? session.userId;
    if (this.activeCallsByDevice.has(deviceKey)) {
      socket.write('HTTP/1.1 409 Conflict\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.onConnected(ws, session, deviceKey, secretProto);
    });
  }

  private onConnected(ws: WebSocket, session: PendingVoiceSession, deviceKey: string, _proto: string): void {
    const callId = uuid();
    const startedAt = Date.now();
    this.activeCallsByDevice.set(deviceKey, { callId, agentId: session.agentId, startedAt, ws });
    this.activeCallsByAgent.set(session.agentId, { callId, startedAt });

    const sendEvent = (type: string, payload: Record<string, unknown> = {}) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify({ event_id: uuid(), type, ...payload }));
      }
    };

    sendEvent('session.created', {
      session: {
        id: callId,
        audio: {
          input: { format: { type: 'audio/pcm', rate: 24000 } },
          output: { format: { type: 'audio/pcm', rate: 24000 } },
        },
        turn_detection: { type: 'server_vad', silence_duration_ms: 700 },
      },
    });
    sendEvent('conversation.created', { conversation: { id: `conv-${session.agentId}` } });

    let speechChunks = 0;

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        sendEvent('error', { error: { type: 'invalid_request_error', code: 'binary_not_allowed', message: 'Frames must be JSON text only' } });
        ws.close(1003, 'binary frame rejected');
        return;
      }
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(data.toString('utf8')) as Record<string, unknown>;
      } catch {
        sendEvent('error', { error: { type: 'invalid_request_error', code: 'invalid_json', message: 'Invalid JSON frame' } });
        return;
      }

      const type = String(msg.type ?? '');
      if (type === 'session.update') {
        sendEvent('session.updated', { session: msg.session ?? {} });
      } else if (type === 'input_audio_buffer.append') {
        if (speechChunks === 0) {
          sendEvent('input_audio_buffer.speech_started', { item_id: `item-${callId}`, audio_start_ms: 0 });
        }
        speechChunks += 1;
      } else if (type === 'input_audio_buffer.commit') {
        const itemId = `item-${uuid().slice(0, 8)}`;
        sendEvent('input_audio_buffer.speech_stopped', { item_id: itemId, audio_end_ms: speechChunks * 20 });
        speechChunks = 0;
        const transcript = 'Hello from voice input';
        sendEvent('conversation.item.input_audio_transcription.completed', { item_id: itemId, transcript });

        const respId = `resp-${uuid().slice(0, 8)}`;
        sendEvent('response.created', { response: { id: respId, status: 'in_progress' } });
        sendEvent('response.output_item.added', { item: { id: `out-${respId}`, role: 'assistant' } });
        const replyText = 'Voice connection active in Demo mode.';
        sendEvent('response.audio_transcript.delta', { response_id: respId, delta: replyText });
        // 480 bytes of silent PCM16 24kHz (10ms)
        const pcm = Buffer.alloc(480).toString('base64');
        sendEvent('response.audio.delta', { response_id: respId, delta: pcm });
        sendEvent('response.audio.done', { response_id: respId });
        sendEvent('response.done', { response: { id: respId, status: 'completed' } });
      } else if (type === 'response.cancel') {
        sendEvent('response.cancelled', {});
      } else if (type === 'session.close') {
        ws.close(1000, 'session closed');
      }
    });

    ws.on('close', () => {
      const cur = this.activeCallsByDevice.get(deviceKey);
      if (cur?.callId === callId) this.activeCallsByDevice.delete(deviceKey);
      const ag = this.activeCallsByAgent.get(session.agentId);
      if (ag?.callId === callId) this.activeCallsByAgent.delete(session.agentId);
      void this.db;
    });
  }

  closeAll(): void {
    for (const c of this.activeCallsByDevice.values()) {
      c.ws.close(1001, 'server shutting down');
    }
    this.activeCallsByDevice.clear();
    this.activeCallsByAgent.clear();
    this.wss.close();
  }
}
