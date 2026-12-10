// Remote GPU servers: bindings, the manifest pushed to them, and one sync —
// pull pending records, apply each through applyRecord, tell the server what
// happened, push a fresh manifest.
//
// Everything the server sends is untrusted input: at most 500 records of at
// most 1 MB each, names must be UUID file names, and a server may only write to
// the projects the user bound it to. The ssh side lives in electron/remote; here
// it is an OutboxTransport, so tests can drive pp_outbox.py directly.

import { RECORD_FORMAT_VERSION, RecordError } from '../shared/agentRecord';
import type {
  RemoteConflict,
  RemoteServer,
  RemoteServerInput,
  RemoteSyncResult,
} from '../shared/types';
import { getAgentConfig, getDatabase, getExperiment, getProject, listExperiments } from './db';
import { applyRecord, ExperimentConflictError } from './records';

/** Record format versions this PaperPilot applies. */
export const ACCEPTED_FORMAT_VERSIONS: [number, number] = [RECORD_FORMAT_VERSION, RECORD_FORMAT_VERSION];

const RECORD_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$/;
const MAX_RECORDS = 500;
const MAX_RECORD_CHARS = 1024 * 1024;

/** One pp-outbox command run on the server; resolves with its stdout. */
export interface OutboxTransport {
  run(command: '_export' | '_ack' | '_manifest' | '_version', stdin?: string): Promise<string>;
}

// ─── Servers ───

/** ssh destination: an alias or user@host[:port-less]. Never starts with "-" (an ssh option). */
export function checkSshTarget(target: string): string {
  const t = target.trim();
  if (!/^[A-Za-z0-9_.@\-[\]:%]+$/.test(t) || t.startsWith('-')) {
    throw new Error('SSH 主机只能是 ~/.ssh/config 里的别名，或 user@host 这样的地址，不能有空格，也不能以 - 开头。');
  }
  return t;
}

/** The Python command goes into the remote command line, so only a plain path is allowed. */
export function checkPython(python: string | undefined): string {
  const p = (python ?? 'python3').trim() || 'python3';
  if (!/^[A-Za-z0-9_./~+-]+$/.test(p) || p.startsWith('-')) {
    throw new Error('Python 命令只能是 python3 或一个路径，例如 /opt/conda/bin/python。');
  }
  return p;
}

function mapServer(row: Record<string, unknown>): RemoteServer {
  let projects: string[] = [];
  try {
    const parsed = JSON.parse(String(row.project_ids ?? '[]'));
    if (Array.isArray(parsed)) projects = parsed.map(String);
  } catch {
    projects = [];
  }
  return {
    id: row.id as string,
    name: row.name as string,
    ssh_target: row.ssh_target as string,
    python: row.python as string,
    project_ids: projects,
    push_manifest: row.push_manifest === 1,
    enabled: row.enabled === 1,
    installed_version: (row.installed_version as string) ?? null,
    last_sync_at: (row.last_sync_at as string) ?? null,
    last_error: (row.last_error as string) ?? null,
    waiting_newer: Number(row.waiting_newer ?? 0),
    created_at: row.created_at as string,
  };
}

export function listRemoteServers(): RemoteServer[] {
  return (getDatabase().prepare('SELECT * FROM remote_servers ORDER BY created_at').all() as Record<string, unknown>[]).map(
    mapServer,
  );
}

