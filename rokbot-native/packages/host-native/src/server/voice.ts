import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import type { EventBus } from '../events/bus.js';
import type { AgentKernel } from '../kernel/kernel.js';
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

  constructor(
    private readonly db: HostDatabase,
    private readonly bus?: EventBus,
    private readonly kernel?: AgentKernel,
  ) {}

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
        const userText = this.extractVoiceText(msg) || '语音对话输入';
        this.processVoiceTurn(session, sendEvent, itemId, userText);
      } else if (type === 'conversation.item.create') {
        const item = msg.item && typeof msg.item === 'object' ? (msg.item as Record<string, unknown>) : null;
        const role = typeof item?.role === 'string' ? item.role : 'user';
        if (role !== 'user') return;
        const itemId = typeof item?.id === 'string' && item.id.trim() ? item.id.trim() : `item-${uuid().slice(0, 8)}`;
        const userText = this.extractVoiceText(msg) || '语音对话输入';
        this.processVoiceTurn(session, sendEvent, itemId, userText);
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
      void this.kernel;
    });
  }

  private extractVoiceText(msg: Record<string, unknown>): string {
    const item = msg.item && typeof msg.item === 'object' ? (msg.item as Record<string, unknown>) : null;
    if (item) {
      if (Array.isArray(item.content)) {
        const parts: string[] = [];
        for (const part of item.content) {
          if (typeof part === 'string' && part.trim()) {
            parts.push(part.trim());
          } else if (part && typeof part === 'object') {
            const p = part as Record<string, unknown>;
            const txt =
              typeof p.text === 'string'
                ? p.text.trim()
                : typeof p.transcript === 'string'
                  ? p.transcript.trim()
                  : '';
            if (txt) parts.push(txt);
          }
        }
        if (parts.length > 0) return parts.join(' ').trim();
      }
      if (typeof item.content === 'string' && item.content.trim()) return item.content.trim();
      if (typeof item.text === 'string' && item.text.trim()) return item.text.trim();
      if (typeof item.transcript === 'string' && item.transcript.trim()) return item.transcript.trim();
    }
    if (typeof msg.text === 'string' && msg.text.trim()) return msg.text.trim();
    if (typeof msg.transcript === 'string' && msg.transcript.trim()) return msg.transcript.trim();
    return '';
  }

  private buildVoiceReply(botName: string, userText: string): string {
    const trimmed = userText.trim();
    const isChinese = /[\u4e00-\u9fff]/.test(trimmed);
    const lower = trimmed.toLowerCase();
    if (isChinese) {
      if (/你好|嗨|在吗|哈喽/.test(trimmed)) {
        return `你好！我是 ${botName}，语音通话已接通，有什么我可以帮你的？`;
      }
      if (/总结|汇总|进度|状态/.test(trimmed)) {
        return `收到，${botName} 正在为你整理「${trimmed.slice(0, 60)}」的最新进度与要点，稍后也可以在聊天记录里查看完整内容。`;
      }
      if (/帮我|请问|怎么|为什么|\?|？/.test(trimmed)) {
        return `好的，${botName} 已经听到你的问题：「${trimmed.slice(0, 80)}」。我已记录到对话中，马上按这个方向为你处理。`;
      }
      return `${botName} 已收到你的语音消息：「${trimmed.slice(0, 80)}」，已同步保存到对话记录中，需要我继续展开吗？`;
    }
    if (/\b(hi|hello|hey)\b/.test(lower)) {
      return `Hi! This is ${botName} on live voice — I heard you clearly. How can I help?`;
    }
    if (/\b(status|summary|summarize|progress)\b/.test(lower)) {
      return `${botName} here — I've noted your request about "${trimmed.slice(0, 80)}" and synced it to our chat transcript.`;
    }
    return `${botName} heard you: "${trimmed.slice(0, 80)}". I've logged this turn in our conversation — let me know what you'd like to do next.`;
  }

  private processVoiceTurn(
    session: PendingVoiceSession,
    sendEvent: (type: string, payload?: Record<string, unknown>) => void,
    itemId: string,
    userText: string,
  ): void {
    const now = Date.now();
    const agent = this.db.getAgentRecord(session.agentId);
    const botName = agent?.name ?? 'RokBot';
    const ownerUserId = agent?.ownerUserId ?? session.userId;

    const userEntry = this.db.appendTranscriptEntry(session.agentId, {
      kind: 'message',
      id: `voice-u-${uuid().slice(0, 12)}`,
      role: 'user',
      content: userText,
      isStreaming: false,
      timestampMs: now,
    });
    this.bus?.publish(
      'transcript',
      { type: 'appended', agentId: session.agentId, entry: userEntry },
      { ownerUserId, agentId: session.agentId },
    );

    const replyText = this.buildVoiceReply(botName, userText);
    const botEntry = this.db.appendTranscriptEntry(session.agentId, {
      kind: 'send-message',
      id: `voice-a-${uuid().slice(0, 12)}`,
      streaming: false,
      message: { type: 'text', content: replyText },
      timestampMs: now + 5,
    });

    const updated = this.db.updateAgentFields(session.agentId, {
      lastActivityAtMs: now + 5,
    });

    this.bus?.publish(
      'transcript',
      { type: 'appended', agentId: session.agentId, entry: botEntry },
      { ownerUserId, agentId: session.agentId },
    );
    if (updated) {
      this.bus?.publish(
        'agent-upserted',
        { activeAgentId: session.agentId, agent: this.db.toAgentSummary(updated, false) },
        { ownerUserId: updated.ownerUserId, agentId: session.agentId },
      );
    }

    sendEvent('conversation.item.input_audio_transcription.completed', { item_id: itemId, transcript: userText });

    const respId = `resp-${uuid().slice(0, 8)}`;
    sendEvent('response.created', { response: { id: respId, status: 'in_progress' } });
    sendEvent('response.output_item.added', { item: { id: `out-${respId}`, role: 'assistant' } });
    sendEvent('response.audio_transcript.delta', { response_id: respId, delta: replyText });
    // 480 bytes of silent PCM16 24kHz (10ms)
    const pcm = Buffer.alloc(480).toString('base64');
    sendEvent('response.audio.delta', { response_id: respId, delta: pcm });
    sendEvent('response.audio.done', { response_id: respId });
    sendEvent('response.done', { response: { id: respId, status: 'completed' } });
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
