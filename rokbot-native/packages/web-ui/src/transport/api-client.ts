import type { BotAvatarStyleId } from '@rokbot/design-tokens';
import type {
  AgentSummary,
  ApprovalType,
  AutomationSummary,
  BotToolPermissions,
  CanvasDetailResponse,
  CanvasListResponse,
  CanvasVisibility,
  ConnectorAccount,
  ConnectorCatalogItem,
  ConnectorHealthResult,
  ConnectStatusResponse,
  ForeverBoxStatusResponse,
  HealthResponse,
  HostSettings,
  InlineCompletionResponse,
  InstalledConnector,
  LibraryListResponse,
  LocalModelResponse,
  LocalStatusResponse,
  ModelCatalogResponse,
  ModelRoutingConfig,
  ModelTestResponse,
  NotificationItem,
  PluginListResponse,
  QuickPhrase,
  RokBotAppPackage,
  SearchAgentsResponse,
  SendPromptRequest,
  SendPromptResponse,
  SuggestionsResponse,
  SuggestionsSettings,
  ToolPermissionLevel,
  TranscriptWindowRequest,
  TranscriptWindowResponse,
  UsageReportResponse,
  VoiceSessionResponse,
  VoiceStatusResponse,
  VoiceTranscriptionResponse,
  WorkflowSummary,
} from '@rokbot/protocol';
import { getDesktopBridge } from './desktop-bridge';
import { BrowserTransport } from './browser-transport';
import { DesktopTransport } from './desktop-transport';
import type { RokBotTransport } from './transport';

export interface ContextOverviewItem {
  agentId: string;
  usedTokens: number;
  contextWindowTokens: number;
  remainingTokens: number;
  breakdown?: Record<string, number>;
  compaction?: Record<string, unknown>;
  items?: Array<{ id?: string; category?: string; label?: string; tokens: number; preview?: string }>;
}

export interface SearchMediaItem {
  agentId: string;
  entryId: string;
  path: string;
  fileName: string;
  mimeType: string;
  kind: string;
  timestampMs: number;
}

export interface ComputerNodeInfo {
  id: string;
  label: string;
  connected: boolean;
  platform: string;
  updatedAtMs?: number;
  capabilities?: string[];
  localToolPermission?: string;
}

export interface VoiceOptionsResponse {
  voices: Array<{ id: string; name: string; language?: string }>;
  speeds?: number[];
  defaults?: { voiceId?: string; speed?: number };
}

export class RokBotApi {
  constructor(public transport: RokBotTransport) {}

  // Health & session
  async health(): Promise<HealthResponse> {
    const r = await this.transport.request<HealthResponse>({ method: 'GET', path: '/health', auth: false });
    return r.data;
  }

  async connectStatus(): Promise<ConnectStatusResponse> {
    const r = await this.transport.request<ConnectStatusResponse>({ method: 'GET', path: '/connect/status' });
    return r.data;
  }

  async localStatus(): Promise<LocalStatusResponse> {
    const r = await this.transport.request<LocalStatusResponse>({ method: 'GET', path: '/local/status' });
    return r.data;
  }

  async webLogout(): Promise<void> {
    await this.transport.request({ method: 'POST', path: '/web/api/logout', body: {} });
  }

  // Agents & Groups (API_CONTRACT §2.3)
  async listAgents(): Promise<AgentSummary[]> {
    const raw = await this.transport.rpc<AgentSummary[] | { agents: AgentSummary[] }>('listAgents', {});
    return Array.isArray(raw) ? raw : (raw?.agents ?? []);
  }

  getAgent(id: string): Promise<AgentSummary> {
    return this.transport.rpc('getAgent', { id });
  }

  createAgent(body: {
    name: string;
    title?: string;
    description?: string;
    avatarShape?: string;
    avatarColor?: string;
    avatarStyle?: string;
  }): Promise<{ agent: AgentSummary; transcript: unknown[] }> {
    return this.transport.rpc('createAgent', body);
  }

  createGroup(body: {
    name?: string;
    description?: string;
    memberAgentIds: string[];
  }): Promise<{ agent: AgentSummary; transcript: unknown[] }> {
    return this.transport.rpc('createGroup', body);
  }

  setGroupMembers(id: string, memberAgentIds: string[]): Promise<{ agent: AgentSummary }> {
    return this.transport.rpc('setGroupMembers', { id, memberAgentIds });
  }

  updateAgent(
    id: string,
    profile: {
      name?: string;
      title?: string;
      description?: string;
      avatarShape?: string;
      avatarColor?: string;
      avatarStyle?: BotAvatarStyleId;
    },
  ): Promise<AgentSummary> {
    return this.transport.rpc('updateAgent', { id, profile });
  }

