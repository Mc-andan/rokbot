import { z } from 'zod';
import {
  AgentSummarySchema,
  type AgentSummary,
  type CreateAgentRequest,
  type CreateGroupRequest,
  DeleteAgentsResponseSchema,
  type DeleteAgentsResponse,
  HostSettingsSchema,
  type HostSettings,
  SearchAgentsResponseSchema,
  type SearchAgentsResponse,
  type SetGroupMembersRequest,
  type UpdateAgentRequest,
} from '../schemas/agent.js';
import {
  ConnectPairResponseSchema,
  type ConnectPairRequest,
  type ConnectPairResponse,
  ConnectStatusResponseSchema,
  type ConnectStatusResponse,
  HealthResponseSchema,
  type HealthResponse,
  HostErrorResponseSchema,
  LocalStatusResponseSchema,
  type LocalStatusResponse,
} from '../schemas/common.js';
import {
  AutomationSummarySchema,
  type AutomationSummary,
  CanvasDetailResponseSchema,
  type CanvasDetailResponse,
  CanvasListResponseSchema,
  type CanvasListResponse,
  type CanvasVisibility,
  ForeverBoxStatusResponseSchema,
  type ForeverBoxStatusResponse,
  InlineCompletionResponseSchema,
  type InlineCompletionResponse,
  PluginCommandResponseSchema,
  type PluginCommandRequest,
  type PluginCommandResponse,
  PluginListResponseSchema,
  type PluginListResponse,
  SuggestionsResponseSchema,
  type SuggestionsResponse,
  type UploadAttachmentChunkRequest,
  type UploadAttachmentRequest,
  VoiceSessionResponseSchema,
  type VoiceSessionRequest,
  type VoiceSessionResponse,
  VoiceStatusResponseSchema,
  type VoiceStatusResponse,
  VoiceTranscriptionResponseSchema,
  type VoiceTranscriptionRequest,
  type VoiceTranscriptionResponse,
  WorkflowSummarySchema,
  type WorkflowSummary,
} from '../schemas/features.js';
import {
  LocalModelResponseSchema,
  type LocalModelResponse,
  ModelCatalogResponseSchema,
  type ModelCatalogResponse,
  type ModelRoutingConfig,
  ModelTestResponseSchema,
  type ModelTestResponse,
  UsageReportResponseSchema,
  type UsageReportResponse,
} from '../schemas/model-usage.js';
import {
  type ApprovalType,
  type ResolveApprovalRequest,
  SendPromptResponseSchema,
  type SendPromptRequest,
  type SendPromptResponse,
  type SubmitUserFormRequest,
  TranscriptWindowResponseSchema,
  type TranscriptWindowRequest,
  type TranscriptWindowResponse,
} from '../schemas/transcript.js';

export class HostApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly webLoginUrl?: string;
  readonly body: unknown;

  constructor(
    message: string,
    status: number,
    options: { code?: string; webLoginUrl?: string; body?: unknown } = {},
  ) {
    super(message);
    this.name = 'HostApiError';
    this.status = status;
    this.code = options.code;
    this.webLoginUrl = options.webLoginUrl;
    this.body = options.body;
  }
}

export interface HostHttpClientOptions {
  baseUrl: string;
  token?: string;
  adminPassword?: string;
  clientLabel?: string;
  slimAvatars?: boolean;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  validateResponses?: boolean;
}

export interface RequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

export interface UsageReportQuery {
  timeZone?: string;
  range?: 'today' | '7d' | '30d' | 'all' | 'custom';
  from?: string;
  to?: string;
  model?: string;
  provider?: string;
  profile?: string;
  kind?: string;
  agent?: string;
  status?: string;
  offset?: number;
  limit?: number;
}

const APPROVAL_RPC_MAP: Record<ApprovalType, string> = {
  'auto-review-approval': 'resolveAutoReviewApproval',
  'local-tool-permission': 'resolveLocalToolPermission',
  'connector-grant': 'resolveConnectorGrant',
  'virtual-card-approval': 'resolveVirtualCardApproval',
  'meeting-join-consent': 'resolveAutoReviewApproval',
  'cookie-origin-approval': 'resolveAutoReviewApproval',
  'publish-approval': 'resolveAutoReviewApproval',
  'x-money-challenge': 'respondToWidget',
  'credential-request': 'submitSecret',
};

