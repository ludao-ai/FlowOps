/**
 * FlowopsSettingsStorage - Handles flowops-settings.json read/write.
 *
 * Manages the .agents/flowops-settings.json file for Flowops-specific settings.
 * These settings are NOT shared with Claude Code CLI.
 *
 * Includes:
 * - User preferences (userName)
 * - Security (blocklist, permission mode)
 * - Model & thinking settings
 * - Content settings (tags, media, prompts)
 * - Environment (string format, snippets)
 * - UI settings (keyboard navigation)
 * - CLI paths
 * - State (merged from data.json)
 */

import type {
  ClaudeModel,
  FlowopsSettings,
  PlatformBlockedCommands,
  ScheduledTask,
  SchedulerSettings,
  TaskFrequency,
  TaskSchedule,
  TaskStatus,
} from '../types';
import { DEFAULT_SETTINGS, getDefaultBlockedCommands } from '../types';
import type { VaultFileAdapter } from './VaultFileAdapter';

/** Path to Flowops settings file relative to vault root. */
export const FLOWOPS_SETTINGS_PATH = '.agents/flowops-settings.json';

/** Fields that are loaded separately (slash commands from .agents/commands/). */
type SeparatelyLoadedFields = 'slashCommands';

/** Settings stored in .agents/flowops-settings.json. */
export type StoredFlowopsSettings = Omit<FlowopsSettings, SeparatelyLoadedFields>;

function normalizeCommandList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) {
    return [...fallback];
  }

  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function normalizeBlockedCommands(value: unknown): PlatformBlockedCommands {
  const defaults = getDefaultBlockedCommands();

  // Migrate old string[] format to new platform-keyed structure
  if (Array.isArray(value)) {
    return {
      unix: normalizeCommandList(value, defaults.unix),
      windows: [...defaults.windows],
    };
  }

  if (!value || typeof value !== 'object') {
    return defaults;
  }

  const candidate = value as Record<string, unknown>;
  return {
    unix: normalizeCommandList(candidate.unix, defaults.unix),
    windows: normalizeCommandList(candidate.windows, defaults.windows),
  };
}

function normalizeHostnameCliPaths(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') {
    return {};
  }

  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(value)) {
    if (typeof val === 'string' && val.trim()) {
      result[key] = val.trim();
    }
  }
  return result;
}

function normalizeTaskFrequency(value: unknown): TaskFrequency | null {
  if (value === 'daily' || value === 'weekly' || value === 'monthly' || value === 'yearly') {
    return value;
  }
  return null;
}

function normalizeTaskStatus(value: unknown): TaskStatus {
  return value === 'paused' ? 'paused' : 'active';
}

function normalizeTaskSchedule(value: unknown): TaskSchedule | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  const frequency = normalizeTaskFrequency(candidate.frequency);
  const time = typeof candidate.time === 'string' ? candidate.time.trim() : '';
  if (!frequency || !time) {
    return null;
  }

  const schedule: TaskSchedule = { frequency, time };
  if (typeof candidate.weekday === 'number') {
    schedule.weekday = candidate.weekday;
  }
  if (typeof candidate.dayOfMonth === 'number') {
    schedule.dayOfMonth = candidate.dayOfMonth;
  }
  if (typeof candidate.month === 'number') {
    schedule.month = candidate.month;
  }
  return schedule;
}

function normalizeScheduledTask(value: unknown): ScheduledTask | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
  const title = typeof candidate.title === 'string' ? candidate.title.trim() : '';
  const prompt = typeof candidate.prompt === 'string' ? candidate.prompt : '';
  const schedule = normalizeTaskSchedule(candidate.schedule);
  if (!id || !title || !prompt || !schedule) {
    return null;
  }

  const task: ScheduledTask = {
    id,
    title,
    prompt,
    status: normalizeTaskStatus(candidate.status),
    catchUpEnabled: candidate.catchUpEnabled !== false,
    schedule,
    createdAt: typeof candidate.createdAt === 'number' ? candidate.createdAt : Date.now(),
    updatedAt: typeof candidate.updatedAt === 'number' ? candidate.updatedAt : Date.now(),
  };

  if (typeof candidate.lastRunAt === 'number') {
    task.lastRunAt = candidate.lastRunAt;
  }
  if (typeof candidate.nextRunAt === 'number') {
    task.nextRunAt = candidate.nextRunAt;
  }
  if (candidate.lastResult === 'success' || candidate.lastResult === 'failed') {
    task.lastResult = candidate.lastResult;
  }
  if (typeof candidate.lastError === 'string') {
    task.lastError = candidate.lastError;
  }

  return task;
}

