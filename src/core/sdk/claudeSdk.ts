/**
 * Local facade for Claude Agent SDK imports.
 *
 * This keeps direct third-party coupling in one place so provider migration
 * can progressively replace this boundary instead of touching every feature.
 */
export type * from '@anthropic-ai/claude-agent-sdk';
export { query } from '@anthropic-ai/claude-agent-sdk';
