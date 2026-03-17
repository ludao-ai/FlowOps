import type { ProviderQueryInput } from './ProviderAdapter';

const CLAUDE_ALIAS_MODELS = new Set(['haiku', 'sonnet', 'opus', 'inherit']);
const REASONING_EFFORT_VALUES = new Set(['minimal', 'low', 'medium', 'high', 'xhigh']);

function normalizeCodexModel(model?: string): string | null {
  if (!model) return null;
  const trimmed = model.trim();
  if (!trimmed || CLAUDE_ALIAS_MODELS.has(trimmed)) {
    return null;
  }
  return trimmed;
}

function normalizeReasoningEffort(value?: string): string | null {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || !REASONING_EFFORT_VALUES.has(trimmed)) {
    return null;
  }
  return trimmed;
}

export function buildCodexArgs(input: ProviderQueryInput): string[] {
  const resumeSessionId = input.resumeSessionId?.trim();
  const args = resumeSessionId
    ? ['exec', '--sandbox', 'workspace-write', 'resume', '--json', '--skip-git-repo-check', resumeSessionId]
    : ['exec', '--json', '--sandbox', 'workspace-write', '--skip-git-repo-check'];

  if (!resumeSessionId && input.cwd) {
    args.push('-C', input.cwd);
  }

  const normalizedModel = normalizeCodexModel(input.model);
  if (normalizedModel) {
    args.push('-m', normalizedModel);
  }

  const normalizedReasoningEffort = normalizeReasoningEffort(input.reasoningEffort);
  if (normalizedReasoningEffort) {
    args.push('-c', `model_reasoning_effort=${normalizedReasoningEffort}`);
  }

  args.push(input.prompt);

  return args;
}

export function isClaudeAliasModel(model?: string): boolean {
  return !!model && CLAUDE_ALIAS_MODELS.has(model.trim());
}
