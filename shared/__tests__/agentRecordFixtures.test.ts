import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { RecordError, validateRecord } from '../agentRecord';

// The same fixtures run against remote/pp_outbox.py's validate_record
// (remote/test_pp_outbox.py), so both sides accept and refuse the same records.

const dir = join(__dirname, 'fixtures', 'records');
const load = (kind: string): [string, unknown][] =>
  readdirSync(join(dir, kind))
    .filter((f) => f.endsWith('.json'))
    .map((f) => [f, JSON.parse(readFileSync(join(dir, kind, f), 'utf-8'))]);

describe('record fixtures (TypeScript validator)', () => {
  it.each(load('valid'))('accepts %s', (_name, record) => {
    expect(() => validateRecord(record)).not.toThrow();
  });
  it.each(load('invalid'))('refuses %s', (_name, record) => {
    expect(() => validateRecord(record)).toThrow(RecordError);
  });
});