function normalizeSchedulerSettings(value: unknown): SchedulerSettings {
  if (!value || typeof value !== 'object') {
    return { tasks: [], schedulerTabId: '' };
  }

  const candidate = value as Record<string, unknown>;
  const schedulerTabId = typeof candidate.schedulerTabId === 'string'
    ? candidate.schedulerTabId
    : '';
  const tasksRaw = Array.isArray(candidate.tasks) ? candidate.tasks : [];
  const tasks = tasksRaw
    .map((item) => normalizeScheduledTask(item))
    .filter((item): item is ScheduledTask => item !== null);

  return { tasks, schedulerTabId };
}

export class FlowopsSettingsStorage {
  constructor(private adapter: VaultFileAdapter) { }

  /**
  * Load Flowops settings from .agents/flowops-settings.json.
  * Returns default settings if file doesn't exist.
  * Throws if file exists but cannot be read or parsed.
  */
  async load(): Promise<StoredFlowopsSettings> {
    if (!(await this.adapter.exists(FLOWOPS_SETTINGS_PATH))) {
      return this.getDefaults();
    }

    const content = await this.adapter.read(FLOWOPS_SETTINGS_PATH);
    const stored = JSON.parse(content) as Record<string, unknown>;
    const { activeConversationId: _activeConversationId, ...storedWithoutLegacy } = stored;

    const blockedCommands = normalizeBlockedCommands(stored.blockedCommands);
    const hostnameCliPaths = normalizeHostnameCliPaths(stored.claudeCliPathsByHost);
    const legacyCliPath = typeof stored.claudeCliPath === 'string' ? stored.claudeCliPath : '';
    const scheduler = normalizeSchedulerSettings(stored.scheduler);

    return {
      ...this.getDefaults(),
      ...storedWithoutLegacy,
      blockedCommands,
      claudeCliPath: legacyCliPath,
      claudeCliPathsByHost: hostnameCliPaths,
      scheduler,
    } as StoredFlowopsSettings;
  }

  async save(settings: StoredFlowopsSettings): Promise<void> {
    const content = JSON.stringify(settings, null, 2);
    await this.adapter.write(FLOWOPS_SETTINGS_PATH, content);
  }

  async exists(): Promise<boolean> {
    return this.adapter.exists(FLOWOPS_SETTINGS_PATH);
  }

  async update(updates: Partial<StoredFlowopsSettings>): Promise<void> {
    const current = await this.load();
    await this.save({ ...current, ...updates });
  }

  /**
   * Read legacy activeConversationId from flowops-settings.json, if present.
   * Used only for one-time migration to tabManagerState.
   */
  async getLegacyActiveConversationId(): Promise<string | null> {
    if (!(await this.adapter.exists(FLOWOPS_SETTINGS_PATH))) {
      return null;
    }

    const content = await this.adapter.read(FLOWOPS_SETTINGS_PATH);
    const stored = JSON.parse(content) as Record<string, unknown>;
    const value = stored.activeConversationId;

    if (typeof value === 'string') {
      return value;
    }

    return null;
  }

  /**
   * Remove legacy activeConversationId from flowops-settings.json.
   */
  async clearLegacyActiveConversationId(): Promise<void> {
    if (!(await this.adapter.exists(FLOWOPS_SETTINGS_PATH))) {
      return;
    }

    const content = await this.adapter.read(FLOWOPS_SETTINGS_PATH);
    const stored = JSON.parse(content) as Record<string, unknown>;

    if (!('activeConversationId' in stored)) {
      return;
    }

    delete stored.activeConversationId;
    const nextContent = JSON.stringify(stored, null, 2);
    await this.adapter.write(FLOWOPS_SETTINGS_PATH, nextContent);
  }

  async setLastModel(model: ClaudeModel, isCustom: boolean): Promise<void> {
    if (isCustom) {
      await this.update({ lastCustomModel: model });
    } else {
      await this.update({ lastClaudeModel: model });
    }
  }

  async setLastEnvHash(hash: string): Promise<void> {
    await this.update({ lastEnvHash: hash });
  }

  /**
   * Get default settings (excluding separately loaded fields).
   */
  private getDefaults(): StoredFlowopsSettings {
    const {
      slashCommands: _,
      ...defaults
    } = DEFAULT_SETTINGS;

    return defaults;
  }
}
