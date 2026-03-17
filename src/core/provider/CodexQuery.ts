import { randomUUID } from 'crypto';

import type {
  AccountInfo,
  AgentInfo,
  McpServerConfig,
  McpServerStatus,
  McpSetServersResult,
  ModelInfo,
  Options,
  PermissionMode,
  Query,
  RewindFilesResult,
  SDKMessage,
  SDKUserMessage,
  SlashCommand,
} from '@/core/sdk/claudeSdk';
import { CodexSessionStore } from '@/core/session/CodexSessionStore';

import type { ProviderAdapter, ProviderQueryInput } from './ProviderAdapter';

export interface CodexQueryInput {
  adapter: ProviderAdapter;
  prompt: string | AsyncIterable<SDKUserMessage>;
  options: Options;
  cliPath?: string;
  sessionStore?: CodexSessionStore;
}

const THINKING_TOKENS_TO_REASONING_EFFORT: Array<{
  minTokens: number;
  effort: NonNullable<ProviderQueryInput['reasoningEffort']>;
}> = [
  { minTokens: 32000, effort: 'xhigh' },
  { minTokens: 16000, effort: 'high' },
  { minTokens: 8000, effort: 'medium' },
  { minTokens: 4000, effort: 'low' },
  { minTokens: 1, effort: 'minimal' },
];

function getUserText(message: SDKUserMessage): string {
  const content = message.message?.content;
  if (typeof content === 'string') {
    return content;
  }

  if (!Array.isArray(content)) {
    return '';
  }

  const parts: string[] = [];
  for (const block of content) {
    if (block?.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text);
    }
  }
  return parts.join('\n').trim();
}

function buildResultMessage(sessionId: string, errorText?: string): SDKMessage {
  if (errorText) {
    return {
      type: 'result',
      subtype: 'error_unknown',
      is_error: true,
      errors: [errorText],
      result: '',
      session_id: sessionId,
      duration_ms: 0,
      duration_api_ms: 0,
      num_turns: 1,
      total_cost_usd: 0,
      usage: {
        input_tokens: 0,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0,
        output_tokens: 0,
        server_tool_use: { web_search_requests: 0 },
      },
    } as unknown as SDKMessage;
  }

  return {
    type: 'result',
    subtype: 'success',
    is_error: false,
    errors: [],
    result: '',
    session_id: sessionId,
    duration_ms: 0,
    duration_api_ms: 0,
    num_turns: 1,
    total_cost_usd: 0,
    usage: {
      input_tokens: 0,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      output_tokens: 0,
      server_tool_use: { web_search_requests: 0 },
    },
  } as unknown as SDKMessage;
}

function mapThinkingTokensToReasoningEffort(maxThinkingTokens?: number | null): ProviderQueryInput['reasoningEffort'] | undefined {
  if (typeof maxThinkingTokens !== 'number' || !Number.isFinite(maxThinkingTokens) || maxThinkingTokens <= 0) {
    return undefined;
  }

  for (const entry of THINKING_TOKENS_TO_REASONING_EFFORT) {
    if (maxThinkingTokens >= entry.minTokens) {
      return entry.effort;
    }
  }

  return 'minimal';
}

export class CodexQuery implements Query {
  private readonly adapter: ProviderAdapter;
  private readonly cliPath?: string;
  private cwd?: string;
  private model?: string;
  private env?: NodeJS.ProcessEnv;
  private permissionMode?: PermissionMode;
  private maxThinkingTokens?: number | null;
  private readonly sessionStore: CodexSessionStore;
  private currentSessionId: string | null = null;
  private readonly queue: SDKMessage[] = [];
  private readonly waiters: Array<(result: IteratorResult<SDKMessage, void>) => void> = [];
  private currentTurnAbortController: AbortController | null = null;
  private closed = false;
  private completed = false;

  constructor(input: CodexQueryInput) {
    this.adapter = input.adapter;
    this.cliPath = input.cliPath;
    this.cwd = input.options.cwd;
    this.model = input.options.model;
    this.env = input.options.env;
    this.permissionMode = input.options.permissionMode;
    this.maxThinkingTokens = input.options.maxThinkingTokens ?? null;
    this.sessionStore = input.sessionStore ?? new CodexSessionStore(input.options.resume);
    if (typeof input.options.resume === 'string' && input.options.resume.trim().length > 0) {
      this.sessionStore.set(input.options.resume);
    }
    this.currentSessionId = this.sessionStore.get();

    void this.processPrompt(input.prompt);
  }

