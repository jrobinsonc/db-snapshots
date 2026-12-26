import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_ROOT_DIR = path.resolve(import.meta.dir, '..');
export const EXIT_FAILURE = 1;

/** Options for spawning an external CLI command. */
export interface ExecOptions {
  /** Working directory for the command. */
  cwd?: string;
  /** Environment variables merged over the inherited process environment. */
  env?: Record<string, string | undefined>;
  /** Stream stdin/stdout/stderr directly to the user's terminal. */
  inheritStdio?: boolean;
}

/** Outcome of an executed command. */
export interface ExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/** Injectable command runner seam for release scripts. */
export type ExecFn = (
  command: string[],
  options?: ExecOptions,
) => Promise<ExecResult> | ExecResult;

/**
 * Default command runner backed by `Bun.spawnSync`.
 *
 * @param command - Binary and arguments (never shell-interpolated).
 * @param options - Working directory, environment overrides, and stdio mode.
 * @returns Exit code ({@link EXIT_FAILURE} if a signal ended the process) and
 * captured output (empty strings when `inheritStdio` is true).
 */
export function defaultExec(
  command: string[],
  options?: ExecOptions,
): ExecResult {
  const mergedEnv: Record<string, string> = {};

  for (const [key, value] of Object.entries({
    ...process.env,
    ...options?.env,
  })) {
    if (value !== undefined) {
      mergedEnv[key] = value;
    }
  }

  if (options?.inheritStdio) {
    const result = Bun.spawnSync(command, {
      cwd: options.cwd,
      env: mergedEnv,
      stdin: 'inherit',
      stdout: 'inherit',
      stderr: 'inherit',
    });

    return {
      exitCode: result.exitCode ?? EXIT_FAILURE,
      stdout: '',
      stderr: '',
    };
  }

  const result = Bun.spawnSync(command, {
    cwd: options?.cwd,
    env: mergedEnv,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  });

  return {
    exitCode: result.exitCode ?? EXIT_FAILURE,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

/**
 * Runs a command and throws if it exits with a non-zero status.
 *
 * @param exec - Command runner seam.
 * @param command - Binary and arguments.
 * @param options - Execution options.
 * @returns The successful {@link ExecResult}.
 */
export async function runChecked(
  exec: ExecFn,
  command: string[],
  options?: ExecOptions,
): Promise<ExecResult> {
  const result = await exec(command, options);

  if (result.exitCode !== 0) {
    const detail = result.stderr.trim() || result.stdout.trim();
    const suffix = detail === '' ? '' : `: ${detail}`;

    throw new Error(
      `Command "${command.join(' ')}" failed with exit code ${result.exitCode}${suffix}`,
    );
  }

  return result;
}

/**
 * Reads and validates the `version` field from `<rootDir>/package.json`.
 *
 * @param rootDir - Repository root directory.
 * @returns The non-empty SemVer string.
 */
export function readPackageVersion(rootDir: string): string {
  const pkgPath = path.join(rootDir, 'package.json');
  const pkgRaw = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
    version?: unknown;
  };
  const version =
    typeof pkgRaw.version === 'string' ? pkgRaw.version.trim() : '';

  if (version === '') {
    throw new Error(`Could not read a valid "version" from ${pkgPath}.`);
  }

  return version;
}

/**
 * Verifies the repository is on `main`, has a clean working tree, and matches
 * `origin/main` after fetching from `origin`.
 *
 * @param exec - Command runner seam.
 * @param rootDir - Repository root directory.
 * @param scriptLabel - Script name used in error messages.
 * @returns The verified `HEAD` commit SHA on `main`.
 */
export async function verifyCleanUpToDateMain(
  exec: ExecFn,
  rootDir: string,
  scriptLabel: string,
): Promise<string> {
  const branchResult = await exec(
    ['git', 'symbolic-ref', '--quiet', '--short', 'HEAD'],
    { cwd: rootDir },
  );
  const currentBranch =
    branchResult.exitCode === 0 ? branchResult.stdout.trim() : '';

  if (currentBranch !== 'main') {
    throw new Error(
      `${scriptLabel} must be run on the "main" branch (current: "${currentBranch || 'detached HEAD'}").`,
    );
  }

  const statusResult = await runChecked(
    exec,
    ['git', 'status', '--porcelain'],
    { cwd: rootDir },
  );

  if (statusResult.stdout.trim() !== '') {
    throw new Error(
      `Working tree is not clean. Commit or stash changes before running ${scriptLabel}.`,
    );
  }

  await runChecked(exec, ['git', 'fetch', 'origin', 'main'], { cwd: rootDir });

  const headResult = await runChecked(exec, ['git', 'rev-parse', 'HEAD'], {
    cwd: rootDir,
  });
  const originMainResult = await runChecked(
    exec,
    ['git', 'rev-parse', 'origin/main'],
    { cwd: rootDir },
  );

  const head = headResult.stdout.trim();
  const originMain = originMainResult.stdout.trim();

  if (head !== originMain) {
    throw new Error(
      `Local "main" (${head}) does not match "origin/main" (${originMain}). Sync "main" before running ${scriptLabel}.`,
    );
  }

  return head;
}

/**
 * Writes a formatted error line to stderr and terminates with {@link EXIT_FAILURE}.
 *
 * @param error - Caught error value.
 */
export function failWithError(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Error: ${message}\n`);
  process.exit(EXIT_FAILURE);
}
