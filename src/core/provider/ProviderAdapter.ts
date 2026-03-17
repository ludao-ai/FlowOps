export interface ProviderEvent {
  type: string;
  [key: string]: unknown;
}

export interface ProviderQueryInput {
  prompt: string;
  cwd?: string;
  cliPath?: string;
  model?: string;
  resumeSessionId?: string;
  reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';
  permissionMode?: string;
  env?: NodeJS.ProcessEnv;
  abortSignal?: AbortSignal;
}

export interface ProviderAdapter {
  id: 'codex';
  query(input: ProviderQueryInput): AsyncGenerator<ProviderEvent>;
}
