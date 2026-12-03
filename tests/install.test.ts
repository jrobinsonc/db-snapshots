import { describe, expect, test } from 'bun:test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';

const INSTALL_SCRIPT = join(import.meta.dir, '..', 'install.sh');
const REPO_URL = 'https://github.com/jrobinsonc/db-snapshots';

interface FixtureOptions {
  unameS?: string;
  unameM?: string;
  /** Map from exact download URL to response bytes. Missing URLs return 404 (curl exit 22). */
  urls?: Record<string, string>;
  /** Args passed to `sh -s -- <args>`. */
  args?: string[];
  /** Extra environment variables for the installer process. */
  env?: Record<string, string>;
  /** Extra directories to include on PATH (e.g. install dir when testing no-warning). */
  extraPath?: string[];
  /** Custom PATH entries replacing the default /usr/bin:/bin suffix (stubBin is still prepended). */
  basePath?: string[];
  /** Optional setup hook run with the isolated temp HOME before executing install.sh. */
  setup?: (homeDir: string) => void;
}

interface RunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  homeDir: string;
  requestedUrls: string[];
}

function sha256(content: string): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function writeExecutable(path: string, content: string): void {
  fs.writeFileSync(path, content, { mode: 0o755 });
}

function runInstaller(
  options: FixtureOptions,
  assert: (result: RunResult) => void,
): void {
  const root = fs.realpathSync(
    fs.mkdtempSync(join(os.tmpdir(), 'dbs-install-')),
  );

  try {
    const homeDir = join(root, 'home');
    const stubBin = join(root, 'bin');
    const fixturesDir = join(root, 'fixtures');
    const urlLog = join(root, 'urls.log');

    fs.mkdirSync(homeDir, { recursive: true });
    fs.mkdirSync(stubBin, { recursive: true });
    fs.mkdirSync(fixturesDir, { recursive: true });

    options.setup?.(homeDir);

    const urlMap: Record<string, string> = {};
    let idx = 0;
    for (const [url, body] of Object.entries(options.urls ?? {})) {
      const filePath = join(fixturesDir, `fixture-${idx}`);
      fs.writeFileSync(filePath, body);
      urlMap[url] = filePath;
      idx += 1;
    }

    const unameS = options.unameS ?? 'Linux';
    const unameM = options.unameM ?? 'x86_64';
    writeExecutable(
      join(stubBin, 'uname'),
      `#!/bin/sh
case "$1" in
  -s) printf '%s\\n' '${unameS}' ;;
  -m) printf '%s\\n' '${unameM}' ;;
  *) printf '%s %s\\n' '${unameS}' '${unameM}' ;;
esac
`,
    );

    writeExecutable(
      join(stubBin, 'sudo'),
      `#!/bin/sh
printf 'sudo must not be invoked\\n' >&2
exit 99
`,
    );

    const urlMapFile = join(fixturesDir, 'url-map.tsv');
    const mapLines = Object.entries(urlMap)
      .map(([url, filePath]) => `${url}\t${filePath}`)
      .join('\n');
    fs.writeFileSync(urlMapFile, mapLines ? `${mapLines}\n` : '');

    writeExecutable(
      join(stubBin, 'curl'),
      `#!/bin/sh
out=""
url=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o|--output)
      out="$2"
      shift 2
      ;;
    -*)
      shift
      ;;
    *)
      url="$1"
      shift
      ;;
  esac
done
printf '%s\\n' "$url" >> '${urlLog}'
src=$(awk -F '\t' -v u="$url" '$1 == u { print $2; exit }' '${urlMapFile}')
if [ -z "$src" ]; then
  printf 'curl: (22) The requested URL returned error: 404\\n' >&2
  exit 22
fi
if [ -n "$out" ]; then
  cp "$src" "$out"
else
  cat "$src"
fi
`,
    );

    const pathEntries = [
      stubBin,
      ...(options.extraPath ?? []),
      ...(options.basePath ?? ['/usr/bin', '/bin']),
    ];

    const scriptContent = fs.existsSync(INSTALL_SCRIPT)
      ? fs.readFileSync(INSTALL_SCRIPT)
      : '';

    const proc = Bun.spawnSync(
      ['/bin/sh', '-s', '--', ...(options.args ?? [])],
      {
        stdin: scriptContent ? new Uint8Array(scriptContent) : 'ignore',
        env: {
          HOME: homeDir,
          PATH: pathEntries.join(':'),
          ...options.env,
        },
      },
    );

    const requestedUrls = fs.existsSync(urlLog)
      ? fs.readFileSync(urlLog, 'utf8').trim().split('\n').filter(Boolean)
      : [];

    assert({
      exitCode: proc.exitCode ?? -1,
      stdout: proc.stdout.toString(),
      stderr: proc.stderr.toString(),
      homeDir,
      requestedUrls,
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

describe('install.sh', () => {
  test.each([
    { unameS: 'Linux', unameM: 'x86_64', asset: 'dbs-linux-x64' },
    { unameS: 'Linux', unameM: 'amd64', asset: 'dbs-linux-x64' },
    { unameS: 'Linux', unameM: 'aarch64', asset: 'dbs-linux-arm64' },
    { unameS: 'Linux', unameM: 'arm64', asset: 'dbs-linux-arm64' },
    { unameS: 'Darwin', unameM: 'x86_64', asset: 'dbs-darwin-x64' },
    { unameS: 'Darwin', unameM: 'arm64', asset: 'dbs-darwin-arm64' },
  ])(
    'downloads, verifies, and installs $asset on $unameS/$unameM to ~/.local/bin without sudo',
    ({ unameS, unameM, asset }) => {
      const binaryBody = `#!/bin/sh\necho "dbs mock ${asset}"\n`;
      const checksums = `${sha256(binaryBody)}  ${asset}\n`;
      const base = `${REPO_URL}/releases/latest/download`;

      runInstaller(
        {
          unameS,
          unameM,
          urls: {
            [`${base}/${asset}`]: binaryBody,
            [`${base}/checksums.txt`]: checksums,
          },
        },
        ({ exitCode, homeDir, requestedUrls }) => {
          expect(exitCode).toBe(0);
          expect(requestedUrls).toContain(`${base}/${asset}`);
          expect(requestedUrls).toContain(`${base}/checksums.txt`);

          const installedPath = join(homeDir, '.local', 'bin', 'dbs');
          expect(fs.existsSync(installedPath)).toBe(true);
          expect(fs.readFileSync(installedPath, 'utf8')).toBe(binaryBody);

          const mode = fs.statSync(installedPath).mode;
          expect(mode & 0o111).not.toBe(0);
        },
      );
    },
  );

  test('fails on checksum mismatch and leaves any existing binary untouched', () => {
    const base = `${REPO_URL}/releases/latest/download`;
    const wrongHash = '0'.repeat(64);

    runInstaller(
      {
        unameS: 'Linux',
        unameM: 'x86_64',
        urls: {
          [`${base}/dbs-linux-x64`]: 'tampered binary',
          [`${base}/checksums.txt`]: `${wrongHash}  dbs-linux-x64\n`,
        },
        setup: (homeDir) => {
          const binDir = join(homeDir, '.local', 'bin');
          fs.mkdirSync(binDir, { recursive: true });
          writeExecutable(join(binDir, 'dbs'), 'existing binary');
        },
      },
      ({ exitCode, stderr, homeDir }) => {
        expect(exitCode).not.toBe(0);
        expect(stderr).toContain('Checksum');
        expect(
          fs.readFileSync(join(homeDir, '.local', 'bin', 'dbs'), 'utf8'),
        ).toBe('existing binary');
      },
    );
  });

  test('fails when checksums.txt does not contain an entry for the asset', () => {
    const base = `${REPO_URL}/releases/latest/download`;
    const body = 'binary content';

    runInstaller(
      {
        unameS: 'Linux',
        unameM: 'x86_64',
        urls: {
          [`${base}/dbs-linux-x64`]: body,
          [`${base}/checksums.txt`]: `${sha256(body)}  dbs-darwin-arm64\n`,
        },
      },
      ({ exitCode, stderr, homeDir }) => {
        expect(exitCode).not.toBe(0);
        expect(stderr).toContain('dbs-linux-x64');
        expect(fs.existsSync(join(homeDir, '.local', 'bin', 'dbs'))).toBe(
          false,
        );
      },
    );
  });

  test.each([
    { versionArg: 'v0.2.0', expectedTag: 'v0.2.0' },
    { versionArg: '0.2.0', expectedTag: 'v0.2.0' },
  ])(
    'downloads the requested version when passed "$versionArg"',
    ({ versionArg, expectedTag }) => {
      const binaryBody = 'versioned binary';
      const base = `${REPO_URL}/releases/download/${expectedTag}`;

      runInstaller(
        {
          unameS: 'Linux',
          unameM: 'x86_64',
          args: [versionArg],
          urls: {
            [`${base}/dbs-linux-x64`]: binaryBody,
            [`${base}/checksums.txt`]: `${sha256(binaryBody)}  dbs-linux-x64\n`,
          },
        },
        ({ exitCode, homeDir, requestedUrls }) => {
          expect(exitCode).toBe(0);
          expect(requestedUrls).toContain(`${base}/dbs-linux-x64`);
          expect(requestedUrls).toContain(`${base}/checksums.txt`);
          expect(
            fs.readFileSync(join(homeDir, '.local', 'bin', 'dbs'), 'utf8'),
          ).toBe(binaryBody);
        },
      );
    },
  );

  test('installs to DBS_INSTALL_DIR when set', () => {
    const binaryBody = 'custom env dir binary';
    const base = `${REPO_URL}/releases/latest/download`;
    const root = fs.realpathSync(fs.mkdtempSync(join(os.tmpdir(), 'dbs-dir-')));

    try {
      const customDir = join(root, 'bin');
      runInstaller(
        {
          unameS: 'Linux',
          unameM: 'x86_64',
          env: { DBS_INSTALL_DIR: customDir },
          urls: {
            [`${base}/dbs-linux-x64`]: binaryBody,
            [`${base}/checksums.txt`]: `${sha256(binaryBody)}  dbs-linux-x64\n`,
          },
        },
        ({ exitCode, homeDir }) => {
          expect(exitCode).toBe(0);
          expect(fs.readFileSync(join(customDir, 'dbs'), 'utf8')).toBe(
            binaryBody,
          );
          expect(fs.existsSync(join(homeDir, '.local', 'bin', 'dbs'))).toBe(
            false,
          );
        },
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('supports --install-dir (and takes precedence over DBS_INSTALL_DIR)', () => {
    const binaryBody = 'custom flag dir binary';
    const base = `${REPO_URL}/releases/download/v0.2.0`;
    const root = fs.realpathSync(fs.mkdtempSync(join(os.tmpdir(), 'dbs-dir-')));

    try {
      const envDir = join(root, 'env-bin');
      const flagDir = join(root, 'flag-bin');

      runInstaller(
        {
          unameS: 'Linux',
          unameM: 'x86_64',
          args: ['--install-dir', flagDir, 'v0.2.0'],
          env: { DBS_INSTALL_DIR: envDir },
          urls: {
            [`${base}/dbs-linux-x64`]: binaryBody,
            [`${base}/checksums.txt`]: `${sha256(binaryBody)}  dbs-linux-x64\n`,
          },
        },
        ({ exitCode }) => {
          expect(exitCode).toBe(0);
          expect(fs.readFileSync(join(flagDir, 'dbs'), 'utf8')).toBe(
            binaryBody,
          );
          expect(fs.existsSync(join(envDir, 'dbs'))).toBe(false);
        },
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('supports --install-dir=<dir> syntax', () => {
    const binaryBody = 'equals flag binary';
    const base = `${REPO_URL}/releases/latest/download`;
    const root = fs.realpathSync(fs.mkdtempSync(join(os.tmpdir(), 'dbs-dir-')));

    try {
      const flagDir = join(root, 'eq-bin');
      runInstaller(
        {
          unameS: 'Linux',
          unameM: 'x86_64',
          args: [`--install-dir=${flagDir}`],
          urls: {
            [`${base}/dbs-linux-x64`]: binaryBody,
            [`${base}/checksums.txt`]: `${sha256(binaryBody)}  dbs-linux-x64\n`,
          },
        },
        ({ exitCode }) => {
          expect(exitCode).toBe(0);
          expect(fs.readFileSync(join(flagDir, 'dbs'), 'utf8')).toBe(
            binaryBody,
          );
        },
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test.each([
    { unameS: 'FreeBSD', unameM: 'x86_64' },
    { unameS: 'MINGW64_NT-10.0', unameM: 'x86_64' },
    { unameS: 'Linux', unameM: 'riscv64' },
    { unameS: 'Linux', unameM: 'i686' },
  ])(
    'fails clearly on unsupported platform $unameS/$unameM and points to building from source',
    ({ unameS, unameM }) => {
      runInstaller(
        {
          unameS,
          unameM,
        },
        ({ exitCode, stderr, requestedUrls }) => {
          expect(exitCode).not.toBe(0);
          expect(requestedUrls).toEqual([]);
          expect(stderr).toContain(unameS);
          expect(stderr).toContain(unameM);
          expect(stderr).toContain(`${REPO_URL}#build-from-source`);
        },
      );
    },
  );

  test('warns when the install directory is not on PATH (even if a prefix match is)', () => {
    const binaryBody = 'path warn binary';
    const base = `${REPO_URL}/releases/latest/download`;
    const root = fs.realpathSync(
      fs.mkdtempSync(join(os.tmpdir(), 'dbs-path-')),
    );

    try {
      const installDir = join(root, 'bin');
      const siblingPrefixDir = `${installDir}2`;
      fs.mkdirSync(siblingPrefixDir, { recursive: true });

      runInstaller(
        {
          unameS: 'Linux',
          unameM: 'x86_64',
          args: ['--install-dir', installDir],
          extraPath: [siblingPrefixDir],
          urls: {
            [`${base}/dbs-linux-x64`]: binaryBody,
            [`${base}/checksums.txt`]: `${sha256(binaryBody)}  dbs-linux-x64\n`,
          },
        },
        ({ exitCode, stderr }) => {
          expect(exitCode).toBe(0);
          expect(stderr).toContain('PATH');
          expect(stderr).toContain(installDir);
        },
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('does not warn when the install directory is already on PATH', () => {
    const binaryBody = 'path ok binary';
    const base = `${REPO_URL}/releases/latest/download`;
    const root = fs.realpathSync(
      fs.mkdtempSync(join(os.tmpdir(), 'dbs-path-')),
    );

    try {
      const installDir = join(root, 'bin');
      fs.mkdirSync(installDir, { recursive: true });

      runInstaller(
        {
          unameS: 'Linux',
          unameM: 'x86_64',
          args: ['--install-dir', `${installDir}/`],
          extraPath: [installDir],
          urls: {
            [`${base}/dbs-linux-x64`]: binaryBody,
            [`${base}/checksums.txt`]: `${sha256(binaryBody)}  dbs-linux-x64\n`,
          },
        },
        ({ exitCode, stdout, stderr }) => {
          expect(exitCode).toBe(0);
          expect(stdout).not.toContain('PATH');
          expect(stderr).not.toContain('PATH');
        },
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('prints usage and exits 0 for --help without downloading anything', () => {
    runInstaller(
      {
        args: ['--help'],
      },
      ({ exitCode, stdout, requestedUrls }) => {
        expect(exitCode).toBe(0);
        expect(requestedUrls).toEqual([]);
        expect(stdout).toContain('--install-dir');
        expect(stdout).toContain('DBS_INSTALL_DIR');
      },
    );
  });

  test('fails on unknown option or missing --install-dir argument', () => {
    runInstaller(
      {
        args: ['--bogus'],
      },
      ({ exitCode, stderr, requestedUrls }) => {
        expect(exitCode).not.toBe(0);
        expect(requestedUrls).toEqual([]);
        expect(stderr).toContain('--bogus');
      },
    );

    runInstaller(
      {
        args: ['--install-dir'],
      },
      ({ exitCode, stderr, requestedUrls }) => {
        expect(exitCode).not.toBe(0);
        expect(requestedUrls).toEqual([]);
        expect(stderr).toContain('--install-dir');
      },
    );
  });

  test('falls back to shasum -a 256 when sha256sum is unavailable (macOS)', () => {
    const binaryBody = 'darwin binary';
    const base = `${REPO_URL}/releases/latest/download`;
    const root = fs.realpathSync(
      fs.mkdtempSync(join(os.tmpdir(), 'dbs-shasum-')),
    );

    try {
      const restrictedBin = join(root, 'sysbin');
      fs.mkdirSync(restrictedBin, { recursive: true });
      for (const tool of [
        'awk',
        'chmod',
        'cp',
        'mkdir',
        'mktemp',
        'mv',
        'rm',
        'shasum',
      ]) {
        const systemPath = fs.existsSync(`/usr/bin/${tool}`)
          ? `/usr/bin/${tool}`
          : `/bin/${tool}`;
        fs.symlinkSync(systemPath, join(restrictedBin, tool));
      }

      runInstaller(
        {
          unameS: 'Darwin',
          unameM: 'arm64',
          basePath: [restrictedBin],
          urls: {
            [`${base}/dbs-darwin-arm64`]: binaryBody,
            [`${base}/checksums.txt`]: `${sha256(binaryBody)}  dbs-darwin-arm64\n`,
          },
        },
        ({ exitCode, homeDir }) => {
          expect(exitCode).toBe(0);
          expect(
            fs.readFileSync(join(homeDir, '.local', 'bin', 'dbs'), 'utf8'),
          ).toBe(binaryBody);
        },
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
