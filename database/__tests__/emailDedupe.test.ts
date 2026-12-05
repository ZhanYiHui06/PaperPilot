import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Email } from '../../shared/types';
import { cleanupTempDirs, createTempUserDataDir, initTestDb, type DbModule } from './helpers';

vi.mock('electron', () => ({
  app: {
    getPath: (name: string): string => {
      const dir = process.env.PAPER_TEST_USERDATA;
      if (!dir) throw new Error(`app.getPath('${name}') called before PAPER_TEST_USERDATA was set`);
      return dir;
    },
    getName: () => 'paperpilot',
    getVersion: () => '0.0.0-test',
    isPackaged: false,
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (plain: string) => Buffer.from(plain, 'utf-8'),
    decryptString: (cipher: Buffer) => cipher.toString('utf-8'),
  },
  ipcMain: { handle: () => undefined, on: () => undefined, removeHandler: () => undefined },
}));

interface Envelope {
  subject: string;
  sender: string;
  receivedAt: string;
  messageId: string | null;
}

/**
 * The dedupe decision order used by the IMAP sync in electron/ipc/email.ts:
 * Message-ID first, then the (subject, sender, received_at) natural key, and
 * only otherwise insert. A natural-key hit backfills a missing Message-ID.
 */
function syncEnvelope(
  db: DbModule,
  projectId: string,
  env: Envelope,
): { action: 'existing' | 'backfilled' | 'inserted'; email: Email } {
  if (env.messageId) {
    const existing = db.findEmailByMessageId(projectId, env.messageId);
    if (existing) return { action: 'existing', email: existing };
  }

  const byKey = db.findEmailByNaturalKey(projectId, env.subject, env.sender, env.receivedAt);
  if (byKey) {
    if (env.messageId && !byKey.message_id) {
      return { action: 'backfilled', email: db.updateEmail(byKey.id, { message_id: env.messageId }) };
    }
    return { action: 'existing', email: byKey };
  }

  const email = db.insertEmail({
    project_id: projectId,
    subject: env.subject,
    sender: env.sender,
    received_at: env.receivedAt,
    message_id: env.messageId,
  });
  return { action: 'inserted', email };
}

let dbModule: DbModule | null = null;
let userDataDir = '';

beforeEach(() => {
  userDataDir = createTempUserDataDir();
});

afterEach(() => {
  dbModule?.getDatabase().close();
  dbModule = null;
  cleanupTempDirs();
});

describe('findEmailByMessageId', () => {
  it('finds a stored email by Message-ID, scoped to the project', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P1' });
    const other = dbModule.createProject({ title: 'P2' });
    const saved = dbModule.insertEmail({
      project_id: project.id,
      subject: 'Decision on submission',
      sender: 'chair@conf.org',
      received_at: '2026-01-01T00:00:00.000Z',
      message_id: '<abc@conf.org>',
    });

    expect(dbModule.findEmailByMessageId(project.id, '<abc@conf.org>')?.id).toBe(saved.id);
    expect(dbModule.findEmailByMessageId(other.id, '<abc@conf.org>')).toBeNull();
    expect(dbModule.findEmailByMessageId(project.id, '<missing@conf.org>')).toBeNull();
  });

  it('does not match rows whose message_id is NULL', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P1' });
    dbModule.insertEmail({
      project_id: project.id,
      subject: 'Decision on submission',
      sender: 'chair@conf.org',
      received_at: '2026-01-01T00:00:00.000Z',
    });

    expect(dbModule.findEmailByMessageId(project.id, '')).toBeNull();
  });
});

describe('findEmailByNaturalKey', () => {
  it('matches on project + subject + sender + received_at only', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P1' });
    const other = dbModule.createProject({ title: 'P2' });
    const saved = dbModule.insertEmail({
      project_id: project.id,
      subject: 'Decision on submission',
      sender: 'chair@conf.org',
      received_at: '2026-01-01T00:00:00.000Z',
    });

    expect(
      dbModule.findEmailByNaturalKey(project.id, 'Decision on submission', 'chair@conf.org', '2026-01-01T00:00:00.000Z')?.id,
    ).toBe(saved.id);
    // any single field differing means "not the same email"
    expect(
      dbModule.findEmailByNaturalKey(project.id, 'Decision on submission', 'chair@conf.org', '2026-01-02T00:00:00.000Z'),
    ).toBeNull();
    expect(
      dbModule.findEmailByNaturalKey(project.id, 'Reviewer comments', 'chair@conf.org', '2026-01-01T00:00:00.000Z'),
    ).toBeNull();
    expect(
      dbModule.findEmailByNaturalKey(project.id, 'Decision on submission', 'reviewer@conf.org', '2026-01-01T00:00:00.000Z'),
    ).toBeNull();
    expect(
      dbModule.findEmailByNaturalKey(other.id, 'Decision on submission', 'chair@conf.org', '2026-01-01T00:00:00.000Z'),
    ).toBeNull();
  });
});

