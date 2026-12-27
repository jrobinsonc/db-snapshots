import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pkg from '../package.json';
import {
  isConfirmedAnswer,
  runReleaseTag,
  type ReleaseTagDeps,
} from '../scripts/release-tag';
import type { ExecOptions, ExecResult } from '../scripts/release-utils';

interface RecordedCall {
  command: string[];
  options: ExecOptions | undefined;
}

describe('release-tag', () => {
  const tempDirs: string[] = [];

  function makeTempRepo(version: string = '0.2.0'): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbs-release-tag-'));

    tempDirs.push(dir);

    fs.writeFileSync(
      path.join(dir, 'package.json'),
      `${JSON.stringify({ name: '@jrobinsonc/db-snapshots', version }, null, 2)}\n`,
    );

    return dir;
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('package.json defines the release:tag script', () => {
    expect((pkg.scripts as Record<string, string>)['release:tag']).toBe(
      'bun scripts/release-tag.ts',
    );
  });

  test('isConfirmedAnswer requires explicit y or yes and defaults to No', () => {
    expect(isConfirmedAnswer('y')).toBe(true);
    expect(isConfirmedAnswer('Y')).toBe(true);
    expect(isConfirmedAnswer(' yes ')).toBe(true);
    expect(isConfirmedAnswer('')).toBe(false);
    expect(isConfirmedAnswer('n')).toBe(false);
    expect(isConfirmedAnswer('N')).toBe(false);
    expect(isConfirmedAnswer('nope')).toBe(false);
  });

  test('fails when not on an up-to-date clean main branch', async () => {
    const dir = makeTempRepo('0.2.0');
    const deps: ReleaseTagDeps = {
      rootDir: dir,
      confirm: async () => true,
      writeStdout: () => {},
      exec: (command) => {
        if (command.join(' ') === 'git symbolic-ref --quiet --short HEAD') {
          return { exitCode: 0, stdout: 'release/v0.2.0\n', stderr: '' };
        }

        return { exitCode: 0, stdout: '', stderr: '' };
      },
    };

    await expect(runReleaseTag(deps)).rejects.toThrow(/main/);
  });

  test('fails when tag v<version> already exists locally', async () => {
    const dir = makeTempRepo('0.2.0');
    const deps: ReleaseTagDeps = {
      rootDir: dir,
      confirm: async () => true,
      writeStdout: () => {},
      exec: (command) => {
        const cmd = command.join(' ');

        if (cmd === 'git symbolic-ref --quiet --short HEAD') {
          return { exitCode: 0, stdout: 'main\n', stderr: '' };
        }
        if (cmd === 'git status --porcelain') {
          return { exitCode: 0, stdout: '', stderr: '' };
        }
        if (
          cmd === 'git rev-parse HEAD' ||
          cmd === 'git rev-parse origin/main'
        ) {
          return { exitCode: 0, stdout: 'abc1234\n', stderr: '' };
        }
        if (cmd === 'git rev-parse -q --verify refs/tags/v0.2.0') {
          return { exitCode: 0, stdout: 'abc1234\n', stderr: '' };
        }

        return { exitCode: 0, stdout: '', stderr: '' };
      },
    };

    await expect(runReleaseTag(deps)).rejects.toThrow(
      /v0\.2\.0.*already exists locally/i,
    );
  });

  test('fails when tag v<version> already exists on origin', async () => {
    const dir = makeTempRepo('0.2.0');
    const deps: ReleaseTagDeps = {
      rootDir: dir,
      confirm: async () => true,
      writeStdout: () => {},
      exec: (command) => {
        const cmd = command.join(' ');

        if (cmd === 'git symbolic-ref --quiet --short HEAD') {
          return { exitCode: 0, stdout: 'main\n', stderr: '' };
        }
        if (cmd === 'git status --porcelain') {
          return { exitCode: 0, stdout: '', stderr: '' };
        }
        if (
          cmd === 'git rev-parse HEAD' ||
          cmd === 'git rev-parse origin/main'
        ) {
          return { exitCode: 0, stdout: 'abc1234\n', stderr: '' };
        }
        if (cmd === 'git rev-parse -q --verify refs/tags/v0.2.0') {
          return { exitCode: 1, stdout: '', stderr: '' };
        }
        if (cmd === 'git ls-remote --tags origin refs/tags/v0.2.0') {
          return {
            exitCode: 0,
            stdout: 'abc1234\trefs/tags/v0.2.0\n',
            stderr: '',
          };
        }

        return { exitCode: 0, stdout: '', stderr: '' };
      },
    };

    await expect(runReleaseTag(deps)).rejects.toThrow(
      /v0\.2\.0.*already exists on origin/i,
    );
  });

  test('aborts without creating or pushing the tag when user declines confirmation', async () => {
    const dir = makeTempRepo('0.2.0');
    const calls: RecordedCall[] = [];
    const outputChunks: string[] = [];
    const deps: ReleaseTagDeps = {
      rootDir: dir,
      confirm: async (promptText) => {
        expect(promptText).toContain('v0.2.0');
        expect(promptText).toContain('y/N');
        return false;
      },
      writeStdout: (text) => {
        outputChunks.push(text);
      },
      exec: (command, options): ExecResult => {
        calls.push({ command, options });

        const cmd = command.join(' ');

        if (cmd === 'git symbolic-ref --quiet --short HEAD') {
          return { exitCode: 0, stdout: 'main\n', stderr: '' };
        }
        if (cmd === 'git status --porcelain') {
          return { exitCode: 0, stdout: '', stderr: '' };
        }
        if (
          cmd === 'git rev-parse HEAD' ||
          cmd === 'git rev-parse origin/main'
        ) {
          return { exitCode: 0, stdout: 'abc1234\n', stderr: '' };
        }
        if (cmd === 'git rev-parse -q --verify refs/tags/v0.2.0') {
          return { exitCode: 1, stdout: '', stderr: '' };
        }
        if (cmd === 'git ls-remote --tags origin refs/tags/v0.2.0') {
          return { exitCode: 0, stdout: '', stderr: '' };
        }

        return { exitCode: 0, stdout: '', stderr: '' };
      },
    };

    await runReleaseTag(deps);

    const commandStrings = calls.map((c) => c.command.join(' '));

    expect(commandStrings).not.toContain('git tag -s v0.2.0 -m v0.2.0');
    expect(commandStrings).not.toContain('git push origin v0.2.0');
    expect(outputChunks.join('')).toMatch(/abort|cancel/i);
  });

  test('creates and pushes signed tag v<version> when user confirms', async () => {
    const dir = makeTempRepo('0.2.0');
    const calls: RecordedCall[] = [];
    const outputChunks: string[] = [];
    const deps: ReleaseTagDeps = {
      rootDir: dir,
      confirm: async () => true,
      writeStdout: (text) => {
        outputChunks.push(text);
      },
      exec: (command, options): ExecResult => {
        calls.push({ command, options });

        const cmd = command.join(' ');

        if (cmd === 'git symbolic-ref --quiet --short HEAD') {
          return { exitCode: 0, stdout: 'main\n', stderr: '' };
        }
        if (cmd === 'git status --porcelain') {
          return { exitCode: 0, stdout: '', stderr: '' };
        }
        if (
          cmd === 'git rev-parse HEAD' ||
          cmd === 'git rev-parse origin/main'
        ) {
          return { exitCode: 0, stdout: 'abc1234567890\n', stderr: '' };
        }
        if (cmd === 'git rev-parse -q --verify refs/tags/v0.2.0') {
          return { exitCode: 1, stdout: '', stderr: '' };
        }
        if (cmd === 'git ls-remote --tags origin refs/tags/v0.2.0') {
          return { exitCode: 0, stdout: '', stderr: '' };
        }

        return { exitCode: 0, stdout: '', stderr: '' };
      },
    };

    await runReleaseTag(deps);

    const commandStrings = calls.map((c) => c.command.join(' '));
    const tagIdx = commandStrings.indexOf('git tag -s v0.2.0 -m v0.2.0');
    const pushIdx = commandStrings.indexOf('git push origin v0.2.0');

    expect(tagIdx).toBeGreaterThan(-1);
    expect(pushIdx).toBeGreaterThan(tagIdx);
    expect(outputChunks.join('')).toContain('v0.2.0');
  });
});
