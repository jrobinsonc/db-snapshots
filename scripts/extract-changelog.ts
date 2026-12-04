import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_CHANGELOG_PATH = path.resolve(
  import.meta.dir,
  '..',
  'CHANGELOG.md',
);
const VERSION_ARG_INDEX = 2;
const CHANGELOG_ARG_INDEX = 3;
const OUTPUT_ARG_INDEX = 4;
const EXIT_FAILURE = 1;

/**
 * Extracts the release notes body for `version` (`## <version>` up to the next
 * `## ` heading or EOF) from `CHANGELOG.md` content.
 *
 * @param changelogContent - Full `CHANGELOG.md` markdown content.
 * @param version - Release version without a leading `v` (for example `0.1.0`).
 * @returns The non-empty section body terminated by a trailing newline.
 * @throws {Error} When the `## <version>` heading is missing or its body is empty.
 */
export function extractChangelogSection(
  changelogContent: string,
  version: string,
): string {
  const normalizedVersion = version.trim();

  if (normalizedVersion === '') {
    throw new Error('A target release version is required.');
  }

  const targetHeading = `## ${normalizedVersion}`;
  const lines = changelogContent.replaceAll('\r\n', '\n').split('\n');

  let startLine = -1;

  for (const [index, line] of lines.entries()) {
    if (line.trimEnd() === targetHeading) {
      startLine = index + 1;
      break;
    }
  }

  if (startLine === -1) {
    throw new Error(
      `Changelog section "${targetHeading}" was not found in CHANGELOG.md.`,
    );
  }

  const sectionLines: string[] = [];

  for (const line of lines.slice(startLine)) {
    if (line.startsWith('## ')) {
      break;
    }

    sectionLines.push(line);
  }

  const body = sectionLines.join('\n').trim();

  if (body === '') {
    throw new Error(
      `Changelog section "${targetHeading}" in CHANGELOG.md is empty.`,
    );
  }

  return `${body}\n`;
}

if (import.meta.main) {
  const rawTagOrVersion = process.argv[VERSION_ARG_INDEX] ?? '';
  const version = rawTagOrVersion.startsWith('v')
    ? rawTagOrVersion.slice(1)
    : rawTagOrVersion;
  const changelogArg = process.argv[CHANGELOG_ARG_INDEX];
  const outputArg = process.argv[OUTPUT_ARG_INDEX];
  const changelogPath = changelogArg
    ? path.resolve(changelogArg)
    : DEFAULT_CHANGELOG_PATH;

  try {
    if (!fs.existsSync(changelogPath)) {
      throw new Error(`CHANGELOG.md was not found at ${changelogPath}.`);
    }

    const changelogContent = fs.readFileSync(changelogPath, 'utf8');
    const notes = extractChangelogSection(changelogContent, version);

    if (outputArg) {
      fs.writeFileSync(path.resolve(outputArg), notes);
    } else {
      process.stdout.write(notes);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`Error: ${message}\n`);
    process.exit(EXIT_FAILURE);
  }
}