describe('sync dedupe decisions', () => {
  it('never stores the same Message-ID twice', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P1' });
    const env: Envelope = {
      subject: 'Decision on submission',
      sender: 'chair@conf.org',
      receivedAt: '2026-01-01T00:00:00.000Z',
      messageId: '<abc@conf.org>',
    };

    expect(syncEnvelope(dbModule, project.id, env).action).toBe('inserted');
    const second = syncEnvelope(dbModule, project.id, env);

    expect(second.action).toBe('existing');
    expect(dbModule.listEmails(project.id)).toHaveLength(1);
  });

  it('falls back to the natural key when the envelope has no Message-ID', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P1' });
    const env: Envelope = {
      subject: 'Decision on submission',
      sender: 'chair@conf.org',
      receivedAt: '2026-01-01T00:00:00.000Z',
      messageId: null,
    };

    expect(syncEnvelope(dbModule, project.id, env).action).toBe('inserted');
    expect(syncEnvelope(dbModule, project.id, env).action).toBe('existing');
    expect(dbModule.listEmails(project.id)).toHaveLength(1);
  });

  it('backfills the Message-ID on a natural-key hit and then dedupes by it', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P1' });
    const base = {
      subject: 'Decision on submission',
      sender: 'chair@conf.org',
      receivedAt: '2026-01-01T00:00:00.000Z',
    };

    syncEnvelope(dbModule, project.id, { ...base, messageId: null });
    const backfilled = syncEnvelope(dbModule, project.id, { ...base, messageId: '<abc@conf.org>' });

    expect(backfilled.action).toBe('backfilled');
    expect(backfilled.email.message_id).toBe('<abc@conf.org>');
    expect(dbModule.findEmailByMessageId(project.id, '<abc@conf.org>')?.id).toBe(backfilled.email.id);

    // a later poll that only carries the Message-ID still resolves to the same row
    expect(syncEnvelope(dbModule, project.id, { ...base, messageId: '<abc@conf.org>' }).action).toBe('existing');
    expect(dbModule.listEmails(project.id)).toHaveLength(1);
  });

  it('stores genuinely different messages separately', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P1' });
    const base = {
      subject: 'Decision on submission',
      sender: 'chair@conf.org',
      messageId: null,
    };

    syncEnvelope(dbModule, project.id, { ...base, receivedAt: '2026-01-01T00:00:00.000Z' });
    syncEnvelope(dbModule, project.id, { ...base, receivedAt: '2026-01-02T00:00:00.000Z' });
    syncEnvelope(dbModule, project.id, {
      ...base,
      subject: 'Reviewer comments',
      receivedAt: '2026-01-01T00:00:00.000Z',
    });

    expect(dbModule.listEmails(project.id)).toHaveLength(3);
  });

  it('replaces instead of duplicating when the same row id is inserted twice', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P1' });
    const email = {
      id: 'fixed-id',
      project_id: project.id,
      subject: 'Decision on submission',
      sender: 'chair@conf.org',
      received_at: '2026-01-01T00:00:00.000Z',
    };

    dbModule.insertEmail(email);
    dbModule.insertEmail({ ...email, subject: 'Decision on submission (updated)' });

    const stored = dbModule.listEmails(project.id);
    expect(stored).toHaveLength(1);
    expect(stored[0].subject).toBe('Decision on submission (updated)');
  });

  it('updateEmail writes message_id and is a no-op without fields', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P1' });
    const saved = dbModule.insertEmail({
      project_id: project.id,
      subject: 'Decision on submission',
      sender: 'chair@conf.org',
      received_at: '2026-01-01T00:00:00.000Z',
    });

    expect(dbModule.updateEmail(saved.id, {}).message_id).toBeNull();
    expect(dbModule.updateEmail(saved.id, { message_id: '<abc@conf.org>' }).message_id).toBe('<abc@conf.org>');
    expect(dbModule.getEmailById(saved.id)?.message_id).toBe('<abc@conf.org>');
  });
});
