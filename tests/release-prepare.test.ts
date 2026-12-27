import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pkg from '../package.json';
import {
  findPendingChangesets,
  runReleasePrepare,
  type ReleasePrepareDeps,
} from '../scripts/release-prepare';
import type { ExecOptions, ExecResult } from '../scripts/release-utils';

interface RecordedCall {
  command: string[];
  options: ExecOptions | undefined;
}

describe('release-prepare', () => {
  const tempDirs: string[] = [];

  function makeTempRepo(options?: {
    version?: string;
    changesets?: Record<string, string>;
  }): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbs-release-prepare-'));

    tempDirs.push(dir);

    const version = options?.version ?? '0.1.0';

    fs.writeFileSync(
      path.join(dir, 'package.json'),
      `${JSON.stringify({ name: '@jrobinsonc/db-snapshots', version }, null, 2)}\n`,
    );
    fs.mkdirSync(path.join(dir, '.changeset'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, '.changeset', 'README.md'),
      '# Changesets\n',
    );
    fs.writeFileSync(
      path.join(dir, '.changeset', 'config.json'),
      '{"baseBranch": "main"}\n',
    );

    const changesets = options?.changesets ?? {
      'cool-feature.md':
        "---\n'@jrobinsonc/db-snapshots': minor\n---\n\nAdd feature.\n",
    };

    for (const [name, content] of Object.entries(changesets)) {
      fs.writeFileSync(path.join(dir, '.changeset', name), content);
    }

    return dir;
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('package.json defines the release:prepare script', () => {
    expect((pkg.scripts as Record<string, string>)['release:prepare']).toBe(
      'bun scripts/release-prepare.ts',
    );
  });

  test('findPendingChangesets returns .changeset/*.md excluding README.md', () => {
    const dir = makeTempRepo({
      changesets: {
        'b-fix.md': 'fix',
        'a-feat.md': 'feat',
      },
    });

    expect(findPendingChangesets(dir)).toEqual(['a-feat.md', 'b-fix.md']);
  });

  test('fails when not on the main branch', async () => {
    const dir = makeTempRepo();
    const deps: ReleasePrepareDeps = {
      rootDir: dir,
      env: {},
      writeStdout: () => {},
      exec: (command) => {
        if (command.join(' ') === 'git symbolic-ref --quiet --short HEAD') {
          return { exitCode: 0, stdout: 'feature-branch\n', stderr: '' };
        }

        return { exitCode: 0, stdout: '', stderr: '' };
      },
    };

    await expect(runReleasePrepare(deps)).rejects.toThrow(/main/);
  });

  test('fails when working tree is dirty', async () => {
    const dir = makeTempRepo();
    const deps: ReleasePrepareDeps = {
      rootDir: dir,
      env: {},
      writeStdout: () => {},
      exec: (command) => {
        const cmd = command.join(' ');

        if (cmd === 'git symbolic-ref --quiet --short HEAD') {
          return { exitCode: 0, stdout: 'main\n', stderr: '' };
        }
        if (cmd === 'git status --porcelain') {
          return { exitCode: 0, stdout: ' M README.md\n', stderr: '' };
        }

        return { exitCode: 0, stdout: '', stderr: '' };
      },
    };

    await expect(runReleasePrepare(deps)).rejects.toThrow(/clean/i);
  });

  test('fails when local main is out of sync with origin/main', async () => {
    const dir = makeTempRepo();
    const deps: ReleasePrepareDeps = {
      rootDir: dir,
      env: {},
      writeStdout: () => {},
      exec: (command) => {
        const cmd = command.join(' ');

        if (cmd === 'git symbolic-ref --quiet --short HEAD') {
          return { exitCode: 0, stdout: 'main\n', stderr: '' };
        }
        if (cmd === 'git status --porcelain') {
          return { exitCode: 0, stdout: '', stderr: '' };
        }
        if (cmd === 'git rev-parse HEAD') {
          return { exitCode: 0, stdout: 'aaa111\n', stderr: '' };
        }
        if (cmd === 'git rev-parse origin/main') {
          return { exitCode: 0, stdout: 'bbb222\n', stderr: '' };
        }

        return { exitCode: 0, stdout: '', stderr: '' };
      },
    };

    await expect(runReleasePrepare(deps)).rejects.toThrow(/origin\/main/);
  });

  test('fails when no pending .changeset/*.md files exist', async () => {
    const dir = makeTempRepo({ changesets: {} });
    const deps: ReleasePrepareDeps = {
      rootDir: dir,
      env: {},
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
          return { exitCode: 0, stdout: 'abc123\n', stderr: '' };
        }

        return { exitCode: 0, stdout: '', stderr: '' };
      },
    };

    await expect(runReleasePrepare(deps)).rejects.toThrow(/changeset/i);
  });

  test('fails clearly when GITHUB_TOKEN is unset and gh auth token fails', async () => {
    const dir = makeTempRepo();
    const deps: ReleasePrepareDeps = {
      rootDir: dir,
      env: {},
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
          return { exitCode: 0, stdout: 'abc123\n', stderr: '' };
        }
        if (cmd === 'gh auth token') {
          return { exitCode: 1, stdout: '', stderr: 'not logged in' };
        }

        return { exitCode: 0, stdout: '', stderr: '' };
      },
    };

    await expect(runReleasePrepare(deps)).rejects.toThrow(/gh auth/i);
  });

  test('populates GITHUB_TOKEN from gh auth token, runs version/sync/fmt/checks/lint/tests, opens Release PR, and prints Phase 2 instruction', async () => {
    const dir = makeTempRepo({ version: '0.1.0' });
    const calls: RecordedCall[] = [];
    const outputChunks: string[] = [];
    const deps: ReleasePrepareDeps = {
      rootDir: dir,
      env: {},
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
          return { exitCode: 0, stdout: 'abc123\n', stderr: '' };
        }
        if (cmd === 'gh auth token') {
          return { exitCode: 0, stdout: 'gho_secret_token\n', stderr: '' };
        }
        if (cmd === 'bun x changeset version') {
          fs.writeFileSync(
            path.join(dir, 'package.json'),
            `${JSON.stringify({ name: '@jrobinsonc/db-snapshots', version: '0.2.0' }, null, 2)}\n`,
          );
          fs.writeFileSync(
            path.join(dir, 'CHANGELOG.md'),
            '# @jrobinsonc/db-snapshots\n\n## 0.2.0\n\n### Minor Changes\n\n- Add feature.\n',
          );
          fs.rmSync(path.join(dir, '.changeset', 'cool-feature.md'));
          return { exitCode: 0, stdout: '', stderr: '' };
        }
        if (
          command[0] === 'gh' &&
          command[1] === 'pr' &&
          command[2] === 'create'
        ) {
          return {
            exitCode: 0,
            stdout: 'https://github.com/jrobinsonc/db-snapshots/pull/180\n',
            stderr: '',
          };
        }

        return { exitCode: 0, stdout: '', stderr: '' };
      },
    };

    await runReleasePrepare(deps);

    const commandStrings = calls.map((c) => c.command.join(' '));

    expect(commandStrings).toContain('git fetch origin main');
    expect(commandStrings).toContain('gh auth token');

    const versionIdx = commandStrings.indexOf('bun x changeset version');
    const syncIdx = commandStrings.indexOf('bun scripts/sync-version.ts');
    const fmtIdx = commandStrings.indexOf('bun fmt');
    const checkIdx = commandStrings.indexOf('bun check');
    const fmtCheckIdx = commandStrings.indexOf('bun fmt --check');
    const lintIdx = commandStrings.indexOf('bun lint');
    const testIdx = commandStrings.indexOf('bun test');
    const branchIdx = commandStrings.indexOf('git checkout -b release/v0.2.0');
    const addIdx = commandStrings.indexOf('git add -A');
    const commitIdx = commandStrings.indexOf(
      'git commit -m chore(release): v0.2.0',
    );
    const pushIdx = commandStrings.indexOf('git push -u origin release/v0.2.0');
    const prCall = calls.find(
      (c) =>
        c.command[0] === 'gh' &&
        c.command[1] === 'pr' &&
        c.command[2] === 'create',
    );

    expect(versionIdx).toBeGreaterThan(-1);
    expect(syncIdx).toBeGreaterThan(versionIdx);
    expect(fmtIdx).toBeGreaterThan(syncIdx);
    expect(checkIdx).toBeGreaterThan(fmtIdx);
    expect(fmtCheckIdx).toBeGreaterThan(checkIdx);
    expect(lintIdx).toBeGreaterThan(fmtCheckIdx);
    expect(testIdx).toBeGreaterThan(lintIdx);
    expect(branchIdx).toBeGreaterThan(testIdx);
    expect(addIdx).toBeGreaterThan(branchIdx);
    expect(commitIdx).toBeGreaterThan(addIdx);
    expect(pushIdx).toBeGreaterThan(commitIdx);

    expect(calls[versionIdx]?.options?.env?.['GITHUB_TOKEN']).toBe(
      'gho_secret_token',
    );
    expect(prCall).toBeDefined();
    expect(prCall?.options?.env?.['GITHUB_TOKEN']).toBe('gho_secret_token');
    expect(prCall?.command).toContain('--base');
    expect(prCall?.command).toContain('main');
    expect(prCall?.command).toContain('--head');
    expect(prCall?.command).toContain('release/v0.2.0');

    const printed = outputChunks.join('');

    expect(printed).toContain(
      'https://github.com/jrobinsonc/db-snapshots/pull/180',
    );
    expect(printed).toMatch(/merge/i);
    expect(printed).toContain('bun run release:tag');
  });

  test('uses pre-existing GITHUB_TOKEN without calling gh auth token and aborts before branching if tests fail', async () => {
    const dir = makeTempRepo({ version: '0.1.0' });
    const calls: RecordedCall[] = [];
    const deps: ReleasePrepareDeps = {
      rootDir: dir,
      env: { GITHUB_TOKEN: 'existing_token' },
      writeStdout: () => {},
      exec: (command, options) => {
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
          return { exitCode: 0, stdout: 'abc123\n', stderr: '' };
        }
        if (cmd === 'bun x changeset version') {
          fs.writeFileSync(
            path.join(dir, 'package.json'),
            `${JSON.stringify({ name: '@jrobinsonc/db-snapshots', version: '0.2.0' }, null, 2)}\n`,
          );
          return { exitCode: 0, stdout: '', stderr: '' };
        }
        if (cmd === 'bun test') {
          return { exitCode: 1, stdout: '', stderr: 'test failure' };
        }

        return { exitCode: 0, stdout: '', stderr: '' };
      },
    };

    await expect(runReleasePrepare(deps)).rejects.toThrow(/bun test/);

    const commandStrings = calls.map((c) => c.command.join(' '));

    expect(commandStrings).not.toContain('gh auth token');
    expect(commandStrings).not.toContain('git checkout -b release/v0.2.0');
  });
});