  async setAgentAvatarStyle(id: string, avatarStyle: BotAvatarStyleId): Promise<AgentSummary> {
    try {
      const r = await this.transport.request<AgentSummary | { agent: AgentSummary }>({
        method: 'PATCH',
        path: `/local/agents/${encodeURIComponent(id)}`,
        body: { avatarStyle },
      });
      const data = r.data as AgentSummary & { agent?: AgentSummary };
      return data.agent ?? data;
    } catch {
      return this.transport.rpc<AgentSummary>('agents.setAvatarStyle', { id, avatarStyle });
    }
  }

  duplicateAgent(id: string): Promise<{ agent: AgentSummary }> {
    return this.transport.rpc('duplicateAgent', { id });
  }

  setAgentAvatarBytes(id: string, pngBase64: string): Promise<AgentSummary> {
    return this.transport.rpc('setAgentAvatarBytes', { id, pngBase64 });
  }

  deleteAgents(ids: string[]): Promise<{ ok: boolean; deletedIds: string[] }> {
    return this.transport.rpc('deleteAgents', { ids });
  }

  setAgentUnread(id: string, unread: boolean): Promise<null> {
    return this.transport.rpc('setAgentUnread', { id, unread });
  }

  setAgentHiddenFromSidebar(id: string, hidden: boolean): Promise<null> {
    return this.transport.rpc('setAgentHiddenFromSidebar', { id, hidden });
  }

  setAgentNotifyOnUpdates(id: string, enabled: boolean): Promise<null> {
    return this.transport.rpc('setAgentNotifyOnUpdates', { id, enabled });
  }

  markAgentRead(id: string): Promise<null> {
    return this.transport.rpc('markAgentRead', { id });
  }

  markAgentViewed(id: string): Promise<null> {
    return this.transport.rpc('markAgentViewed', { id });
  }

  searchAgents(query: string, limit = 30): Promise<SearchAgentsResponse> {
    return this.transport.rpc('searchAgents', { query, limit });
  }

  searchMedia(params: {
    query?: string;
    agentId?: string;
    kinds?: string[];
    limit?: number;
    cursor?: string;
  }): Promise<{ items: SearchMediaItem[]; nextCursor?: string }> {
    return this.transport.rpc('searchMedia', params);
  }

  searchConversation(
    agentId: string,
    query: string,
  ): Promise<{ items: Array<{ entryId: string; snippet: string; timestampMs: number }> }> {
    return this.transport.rpc('searchConversation', { agentId, query });
  }

  // Transcript
  openAgentWindowed(body: TranscriptWindowRequest): Promise<TranscriptWindowResponse> {
    return this.transport.rpc('openAgentWindowed', body);
  }

  getAgentTranscriptWindow(body: TranscriptWindowRequest): Promise<TranscriptWindowResponse> {
    return this.transport.rpc('getAgentTranscriptWindow', body);
  }

  getAgentTranscriptTail(body: TranscriptWindowRequest): Promise<TranscriptWindowResponse> {
    return this.transport.rpc('getAgentTranscriptTail', body);
  }

  // Sending & run control
  sendPrompt(body: SendPromptRequest): Promise<SendPromptResponse> {
    return this.transport.rpc('sendPrompt', body);
  }

  promptAcceptanceStatus(clientNonce: string, agentId?: string): Promise<SendPromptResponse> {
    return this.transport.rpc('promptAcceptanceStatus', {
      clientNonce,
      ...(agentId ? { agentId } : {}),
    });
  }

  interruptAgentRun(id: string): Promise<{ accepted: boolean }> {
    return this.transport.rpc('interruptAgentRun', { id });
  }

  startFreshConversation(id: string): Promise<null> {
    return this.transport.rpc('startFreshConversation', { id });
  }

  rollBackConversation(id: string, toEntryId: string): Promise<null> {
    return this.transport.rpc('rollBackConversation', { id, toEntryId });
  }

  voteFeedback(agentId: string, entryId: string, vote: 'up' | 'down'): Promise<null> {
    return this.transport.rpc('voteFeedback', { agentId, entryId, vote });
  }

  reactToMessage(
    agentId: string,
    entryId: string,
    emoji: string,
  ): Promise<{ ok?: boolean; reactions?: Record<string, string[]> } | null> {
    return this.transport.rpc('reactToMessage', { agentId, entryId, emoji, reaction: emoji });
  }

  async deleteMessages(
    agentId: string,
    ids: string[],
  ): Promise<{ ok: boolean; agentId: string; deletedIds: string[]; remainingCount: number }> {
    const r = await this.transport.request<{
      ok: boolean;
      agentId: string;
      deletedIds: string[];
      remainingCount: number;
    }>({
      method: 'POST',
      path: '/local/messages/delete',
      body: { agentId, ids },
    });
    return r.data;
  }

