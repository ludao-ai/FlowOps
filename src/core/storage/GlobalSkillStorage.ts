import * as fsp from 'fs/promises';
import * as os from 'os';
import * as path from 'path';

import { parsedToSlashCommand, parseSlashCommandContent } from '../../utils/slashCommand';
import type { SlashCommand } from '../types';

const GLOBAL_SKILLS_PATH = ['.codex', 'skills'];

export class GlobalSkillStorage {
  private readonly rootPath: string;

  constructor(rootPath = path.join(os.homedir(), ...GLOBAL_SKILLS_PATH)) {
    this.rootPath = rootPath;
  }

  async loadAll(): Promise<SlashCommand[]> {
    try {
      const entries = await fsp.readdir(this.rootPath, { withFileTypes: true });
      const skills: SlashCommand[] = [];

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;

        const skillPath = path.join(this.rootPath, entry.name, 'SKILL.md');

        try {
          await fsp.access(skillPath);
          const content = await fsp.readFile(skillPath, 'utf8');
          const parsed = parseSlashCommandContent(content);
          skills.push(parsedToSlashCommand(parsed, {
            id: `skill-global-${entry.name}`,
            name: entry.name,
            source: 'global',
          }));
        } catch {
          // Skip missing or malformed global skills.
        }
      }

      return skills;
    } catch {
      return [];
    }
  }
}
