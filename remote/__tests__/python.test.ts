import { spawnSync } from 'child_process';
import { join } from 'path';
import { describe, expect, it } from 'vitest';

// remote/pp_outbox.py runs on users' GPU servers. Its own unittest suite
// (remote/test_pp_outbox.py) shares the record fixtures with the TypeScript
// validator; run it here so CI covers both sides.

const python = ['python3', 'python'].find((cmd) => spawnSync(cmd, ['--version']).status === 0);

describe.skipIf(!python)('remote/pp_outbox.py', () => {
  it('passes its unittest suite', () => {
    const r = spawnSync(python!, ['-m', 'unittest', 'discover', '-s', join(__dirname, '..'), '-p', 'test_*.py'], {
      encoding: 'utf-8',
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    });
    expect(r.stderr).toMatch(/\nOK/);
    expect(r.status).toBe(0);
  }, 60_000);
});
