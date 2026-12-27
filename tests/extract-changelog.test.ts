import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extractChangelogSection } from '../scripts/extract-changelog';

const ROOT_DIR = path.join(import.meta.dir, '..');
const SCRIPT_PATH = path.join(ROOT_DIR, 'scripts', 'extract-changelog.ts');
const SAMPLE_CHANGELOG = [
  '# @jrobinsonc/db-snapshots',
  '',
  '## 0.10.0',
  '',
  '### Minor Changes',
  '',
  '- Add PostgreSQL driver support.',
  '',
  '## 0.1.0',
  '',
  '### Minor Changes',
  '',
  '- [#12](https://github.com/jrobinsonc/db-snapshots/pull/12) Initial MySQL snapshot support.',
  '',
  '### Patch Changes',
  '',
  '- Fix exit code handling.',
  '',
  '## 0.0.1',
  '',
  '### Patch Changes',
  '',
  '- Bootstrap project.',
  '',
].join('\n');

describe('extractChangelogSection', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('extracts a middle version section up to the next ## heading without matching prefix versions', () => {
    const notes = extractChangelogSection(SAMPLE_CHANGELOG, '0.1.0');

    expect(notes).toBe(
      [
        '### Minor Changes',
        '',
        '- [#12](https://github.com/jrobinsonc/db-snapshots/pull/12) Initial MySQL snapshot support.',
        '',
        '### Patch Changes',
        '',
        '- Fix exit code handling.',
        '',
      ].join('\n'),
    );
  });

  test('extracts the final version section up to EOF', () => {
    const notes = extractChangelogSection(SAMPLE_CHANGELOG, '0.0.1');

    expect(notes).toBe(
      ['### Patch Changes', '', '- Bootstrap project.', ''].join('\n'),
    );
  });

  test('throws when the requested version heading is missing', () => {
    expect(() => extractChangelogSection(SAMPLE_CHANGELOG, '0.2.0')).toThrow(
      /0\.2\.0/,
    );
    expect(() => extractChangelogSection(SAMPLE_CHANGELOG, '0.1')).toThrow(
      /0\.1/,
    );
  });

  test('throws when the matching version section is empty', () => {
    const emptyMiddle = [
      '# @jrobinsonc/db-snapshots',
      '',
      '## 0.2.0',
      '   ',
      '## 0.1.0',
      '',
      '- Initial release.',
    ].join('\n');
    const emptyAtEof = '# @jrobinsonc/db-snapshots\n\n## 0.2.0\n\n';

    expect(() => extractChangelogSection(emptyMiddle, '0.2.0')).toThrow(
      /empty/i,
    );
    expect(() => extractChangelogSection(emptyAtEof, '0.2.0')).toThrow(
      /empty/i,
    );
  });

  test('CLI writes extracted release notes to output file and exits non-zero on missing or empty section', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbs-changelog-'));

    tempDirs.push(dir);

    const changelogPath = path.join(dir, 'CHANGELOG.md');
    const outPath = path.join(dir, 'release-notes.md');

    fs.writeFileSync(changelogPath, SAMPLE_CHANGELOG);

    const ok = Bun.spawnSync(
      [process.execPath, SCRIPT_PATH, 'v0.1.0', changelogPath, outPath],
      { stdin: 'ignore' },
    );

    expect(ok.exitCode).toBe(0);
    expect(fs.readFileSync(outPath, 'utf8')).toContain(
      'Initial MySQL snapshot support.',
    );

    const missing = Bun.spawnSync(
      [process.execPath, SCRIPT_PATH, 'v9.9.9', changelogPath, outPath],
      { stdin: 'ignore' },
    );

    expect(missing.exitCode).not.toBe(0);
    expect(missing.stderr.toString()).toContain('9.9.9');
  });

  test('release.yml extracts CHANGELOG.md notes and passes --notes-file to gh release create', () => {
    const workflow = fs.readFileSync(
      path.join(ROOT_DIR, '.github', 'workflows', 'release.yml'),
      'utf8',
    );

    expect(workflow).toContain('bun scripts/extract-changelog.ts "${TAG#v}"');
    expect(workflow).toContain('--notes-file');
    expect(workflow).not.toContain('--generate-notes');
  });
});
