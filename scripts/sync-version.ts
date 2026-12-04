import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_ROOT_DIR = path.resolve(import.meta.dir, '..');
const CLI_ROOT_ARG_INDEX = 2;
const EXIT_FAILURE = 1;

const SCHEMA_URL_PATTERN =
  /https:\/\/raw\.githubusercontent\.com\/jrobinsonc\/db-snapshots\/v[^/\s"]+\/db-snapshots\.schema\.json/g;

/**
 * Builds the pinned JSON Schema URL for a release version.
 *
 * @param version - SemVer string from `package.json` (without leading `v`).
 * @returns The raw GitHub URL for `db-snapshots.schema.json` at `v<version>`.
 */
export function buildSchemaUrl(version: string): string {
  return `https://raw.githubusercontent.com/jrobinsonc/db-snapshots/v${version}/db-snapshots.schema.json`;
}

/**
 * Extracts every pinned `db-snapshots.schema.json` URL found in `README.md`.
 *
 * @param readmeContent - Contents of `README.md`.
 * @returns Matching schema URLs in document order.
 */
export function extractReadmeSchemaUrls(readmeContent: string): string[] {
  return readmeContent.match(SCHEMA_URL_PATTERN) ?? [];
}

/**
 * Reads `version` from `<rootDir>/package.json` and updates the pinned
 * `$schema` URL in `<rootDir>/README.md` to `v<version>`.
 *
 * @param rootDir - Repository root directory containing `package.json` and `README.md`.
 * @throws {Error} When `package.json` has no `version` or `README.md` lacks the `$schema` URL pattern.
 */
export function syncVersion(rootDir: string = DEFAULT_ROOT_DIR): void {
  const pkgPath = path.join(rootDir, 'package.json');
  const readmePath = path.join(rootDir, 'README.md');

  const pkgRaw = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
    version?: unknown;
  };
  const version =
    typeof pkgRaw.version === 'string' ? pkgRaw.version.trim() : '';

  if (version === '') {
    throw new Error(`Could not read a valid "version" from ${pkgPath}.`);
  }

  const readme = fs.readFileSync(readmePath, 'utf8');

  if (extractReadmeSchemaUrls(readme).length === 0) {
    throw new Error(
      `Expected $schema URL pattern was not found in ${readmePath}.`,
    );
  }

  const updated = readme.replaceAll(
    SCHEMA_URL_PATTERN,
    buildSchemaUrl(version),
  );

  if (updated !== readme) {
    fs.writeFileSync(readmePath, updated);
  }
}

if (import.meta.main) {
  const rootArg = process.argv[CLI_ROOT_ARG_INDEX];
  const rootDir = rootArg ? path.resolve(rootArg) : DEFAULT_ROOT_DIR;

  try {
    syncVersion(rootDir);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`Error: ${message}\n`);
    process.exit(EXIT_FAILURE);
  }
}
