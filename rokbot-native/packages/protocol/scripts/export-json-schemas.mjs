#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  AgentSummarySchema,
  AutomationSummarySchema,
  CanvasListResponseSchema,
  ConnectPairRequestSchema,
  ConnectPairResponseSchema,
  HostSettingsSchema,
  HostSseEnvelopeSchema,
  ModelRoutingConfigSchema,
  PluginListResponseSchema,
  SendPromptRequestSchema,
  TranscriptEntrySchema,
  TranscriptWindowResponseSchema,
  UsageReportResponseSchema,
  VoiceRealtimeServerEventSchema,
  VoiceSessionResponseSchema,
} from '../dist/schemas/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../dist/json-schemas');

const schemas = {
  AgentSummary: AgentSummarySchema,
  HostSettings: HostSettingsSchema,
  ConnectPairRequest: ConnectPairRequestSchema,
  ConnectPairResponse: ConnectPairResponseSchema,
  TranscriptEntry: TranscriptEntrySchema,
  TranscriptWindowResponse: TranscriptWindowResponseSchema,
  SendPromptRequest: SendPromptRequestSchema,
  ModelRoutingConfig: ModelRoutingConfigSchema,
  UsageReportResponse: UsageReportResponseSchema,
  PluginListResponse: PluginListResponseSchema,
  CanvasListResponse: CanvasListResponseSchema,
  AutomationSummary: AutomationSummarySchema,
  VoiceSessionResponse: VoiceSessionResponseSchema,
  VoiceRealtimeServerEvent: VoiceRealtimeServerEventSchema,
  HostSseEnvelope: HostSseEnvelopeSchema,
};

fs.mkdirSync(outDir, { recursive: true });

for (const [name, schema] of Object.entries(schemas)) {
  const jsonSchema = z.toJSONSchema(schema, { unrepresentable: 'any' });
  fs.writeFileSync(
    path.join(outDir, `${name}.schema.json`),
    JSON.stringify(jsonSchema, null, 2) + '\n',
    'utf8',
  );
}

console.log(`Exported ${Object.keys(schemas).length} JSON Schemas to ${outDir}`);
