import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_ROOT_DIR,
  failWithError,
  readPackageVersion,
} from './release-utils';

const CLI_ROOT_ARG_INDEX = 2;

const SCHEMA_URL_PATTERN =
  /https:\/\/raw\.githubusercontent\.com\/jrobinsonc\/db-snapshots\/v[^/\s"]+\/db-snapshots\.schema\.json/g;

const LATEST_RELEASE_LINK_PATTERN =
  /\[v[^\]\s]+ README\]\(https:\/\/github\.com\/jrobinsonc\/db-snapshots\/blob\/v[^/\s)]+\/README\.md\)/g;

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
 * Builds the Markdown link to the tagged `README.md` for a release version.
 *
 * @param version - SemVer string from `package.json` (without leading `v`).
 * @returns Markdown link `[v<version> README](.../blob/v<version>/README.md)`.
 */
function buildLatestReleaseLink(version: string): string {
  return `[v${version} README](https://github.com/jrobinsonc/db-snapshots/blob/v${version}/README.md)`;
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
 * Extracts every latest-release tagged `README.md` Markdown link found in `README.md`.
 *
 * @param readmeContent - Contents of `README.md`.
 * @returns Matching `[vX.Y.Z README](...)` Markdown links in document order.
 */
export function extractReadmeLatestReleaseLinks(
  readmeContent: string,
): string[] {
  return readmeContent.match(LATEST_RELEASE_LINK_PATTERN) ?? [];
}

/**
 * Reads `version` from `<rootDir>/package.json` and updates the pinned
 * `$schema` URL and latest-release `README.md` link in `<rootDir>/README.md`
 * to `v<version>`.
 *
 * @param rootDir - Repository root directory containing `package.json` and `README.md`.
 * @throws {Error} When `package.json` has no `version` or `README.md` lacks either expected pattern.
 */
export function syncVersion(rootDir: string = DEFAULT_ROOT_DIR): void {
  const readmePath = path.join(rootDir, 'README.md');
  const version = readPackageVersion(rootDir);
  const readme = fs.readFileSync(readmePath, 'utf8');

  if (extractReadmeSchemaUrls(readme).length === 0) {
    throw new Error(
      `Expected $schema URL pattern was not found in ${readmePath}.`,
    );
  }

  if (extractReadmeLatestReleaseLinks(readme).length === 0) {
    throw new Error(
      `Expected latest-release README link pattern was not found in ${readmePath}.`,
    );
  }

  const updated = readme
    .replaceAll(SCHEMA_URL_PATTERN, buildSchemaUrl(version))
    .replaceAll(LATEST_RELEASE_LINK_PATTERN, buildLatestReleaseLink(version));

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
    failWithError(error);
  }
}
