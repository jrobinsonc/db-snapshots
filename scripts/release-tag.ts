import readline from 'node:readline/promises';
import {
  DEFAULT_ROOT_DIR,
  defaultExec,
  EXIT_FAILURE,
  readPackageVersion,
  runChecked,
  verifyCleanUpToDateMain,
  type ExecFn,
} from './release-utils';

const SHORT_SHA_LENGTH = 7;

/** Collaborators for {@link runReleaseTag}. */
export interface ReleaseTagDeps {
  rootDir: string;
  exec: ExecFn;
  confirm: (promptText: string) => Promise<boolean>;
  writeStdout: (text: string) => void;
}

/**
 * Evaluates a `y/N` answer, requiring an explicit `y` or `yes`.
 *
 * @param answer - Raw user input from the confirmation prompt.
 * @returns True only when the user typed `y` or `yes` (case-insensitive).
 */
export function isConfirmedAnswer(answer: string): boolean {
  return /^y(?:es)?$/i.test(answer.trim());
}

/**
 * Prompts on the terminal for an explicit `y/N` confirmation.
 *
 * @param promptText - Question displayed to the operator.
 * @returns True when confirmed, false otherwise.
 */
async function defaultConfirm(promptText: string): Promise<boolean> {
  if (process.stdin.isTTY !== true) {
    throw new Error(
      `Input required but stdin is not a terminal: ${promptText}`,
    );
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const answer = await rl.question(`${promptText} `);

    return isConfirmedAnswer(answer);
  } finally {
    rl.close();
  }
}

/**
 * Runs Phase 2 of a release: verifies clean up-to-date `main`, ensures tag
 * `v<version>` does not exist locally or on `origin`, prompts for `y/N`
 * confirmation, and creates + pushes the signed tag.
 *
 * @param deps - Overridable collaborators for testing.
 */
export async function runReleaseTag(deps: ReleaseTagDeps): Promise<void> {
  const { rootDir, exec, confirm, writeStdout } = deps;

  const head = await verifyCleanUpToDateMain(exec, rootDir, 'release:tag');
  const version = readPackageVersion(rootDir);
  const tag = `v${version}`;

  const localTag = await exec(
    ['git', 'rev-parse', '-q', '--verify', `refs/tags/${tag}`],
    { cwd: rootDir },
  );

  if (localTag.exitCode === 0) {
    throw new Error(
      `Tag "${tag}" already exists locally. Released tags are never moved or reused.`,
    );
  }

  const remoteTag = await runChecked(
    exec,
    ['git', 'ls-remote', '--tags', 'origin', `refs/tags/${tag}`],
    { cwd: rootDir },
  );

  if (remoteTag.stdout.trim() !== '') {
    throw new Error(
      `Tag "${tag}" already exists on origin. Released tags are never moved or reused.`,
    );
  }

  const shortHead = head.slice(0, SHORT_SHA_LENGTH);
  const confirmed = await confirm(
    `Create and push signed tag ${tag} on main (${shortHead})? [y/N]`,
  );

  if (!confirmed) {
    writeStdout('Aborted. No tag was created or pushed.\n');

    return;
  }

  await runChecked(exec, ['git', 'tag', '-s', tag, '-m', tag], {
    cwd: rootDir,
    inheritStdio: true,
  });
  await runChecked(exec, ['git', 'push', 'origin', tag], {
    cwd: rootDir,
    inheritStdio: true,
  });

  writeStdout(`Signed tag ${tag} pushed to origin.\n`);
}

if (import.meta.main) {
  try {
    await runReleaseTag({
      rootDir: DEFAULT_ROOT_DIR,
      exec: defaultExec,
      confirm: defaultConfirm,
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