function extractErrorMessage(parsed: unknown, status: number): {
  message: string;
  code?: string;
  webLoginUrl?: string;
} {
  const errParsed = HostErrorResponseSchema.safeParse(parsed);
  if (errParsed.success) {
    const rawErr = errParsed.data.error;
    const msg =
      typeof rawErr === 'string'
        ? rawErr
        : rawErr && typeof rawErr === 'object' && typeof rawErr.error === 'string'
          ? rawErr.error
          : errParsed.data.message;
    return {
      message: msg && msg.length > 0 ? msg : `HTTP ${status}`,
      code: errParsed.data.code,
      webLoginUrl: errParsed.data.webLoginUrl,
    };
  }
  return {
    message: typeof parsed === 'string' && parsed.length > 0 ? parsed : `HTTP ${status}`,
  };
}

/**
 * Cleanroom HTTP client for the RokBot Host RPC and REST APIs.
 */
export class HostHttpClient {
  private readonly baseUrl: string;
  private token?: string;
  private adminPassword?: string;
  private readonly clientLabel?: string;
  private readonly slimAvatars: boolean;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly validateResponses: boolean;

  constructor(options: HostHttpClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.token = options.token;
    this.adminPassword = options.adminPassword;
    this.clientLabel = options.clientLabel;
    this.slimAvatars = options.slimAvatars ?? true;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.validateResponses = options.validateResponses ?? true;
  }

  setToken(token: string | undefined): void {
    this.token = token;
  }

  setAdminPassword(password: string | undefined): void {
    this.adminPassword = password;
  }

