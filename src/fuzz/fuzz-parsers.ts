import { UserError } from '../utils/exceptions';
import { parseConfig } from '../utils/load-config';
import {
  formatSnapshotHeader,
  parseSnapshotHeader,
} from '../utils/snapshot-header';

function fuzzSnapshotHeader(line: string): void {
  const header = parseSnapshotHeader(line);

  if (header !== undefined) {
    formatSnapshotHeader(header);
  }
}

function fuzzConnectionConfig(content: string): void {
  try {
    parseConfig(content);
  } catch (error) {
    if (!(error instanceof UserError) || error.code !== 'config_invalid') {
      throw error;
    }
  }
}

/**
 * Jazzer.js synchronous fuzz target exercising Snapshot Header parsing and
 * Connection configuration parsing against arbitrary byte inputs.
 *
 * @param data - Raw fuzzer input bytes.
 */
export function fuzz(data: Uint8Array): void {
  const text = Buffer.from(data).toString('utf8');

  fuzzSnapshotHeader(text);

  if (text.includes('\n')) {
    fuzzSnapshotHeader(text.slice(0, text.indexOf('\n')));
  }

  fuzzConnectionConfig(text);
}
