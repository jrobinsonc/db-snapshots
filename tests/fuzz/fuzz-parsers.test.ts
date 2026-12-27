import { describe, expect, spyOn, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

import { fuzz } from '../../src/fuzz/fuzz-parsers';
import { UserError } from '../../src/utils/exceptions';
import * as loadConfigModule from '../../src/utils/load-config';

const CORPUS_DIR = path.join(import.meta.dir, 'corpus');
const OVERSIZED_INPUT_BYTES = 8192;

describe('fuzz/fuzz-parsers', () => {
  test('exercises every shared seed corpus file and CRLF Snapshot Header cleanly', () => {
    const entries = fs.readdirSync(CORPUS_DIR);

    expect(entries.length).toBeGreaterThan(0);

    for (const entry of entries) {
      const content = fs.readFileSync(path.join(CORPUS_DIR, entry));

      expect(() => fuzz(content)).not.toThrow();
    }

    expect(() =>
      fuzz(
        Buffer.from(
          '-- db-snapshots: driver=pgsql connection=staging created=2026-10-31T21:30:45Z\r\nSELECT 1;\r\n',
        ),
      ),
    ).not.toThrow();
  });

  test('handles malformed, binary, and adversarial inputs without crashing', () => {
    const malformedInputs = [
      new Uint8Array(),
      Buffer.from('\xff\xfe\0\x80\xc3(', 'binary'),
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
      Buffer.from('x'.repeat(OVERSIZED_INPUT_BYTES)),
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
