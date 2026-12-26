import { describe, expect, test } from 'bun:test';
import { defaultExec, EXIT_FAILURE } from '../scripts/release-utils';

describe('defaultExec', () => {
  for (const inheritStdio of [false, true]) {
    test(`reports failure when a signal ends the process (inheritStdio: ${inheritStdio})`, () => {
      const result = defaultExec(['sh', '-c', 'kill -TERM $$'], {
        inheritStdio,
      });

      expect(result.exitCode).toBe(EXIT_FAILURE);
    });
  }
});
