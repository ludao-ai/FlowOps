import type { ClaudeModel } from '../../../core/types';
import { DEFAULT_CLAUDE_MODELS, DEFAULT_THINKING_BUDGET } from '../../../core/types';

export const MODEL_OPTIONS = [...DEFAULT_CLAUDE_MODELS];

export function findModelOption(model: ClaudeModel) {
  return MODEL_OPTIONS.find((option) => option.value === model);
}

export function isBuiltInModelOption(model: ClaudeModel): boolean {
  return !!findModelOption(model);
}

export function getDefaultThinkingBudgetForModel(model: ClaudeModel) {
  return DEFAULT_THINKING_BUDGET[model];
}
