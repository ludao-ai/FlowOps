import type { ProviderEvent } from './ProviderAdapter';

type JsonRecord = Record<string, unknown>;

function toStringValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

function extractItemText(item: JsonRecord | null): string | null {
  if (!item) return null;

  return (
    toStringValue(item.text) ??
    toStringValue(item.content) ??
    toStringValue(item.reasoning) ??
    toStringValue(item.summary)
  );
}

function extractCommand(item: JsonRecord | null): string | null {
  if (!item) return null;
  const input = asRecord(item.input);
  return toStringValue(item.command) ?? toStringValue(input?.command);
}

function toToolThinkingText(itemType: string, item: JsonRecord | null): string | null {
  const command = extractCommand(item);
  if (command) {
    return `Running command: ${command}`;
  }

  const name = toStringValue(item?.name) ?? toStringValue(item?.tool_name);
  if (name) {
    return `Running tool: ${name}`;
  }

  const text = extractItemText(item);
  if (text) {
    return text;
  }

  return `Running ${itemType}`;
}

export function mapCodexJsonLineToProviderEvents(line: string): ProviderEvent[] {
  let payload: JsonRecord;

  try {
    payload = JSON.parse(line) as JsonRecord;
  } catch {
    return [{ type: 'error', content: `Invalid Codex JSON event: ${line}` }];
  }

  const type = toStringValue(payload.type);
  if (!type) {
    return [];
  }

  if (type === 'thread.started') {
    const sessionId = toStringValue(payload.thread_id) ?? toStringValue(payload.session_id);
    return sessionId ? [{ type: 'session_started', sessionId }] : [];
  }

  // New Codex CLI JSON stream schema:
  // {"type":"item.completed","item":{"type":"agent_message","text":"..."}}
  if (type === 'item.completed' || type === 'item.started') {
    const item = asRecord(payload.item);
    const itemType = item ? toStringValue(item.type) : null;
    if (itemType === 'agent_message') {
      const text = extractItemText(item);
      return text ? [{ type: 'agent_message', content: text }] : [];
    }
    if (itemType === 'reasoning') {
      const text = extractItemText(item);
      return text ? [{ type: 'thinking', content: text }] : [];
    }
    if (
      itemType === 'command_execution' ||
      itemType === 'tool_call' ||
      itemType === 'tool_use' ||
      itemType === 'function_call'
    ) {
      const content = toToolThinkingText(itemType, item);
      return content ? [{ type: 'thinking', content }] : [];
    }
    if (itemType === 'error') {
      const message = toStringValue(item?.message) ?? 'Codex execution failed';
      return [{ type: 'error', content: message }];
    }
    return [];
  }

  if (type === 'assistant_message' || type === 'message') {
    const text = toStringValue(payload.text) ?? toStringValue(payload.content);
    return text ? [{ type: 'text', content: text }] : [];
  }

  if (
    type === 'turn.completed' ||
    type === 'response.completed' ||
    type === 'completed' ||
    type === 'result'
  ) {
    return [{ type: 'done' }];
  }

  if (type === 'error') {
    const content = toStringValue(payload.message) ?? toStringValue(payload.error) ?? 'Codex execution failed';
    return [{ type: 'error', content }];
  }

  return [];
}
