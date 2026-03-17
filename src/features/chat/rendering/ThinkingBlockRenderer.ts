import { collapseElement, setupCollapsible } from './collapsible';

export type RenderContentFn = (el: HTMLElement, markdown: string) => Promise<void>;

export interface ThinkingBlockState {
  wrapperEl: HTMLElement;
  contentEl: HTMLElement;
  labelEl: HTMLElement;
  content: string;
  startTime: number;
  timerInterval: ReturnType<typeof setInterval> | null;
  isExpanded: boolean;
  lastActivityLabel: string | null;
  lastActivityAt: number | null;
}

export interface ThinkingRenderOptions {
  showRawLogs?: boolean;
}

interface CommandStats {
  total: number;
  unique: number;
  read: number;
  search: number;
  edit: number;
  files: number;
}

interface ThinkingSummaryDetails {
  commands: string[];
  files: string[];
  searches: string[];
}

interface ThinkingDisplayResult {
  markdown: string;
  details: ThinkingSummaryDetails | null;
}

const THINKING_ACTIVITY_TTL_MS = 5000;

function extractCommandBlocks(content: string): string[] {
  const matches = content.matchAll(/Running command:\s*([\s\S]*?)(?=(?:Running command:\s)|$)/g);
  return Array.from(matches, (m) => (m[1] || '').trim()).filter(Boolean);
}

function stripCommandBlocks(content: string): string {
  return content.replace(/Running command:\s*([\s\S]*?)(?=(?:Running command:\s)|$)/g, '').trim();
}