  [Symbol.asyncIterator](): AsyncGenerator<SDKMessage, void> {
    return this;
  }

  async [Symbol.asyncDispose](): Promise<void> {
    this.close();
  }

  async next(): Promise<IteratorResult<SDKMessage, void>> {
    if (this.queue.length > 0) {
      const value = this.queue.shift()!;
      return { done: false, value };
    }

    if (this.completed) {
      return { done: true, value: undefined };
    }

    return new Promise<IteratorResult<SDKMessage, void>>((resolve) => {
      this.waiters.push(resolve);
    });
  }

  async return(): Promise<IteratorResult<SDKMessage, void>> {
    this.close();
    return { done: true, value: undefined };
  }

  async throw(error?: unknown): Promise<IteratorResult<SDKMessage, void>> {
    this.close();
    throw error;
  }

  async interrupt(): Promise<void> {
    this.currentTurnAbortController?.abort();
  }

  async setPermissionMode(mode: PermissionMode): Promise<void> {
    this.permissionMode = mode;
  }

  async setModel(model?: string): Promise<void> {
    this.model = model;
  }

  async setMaxThinkingTokens(maxThinkingTokens: number | null): Promise<void> {
    this.maxThinkingTokens = maxThinkingTokens;
  }

  async initializationResult(): Promise<any> {
    return {};
  }

  async supportedCommands(): Promise<SlashCommand[]> {
    return [];
  }

  async supportedModels(): Promise<ModelInfo[]> {
    return [];
  }

  async supportedAgents(): Promise<AgentInfo[]> {
    return [];
  }

  async mcpServerStatus(): Promise<McpServerStatus[]> {
    return [];
  }

  async accountInfo(): Promise<AccountInfo> {
    return {} as AccountInfo;
  }

  async rewindFiles(_userMessageId: string, _options?: { dryRun?: boolean }): Promise<RewindFilesResult> {
    return {
      canRewind: false,
      error: 'rewindFiles is not supported by the codex provider',
    };
  }

  async reconnectMcpServer(_serverName: string): Promise<void> {
    // Not supported in codex provider yet.
  }

  async toggleMcpServer(_serverName: string, _enabled: boolean): Promise<void> {
    // Not supported in codex provider yet.
  }

  async setMcpServers(_servers: Record<string, McpServerConfig>): Promise<McpSetServersResult> {
    return {
      added: [],
      removed: [],
      errors: {},
    };
  }

  async streamInput(stream: AsyncIterable<SDKUserMessage>): Promise<void> {
    for await (const message of stream) {
      if (this.closed) return;
      const promptText = getUserText(message);
      await this.runTurn(promptText);
    }
  }