export function getRemoteServer(id: string): RemoteServer | null {
  const row = getDatabase().prepare('SELECT * FROM remote_servers WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? mapServer(row) : null;
}

export function saveRemoteServer(input: RemoteServerInput, id?: string): RemoteServer {
  const name = input.name.trim();
  if (!name || name.length > 60) throw new Error('名称不能为空，最多 60 个字符。');
  const target = checkSshTarget(input.ssh_target);
  const python = checkPython(input.python);
  const projects = [...new Set(input.project_ids)].filter((p) => getProject(p));
  const db = getDatabase();
  if (id) {
    if (!getRemoteServer(id)) throw new Error('服务器不存在');
    db.prepare(
      `UPDATE remote_servers SET name = ?, ssh_target = ?, python = ?, project_ids = ?, push_manifest = ?, enabled = ? WHERE id = ?`,
    ).run(name, target, python, JSON.stringify(projects), input.push_manifest === false ? 0 : 1, input.enabled === false ? 0 : 1, id);
    return getRemoteServer(id)!;
  }
  const newId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO remote_servers (id, name, ssh_target, python, project_ids, push_manifest, enabled) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(newId, name, target, python, JSON.stringify(projects), input.push_manifest === false ? 0 : 1, input.enabled === false ? 0 : 1);
  return getRemoteServer(newId)!;
}

/** Unbinding leaves the server's files alone; applied changes stay (and stay undoable). */
export function deleteRemoteServer(id: string): void {
  const db = getDatabase();
  db.transaction(() => {
    db.prepare("DELETE FROM remote_conflicts WHERE server_id = ? AND status = 'open'").run(id);
    db.prepare('DELETE FROM remote_servers WHERE id = ?').run(id);
  })();
}

export function setInstalledVersion(id: string, version: string): void {
  getDatabase().prepare('UPDATE remote_servers SET installed_version = ? WHERE id = ?').run(version, id);
}

function recordSyncState(id: string, error: string | null, waitingNewer: number): void {
  getDatabase()
    .prepare(
      "UPDATE remote_servers SET last_sync_at = datetime('now', 'localtime'), last_error = ?, waiting_newer = ? WHERE id = ?",
    )
    .run(error, waitingNewer, id);
}

// ─── Manifest ───

/**
 * The only data that goes from this machine to the server: names and IDs of
 * the bound projects and their experiments, with each experiment's status,
 * result columns and version. No result values, notes or emails.
 */
export function buildManifest(server: RemoteServer, generatedAt = new Date()): Record<string, unknown> {
  const projects = server.project_ids
    .map((id) => getProject(id))
    .filter((p): p is NonNullable<typeof p> => p !== null)
    .map((p) => ({
      id: p.id,
      title: p.title,
      phase: p.phase,
      target_venue: p.target_venue,
      experiments: listExperiments(p.id).map((e) => {
        const m = e.metrics as { metric_names?: unknown } | null;
        return {
          id: e.id,
          name: e.name,
          type: e.experiment_type,
          status: e.status,
          metric_names: Array.isArray(m?.metric_names) ? m.metric_names.map(String) : null,
          updated_at: e.updated_at,
        };
      }),
    }));
  return {
    generated_at: generatedAt.toISOString(),
    server_name: server.name,
    accepted_format_versions: ACCEPTED_FORMAT_VERSIONS,
    projects,
  };
}

// ─── Conflicts ───

export function listRemoteConflicts(projectId?: string): RemoteConflict[] {
  const rows = getDatabase()
    .prepare(
      `SELECT c.*, COALESCE(s.name, '已解绑的服务器') AS server_name FROM remote_conflicts c
       LEFT JOIN remote_servers s ON s.id = c.server_id
       WHERE c.status = 'open' ${projectId ? 'AND c.project_id = ?' : ''}
       ORDER BY c.created_at`,
    )
    .all(...(projectId ? [projectId] : [])) as RemoteConflict[];
  return rows;
}

/**
 * The user picked a side. 'remote' applies the server's change on top of the
 * current version; 'local' keeps PaperPilot's. The server hears the outcome on
 * the next sync.
 */
export function resolveRemoteConflict(recordId: string, choice: 'remote' | 'local'): RemoteConflict['status'] {
  const db = getDatabase();
  const row = db.prepare("SELECT * FROM remote_conflicts WHERE record_id = ? AND status = 'open'").get(recordId) as
    | { record_json: string; experiment_id: string | null }
    | undefined;
  if (!row) throw new Error('这条冲突已经处理过了');
  let status: RemoteConflict['status'] = 'discarded';
  if (choice === 'remote') {
    const record = JSON.parse(row.record_json) as Record<string, unknown>;
    const current = row.experiment_id ? getExperiment(row.experiment_id) : null;
    if (!current) throw new Error('这个实验已经不存在了，只能保留 PaperPilot 的版本');
    delete record.base_record_id;
    record.base_updated_at = current.updated_at;
    applyRecord(record);
    status = 'applied';
  }
  db.prepare(
    "UPDATE remote_conflicts SET status = ?, resolved_at = datetime('now', 'localtime') WHERE record_id = ?",
  ).run(status, recordId);
  return status;
}

// ─── Sync ───

interface ExportedRecord {
  name: string;
  text?: string;
  error?: string;
}

function parseExport(stdout: string): { records: ExportedRecord[]; toolVersion: string | null } {
  let data: unknown;
  try {
    data = JSON.parse(stdout);
  } catch {
    throw new Error('服务器上的 pp-outbox 返回了无法识别的内容。请在设置里重新安装。');
  }
  const records = (data as { records?: unknown })?.records;
  if (!Array.isArray(records)) throw new Error('服务器上的 pp-outbox 返回了无法识别的内容。请在设置里重新安装。');
  const version = (data as { tool_version?: unknown }).tool_version;
  return {
    records: records
      .slice(0, MAX_RECORDS)
      .filter((r): r is ExportedRecord => typeof r === 'object' && r !== null && typeof (r as ExportedRecord).name === 'string'),
    toolVersion: typeof version === 'string' && /^[0-9A-Za-z.+-]{1,20}$/.test(version) ? version : null,
  };
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Which project a record would touch, if it is well formed enough to tell. */
function targetProject(record: Record<string, unknown>): string | null {
  if (record.op === 'create_experiment') return typeof record.project_id === 'string' ? record.project_id : null;
  if (typeof record.experiment_id === 'string') return getExperiment(record.experiment_id)?.project_id ?? null;
  return null;
}

export async function syncServer(server: RemoteServer, transport: OutboxTransport): Promise<RemoteSyncResult> {
  const result: RemoteSyncResult = {
    server_id: server.id,
    applied: 0,
    duplicates: 0,
    rejected: 0,
    held: 0,
    waiting_newer: 0,
    paused: 0,
    error: null,
  };
  const done: string[] = [];
  const rejected: { name: string; reason: string }[] = [];
  const held: { name: string; reason: string }[] = [];
  const db = getDatabase();
  const bound = new Set(server.project_ids);
  // The same switch as for local agents: off means nothing an agent wrote is applied.
  const writesAllowed = getAgentConfig().allow_writes;

  try {
    const exported = parseExport(await transport.run('_export'));
    if (exported.toolVersion && exported.toolVersion !== server.installed_version) {
      setInstalledVersion(server.id, exported.toolVersion);
    }

    for (const item of exported.records) {
      const name = item.name;
      if (!RECORD_FILE.test(name)) continue;
      const reject = (reason: string): void => {
        rejected.push({ name, reason });
        result.rejected++;
      };
      if (item.error || typeof item.text !== 'string') {
        reject(item.error ?? '读不到这条记录');
        continue;
      }
      if (item.text.length > MAX_RECORD_CHARS) {
        reject('记录超过 1 MB');
        continue;
      }
      let record: unknown;
      try {
        record = JSON.parse(item.text);
      } catch {
        reject('不是合法的 JSON');
        continue;
      }
      if (!isObj(record)) {
        reject('记录必须是 JSON 对象');
        continue;
      }
      if (record.record_id !== name.slice(0, -5)) {
        reject('文件名和 record_id 对不上');
        continue;
      }
      const version = record.format_version;
      if (typeof version === 'number' && version > ACCEPTED_FORMAT_VERSIONS[1]) {
        // Left on the server untouched until PaperPilot is updated.
        result.waiting_newer++;
        continue;
      }
      const open = db
        .prepare("SELECT status FROM remote_conflicts WHERE record_id = ?")
        .get(record.record_id) as { status: string } | undefined;
      if (open?.status === 'open') {
        held.push({ name, reason: '和 PaperPilot 里的改动冲突，等用户处理' });
        result.held++;
        continue;
      }
      if (!writesAllowed) {
        result.paused++;
        continue;
      }

      // The server names itself only through its binding, never through the record.
      const src = isObj(record.source) ? record.source : {};
      record.source = {
        ...src,
        host: server.name,
        session_id: `${server.id.slice(0, 8)}:${typeof src.session_id === 'string' ? src.session_id.slice(0, 100) : 'cli'}`,
      };

      const project = targetProject(record);
      if (project && !bound.has(project)) {
        reject(`这台服务器没有绑定这个项目（${project}），请在 PaperPilot 的「设置 → 远程服务器」里绑定后重试。`);
        continue;
      }

      try {
        const applied = applyRecord(record);
        if (applied.status === 'duplicate') result.duplicates++;
        else result.applied++;
        done.push(name);
      } catch (e) {
        if (e instanceof ExperimentConflictError) {
          db.prepare(
            `INSERT OR IGNORE INTO remote_conflicts (record_id, server_id, file_name, experiment_id, project_id, record_json)
             VALUES (?, ?, ?, ?, ?, ?)`,
          ).run(record.record_id, server.id, name, e.current.id, e.current.project_id, JSON.stringify(record));
          held.push({ name, reason: '和 PaperPilot 里的改动冲突，等用户处理' });
          result.held++;
        } else if (e instanceof RecordError) {
          reject(e.message);
        } else {
          // Busy database or the like: stop here, the rest stays pending for next time.
          throw e;
        }
      }
    }
  } catch (e) {
    result.error = e instanceof Error ? e.message : String(e);
  }

  // Manifest first, then the ack: an experiment the server just created never
  // drops out of its view (no longer pending, not yet in the manifest).
  if (server.push_manifest && !result.error) {
    try {
      await transport.run('_manifest', JSON.stringify(buildManifest(server)));
    } catch (e) {
      result.error = `没能把项目快照推到服务器：${e instanceof Error ? e.message : String(e)}`;
    }
  }

  // Outcomes of conflicts the user resolved since the last sync.
  const resolved = db
    .prepare("SELECT record_id, file_name, status FROM remote_conflicts WHERE server_id = ? AND status != 'open' AND acked = 0")
    .all(server.id) as { record_id: string; file_name: string; status: string }[];
  for (const r of resolved) {
    if (r.status === 'applied') done.push(r.file_name);
    else rejected.push({ name: r.file_name, reason: '用户在 PaperPilot 里选择保留本地版本，这条改动没有导入。' });
  }

  if (done.length || rejected.length || held.length) {
    try {
      await transport.run('_ack', JSON.stringify({ done, rejected, held }));
      const mark = db.prepare('UPDATE remote_conflicts SET acked = 1 WHERE record_id = ?');
      db.transaction(() => resolved.forEach((r) => mark.run(r.record_id)))();
    } catch (e) {
      // Applied records are safe: next sync sees them again, finds them in
      // inbox_applied and acks them then.
      result.error ??= `已导入，但没能通知服务器：${e instanceof Error ? e.message : String(e)}`;
    }
  }

  recordSyncState(server.id, result.error, result.waiting_newer);
  return result;
}