function unwrapShellCommand(command: string): string {
  const normalized = command.replace(/\s+/g, ' ').trim();
  const zshLcMatch = normalized.match(/^(?:\/bin\/zsh|zsh|\/bin\/bash|bash)\s+-lc\s+['"]([\s\S]+?)['"]$/);
  return (zshLcMatch?.[1] || normalized)
    .replace(/\\"/g, '"')
    .replace(/\\'/g, '\'')
    .trim();
}

function getCommandBinary(command: string): string {
  const unwrapped = unwrapShellCommand(command);
  const first = (unwrapped.split(/\s+/)[0] || '').trim();
  return first.toLowerCase();
}

function extractPaths(command: string): string[] {
  const normalized = command.replace(/\\/g, '/');
  const pathRegex = /((?:\/|\.{1,2}\/)[^"'\s]+(?:\.[a-zA-Z0-9_-]+)?)/g;
  return Array.from(normalized.matchAll(pathRegex), (m) => m[1]).filter((p) => p.length > 2);
}

function summarizeCommands(commands: string[]): CommandStats {
  const uniqueCommands = new Set(commands.map((cmd) => unwrapShellCommand(cmd)));
  const uniqueFiles = new Set<string>();
  const uniqueSearches = new Set<string>();
  let read = 0;
  let search = 0;
  let edit = 0;

  for (const command of commands) {
    const normalized = unwrapShellCommand(command);
    const lower = normalized.toLowerCase();
    const binary = getCommandBinary(command);

    if (['sed', 'cat', 'head', 'tail', 'awk', 'nl'].includes(binary)) {
      read += 1;
    } else if (['rg', 'grep', 'find'].includes(binary)) {
      search += 1;
      uniqueSearches.add(normalized);
    } else if (
      binary === 'apply_patch' ||
      /\b(?:sed|perl)\s+-i\b/.test(lower) ||
      /\b(?:mv|cp|touch|tee)\b/.test(lower)
    ) {
      edit += 1;
    }

    for (const path of extractPaths(command)) {
      uniqueFiles.add(path);
    }
  }

  return {
    total: commands.length,
    unique: uniqueCommands.size,
    read,
    search,
    edit,
    files: uniqueFiles.size,
  };
}

function extractUniqueFiles(commands: string[]): string[] {
  const uniqueFiles = new Set<string>();

  for (const command of commands) {
    for (const path of extractPaths(unwrapShellCommand(command))) {
      uniqueFiles.add(path);
    }
  }

  return Array.from(uniqueFiles);
}

function extractUniqueSearches(commands: string[]): string[] {
  const uniqueSearches = new Set<string>();

  for (const command of commands) {
    const normalized = unwrapShellCommand(command);
    const binary = getCommandBinary(command);
    if (['rg', 'grep', 'find'].includes(binary)) {
      uniqueSearches.add(normalized);
    }
  }

  return Array.from(uniqueSearches);
}

function formatRawCommandBlocks(commands: string[]): string {
  return commands
    .map((cmd) => {
      const normalized = cmd.trim();
      if (!normalized) return '';
      return `Running command:\n\n\`\`\`bash\n${normalized}\n\`\`\``;
    })
    .filter(Boolean)
    .join('\n\n');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatCommandSummary(stats: CommandStats, uniqueCommands: string[]): string {
  const chips = [
    `<button type="button" class="flowops-thinking-chip flowops-thinking-chip--interactive" data-detail-kind="commands">已执行 ${stats.total} 条（去重 ${stats.unique} 条）</button>`,
    `<button type="button" class="flowops-thinking-chip flowops-thinking-chip--interactive" data-detail-kind="files">已浏览 ${stats.files} 个文件</button>`,
  ];
  if (stats.search > 0) {
    chips.push(`<button type="button" class="flowops-thinking-chip flowops-thinking-chip--interactive" data-detail-kind="searches">已搜索 ${stats.search} 次</button>`);
  }
  if (stats.edit > 0) chips.push(`<span class="flowops-thinking-chip">已编辑 ${stats.edit} 次</span>`);

  const chipHtml = chips.join('');

  const topCommands = uniqueCommands
    .slice(0, 3)
    .map((cmd) => `<li><code>${escapeHtml(cmd)}</code></li>`)
    .join('');

  return [
    '<div class="flowops-thinking-summary">',
    `<div class="flowops-thinking-chips">${chipHtml}</div>`,
    topCommands ? `<ul class="flowops-thinking-command-list">${topCommands}</ul>` : '',
    '</div>',
  ].join('');
}

function getFileDisplayName(path: string): string {
  const normalized = path.replace(/\/+$/, '');
  const parts = normalized.split('/');
  return parts[parts.length - 1] || normalized;
}

function updateThinkingLabel(state: ThinkingBlockState, now = Date.now()): void {
  const elapsed = Math.floor((now - state.startTime) / 1000);
  const activityIsFresh = state.lastActivityAt !== null && (now - state.lastActivityAt) <= THINKING_ACTIVITY_TTL_MS;
  const activity = activityIsFresh
    ? state.lastActivityLabel
    : state.content
      ? '持续处理中'
      : null;

  state.labelEl.setText(activity ? `Thinking ${elapsed}s... · ${activity}` : `Thinking ${elapsed}s...`);
}

function getLastCommand(commands: string[]): string | null {
  if (commands.length === 0) return null;
  return unwrapShellCommand(commands[commands.length - 1]);
}

function getPrimaryPath(command: string): string | null {
  const paths = extractPaths(command);
  if (paths.length === 0) return null;
  return paths[paths.length - 1];
}

function deriveActivityFromCommand(command: string): string {
  const normalized = unwrapShellCommand(command);
  const binary = getCommandBinary(command);
  const path = getPrimaryPath(normalized);
  const fileName = path ? getFileDisplayName(path) : null;

  if (['rg', 'grep', 'find'].includes(binary)) {
    return '正在搜索文件';
  }

  if (['sed', 'cat', 'head', 'tail', 'awk', 'nl'].includes(binary)) {
    return fileName ? `正在读取 ${fileName}` : '正在读取内容';
  }

  if (
    binary === 'apply_patch' ||
    /\b(?:sed|perl)\s+-i\b/.test(normalized.toLowerCase()) ||
    /\b(?:mv|cp|touch|tee)\b/.test(normalized.toLowerCase())
  ) {
    return fileName ? `正在修改 ${fileName}` : '正在修改文件';
  }

  return '正在执行命令';
}

function deriveActivityLabel(chunk: string): string | null {
  const commands = extractCommandBlocks(chunk);
  const lastCommand = getLastCommand(commands);
  if (lastCommand) {
    return deriveActivityFromCommand(lastCommand);
  }

  const normalized = chunk.trim().toLowerCase();
  if (!normalized) return null;

  if (
    normalized.includes('final response') ||
    normalized.includes('draft') ||
    normalized.includes('answer') ||
    normalized.includes('summary')
  ) {
    return '正在整理回答';
  }

  return '正在分析问题';
}

let activeThinkingDetailPopup: HTMLElement | null = null;
let activeThinkingDetailPopupCleanup: (() => void) | null = null;

function closeActiveThinkingDetailPopup(): void {
  activeThinkingDetailPopupCleanup?.();
  activeThinkingDetailPopupCleanup = null;
  activeThinkingDetailPopup = null;
}

function positionThinkingDetailPopup(popup: HTMLElement, anchorEl: HTMLElement): void {
  const rect = anchorEl.getBoundingClientRect();
  const popupWidth = 280;
  const gap = 8;
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 0;
  const scrollX = typeof window !== 'undefined' ? window.scrollX : 0;
  const scrollY = typeof window !== 'undefined' ? window.scrollY : 0;

  let left = rect.left + scrollX;
  if (viewportWidth > 0) {
    left = Math.max(12 + scrollX, Math.min(left, scrollX + viewportWidth - popupWidth - 12));
  }

  popup.style.left = `${left}px`;
  popup.style.top = `${rect.bottom + scrollY + gap}px`;
}

function showThinkingDetailPopup(
  anchorEl: HTMLElement,
  title: string,
  items: string[],
  formatItem?: (item: string) => string
): void {
  if (typeof document === 'undefined' || !document.body?.createDiv) return;
  closeActiveThinkingDetailPopup();

  const popup = document.body.createDiv({ cls: 'flowops-thinking-detail-popup' });
  popup.createEl('h3', { text: title });

  const listEl = popup.createEl('ol', { cls: 'flowops-thinking-detail-list' });
  for (const item of items) {
    listEl.createEl('li', { text: formatItem ? formatItem(item) : item });
  }

  positionThinkingDetailPopup(popup, anchorEl);
  const handleEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      close();
    }
  };

  const handleDocumentClick = (e: MouseEvent) => {
    const target = e.target as Node | null;
    if (target && (popup.contains(target) || anchorEl.contains(target))) return;
    close();
  };

  const close = () => {
    document.removeEventListener('keydown', handleEsc);
    document.removeEventListener('click', handleDocumentClick);
    popup.remove();
    if (activeThinkingDetailPopup === popup) {
      activeThinkingDetailPopup = null;
      activeThinkingDetailPopupCleanup = null;
    }
  };

  document.addEventListener('keydown', handleEsc);
  document.addEventListener('click', handleDocumentClick);
  activeThinkingDetailPopup = popup;
  activeThinkingDetailPopupCleanup = close;
}

function bindThinkingSummaryInteractions(contentEl: HTMLElement, details: ThinkingSummaryDetails | null): void {
  if (!details) return;

  const chips = Array.from(contentEl.querySelectorAll('.flowops-thinking-chip--interactive'));
  for (const chip of chips) {
    const kind = chip.getAttribute('data-detail-kind');
    if (kind === 'commands') {
      chip.addEventListener('click', (event) => {
        event.stopPropagation();
        showThinkingDetailPopup(chip as HTMLElement, '执行过的命令', details.commands);
      });
    } else if (kind === 'files') {
      chip.addEventListener('click', (event) => {
        event.stopPropagation();
        showThinkingDetailPopup(chip as HTMLElement, '浏览过的文件', details.files, getFileDisplayName);
      });
    } else if (kind === 'searches') {
      chip.addEventListener('click', (event) => {
        event.stopPropagation();
        showThinkingDetailPopup(chip as HTMLElement, '搜索过的内容', details.searches);
      });
    }
  }
}

function buildThinkingDisplay(content: string, options: ThinkingRenderOptions = {}): ThinkingDisplayResult {
  if (!content.includes('Running command:')) {
    return { markdown: content, details: null };
  }

  const commands = extractCommandBlocks(content);
  const textOnly = stripCommandBlocks(content);
  if (commands.length === 0) {
    return { markdown: content, details: null };
  }

  const stats = summarizeCommands(commands);
  const uniqueCommands = Array.from(new Set(commands.map((cmd) => unwrapShellCommand(cmd))));
  const uniqueFiles = extractUniqueFiles(commands);
  const uniqueSearches = extractUniqueSearches(commands);
  const summaryMd = formatCommandSummary(stats, uniqueCommands);
  const rawMd = formatRawCommandBlocks(commands);

  const sections: string[] = [];
  if (textOnly) sections.push(textOnly);
  sections.push(summaryMd);

  if (options.showRawLogs) {
    sections.push('<details>\n<summary>原始命令日志</summary>\n\n' + rawMd + '\n</details>');
  }

  return {
    markdown: sections.join('\n\n'),
    details: {
      commands: uniqueCommands,
      files: uniqueFiles,
      searches: uniqueSearches,
    },
  };
}

export function createThinkingBlock(
  parentEl: HTMLElement,
  renderContent: RenderContentFn
): ThinkingBlockState {
  const wrapperEl = parentEl.createDiv({ cls: 'flowops-thinking-block' });

  // Header (clickable to expand/collapse)
  const header = wrapperEl.createDiv({ cls: 'flowops-thinking-header' });
  header.setAttribute('tabindex', '0');
  header.setAttribute('role', 'button');
  header.setAttribute('aria-expanded', 'false');
  header.setAttribute('aria-label', 'Extended thinking - click to expand');

  // Label with timer
  const labelEl = header.createSpan({ cls: 'flowops-thinking-label' });
  const startTime = Date.now();
  labelEl.setText('Thinking 0s...');

  // Start timer interval to update label every second
  const timerInterval = setInterval(() => {
    updateThinkingLabel(state);
  }, 1000);

  // Collapsible content (collapsed by default)
  const contentEl = wrapperEl.createDiv({ cls: 'flowops-thinking-content' });

  // Create state object first so toggle can reference it
  const state: ThinkingBlockState = {
    wrapperEl,
    contentEl,
    labelEl,
    content: '',
    startTime,
    timerInterval,
    isExpanded: false,
    lastActivityLabel: null,
    lastActivityAt: null,
  };

  updateThinkingLabel(state, startTime);

  // Setup collapsible behavior (handles click, keyboard, ARIA, CSS)
  setupCollapsible(wrapperEl, header, contentEl, state);

  return state;
}

export async function appendThinkingContent(
  state: ThinkingBlockState,
  content: string,
  renderContent: RenderContentFn,
  options: ThinkingRenderOptions = {}
) {
  state.content += content;
  const activityLabel = deriveActivityLabel(content);
  if (activityLabel) {
    state.lastActivityLabel = activityLabel;
    state.lastActivityAt = Date.now();
  }
  updateThinkingLabel(state);
  const display = buildThinkingDisplay(state.content, options);
  await renderContent(state.contentEl, display.markdown);
  bindThinkingSummaryInteractions(state.contentEl, display.details);
}

export function finalizeThinkingBlock(state: ThinkingBlockState): number {
  // Stop the timer
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
  }

  // Calculate final duration
  const durationSeconds = Math.floor((Date.now() - state.startTime) / 1000);

  // Update label to show final duration (without "...")
  state.labelEl.setText(`Thought for ${durationSeconds}s`);

  // Collapse when done and sync state
  const header = state.wrapperEl.querySelector('.flowops-thinking-header');
  if (header) {
    collapseElement(state.wrapperEl, header as HTMLElement, state.contentEl, state);
  }

  return durationSeconds;
}

export function cleanupThinkingBlock(state: ThinkingBlockState | null) {
  if (state?.timerInterval) {
    clearInterval(state.timerInterval);
  }
}

export function renderStoredThinkingBlock(
  parentEl: HTMLElement,
  content: string,
  durationSeconds: number | undefined,
  renderContent: RenderContentFn,
  options: ThinkingRenderOptions = {}
): HTMLElement {
  const wrapperEl = parentEl.createDiv({ cls: 'flowops-thinking-block' });

  // Header (clickable to expand/collapse)
  const header = wrapperEl.createDiv({ cls: 'flowops-thinking-header' });
  header.setAttribute('tabindex', '0');
  header.setAttribute('role', 'button');
  header.setAttribute('aria-label', 'Extended thinking - click to expand');

  // Label with duration
  const labelEl = header.createSpan({ cls: 'flowops-thinking-label' });
  const labelText = durationSeconds !== undefined ? `Thought for ${durationSeconds}s` : 'Thought';
  labelEl.setText(labelText);

  // Collapsible content
  const contentEl = wrapperEl.createDiv({ cls: 'flowops-thinking-content' });
  const display = buildThinkingDisplay(content, options);
  void renderContent(contentEl, display.markdown).then(() => {
    bindThinkingSummaryInteractions(contentEl, display.details);
  });

  // Setup collapsible behavior (handles click, keyboard, ARIA, CSS)
  const state = { isExpanded: false };
  setupCollapsible(wrapperEl, header, contentEl, state);

  return wrapperEl;
}
