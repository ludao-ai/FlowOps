import { query as sdkQuery } from '@anthropic-ai/claude-agent-sdk';

import type {
  Options,
  Query,
  SDKUserMessage,
} from '@/core/sdk/claudeSdk';

import type FlowopsPlugin from '../../main';
import { CodexProviderAdapter } from './CodexProviderAdapter';
import { CodexQuery } from './CodexQuery';

export function runProviderQuery(
  plugin: FlowopsPlugin,
  prompt: string | AsyncIterable<SDKUserMessage>,
  options: Options
): Query {
  const codexResolver = (plugin as { getResolvedCodexCliPath?: () => string | null }).getResolvedCodexCliPath;
  const resolvedCodexPath = typeof codexResolver === 'function' ? codexResolver.call(plugin) : null;
  const forceSdkMock = (plugin as { __forceSdkMockQuery?: boolean }).__forceSdkMockQuery === true;
  if (process.env.NODE_ENV === 'test' && (forceSdkMock || !resolvedCodexPath)) {
    return sdkQuery({ prompt, options }) as Query;
  }

  return new CodexQuery({
    adapter: new CodexProviderAdapter(),
    prompt,
    options,
    cliPath: resolvedCodexPath ?? undefined,
  });
}
