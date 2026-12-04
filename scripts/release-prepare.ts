import fs from 'node:fs';
import path from 'node:path';
import { extractChangelogSection } from './extract-changelog';
import {
  DEFAULT_ROOT_DIR,
  defaultExec,
  EXIT_FAILURE,
  readPackageVersion,
  runChecked,
  verifyCleanUpToDateMain,
  type ExecFn,
} from './release-utils';

/** Collaborators for {@link runReleasePrepare}. */
export interface ReleasePrepareDeps {
  rootDir: string;
  env: Record<string, string | undefined>;
  exec: ExecFn;
  writeStdout: (text: string) => void;
}

/**
 * Lists pending `.changeset/*.md` filenames in `<rootDir>/.changeset`,
 * excluding `README.md`.
 *
 * @param rootDir - Repository root directory.
 * @returns Sorted list of pending changeset markdown filenames.
 */
export function findPendingChangesets(rootDir: string): string[] {
  const changesetDir = path.join(rootDir, '.changeset');

  if (!fs.existsSync(changesetDir)) {
    return [];
  }

  return fs
    .readdirSync(changesetDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.endsWith('.md') &&
        entry.name !== 'README.md',
    )
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

/**
 * Resolves `GITHUB_TOKEN` from the current environment or `gh auth token`.
 *
 * @param env - Inherited environment variables.
 * @param exec - Command runner seam.
 * @param rootDir - Repository root directory.
 * @returns A non-empty GitHub token for `@changesets/changelog-github` and `gh`.
 */
async function resolveGithubToken(
  env: Record<string, string | undefined>,
  exec: ExecFn,
  rootDir: string,
): Promise<string> {
  const existing = env['GITHUB_TOKEN']?.trim() ?? '';

  if (existing !== '') {
    return existing;
  }

  const tokenResult = await exec(['gh', 'auth', 'token'], {
    cwd: rootDir,
    env,
  });
  const token = tokenResult.exitCode === 0 ? tokenResult.stdout.trim() : '';

  if (token === '') {
    throw new Error(
      'GITHUB_TOKEN is unset and GitHub CLI is not authenticated. Run "gh auth login" or set GITHUB_TOKEN.',
    );
  }

  return token;
}

/**
 * Builds the Release PR markdown body from `CHANGELOG.md` when available.
 *
 * @param rootDir - Repository root directory.
 * @param version - New release version without leading `v`.
 * @returns Markdown PR body.
 */
function buildReleasePrBody(rootDir: string, version: string): string {
  const changelogPath = path.join(rootDir, 'CHANGELOG.md');
  const notes = fs.existsSync(changelogPath)
    ? extractChangelogSection(
        fs.readFileSync(changelogPath, 'utf8'),
        version,
      ).trim()
    : `Prepare release v${version}.`;

  return [
    `## Release v${version}`,
    '',
    notes,
    '',
    '---',
    '',
    'After CI passes and this Release PR is merged into `main`, tag and publish the release:',
    '',
    '```sh',
    'git checkout main && git pull --ff-only',
    'bun run release:tag',
    '```',
    '',
  ].join('\n');
}

/**
 * Runs Phase 1 of a release: validates `main` and pending changesets, versions
 * packages and `CHANGELOG.md`, syncs `README.md`, runs formatting/typecheck/tests,
 * pushes `release/v<version>`, opens the Release PR, and prints Phase 2 steps.
 *
 * @param deps - Overridable collaborators for testing.
 */
export async function runReleasePrepare(
  deps: ReleasePrepareDeps,
): Promise<void> {
  const { rootDir, exec, writeStdout } = deps;

  await verifyCleanUpToDateMain(exec, rootDir, 'release:prepare');

  const pending = findPendingChangesets(rootDir);

  if (pending.length === 0) {
    throw new Error(
      'No pending changesets found in .changeset/ (excluding README.md). Add a changeset with "bun x changeset" first.',
    );
  }

  const previousVersion = readPackageVersion(rootDir);
  const githubToken = await resolveGithubToken(deps.env, exec, rootDir);
  const envWithToken: Record<string, string | undefined> = {
    ...deps.env,
    GITHUB_TOKEN: githubToken,
  };

  const stepCommands: string[][] = [
    ['bun', 'x', 'changeset', 'version'],
    ['bun', 'scripts/sync-version.ts'],
    ['bun', 'fmt'],
    ['bun', 'check'],
    ['bun', 'fmt', '--check'],
    ['bun', 'test'],
  ];

  for (const command of stepCommands) {
    await runChecked(exec, command, {
      cwd: rootDir,
      env: envWithToken,
      inheritStdio: true,
    });
  }

  const nextVersion = readPackageVersion(rootDir);

  if (nextVersion === previousVersion) {
    throw new Error(
      `package.json version remained "${nextVersion}" after running "changeset version".`,
    );
  }

  const releaseBranch = `release/v${nextVersion}`;
  const commitMessage = `chore(release): v${nextVersion}`;
  const prBody = buildReleasePrBody(rootDir, nextVersion);

  await runChecked(exec, ['git', 'checkout', '-b', releaseBranch], {
    cwd: rootDir,
    env: envWithToken,
    inheritStdio: true,
  });
  await runChecked(exec, ['git', 'add', '-A'], {
    cwd: rootDir,
    env: envWithToken,
  });
  await runChecked(exec, ['git', 'commit', '-m', commitMessage], {
    cwd: rootDir,
    env: envWithToken,
    inheritStdio: true,
  });
  await runChecked(exec, ['git', 'push', '-u', 'origin', releaseBranch], {
    cwd: rootDir,
    env: envWithToken,
    inheritStdio: true,
  });

  const prResult = await runChecked(
    exec,
    [
      'gh',
      'pr',
      'create',
      '--base',
      'main',
      '--head',
      releaseBranch,
      '--title',
      commitMessage,
      '--body',
      prBody,
    ],
    {
      cwd: rootDir,
      env: envWithToken,
    },
  );

  const prUrl = prResult.stdout.trim();
  const prLine =
    prUrl === ''
      ? `Release PR opened for ${releaseBranch}.`
      : `Release PR opened: ${prUrl}`;

  writeStdout(
    [
      '',
      prLine,
      '',
      'Phase 2 — after CI is green, merge the Release PR into main, then run:',
      '  git checkout main && git pull --ff-only',
      '  bun run release:tag',
      '',
    ].join('\n'),
  );
}

if (import.meta.main) {
  try {
    await runReleasePrepare({
      rootDir: DEFAULT_ROOT_DIR,
      env: process.env,
      exec: defaultExec,
      writeStdout: (text) => {
        process.stdout.write(text);
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`Error: ${message}\n`);
    process.exit(EXIT_FAILURE);
  }
}