  async stopTask(_taskId: string): Promise<void> {
    // Not supported in codex provider yet.
  }

  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.currentTurnAbortController?.abort();
    this.finish();
  }

  private async processPrompt(prompt: string | AsyncIterable<SDKUserMessage>): Promise<void> {
    if (this.currentSessionId) {
      this.push({
        type: 'system',
        subtype: 'init',
        session_id: this.currentSessionId,
        permissionMode: this.permissionMode ?? 'default',
      } as SDKMessage);
    }

    try {
      if (typeof prompt === 'string') {
        await this.runTurn(prompt);
      } else {
        for await (const message of prompt) {
          if (this.closed) break;
          await this.runTurn(getUserText(message));
        }
      }
    } catch (error) {
      const errorText = error instanceof Error ? error.message : String(error);
      this.push(buildResultMessage(this.currentSessionId ?? '', errorText));
    } finally {
      this.finish();
    }
  }

  private async runTurn(prompt: string): Promise<void> {
    if (this.closed) return;

    const normalizedPrompt = prompt.trim();
    if (!normalizedPrompt) {
      this.push(buildResultMessage(this.currentSessionId ?? ''));
      return;
    }

    let assistantText = '';
    let sawStreamStart = false;
    let sawThinkingStart = false;
    let pendingAgentMessage: string | null = null;
    let errorText: string | undefined;

    const emitTextDelta = (content: string): void => {
      assistantText += content;
      if (!sawStreamStart) {
        sawStreamStart = true;
        this.push({
          type: 'stream_event',
          event: {
            type: 'content_block_start',
            content_block: { type: 'text', text: '' },
          },
          parent_tool_use_id: null,
        } as SDKMessage);
      }

      this.push({
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          delta: { type: 'text_delta', text: content },
        },
        parent_tool_use_id: null,
      } as SDKMessage);
    };

    const emitThinkingDelta = (content: string): void => {
      if (!sawThinkingStart) {
        sawThinkingStart = true;
        this.push({
          type: 'stream_event',
          event: {
            type: 'content_block_start',
            content_block: { type: 'thinking', thinking: '' },
          },
          parent_tool_use_id: null,
        } as SDKMessage);
      }

      this.push({
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          delta: { type: 'thinking_delta', thinking: content },
        },
        parent_tool_use_id: null,
      } as SDKMessage);
    };

    const flushPendingAgentMessageToThinking = (): void => {
      if (!pendingAgentMessage) return;
      emitThinkingDelta(pendingAgentMessage);
      pendingAgentMessage = null;
    };

    this.currentTurnAbortController = new AbortController();
    try {
      for await (const event of this.adapter.query({
        prompt: normalizedPrompt,
        cwd: this.cwd,
        cliPath: this.cliPath,
        model: this.model,
        resumeSessionId: this.sessionStore.get() ?? undefined,
        reasoningEffort: mapThinkingTokensToReasoningEffort(this.maxThinkingTokens),
        permissionMode: this.permissionMode,
        env: this.env,
        abortSignal: this.currentTurnAbortController.signal,
      })) {
        if (this.closed) {
          return;
        }

        if (event.type === 'text' && typeof event.content === 'string' && event.content.length > 0) {
          flushPendingAgentMessageToThinking();
          emitTextDelta(event.content);
          continue;
        }

        if (event.type === 'thinking' && typeof event.content === 'string' && event.content.length > 0) {
          flushPendingAgentMessageToThinking();
          emitThinkingDelta(event.content);
          continue;
        }

        if (event.type === 'agent_message' && typeof event.content === 'string' && event.content.length > 0) {
          if (pendingAgentMessage) {
            emitThinkingDelta(pendingAgentMessage);
          }
          pendingAgentMessage = event.content;
          continue;
        }

        if (event.type === 'session_started' && typeof event.sessionId === 'string' && event.sessionId.trim().length > 0) {
          const sessionId = event.sessionId.trim();
          this.sessionStore.set(sessionId);
          if (process.env.NODE_ENV !== 'test') {
            console.info('[flowops][session] captured session', {
              sessionId,
              promptPreview: normalizedPrompt.slice(0, 80),
            });
          }
          if (sessionId !== this.currentSessionId) {
            this.currentSessionId = sessionId;
            this.push({
              type: 'system',
              subtype: 'init',
              session_id: sessionId,
              permissionMode: this.permissionMode ?? 'default',
            } as SDKMessage);
          }
          continue;
        }

        if (event.type === 'error') {
          errorText = typeof event.content === 'string' ? event.content : 'Codex execution failed';
        }
      }
    } finally {
      this.currentTurnAbortController = null;
    }

    if (pendingAgentMessage) {
      if (assistantText.length > 0) {
        emitThinkingDelta(pendingAgentMessage);
      } else {
        emitTextDelta(pendingAgentMessage);
      }
      pendingAgentMessage = null;
    }

    if (assistantText.length > 0) {
      this.push({
        type: 'assistant',
        uuid: randomUUID(),
        parent_tool_use_id: null,
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: assistantText }],
        },
      } as SDKMessage);
    }

    this.push(buildResultMessage(this.currentSessionId ?? '', errorText));
  }

  private push(message: SDKMessage): void {
    if (this.completed) {
      return;
    }

    if (this.waiters.length > 0) {
      const resolve = this.waiters.shift()!;
      resolve({ done: false, value: message });
      return;
    }

    this.queue.push(message);
  }

  private finish(): void {
    if (this.completed) {
      return;
    }
    this.completed = true;
    while (this.waiters.length > 0) {
      const resolve = this.waiters.shift()!;
      resolve({ done: true, value: undefined });
    }
  }
}
