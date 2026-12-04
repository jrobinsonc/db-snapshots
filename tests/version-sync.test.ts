import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pkg from '../package.json';
import { extractReadmeSchemaUrls, syncVersion } from '../scripts/sync-version';

const ROOT_DIR = path.join(import.meta.dir, '..');
const SCRIPT_PATH = path.join(ROOT_DIR, 'scripts', 'sync-version.ts');

describe('version sync and README $schema parity', () => {
  const tempDirs: string[] = [];

  function makeTempRepo(version: string, readmeContent: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbs-version-sync-'));
    tempDirs.push(dir);

    fs.writeFileSync(
      path.join(dir, 'package.json'),
      `${JSON.stringify({ name: '@jrobinsonc/db-snapshots', version }, null, 2)}\n`,
    );
    fs.writeFileSync(path.join(dir, 'README.md'), readmeContent);

    return dir;
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('README.md $schema URL matches package.json version', () => {
    const readme = fs.readFileSync(path.join(ROOT_DIR, 'README.md'), 'utf8');
    const urls = extractReadmeSchemaUrls(readme);

    expect(urls).toEqual([
      `https://raw.githubusercontent.com/jrobinsonc/db-snapshots/v${pkg.version}/db-snapshots.schema.json`,
    ]);
  });

  test('syncVersion updates pinned $schema URL in README.md to match package.json version', () => {
    const dir = makeTempRepo(
      '0.4.2',
      [
        '# Database Snapshots',
        '',
        '```json',
        '{',
        '  "$schema": "https://raw.githubusercontent.com/jrobinsonc/db-snapshots/v0.1.0/db-snapshots.schema.json",',
        '  "default_connection": "local"',
        '}',
        '```',
        '',
      ].join('\n'),
    );

    syncVersion(dir);

    const updated = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
    expect(updated).toContain(
      '"$schema": "https://raw.githubusercontent.com/jrobinsonc/db-snapshots/v0.4.2/db-snapshots.schema.json",',
    );
    expect(updated).toContain('"default_connection": "local"');
  });

  test('extractReadmeSchemaUrls detects version drift when README.md is out of sync', () => {
    const driftedReadme =
      '{"$schema": "https://raw.githubusercontent.com/jrobinsonc/db-snapshots/v0.0.9/db-snapshots.schema.json"}';

    expect(extractReadmeSchemaUrls(driftedReadme)).toEqual([
      'https://raw.githubusercontent.com/jrobinsonc/db-snapshots/v0.0.9/db-snapshots.schema.json',
    ]);
  });

  test('syncVersion throws when README.md lacks the expected $schema URL pattern', () => {
    const dir = makeTempRepo('0.2.0', '# README without schema URL\n');

    expect(() => syncVersion(dir)).toThrow(/\$schema/);
  });

  test('syncVersion throws when package.json lacks a valid version', () => {
    const dir = makeTempRepo(
      '',
      '{"$schema": "https://raw.githubusercontent.com/jrobinsonc/db-snapshots/v0.1.0/db-snapshots.schema.json"}\n',
    );

    expect(() => syncVersion(dir)).toThrow(/version/);
  });

  test('CLI script exits non-zero when $schema URL pattern is missing and 0 when valid', () => {
    const missingDir = makeTempRepo('0.2.0', '# Missing schema\n');
    const missingRun = Bun.spawnSync(
      [process.execPath, SCRIPT_PATH, missingDir],
      { stdin: 'ignore' },
    );

    expect(missingRun.exitCode).not.toBe(0);
    expect(missingRun.stderr.toString()).toContain('$schema');

    const validDir = makeTempRepo(
      '1.2.3',
      '{"$schema": "https://raw.githubusercontent.com/jrobinsonc/db-snapshots/v0.1.0/db-snapshots.schema.json"}\n',
    );
    const validRun = Bun.spawnSync([process.execPath, SCRIPT_PATH, validDir], {
      stdin: 'ignore',
    });

    expect(validRun.exitCode).toBe(0);
    expect(fs.readFileSync(path.join(validDir, 'README.md'), 'utf8')).toContain(
      'https://raw.githubusercontent.com/jrobinsonc/db-snapshots/v1.2.3/db-snapshots.schema.json',
    );
  });
});
