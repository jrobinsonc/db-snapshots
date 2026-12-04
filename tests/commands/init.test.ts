import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { Question } from 'inquirer';

import pkg from '../../package.json';
import { createInit } from '../../src/commands/init';
import { mysqlDriver } from '../../src/drivers/mysql';
import { UserError } from '../../src/utils/exceptions';
import { CONFIG_FILE_NAME } from '../../src/utils/find-config-file';
import { loadConfig } from '../../src/utils/load-config';
import { renderResult } from '../../src/utils/output';

const ENTRYPOINT = path.join(import.meta.dir, '..', '..', 'index.ts');
const PROMPT_TIMEOUT_MS = 5000;
const PROMPT_POLL_INTERVAL_MS = 10;

const ANSWERS = {
  name: 'local',
  host: '127.0.0.1',
  port: '3306',
  user: 'root',
  password: '',
  database: 'app',
};

describe('commands/init', () => {
  let root: string;

  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dbs-')));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  function setup(answers: Record<string, unknown>) {
    const asked: string[] = [];
    const init = createInit({
      cwd: () => root,
      ask: async (questions) => {
        asked.push(...questions.map((question) => question.name));

        return Object.fromEntries(
          questions.map((question) => [question.name, answers[question.name]]),
        ) as never;
      },
    });

    return { init, asked };
  }

  const configPath = (): string => path.join(root, CONFIG_FILE_NAME);

  test('the prompts reject input that would make an unusable config', async () => {
    const questions: Question[] = [];
    const init = createInit({
      cwd: () => root,
      ask: async (asked) => {
        questions.push(...asked);

        return ANSWERS as never;
      },
    });

    await init({ args: new Map() });

    const validate = (name: string, input: string) =>
      questions.find((question) => question.name === name)?.validate?.(input);

    expect(validate('port', 'abc')).toBeString();
    expect(validate('port', '3306')).toBe(true);
    expect(validate('name', '')).toBeString();
    expect(validate('host', ' ')).toBeString();
    expect(validate('user', '')).toBeString();
    expect(validate('database', '')).toBeString();
    expect(validate('database', 'app')).toBe(true);
  });

  test('it writes a valid config with one MySQL Connection from the prompted fields', async () => {
    const { init, asked } = setup(ANSWERS);

    await init({ args: new Map() });

    expect(asked).toEqual([
      'name',
      'host',
      'port',
      'user',
      'password',
      'database',
    ]);
    expect(loadConfig(configPath()).connections).toEqual({
      local: {
        driver: 'mysql',
        host: '127.0.0.1',
        port: 3306,
        user: 'root',
        database: 'app',
      },
    });
  });

  test('it trims surrounding whitespace from the answers', async () => {
    const { init } = setup({
      ...ANSWERS,
      name: ' local ',
      host: ' db ',
      port: ' 3307 ',
      user: ' app ',
      database: ' shop ',
    });

    await init({ args: new Map() });

    expect(loadConfig(configPath()).connections).toEqual({
      local: {
        driver: 'mysql',
        host: 'db',
        port: 3307,
        user: 'app',
        database: 'shop',
      },
    });
  });

  test('it writes a $schema reference pinned to this release', async () => {
    const { init } = setup(ANSWERS);

    await init({ args: new Map() });

    const written = JSON.parse(fs.readFileSync(configPath(), 'utf8'));

    expect(written.$schema).toEqual(
      `https://raw.githubusercontent.com/jrobinsonc/db-snapshots/v${pkg.version}/db-snapshots.schema.json`,
    );
  });

  test('a typed literal password is written directly and flagged for a warning', async () => {
    const { init } = setup({ ...ANSWERS, password: 's3cret!' });

    const result = await init({ args: new Map() });

    expect(loadConfig(configPath()).connections['local']?.password).toEqual(
      's3cret!',
    );
    expect(result).toMatchObject({
      kind: 'init',
      has_literal_password: true,
    });
  });

  test('a typed ${VAR} reference is kept as given without a warning', async () => {
    const { init } = setup({ ...ANSWERS, password: '${MYSQL_PWD}' });

    const result = await init({ args: new Map() });

    expect(loadConfig(configPath()).connections['local']?.password).toEqual(
      '${MYSQL_PWD}',
    );
    expect(result).toMatchObject({ kind: 'init', has_literal_password: false });
  });

  test('a typed ${VAR:-default} reference is kept as given without a warning', async () => {
    const { init } = setup({ ...ANSWERS, password: '${MYSQL_PWD:-devpass}' });

    const result = await init({ args: new Map() });

    expect(loadConfig(configPath()).connections['local']?.password).toEqual(
      '${MYSQL_PWD:-devpass}',
    );
    expect(result).toMatchObject({ kind: 'init', has_literal_password: false });
  });

  test('it refuses, before prompting, when a config already exists', async () => {
    const existing = '{ "connections": { "keep": { "driver": "mysql" } } }';
    fs.writeFileSync(configPath(), existing);
    const { init, asked } = setup(ANSWERS);

    const error = await init({ args: new Map() }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(UserError);
    expect((error as UserError).code).toEqual('config_exists');
    expect((error as UserError).message).toContain(configPath());
    expect(asked).toEqual([]);
    expect(fs.readFileSync(configPath(), 'utf8')).toEqual(existing);
  });

  test('an empty password writes no password field', async () => {
    const { init } = setup(ANSWERS);

    const result = await init({ args: new Map() });

    expect(loadConfig(configPath()).connections['local']).not.toHaveProperty(
      'password',
    );
    expect(result).toMatchObject({
      kind: 'init',
      config_file: configPath(),
      connection: 'local',
      has_literal_password: false,
    });
  });

  test('init → loadConfig → mysqlDriver.withCredentials passes a typed literal password into the Driver options file', async () => {
    const { init } = setup({ ...ANSWERS, password: 's3"cret!' });

    const result = await init({ args: new Map() });

    expect(result).toEqual({
      kind: 'init',
      config_file: configPath(),
      connection: 'local',
      has_literal_password: true,
    });

    if (result === undefined) {
      throw new Error('Expected init to return a result');
    }

    const rendered = renderResult(result, false);

    expect(rendered).toContain('.db-snapshots.json');
    expect(rendered).toContain('version control');

    const connection = loadConfig(configPath()).connections['local'];

    if (connection === undefined) {
      throw new Error('Expected local Connection in config');
    }

    expect(connection.password).toEqual('s3"cret!');

    let optionsFileContent = '';

    await mysqlDriver.withCredentials(connection, async (credentials) => {
      const extraFileArg = credentials.args.find((arg) =>
        arg.startsWith('--defaults-extra-file='),
      );

      if (extraFileArg === undefined) {
        throw new Error('Expected --defaults-extra-file argument');
      }

      const filePath = extraFileArg.slice('--defaults-extra-file='.length);
      optionsFileContent = fs.readFileSync(filePath, 'utf8');
    });

    expect(optionsFileContent).toEqual('[client]\npassword="s3\\"cret!"\n');
  });

  test('CLI writes a literal password directly and warns to keep .db-snapshots.json out of version control', async () => {
    let output = '';
    const decoder = new TextDecoder();

    const proc = Bun.spawn(['bun', ENTRYPOINT, 'init', '--no-color'], {
      cwd: root,
      env: { ...process.env, NO_COLOR: '1' },
      terminal: {
        cols: 120,
        rows: 24,
        data(_terminal, chunk) {
          output += decoder.decode(chunk);
        },
      },
    });

    async function waitForPrompt(text: string): Promise<void> {
      const deadline = Date.now() + PROMPT_TIMEOUT_MS;

      while (!output.includes(text) && Date.now() < deadline) {
        await Bun.sleep(PROMPT_POLL_INTERVAL_MS);
      }

      expect(output).toContain(text);
    }

    const steps: Array<[string, string]> = [
      ['Connection name:', '\r'],
      ['Host:', '\r'],
      ['Port:', '\r'],
      ['User:', '\r'],
      [
        'Password (leave empty for none, or type a ${VAR} reference):',
        's3cret!\r',
      ],
      ['Database:', 'app\r'],
    ];

    for (const [prompt, reply] of steps) {
      await waitForPrompt(prompt);
      proc.terminal?.write(reply);
    }

    const exitCode = await proc.exited;

    expect(exitCode).toBe(0);
    expect(output).toContain(`Config written: ${configPath()}`);
    expect(output).toContain(
      'Warning: A literal password was written to .db-snapshots.json. Keep .db-snapshots.json out of version control.',
    );
    expect(loadConfig(configPath()).connections['local']?.password).toEqual(
      's3cret!',
    );
  });
});
