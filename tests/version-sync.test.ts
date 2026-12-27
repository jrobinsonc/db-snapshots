import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pkg from '../package.json';
import {
  extractReadmeLatestReleaseLinks,
  extractReadmeSchemaUrls,
  syncVersion,
} from '../scripts/sync-version';

const ROOT_DIR = path.join(import.meta.dir, '..');
const SCRIPT_PATH = path.join(ROOT_DIR, 'scripts', 'sync-version.ts');

describe('version sync and README version parity', () => {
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

  test('README.md latest-release link matches package.json version', () => {
    const readme = fs.readFileSync(path.join(ROOT_DIR, 'README.md'), 'utf8');
    const links = extractReadmeLatestReleaseLinks(readme);

    expect(links).toEqual([
      `[v${pkg.version} README](https://github.com/jrobinsonc/db-snapshots/blob/v${pkg.version}/README.md)`,
    ]);
  });

  test('syncVersion updates pinned $schema URL and latest-release README link to match package.json version', () => {
    const dir = makeTempRepo(
      '0.4.2',
      [
        '# Database Snapshots',
        '',
        '_Viewing the `main` branch? Docs here may include unreleased changes — see the [v0.1.0 README](https://github.com/jrobinsonc/db-snapshots/blob/v0.1.0/README.md) for the latest release._',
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
      '[v0.4.2 README](https://github.com/jrobinsonc/db-snapshots/blob/v0.4.2/README.md)',
    );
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
    const dir = makeTempRepo(
      '0.2.0',
      '_See the [v0.1.0 README](https://github.com/jrobinsonc/db-snapshots/blob/v0.1.0/README.md) for the latest release._\n',
    );

    expect(() => syncVersion(dir)).toThrow(/\$schema/);
  });

  test('syncVersion throws when README.md lacks the expected latest-release README link pattern', () => {
    const dir = makeTempRepo(
      '0.2.0',
      '{"$schema": "https://raw.githubusercontent.com/jrobinsonc/db-snapshots/v0.1.0/db-snapshots.schema.json"}\n',
    );

    expect(() => syncVersion(dir)).toThrow(/latest-release README link/i);
  });

  test('syncVersion throws when package.json lacks a valid version', () => {
    const dir = makeTempRepo(
      '',
      '{"$schema": "https://raw.githubusercontent.com/jrobinsonc/db-snapshots/v0.1.0/db-snapshots.schema.json"}\n',
    );

    expect(() => syncVersion(dir)).toThrow(/version/);
  });

  test('CLI script exits non-zero when a required README pattern is missing and 0 when valid', () => {
    const missingSchemaDir = makeTempRepo(
      '0.2.0',
      '_See the [v0.1.0 README](https://github.com/jrobinsonc/db-snapshots/blob/v0.1.0/README.md) for the latest release._\n',
    );
    const missingSchemaRun = Bun.spawnSync(
      [process.execPath, SCRIPT_PATH, missingSchemaDir],
      { stdin: 'ignore' },
    );

    expect(missingSchemaRun.exitCode).not.toBe(0);
    expect(missingSchemaRun.stderr.toString()).toContain('$schema');

    const missingReleaseLinkDir = makeTempRepo(
      '0.2.0',
      '{"$schema": "https://raw.githubusercontent.com/jrobinsonc/db-snapshots/v0.1.0/db-snapshots.schema.json"}\n',
    );
    const missingReleaseLinkRun = Bun.spawnSync(
      [process.execPath, SCRIPT_PATH, missingReleaseLinkDir],
      { stdin: 'ignore' },
    );

    expect(missingReleaseLinkRun.exitCode).not.toBe(0);
    expect(missingReleaseLinkRun.stderr.toString()).toContain(
      'latest-release README link',
    );

    const validDir = makeTempRepo(
      '1.2.3',
      [
        '_See the [v0.1.0 README](https://github.com/jrobinsonc/db-snapshots/blob/v0.1.0/README.md) for the latest release._',
        '{"$schema": "https://raw.githubusercontent.com/jrobinsonc/db-snapshots/v0.1.0/db-snapshots.schema.json"}',
        '',
      ].join('\n'),
    );
    const validRun = Bun.spawnSync([process.execPath, SCRIPT_PATH, validDir], {
      stdin: 'ignore',
    });

    expect(validRun.exitCode).toBe(0);

    const syncedReadme = fs.readFileSync(
      path.join(validDir, 'README.md'),
      'utf8',
    );

    expect(syncedReadme).toContain(
      '[v1.2.3 README](https://github.com/jrobinsonc/db-snapshots/blob/v1.2.3/README.md)',
    );
    expect(syncedReadme).toContain(
      'https://raw.githubusercontent.com/jrobinsonc/db-snapshots/v1.2.3/db-snapshots.schema.json',
    );
  });
});