  private buildUrl(path: string, query?: Record<string, string | number | undefined>): string {
    const url = new URL(path.startsWith('/') ? path : `/${path}`, `${this.baseUrl}/`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== '') {
          url.searchParams.set(k, String(v));
        }
      }
    }
    return url.toString();
  }

  private composeSignal(options?: RequestOptions): AbortSignal | undefined {
    const timeout = options?.timeoutMs ?? this.timeoutMs;
    const timeoutSignal = timeout > 0 ? AbortSignal.timeout(timeout) : undefined;
    if (options?.signal && timeoutSignal) {
      return AbortSignal.any([options.signal, timeoutSignal]);
    }
    return options?.signal ?? timeoutSignal;
  }

  async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    options: RequestOptions & {
      body?: unknown;
      query?: Record<string, string | number | undefined>;
      schema?: z.ZodType<T>;
      auth?: boolean;
    } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(this.clientLabel ? { 'x-rokbot-client': this.clientLabel } : {}),
      ...(this.slimAvatars ? { 'x-sand-slim-avatars': '1' } : {}),
      ...(options.headers ?? {}),
    };

    if (options.auth !== false && this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    if (this.adminPassword) {
      headers['x-rokbot-admin-password'] = this.adminPassword;
    }

    let payload: string | undefined;
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(options.body);
    }

    const res = await this.fetchImpl(this.buildUrl(path, options.query), {
      method,
      headers,
      body: payload,
      signal: this.composeSignal(options),
    });

    const text = await res.text();
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    if (!res.ok) {
      const { message, code, webLoginUrl } = extractErrorMessage(parsed, res.status);
      throw new HostApiError(message, res.status, {
        code,
        webLoginUrl,
        body: parsed,
      });
    }

    if (this.validateResponses && options.schema) {
      return options.schema.parse(parsed);
    }
    return parsed as T;
  }

  // Health & Auth Login
  health(options?: RequestOptions): Promise<HealthResponse> {
    return this.request('GET', '/health', { ...options, auth: false, schema: HealthResponseSchema });
  }

  login(body: ConnectPairRequest, options?: RequestOptions): Promise<ConnectPairResponse> {
    return this.request('POST', '/connect/login', {
      ...options,
      auth: false,
      body,
      schema: ConnectPairResponseSchema,
    });
  }

  pair(body: ConnectPairRequest, options?: RequestOptions): Promise<ConnectPairResponse> {
    return this.request('POST', '/connect/pair', {
      ...options,
      auth: false,
      body,
      schema: ConnectPairResponseSchema,
    });
  }

  connectStatus(options?: RequestOptions): Promise<ConnectStatusResponse> {
    return this.request('GET', '/connect/status', {
      ...options,
      schema: ConnectStatusResponseSchema,
    });
  }

  localStatus(options?: RequestOptions): Promise<LocalStatusResponse> {
    return this.request('GET', '/local/status', {
      ...options,
      schema: LocalStatusResponseSchema,
    });
  }

  // Agents & Groups
  async listAgents(options?: RequestOptions): Promise<AgentSummary[]> {
    const raw = await this.request('POST', '/api/listAgents', {
      ...options,
      body: {},
      schema: z.union([
        z.array(AgentSummarySchema),
        z.object({ agents: z.array(AgentSummarySchema) }),
      ]),
    });
    return Array.isArray(raw) ? raw : raw.agents;
  }

  getAgent(id: string, options?: RequestOptions): Promise<AgentSummary> {
    return this.request('POST', '/api/getAgent', {
      ...options,
      body: { id },
      schema: AgentSummarySchema,
    });
  }

  createAgent(
    body: CreateAgentRequest,
    options?: RequestOptions,
  ): Promise<{ agent: AgentSummary; transcript: unknown[] }> {
    return this.request('POST', '/api/createAgent', {
      ...options,
      body,
      schema: z.object({ agent: AgentSummarySchema, transcript: z.array(z.unknown()) }),
    });
  }

  createGroup(
    body: CreateGroupRequest,
    options?: RequestOptions,
  ): Promise<{ agent: AgentSummary; transcript: unknown[] }> {
    return this.request('POST', '/api/createGroup', {
      ...options,
      body,
      schema: z.object({ agent: AgentSummarySchema, transcript: z.array(z.unknown()) }),
    });
  }

  setGroupMembers(
    body: SetGroupMembersRequest,
    options?: RequestOptions,
  ): Promise<{ agent: AgentSummary }> {
    return this.request('POST', '/api/setGroupMembers', {
      ...options,
      body,
      schema: z.object({ agent: AgentSummarySchema }),
    });
  }

  updateAgent(body: UpdateAgentRequest, options?: RequestOptions): Promise<AgentSummary> {
    return this.request('POST', '/api/updateAgent', {
      ...options,
      body,
      schema: AgentSummarySchema,
    });
  }

  deleteAgents(ids: string[], options?: RequestOptions): Promise<DeleteAgentsResponse> {
    return this.request('POST', '/api/deleteAgents', {
      ...options,
      body: { ids },
      schema: DeleteAgentsResponseSchema,
    });
  }

  setAgentUnread(id: string, unread: boolean, options?: RequestOptions): Promise<unknown> {
    return this.request('POST', '/api/setAgentUnread', {
      ...options,
      body: { id, unread },
    });
  }

  markAgentRead(id: string, options?: RequestOptions): Promise<unknown> {
    return this.request('POST', '/api/markAgentRead', {
      ...options,
      body: { id },
    });
  }

  markAgentViewed(id: string, options?: RequestOptions): Promise<unknown> {
    return this.request('POST', '/api/markAgentViewed', {
      ...options,
      body: { id },
    });
  }

  searchAgents(
    query: string,
    limit?: number,
    options?: RequestOptions,
  ): Promise<SearchAgentsResponse> {
    return this.request('POST', '/api/searchAgents', {
      ...options,
      body: { query, ...(limit !== undefined ? { limit } : {}) },
      schema: SearchAgentsResponseSchema,
    });
  }

  searchMedia(
    params: { query?: string; agentId?: string; kinds?: string[]; limit?: number; cursor?: string },
    options?: RequestOptions,
  ): Promise<unknown> {
    return this.request('POST', '/api/searchMedia', {
      ...options,
      body: params,
    });
  }

  // Transcript & Messaging
  openAgentWindowed(
    body: TranscriptWindowRequest,
    options?: RequestOptions,
  ): Promise<TranscriptWindowResponse> {
    return this.request('POST', '/api/openAgentWindowed', {
      ...options,
      body,
      schema: TranscriptWindowResponseSchema,
    });
  }

  getAgentTranscriptTail(
    body: TranscriptWindowRequest,
    options?: RequestOptions,
  ): Promise<TranscriptWindowResponse> {
    return this.request('POST', '/api/getAgentTranscriptTail', {
      ...options,
      body,
      schema: TranscriptWindowResponseSchema,
    });
  }

  getAgentTranscriptWindow(
    body: TranscriptWindowRequest,
    options?: RequestOptions,
  ): Promise<TranscriptWindowResponse> {
    return this.request('POST', '/api/getAgentTranscriptWindow', {
      ...options,
      body,
      schema: TranscriptWindowResponseSchema,
    });
  }

  sendPrompt(body: SendPromptRequest, options?: RequestOptions): Promise<SendPromptResponse> {
    return this.request('POST', '/api/sendPrompt', {
      ...options,
      body,
      schema: SendPromptResponseSchema,
    });
  }

  promptAcceptanceStatus(
    clientNonce: string,
    agentId?: string,
    options?: RequestOptions,
  ): Promise<SendPromptResponse> {
    return this.request('POST', '/api/promptAcceptanceStatus', {
      ...options,
      body: { clientNonce, ...(agentId ? { agentId } : {}) },
      schema: SendPromptResponseSchema,
    });
  }

  interruptAgentRun(id: string, options?: RequestOptions): Promise<{ accepted: boolean }> {
    return this.request('POST', '/api/interruptAgentRun', {
      ...options,
      body: { id },
      schema: z.object({ accepted: z.boolean() }),
    });
  }

  deleteMessages(
    agentId: string,
    ids: string[],
    options?: RequestOptions,
  ): Promise<{ ok: boolean; agentId: string; deletedIds: string[]; remainingCount: number }> {
    return this.request('POST', '/local/messages/delete', {
      ...options,
      body: { agentId, ids },
      schema: z.object({
        ok: z.boolean(),
        agentId: z.string(),
        deletedIds: z.array(z.string()),
        remainingCount: z.number().int().nonnegative(),
      }),
    });
  }

  // Approvals & Forms
  resolveAutoReviewApproval(
    body: Omit<ResolveApprovalRequest, 'approvalType'>,
    options?: RequestOptions,
  ): Promise<unknown> {
    return this.request('POST', '/api/resolveAutoReviewApproval', {
      ...options,
      body,
    });
  }

  resolveApproval(body: ResolveApprovalRequest, options?: RequestOptions): Promise<unknown> {
    const rpcMethod = APPROVAL_RPC_MAP[body.approvalType];
    return this.request('POST', `/api/${rpcMethod}`, {
      ...options,
      body: {
        agentId: body.agentId,
        entryId: body.entryId,
        ...(body.requestId ? { requestId: body.requestId } : {}),
        decision: body.decision,
      },
    });
  }

  submitUserForm(body: SubmitUserFormRequest, options?: RequestOptions): Promise<unknown> {
    return this.request('POST', '/api/submitUserForm', {
      ...options,
      body,
    });
  }

  submitForm(body: SubmitUserFormRequest, options?: RequestOptions): Promise<unknown> {
    return this.submitUserForm(body, options);
  }

  // Settings & ForeverBox
  getHostSettings(options?: RequestOptions): Promise<HostSettings> {
    return this.request('POST', '/api/getHostSettings', {
      ...options,
      body: {},
      schema: HostSettingsSchema,
    });
  }

  setHostSettings(patch: Partial<HostSettings>, options?: RequestOptions): Promise<HostSettings> {
    return this.request('POST', '/api/setHostSettings', {
      ...options,
      body: patch,
      schema: HostSettingsSchema,
    });
  }

  getForeverBoxStatus(
    id: string,
    options?: RequestOptions,
  ): Promise<ForeverBoxStatusResponse> {
    return this.request('POST', '/api/getForeverBoxStatus', {
      ...options,
      body: { id },
      schema: ForeverBoxStatusResponseSchema,
    });
  }

  ensureForeverBox(id: string, options?: RequestOptions): Promise<ForeverBoxStatusResponse> {
    return this.request('POST', '/api/ensureForeverBox', {
      ...options,
      body: { id },
      schema: ForeverBoxStatusResponseSchema,
    });
  }

  // Attachments
  uploadAttachment(
    body: UploadAttachmentRequest,
    options?: RequestOptions,
  ): Promise<{ path: string }> {
    return this.request('POST', '/api/uploadAttachment', {
      ...options,
      body,
      schema: z.object({ path: z.string() }),
    });
  }

  uploadAttachmentChunk(
    body: UploadAttachmentChunkRequest,
    options?: RequestOptions,
  ): Promise<{ committedPath?: string }> {
    return this.request('POST', '/api/uploadAttachmentChunk', {
      ...options,
      body,
      schema: z.object({ committedPath: z.string().optional() }),
    });
  }

  readAttachmentChunk(
    agentId: string,
    path: string,
    offset: number,
    length: number,
    options?: RequestOptions,
  ): Promise<{ bytesBase64: string; totalSize: number; mime: string }> {
    return this.request('POST', '/api/readAttachmentChunk', {
      ...options,
      body: { agentId, path, offset, length },
      schema: z.object({
        bytesBase64: z.string(),
        totalSize: z.number().int().nonnegative(),
        mime: z.string(),
      }),
    });
  }

  readAttachmentImage(path: string, options?: RequestOptions): Promise<{ dataUrl: string }> {
    return this.request('POST', '/api/readAttachmentImage', {
      ...options,
      body: { path },
      schema: z.object({ dataUrl: z.string() }),
    });
  }

  // Models & Usage
  getModelConfig(options?: RequestOptions): Promise<LocalModelResponse> {
    return this.request('GET', '/local/model', {
      ...options,
      schema: LocalModelResponseSchema,
    });
  }

  updateModelConfig(
    config: ModelRoutingConfig,
    options?: RequestOptions,
  ): Promise<LocalModelResponse> {
    return this.request('PUT', '/local/model', {
      ...options,
      body: config,
      schema: LocalModelResponseSchema,
    });
  }

  fetchModelCatalog(
    body: { providerId?: string; provider?: unknown },
    options?: RequestOptions,
  ): Promise<ModelCatalogResponse> {
    return this.request('POST', '/local/model/catalog', {
      ...options,
      body,
      schema: ModelCatalogResponseSchema,
    });
  }

  testModelConfig(
    body: Record<string, unknown>,
    options?: RequestOptions,
  ): Promise<ModelTestResponse> {
    return this.request('POST', '/local/model/test', {
      ...options,
      body,
      schema: ModelTestResponseSchema,
    });
  }

  getUsageReport(
    query: UsageReportQuery = {},
    options?: RequestOptions,
  ): Promise<UsageReportResponse> {
    return this.request('GET', '/local/usage/report', {
      ...options,
      query: { ...query },
      schema: UsageReportResponseSchema,
    });
  }

  // Automations, Workflows, Plugins, Canvas, Voice, Suggestions
  getAgentAutomations(id: string, options?: RequestOptions): Promise<AutomationSummary[]> {
    return this.request('POST', '/api/getAgentAutomations', {
      ...options,
      body: { id },
      schema: z.array(AutomationSummarySchema),
    });
  }

  getAgentWorkflows(id: string, options?: RequestOptions): Promise<WorkflowSummary[]> {
    return this.request('POST', '/api/getAgentWorkflows', {
      ...options,
      body: { id },
      schema: z.array(WorkflowSummarySchema),
    });
  }

  listPlugins(options?: RequestOptions): Promise<PluginListResponse> {
    return this.request('GET', '/local/plugins', {
      ...options,
      schema: PluginListResponseSchema,
    });
  }

  sendPluginCommand(
    machineId: string,
    pluginId: string,
    body: PluginCommandRequest,
    options?: RequestOptions,
  ): Promise<PluginCommandResponse> {
    const path = `/local/plugins/${encodeURIComponent(machineId)}/${encodeURIComponent(pluginId)}/command`;
    return this.request('POST', path, {
      ...options,
      body,
      schema: PluginCommandResponseSchema,
    });
  }

  listCanvases(agentId: string, options?: RequestOptions): Promise<CanvasListResponse> {
    return this.request('GET', '/local/canvases', {
      ...options,
      query: { agentId },
      schema: CanvasListResponseSchema,
    });
  }

  setCanvasVisibility(
    canvasId: string,
    visibility: CanvasVisibility,
    options?: RequestOptions,
  ): Promise<CanvasDetailResponse> {
    return this.request('POST', `/local/canvases/${encodeURIComponent(canvasId)}/visibility`, {
      ...options,
      body: { visibility },
      schema: CanvasDetailResponseSchema,
    });
  }

  createVoiceSession(
    body: VoiceSessionRequest,
    options?: RequestOptions,
  ): Promise<VoiceSessionResponse> {
    return this.request('POST', '/local/voice/session', {
      ...options,
      body,
      schema: VoiceSessionResponseSchema,
    });
  }

  getVoiceStatus(options?: RequestOptions): Promise<VoiceStatusResponse> {
    return this.request('GET', '/local/voice/status', {
      ...options,
      schema: VoiceStatusResponseSchema,
    });
  }

  transcribeAudio(
    body: VoiceTranscriptionRequest,
    options?: RequestOptions,
  ): Promise<VoiceTranscriptionResponse> {
    return this.request('POST', '/local/audio/transcriptions', {
      ...options,
      body,
      schema: VoiceTranscriptionResponseSchema,
    });
  }

  getSuggestions(
    body: {
      agentId: string;
      lastEntryId?: string;
      locale?: string;
      requestId?: string;
      prefetch?: boolean;
    },
    options?: RequestOptions,
  ): Promise<SuggestionsResponse> {
    return this.request('POST', '/local/suggestions', {
      ...options,
      body,
      schema: SuggestionsResponseSchema,
    });
  }

  getInlineCompletion(
    body: { agentId: string; text: string; locale?: string },
    options?: RequestOptions,
  ): Promise<InlineCompletionResponse> {
    return this.request('POST', '/local/suggestions/complete', {
      ...options,
      body,
      schema: InlineCompletionResponseSchema,
    });
  }
}