  // Cards: Approvals, Forms, Secrets
  resolveApproval(params: {
    agentId: string;
    entryId: string;
    approvalType: ApprovalType;
    decision: 'allow' | 'allow-once' | 'deny' | 'always';
  }): Promise<unknown> {
    const map: Record<ApprovalType, string> = {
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
    const method = map[params.approvalType] ?? 'resolveAutoReviewApproval';
    let decision: string = params.decision;
    if (method === 'resolveAutoReviewApproval' && decision === 'allow-once') {
      decision = 'allow';
    }
    if (method === 'resolveLocalToolPermission' && decision === 'allow') {
      decision = 'allow-once';
    }
    return this.transport.rpc(method, {
      agentId: params.agentId,
      entryId: params.entryId,
      decision,
    });
  }

  respondToWidget(agentId: string, entryId: string, value: unknown): Promise<null> {
    return this.transport.rpc('respondToWidget', { agentId, entryId, value });
  }

  dismissWidget(agentId: string, entryId: string): Promise<null> {
    return this.transport.rpc('dismissWidget', { agentId, entryId });
  }

  submitUserForm(agentId: string, entryId: string, values: Record<string, unknown>): Promise<null> {
    return this.transport.rpc('submitUserForm', { agentId, entryId, values });
  }

  dismissUserForm(agentId: string, entryId: string): Promise<null> {
    return this.transport.rpc('dismissUserForm', { agentId, entryId });
  }

  submitSecret(agentId: string, entryId: string, value: string): Promise<null> {
    return this.transport.rpc('submitSecret', { agentId, entryId, value });
  }

  // Attachments
  uploadAttachmentChunk(body: {
    agentId: string;
    uploadId: string;
    filename: string;
    offset: number;
    totalSize: number;
    bytesBase64: string;
  }): Promise<{ committedPath?: string }> {
    return this.transport.rpc('uploadAttachmentChunk', body, { timeoutMs: 60_000 });
  }

  uploadAttachment(body: {
    agentId: string;
    filename: string;
    bytesBase64: string;
  }): Promise<{ path: string }> {
    return this.transport.rpc('uploadAttachment', body, { timeoutMs: 60_000 });
  }

  readAttachmentImage(path: string): Promise<{ dataUrl: string }> {
    return this.transport.rpc('readAttachmentImage', { path });
  }

  readAttachmentChunk(
    agentId: string,
    path: string,
    offset = 0,
    length = 65536,
  ): Promise<{ bytesBase64: string; totalSize: number; mime: string }> {
    return this.transport.rpc('readAttachmentChunk', { agentId, path, offset, length });
  }

  // Host settings & status
  getHostSettings(): Promise<HostSettings> {
    return this.transport.rpc('getHostSettings', {});
  }

  setHostSettings(patch: Partial<HostSettings>): Promise<HostSettings> {
    return this.transport.rpc('setHostSettings', patch);
  }

  getHostStatus(): Promise<{
    hostVersion?: string;
    latestHostVersion?: string;
    hostUpdateAvailable?: boolean;
    isBusy?: boolean;
    capabilities?: string[];
  }> {
    return this.transport.rpc('getHostStatus', {});
  }

  setWindowFocused(focused: boolean): Promise<null> {
    return this.transport.rpc('setWindowFocused', { focused });
  }

  getTrays(): Promise<Array<{ id: string; title?: string; message?: string; level?: string }>> {
    return this.transport.rpc('getTrays', {});
  }

  dismissTray(id: string): Promise<null> {
    return this.transport.rpc('dismissTray', { id });
  }

  // ForeverBox (Computer)
  getForeverBoxStatus(id: string): Promise<ForeverBoxStatusResponse> {
    return this.transport.rpc('getForeverBoxStatus', { id });
  }

  ensureForeverBox(id: string): Promise<ForeverBoxStatusResponse> {
    return this.transport.rpc('ensureForeverBox', { id }, { timeoutMs: 65_000 });
  }

  handBackForeverBox(id: string): Promise<null> {
    return this.transport.rpc('handBackForeverBox', { id });
  }

  // Automations, Workflows, Subagents
  getAgentAutomations(id: string): Promise<AutomationSummary[]> {
    return this.transport.rpc('getAgentAutomations', { id });
  }

  createAgentAutomation(
    id: string,
    automation: { name: string; cron: string; prompt: string; enabled?: boolean },
  ): Promise<AutomationSummary> {
    return this.transport.rpc('createAgentAutomation', { id, automation });
  }

  deleteAgentAutomation(id: string, automationId: string): Promise<null> {
    return this.transport.rpc('deleteAgentAutomation', { id, automationId });
  }

  runAgentAutomationNow(id: string, automationId: string): Promise<null> {
    return this.transport.rpc('runAgentAutomationNow', { id, automationId });
  }

  setAgentAutomationEnabled(id: string, automationId: string, enabled: boolean): Promise<null> {
    return this.transport.rpc('setAgentAutomationEnabled', { id, automationId, enabled });
  }

  getAgentWorkflows(id: string): Promise<WorkflowSummary[]> {
    return this.transport.rpc('getAgentWorkflows', { id });
  }

  getSubagents(id: string): Promise<{ items: Array<{ id: string; name: string; status: string }> }> {
    return this.transport.rpc('getSubagents', { id });
  }

  // Models
  async getModelConfig(): Promise<LocalModelResponse> {
    const r = await this.transport.request<LocalModelResponse>({ method: 'GET', path: '/local/model' });
    return r.data;
  }

  async updateModelConfig(config: ModelRoutingConfig & { migrateLegacyRouting?: boolean }): Promise<LocalModelResponse> {
    const r = await this.transport.request<LocalModelResponse>({
      method: 'PUT',
      path: '/local/model',
      body: config,
    });
    return r.data;
  }

  async fetchModelCatalog(body: { providerId?: string; provider?: unknown }): Promise<ModelCatalogResponse> {
    const r = await this.transport.request<ModelCatalogResponse>({
      method: 'POST',
      path: '/local/model/catalog',
      body,
    });
    return r.data;
  }

  async testModelConfig(body: Record<string, unknown>): Promise<ModelTestResponse> {
    const r = await this.transport.request<ModelTestResponse>({
      method: 'POST',
      path: '/local/model/test',
      body,
    });
    return r.data;
  }

  async forceModelReload(): Promise<unknown> {
    const r = await this.transport.request({ method: 'POST', path: '/local/model/reload/force', body: {} });
    return r.data;
  }

  // Context
  async getContextDetail(agentId: string, includeItems = true): Promise<ContextOverviewItem> {
    const r = await this.transport.request<ContextOverviewItem>({
      method: 'GET',
      path: `/local/context/${encodeURIComponent(agentId)}?includeItems=${includeItems ? '1' : '0'}&category=all`,
    });
    return r.data;
  }

  async compactContext(agentId: string, force = true): Promise<Record<string, unknown>> {
    const r = await this.transport.request<Record<string, unknown>>({
      method: 'POST',
      path: `/local/context/${encodeURIComponent(agentId)}/compact`,
      body: { force },
    });
    return r.data;
  }

  // Suggestions & Phrases
  async getSuggestions(body: {
    agentId: string;
    lastEntryId?: string;
    locale?: string;
    requestId?: string;
    prefetch?: boolean;
    recentMessages?: Array<{ role: string; text: string }>;
  }): Promise<SuggestionsResponse> {
    const r = await this.transport.request<SuggestionsResponse>({
      method: 'POST',
      path: '/local/suggestions',
      body,
    });
    return r.data;
  }

  async getInlineCompletion(
    body: { agentId: string; text: string; locale?: string },
    signal?: AbortSignal,
  ): Promise<InlineCompletionResponse> {
    const r = await this.transport.request<InlineCompletionResponse>({
      method: 'POST',
      path: '/local/suggestions/complete',
      body,
      signal,
    });
    return r.data;
  }

  async sendSuggestionFeedback(body: {
    agentId: string;
    action: 'tap' | 'dismiss';
    text: string;
    shown: string[];
  }): Promise<void> {
    await this.transport.request({ method: 'POST', path: '/local/suggestions/feedback', body });
  }

  async getSuggestionsSettings(): Promise<SuggestionsSettings> {
    const r = await this.transport.request<SuggestionsSettings>({
      method: 'GET',
      path: '/local/suggestions/settings',
    });
    return r.data;
  }

  async updateSuggestionsSettings(patch: Partial<SuggestionsSettings>): Promise<SuggestionsSettings> {
    const r = await this.transport.request<SuggestionsSettings>({
      method: 'PUT',
      path: '/local/suggestions/settings',
      body: patch,
    });
    return r.data;
  }

  async addQuickPhrase(text: string): Promise<{ quickPhrases: QuickPhrase[] }> {
    const r = await this.transport.request<{ quickPhrases: QuickPhrase[] }>({
      method: 'POST',
      path: '/local/suggestions/phrases',
      body: { text },
    });
    return r.data;
  }

  async deleteQuickPhrase(id: string): Promise<{ quickPhrases: QuickPhrase[] }> {
    const r = await this.transport.request<{ quickPhrases: QuickPhrase[] }>({
      method: 'DELETE',
      path: `/local/suggestions/phrases/${encodeURIComponent(id)}`,
    });
    return r.data;
  }

  async reorderQuickPhrases(ids: string[]): Promise<{ quickPhrases: QuickPhrase[] }> {
    const r = await this.transport.request<{ quickPhrases: QuickPhrase[] }>({
      method: 'PUT',
      path: '/local/suggestions/phrases/reorder',
      body: { ids },
    });
    return r.data;
  }

  async clearSuggestionHabits(): Promise<void> {
    await this.transport.request({ method: 'POST', path: '/local/suggestions/habits/clear', body: {} });
  }

  // Library files
  async listLibraryFiles(agentId: string): Promise<LibraryListResponse> {
    const r = await this.transport.request<LibraryListResponse>({
      method: 'GET',
      path: `/local/files?agentId=${encodeURIComponent(agentId)}`,
    });
    return r.data;
  }

  async uploadLibraryFile(body: {
    agentId: string;
    fileName: string;
    contentType?: string;
    base64: string;
  }): Promise<unknown> {
    const r = await this.transport.request({ method: 'POST', path: '/local/files', body, timeoutMs: 60_000 });
    return r.data;
  }

  async deleteLibraryFile(agentId: string, name: string): Promise<void> {
    await this.transport.request({ method: 'DELETE', path: '/local/files', body: { agentId, name } });
  }

  async downloadLibraryFileBase64(agentId: string, name: string): Promise<string> {
    const r = await this.transport.request<string>({
      method: 'GET',
      path: `/local/files/content?agentId=${encodeURIComponent(agentId)}&name=${encodeURIComponent(name)}`,
      responseType: 'base64',
    });
    return r.data;
  }

  // Canvases
  async listCanvases(agentId: string): Promise<CanvasListResponse> {
    const r = await this.transport.request<CanvasListResponse>({
      method: 'GET',
      path: `/local/canvases?agentId=${encodeURIComponent(agentId)}`,
    });
    return r.data;
  }

  async getCanvas(id: string): Promise<CanvasDetailResponse> {
    const r = await this.transport.request<CanvasDetailResponse>({
      method: 'GET',
      path: `/local/canvases/${encodeURIComponent(id)}`,
    });
    return r.data;
  }

  async deleteCanvas(id: string): Promise<void> {
    await this.transport.request({ method: 'DELETE', path: `/local/canvases/${encodeURIComponent(id)}` });
  }

  async setCanvasVisibility(id: string, visibility: CanvasVisibility): Promise<CanvasDetailResponse> {
    const r = await this.transport.request<CanvasDetailResponse>({
      method: 'POST',
      path: `/local/canvases/${encodeURIComponent(id)}/visibility`,
      body: { visibility },
    });
    return r.data;
  }

  // Plugins & Connectors
  async listPlugins(): Promise<PluginListResponse> {
    const r = await this.transport.request<PluginListResponse>({ method: 'GET', path: '/local/plugins' });
    return r.data;
  }

  async searchMarketplace(q = ''): Promise<{ ok: boolean; items: Array<Record<string, unknown>> }> {
    const r = await this.transport.request<{ ok: boolean; items: Array<Record<string, unknown>> }>({
      method: 'GET',
      path: `/local/plugins/marketplace?q=${encodeURIComponent(q)}`,
    });
    return r.data;
  }

  async installPlugin(pluginId: string, machineId?: string): Promise<void> {
    await this.transport.request({
      method: 'POST',
      path: '/local/plugins/marketplace/install',
      body: { pluginId, ...(machineId ? { machineId } : {}) },
    });
  }

  async uninstallPlugin(pluginId: string, machineId?: string): Promise<void> {
    await this.transport.request({
      method: 'POST',
      path: '/local/plugins/marketplace/uninstall',
      body: { pluginId, ...(machineId ? { machineId } : {}) },
    });
  }

  async togglePlugin(pluginId: string, enabled: boolean, machineId?: string): Promise<void> {
    await this.transport.request({
      method: 'POST',
      path: '/local/plugins/marketplace/toggle',
      body: { pluginId, enabled, ...(machineId ? { machineId } : {}) },
    });
  }

  async sendPluginCommand(machineId: string, pluginId: string, command: string, args?: unknown): Promise<unknown> {
    const r = await this.transport.request({
      method: 'POST',
      path: `/local/plugins/${encodeURIComponent(machineId)}/${encodeURIComponent(pluginId)}/command`,
      body: { command, ...(args !== undefined ? { args } : {}) },
    });
    return r.data;
  }

  async listConnectors(): Promise<InstalledConnector[]> {
    const r = await this.transport.request<InstalledConnector[] | { connectors: InstalledConnector[] }>({
      method: 'GET',
      path: '/local/connectors',
    });
    return Array.isArray(r.data) ? r.data : (r.data?.connectors ?? []);
  }

  async getConnectorsCatalog(category?: string): Promise<ConnectorCatalogItem[]> {
    const qs = category && category !== 'all' ? `?category=${encodeURIComponent(category)}` : '';
    const r = await this.transport.request<ConnectorCatalogItem[] | { items: ConnectorCatalogItem[] }>({
      method: 'GET',
      path: `/local/connectors/catalog${qs}`,
    });
    return Array.isArray(r.data) ? r.data : (r.data?.items ?? []);
  }

  async installConnector(body: {
    catalogId?: string;
    name: string;
    kind: string;
    category?: string;
    url?: string;
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    config?: Record<string, unknown>;
    enabled?: boolean;
  }): Promise<InstalledConnector> {
    const r = await this.transport.request<InstalledConnector | { connector: InstalledConnector }>({
      method: 'POST',
      path: '/local/connectors',
      body,
    });
    const d = r.data as InstalledConnector & { connector?: InstalledConnector };
    return d.connector ?? d;
  }

  async updateConnector(id: string, patch: Record<string, unknown>): Promise<InstalledConnector> {
    const r = await this.transport.request<InstalledConnector>({
      method: 'PATCH',
      path: `/local/connectors/${encodeURIComponent(id)}`,
      body: patch,
    });
    return r.data;
  }

  async deleteConnector(id: string): Promise<void> {
    await this.transport.request({
      method: 'DELETE',
      path: `/local/connectors/${encodeURIComponent(id)}`,
    });
  }

  async testConnector(id: string): Promise<ConnectorHealthResult> {
    const r = await this.transport.request<ConnectorHealthResult>({
      method: 'POST',
      path: `/local/connectors/${encodeURIComponent(id)}/test`,
      body: {},
    });
    return r.data;
  }

  async importRokBotApp(pkg: RokBotAppPackage | Record<string, unknown>): Promise<unknown> {
    const r = await this.transport.request({
      method: 'POST',
      path: '/local/connectors/import',
      body: pkg,
    });
    return r.data;
  }

  async listConnectorAccounts(connectorId?: string): Promise<ConnectorAccount[]> {
    const path = connectorId
      ? `/local/connectors/${encodeURIComponent(connectorId)}/accounts`
      : '/local/connectors/accounts';
    const r = await this.transport.request<ConnectorAccount[] | { accounts: ConnectorAccount[] }>({
      method: 'GET',
      path,
    });
    return Array.isArray(r.data) ? r.data : (r.data?.accounts ?? []);
  }

  async connectConnectorAccount(
    connectorId: string,
    body: { label?: string; email?: string; token?: string; mode?: string },
  ): Promise<ConnectorAccount> {
    const r = await this.transport.request<ConnectorAccount>({
      method: 'POST',
      path: `/local/connectors/${encodeURIComponent(connectorId)}/accounts`,
      body,
    });
    return r.data;
  }

  async deleteConnectorAccount(connectorId: string, accountId: string): Promise<void> {
    await this.transport.request({
      method: 'DELETE',
      path: `/local/connectors/${encodeURIComponent(connectorId)}/accounts/${encodeURIComponent(accountId)}`,
    });
  }

  async getBotToolPermissions(agentId: string): Promise<BotToolPermissions> {
    const r = await this.transport.request<BotToolPermissions>({
      method: 'GET',
      path: `/local/agents/${encodeURIComponent(agentId)}/tool-permissions`,
    });
    return r.data;
  }

  async updateBotToolPermissions(
    agentId: string,
    body: {
      defaultLevel?: ToolPermissionLevel;
      tools?: Record<string, ToolPermissionLevel>;
      connectors?: Record<string, ToolPermissionLevel>;
    },
  ): Promise<BotToolPermissions> {
    const r = await this.transport.request<BotToolPermissions>({
      method: 'PUT',
      path: `/local/agents/${encodeURIComponent(agentId)}/tool-permissions`,
      body,
    });
    return r.data;
  }

  async sendComputerCuaCommand(
    computerId: string,
    action: string,
    args: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>> {
    const r = await this.transport.request<Record<string, unknown>>({
      method: 'POST',
      path: `/local/computers/${encodeURIComponent(computerId)}/cua`,
      body: { action, args },
      timeoutMs: 30_000,
    });
    return r.data;
  }

  async getBotProactive(agentId: string): Promise<Record<string, unknown>> {
    const r = await this.transport.request<Record<string, unknown>>({
      method: 'GET',
      path: `/local/agents/${encodeURIComponent(agentId)}/proactive`,
    });
    return r.data;
  }

  async updateBotProactive(agentId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const r = await this.transport.request<Record<string, unknown>>({
      method: 'PUT',
      path: `/local/agents/${encodeURIComponent(agentId)}/proactive`,
      body,
    });
    return r.data;
  }

  async testBotProactive(agentId: string): Promise<Record<string, unknown>> {
    const r = await this.transport.request<Record<string, unknown>>({
      method: 'POST',
      path: `/local/agents/${encodeURIComponent(agentId)}/proactive/test`,
      body: {},
    });
    return r.data;
  }

  // Profile & Account
  async getProfile(): Promise<{ displayName?: string; avatarDataUrl?: string | null; updatedAtMs?: number }> {
    const r = await this.transport.request<{ displayName?: string; avatarDataUrl?: string | null; updatedAtMs?: number }>({
      method: 'GET',
      path: '/local/profile',
    });
    return r.data;
  }

  async updateProfile(body: { displayName?: string; avatarDataUrl: string | null }): Promise<unknown> {
    const r = await this.transport.request({ method: 'PUT', path: '/local/profile', body });
    return r.data;
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await this.transport.request({
      method: 'POST',
      path: '/local/account/password',
      body: { currentPassword, newPassword },
    });
  }

  // Usage
  async getUsageReport(params: {
    range?: 'today' | '7d' | '30d' | 'all';
    timeZone?: string;
    limit?: number;
  }): Promise<UsageReportResponse> {
    const qs = new URLSearchParams();
    if (params.range) qs.set('range', params.range);
    if (params.timeZone) qs.set('timeZone', params.timeZone);
    if (params.limit) qs.set('limit', String(params.limit));
    const r = await this.transport.request<UsageReportResponse>({
      method: 'GET',
      path: `/local/usage/report?${qs.toString()}`,
    });
    return r.data;
  }

  async getUsageSummary(period: 'today' | '7d' | '30d', timeZone?: string): Promise<Record<string, unknown>> {
    const qs = new URLSearchParams({ period });
    if (timeZone) qs.set('timeZone', timeZone);
    const r = await this.transport.request<Record<string, unknown>>({
      method: 'GET',
      path: `/local/usage?${qs.toString()}`,
    });
    return r.data;
  }

  // Computers, Device, Notifications
  async getComputers(): Promise<{ available: boolean; computers: ComputerNodeInfo[] }> {
    const r = await this.transport.request<{ available: boolean; computers: ComputerNodeInfo[] }>({
      method: 'GET',
      path: '/local/computers',
    });
    return r.data;
  }

  async getDeviceInfo(): Promise<{
    deviceId: string;
    name: string;
    kind: string;
    pushCapable?: boolean;
    push?: Record<string, unknown>;
  }> {
    const r = await this.transport.request<{
      deviceId: string;
      name: string;
      kind: string;
      pushCapable?: boolean;
      push?: Record<string, unknown>;
    }>({ method: 'GET', path: '/local/device' });
    return r.data;
  }

  async updateDeviceInfo(body: Record<string, unknown>): Promise<unknown> {
    const r = await this.transport.request({ method: 'PUT', path: '/local/device', body });
    return r.data;
  }

  async testPush(agentId?: string): Promise<Record<string, unknown>> {
    const r = await this.transport.request<Record<string, unknown>>({
      method: 'POST',
      path: '/local/device/push/test',
      body: { ...(agentId ? { agentId } : {}), bypassForeground: true },
    });
    return r.data;
  }

  async revokeDevice(): Promise<void> {
    await this.transport.request({ method: 'POST', path: '/local/device/revoke', body: {} });
  }

  async getNotificationSettings(): Promise<{ frequency: 'every-reply' | 'task-complete' }> {
    const r = await this.transport.request<{ frequency: 'every-reply' | 'task-complete' }>({
      method: 'GET',
      path: '/local/notification-settings',
    });
    return r.data;
  }

  async updateNotificationSettings(frequency: 'every-reply' | 'task-complete'): Promise<{ frequency: string }> {
    const r = await this.transport.request<{ frequency: string }>({
      method: 'PUT',
      path: '/local/notification-settings',
      body: { frequency },
    });
    return r.data;
  }

  async getNotifications(): Promise<NotificationItem[]> {
    const r = await this.transport.request<NotificationItem[]>({ method: 'GET', path: '/notifications' });
    return Array.isArray(r.data) ? r.data : [];
  }

  async clearNotifications(): Promise<void> {
    await this.transport.request({ method: 'DELETE', path: '/notifications' });
  }

  async markNotificationsReadAll(): Promise<void> {
    await this.transport.request({ method: 'POST', path: '/notifications/read-all', body: {} });
  }

  async sendTestNotification(agentId?: string): Promise<void> {
    await this.transport.request({
      method: 'POST',
      path: '/notifications/test',
      body: agentId ? { agentId } : {},
    });
  }

  // Audio & Voice
  async transcribeAudio(audioBase64: string, mimeType = 'audio/webm', language?: string): Promise<VoiceTranscriptionResponse> {
    const r = await this.transport.request<VoiceTranscriptionResponse>({
      method: 'POST',
      path: '/local/audio/transcriptions',
      body: { audioBase64, mimeType, ...(language ? { language } : {}) },
      timeoutMs: 125_000,
    });
    return r.data;
  }

  async synthesizeSpeech(text: string, agentId?: string, voiceId?: string): Promise<{ audio: string; mimeType: string }> {
    const r = await this.transport.request<{ audio: string; mimeType: string }>({
      method: 'POST',
      path: '/local/audio/speech',
      headers: { Accept: 'application/json' },
      body: { text, ...(agentId ? { agentId } : {}), ...(voiceId ? { voiceId } : {}) },
    });
    return r.data;
  }

  async createVoiceSession(
    agentId: string,
    audioProcessing: 'legacy' | 'native-aec-v1' = 'legacy',
  ): Promise<VoiceSessionResponse> {
    const r = await this.transport.request<VoiceSessionResponse>({
      method: 'POST',
      path: '/local/voice/session',
      body: { agentId, audioProcessing },
    });
    return r.data;
  }

  async getVoiceStatus(): Promise<VoiceStatusResponse> {
    const r = await this.transport.request<VoiceStatusResponse>({ method: 'GET', path: '/local/voice/status' });
    return r.data;
  }

  async getVoiceOptions(): Promise<VoiceOptionsResponse> {
    const r = await this.transport.request<VoiceOptionsResponse>({ method: 'GET', path: '/local/voice/options' });
    return r.data;
  }

  async updateVoicePreference(agentId: string, voice: { voiceId?: string; speed?: number }): Promise<void> {
    await this.transport.request({ method: 'PUT', path: '/local/voice/preference', body: { agentId, voice } });
  }

  // Avatar generation
  async generateAvatar(prompt: string, style?: string, agentId?: string): Promise<{ imageBase64?: string; dataUrl?: string }> {
    const r = await this.transport.request<{ imageBase64?: string; dataUrl?: string }>({
      method: 'POST',
      path: '/local/avatar/generate',
      body: { prompt, ...(style ? { style } : {}), ...(agentId ? { agentId } : {}) },
      timeoutMs: 60_000,
    });
    return r.data;
  }

  // Proactive
  async getProactiveSettings(): Promise<Record<string, unknown>> {
    const r = await this.transport.request<Record<string, unknown>>({ method: 'GET', path: '/local/proactive/settings' });
    return r.data;
  }

  async updateProactiveSettings(patch: Record<string, unknown>): Promise<Record<string, unknown>> {
    const r = await this.transport.request<Record<string, unknown>>({
      method: 'PUT',
      path: '/local/proactive/settings',
      body: patch,
    });
    return r.data;
  }

  async getProactiveHistory(limit = 30): Promise<{ items: Array<Record<string, unknown>> }> {
    const r = await this.transport.request<{ items: Array<Record<string, unknown>> }>({
      method: 'GET',
      path: `/local/proactive/history?limit=${limit}`,
    });
    return r.data;
  }

  async triggerProactive(agentId: string): Promise<unknown> {
    const r = await this.transport.request({
      method: 'POST',
      path: `/local/proactive/${encodeURIComponent(agentId)}/trigger`,
      body: {},
      timeoutMs: 90_000,
    });
    return r.data;
  }

  // Speedtest, Migrate, Updates
  async speedtestPing(): Promise<{ ok: boolean; at: number; rttMs: number }> {
    const start = performance.now();
    const r = await this.transport.request<{ ok: boolean; at: number }>({ method: 'GET', path: '/local/speedtest/ping' });
    return { ...r.data, rttMs: Math.round(performance.now() - start) };
  }

  async getMigrateInfo(): Promise<Record<string, unknown>> {
    const r = await this.transport.request<Record<string, unknown>>({ method: 'GET', path: '/local/migrate' });
    return r.data;
  }

  async createMigrateToken(body?: Record<string, unknown>): Promise<Record<string, unknown>> {
    const r = await this.transport.request<Record<string, unknown>>({
      method: 'POST',
      path: '/local/migrate/tokens',
      body: body ?? {},
    });
    return r.data;
  }

  async deleteMigrateToken(id: string): Promise<void> {
    await this.transport.request({ method: 'DELETE', path: `/local/migrate/tokens/${encodeURIComponent(id)}` });
  }

  async getUpdatesManifest(platform = 'web'): Promise<Record<string, unknown> | null> {
    try {
      const r = await this.transport.request<Record<string, unknown>>({
        method: 'GET',
        path: `/local/updates/${encodeURIComponent(platform)}.json`,
      });
      return r.data;
    } catch {
      return null;
    }
  }
}

export function createDefaultTransport(): RokBotTransport {
  const bridge = getDesktopBridge();
  return bridge ? new DesktopTransport(bridge) : new BrowserTransport();
}

export const api = new RokBotApi(createDefaultTransport());

export function resetTransportForTesting(transport: RokBotTransport): void {
  api.transport = transport;
}
