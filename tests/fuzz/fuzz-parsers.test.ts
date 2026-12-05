import { describe, expect, spyOn, test } from 'bun:test';

import { fuzz } from '../../src/fuzz/fuzz-parsers';
import { UserError } from '../../src/utils/exceptions';
import * as loadConfigModule from '../../src/utils/load-config';

describe('fuzz/fuzz-parsers', () => {
  test('exercises valid Snapshot Header and Connection config inputs cleanly', () => {
    const validInputs = [
      '-- db-snapshots: driver=mysql connection=local created=2026-10-31T21:30:45Z',
      '-- db-snapshots: driver=pgsql connection=staging created=2026-10-31T21:30:45Z\r\nSELECT 1;\r\n',
      JSON.stringify({
        $schema: './db-snapshots.schema.json',
        default_connection: 'local',
        storage: 'snapshots',
        connections: {
          local: {
            driver: 'mysql',
            host: '127.0.0.1',
            port: 3306,
            user: 'root',
            password: '${DB_PASSWORD}',
            database: 'app',
          },
        },
      }),
    ];

    for (const input of validInputs) {
      expect(() => fuzz(Buffer.from(input, 'utf8'))).not.toThrow();
    }
  });

  test('handles malformed, binary, and adversarial inputs without crashing', () => {
    const malformedInputs = [
      new Uint8Array(),
      Buffer.from([0xff, 0xfe, 0x00, 0x80, 0xc3, 0x28]),
      Buffer.from(
        '\0\r\n-- db-snapshots: driver=mysql connection=\0 created=0\n',
      ),
      Buffer.from(
        '-- db-snapshots: driver=mysql connection=local created=not-a-date\nSELECT 1;',
      ),
      Buffer.from('{ "connections": '),
      Buffer.from('{"__proto__":{"polluted":true},"connections":{}}'),
      Buffer.from(
        '{"connections":{"local":{"driver":"mysql","toString":"bad","port":true}}}',
      ),
      Buffer.from('x'.repeat(8192)),
    ];

    for (const input of malformedInputs) {
      expect(() => fuzz(input)).not.toThrow();
    }
  });

  test('rethrows unexpected errors that are not config_invalid UserErrors', () => {
    const parseSpy = spyOn(loadConfigModule, 'parseConfig').mockImplementation(
      () => {
        throw new TypeError('unexpected parser crash');
      },
    );

    try {
      expect(() => fuzz(Buffer.from('{}'))).toThrow(TypeError);

      parseSpy.mockImplementation(() => {
        throw new UserError('unexpected user error code', 'config_not_found');
      });
      expect(() => fuzz(Buffer.from('{}'))).toThrow(UserError);
    } finally {
      parseSpy.mockRestore();
    }
  });
});
