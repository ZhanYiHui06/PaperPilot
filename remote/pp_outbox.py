#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""pp-outbox: PaperPilot's outbox on a remote (GPU) server.

Agents and training scripts on this server record experiments here; PaperPilot
on the user's own computer pulls the records over the user's SSH and applies
them. Nothing listens on the network and nothing here needs credentials: the
server only ever holds files in ~/.paperpilot.

    pp-outbox mcp                         MCP server over stdio, for agents
    pp-outbox projects                    projects PaperPilot shared with this server
    pp-outbox experiments --project ID    experiments of one project
    pp-outbox create --project ID --name NAME [--type ablation] [--method M --metrics acc=0.91,f1=0.87]
    pp-outbox add-result --experiment ID --method NAME --metrics acc=0.912,f1=0.874
    pp-outbox set --experiment ID [--status done] [--notes TEXT]
    pp-outbox status                      what is waiting, imported, held or rejected

Layout (PAPERPILOT_HOME, default ~/.paperpilot):
    manifest.json        names and IDs PaperPilot pushed here (no results, no notes)
    outbox/tmp/          a record being written
    outbox/pending/      written, waiting for PaperPilot to pull
    outbox/held/         pulled, waiting for the user to resolve a conflict
    outbox/done/         applied by PaperPilot
    outbox/rejected/     refused by PaperPilot, with <record>.reason.txt

Records are written to tmp/ and renamed into pending/, so PaperPilot never sees
half a file. Standard library only; Python 3.6 or newer.
"""

from __future__ import print_function

import argparse
import datetime
import io
import json
import os
import re
import socket
import sys
import uuid

TOOL_VERSION = "1.0.0"
FORMAT_VERSION = 1
SERVER_NAME = "paperpilot-outbox"

EXPERIMENT_TYPES = ["comparison", "ablation", "sensitivity", "other"]
EXPERIMENT_STATUSES = ["planned", "running", "done", "failed"]
LIMITS = {
    "name": 200,
    "shortText": 200,
    "notes": 20000,
    "metricNames": 50,
    "methods": 500,
    "cell": 100,
    "jsonBytes": 50000,
}
MAX_RECORD_BYTES = 1024 * 1024
UUID_FILE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$")
DIRS = ("tmp", "pending", "held", "done", "rejected")


class RecordError(Exception):
    """A record PaperPilot would refuse; the message says what to do instead."""


# ─── Paths ───────────────────────────────────────────────────────────────


def home():
    return os.path.expanduser(os.environ.get("PAPERPILOT_HOME") or "~/.paperpilot")


def outbox(sub=""):
    return os.path.join(home(), "outbox", sub) if sub else os.path.join(home(), "outbox")


def ensure_dirs():
    for d in DIRS:
        path = outbox(d)
        if not os.path.isdir(path):
            os.makedirs(path)


def now_iso():
    return datetime.datetime.now().replace(microsecond=0).isoformat()


# ─── Validation (mirrors shared/agentRecord.ts; both run the same fixtures) ───


def _is_obj(v):
    return isinstance(v, dict)


def _text(v, field, max_len, required=False):
    if v is None:
        if required:
            raise RecordError("缺少 {}".format(field) if v is None else "{} 不能为空".format(field))
        return v
    if not isinstance(v, str):
        raise RecordError("{} 必须是字符串".format(field))
    s = v.strip()
    if required and not s:
        raise RecordError("{} 不能为空".format(field))
    if len(s) > max_len:
        raise RecordError("{} 太长了（最多 {} 个字符）".format(field, max_len))
    return s


def _cell(v, where):
    if isinstance(v, bool):
        raise RecordError("{} 必须是数字或字符串".format(where))
    if isinstance(v, (int, float)):
        if v != v or v in (float("inf"), float("-inf")):
            raise RecordError("{} 必须是数字或字符串".format(where))
        return _num_text(v)
    if not isinstance(v, str):
        raise RecordError("{} 必须是数字或字符串".format(where))
    if len(v) > LIMITS["cell"]:
        raise RecordError("{} 太长了".format(where))
    return v.strip()


def _num_text(v):
    """Number to text the way JavaScript's String(n) does for ordinary values."""
    if isinstance(v, int):
        return str(v)
    if v == int(v) and abs(v) < 1e21:
        return str(int(v))
    return repr(v)


def _metric_names(v, field):
    if not isinstance(v, list) or len(v) == 0:
        raise RecordError("{} 必须是非空数组".format(field))
    if len(v) > LIMITS["metricNames"]:
        raise RecordError("{} 最多 {} 列".format(field, LIMITS["metricNames"]))
    names = [_cell(n, "{}[{}]".format(field, i)) for i, n in enumerate(v)]
    if any(not n for n in names):
        raise RecordError("{} 里不能有空的指标名".format(field))
    if len(set(names)) != len(names):
        raise RecordError("{} 里有重复的指标名".format(field))
    return names


def _method_rows(v, width, field):
    if not isinstance(v, list) or len(v) == 0:
        raise RecordError("{} 必须是非空数组".format(field))
    if len(v) > LIMITS["methods"]:
        raise RecordError("{} 最多 {} 行".format(field, LIMITS["methods"]))
    rows = []
    for i, row in enumerate(v):
        if not _is_obj(row):
            raise RecordError("{}[{}] 必须是 {{ name, values }}".format(field, i))
        name = _text(row.get("name"), "{}[{}].name".format(field, i), LIMITS["shortText"], True)
        values = row.get("values")
        if not isinstance(values, list):
            raise RecordError("{}[{}].values 必须是数组".format(field, i))
        if len(values) != width:
            raise RecordError(
                "{}[{}]（{}）有 {} 个数值，但表里有 {} 个指标列。每行的数值要和 metric_names 一一对应。".format(
                    field, i, name, len(values), width
                )
            )
        rows.append({"name": name, "values": [_cell(x, "{}[{}].values[{}]".format(field, i, j)) for j, x in enumerate(values)]})
    names = [r["name"] for r in rows]
    if len(set(names)) != len(names):
        raise RecordError("{} 里有重名的方法".format(field))
    return rows


def parse_results_table(v, field="results"):
    if v is None:
        return None
    if not _is_obj(v):
        raise RecordError("{} 必须是 {{ metric_names, methods }}".format(field))
    names = _metric_names(v.get("metric_names"), field + ".metric_names")
    return {"metric_names": names, "methods": _method_rows(v.get("methods"), len(names), field + ".methods")}


def _fields(v, field, creating):
    if not _is_obj(v):
        raise RecordError("{} 必须是对象".format(field))
    out = {}
    if "name" in v or creating:
        if v.get("name") is None and "name" in v and not creating:
            raise RecordError("{}.name 不能为空".format(field))
        out["name"] = _text(v.get("name"), field + ".name", LIMITS["name"], True)
    if "experiment_type" in v or creating:
        if v.get("experiment_type") not in EXPERIMENT_TYPES:
            raise RecordError("{}.experiment_type 只能是：{}".format(field, "、".join(EXPERIMENT_TYPES)))
        out["experiment_type"] = v["experiment_type"]
    for key in ("dataset", "model"):
        if key in v:
            t = _text(v[key], "{}.{}".format(field, key), LIMITS["shortText"])
            out[key] = t or None
    if "notes" in v:
        t = _text(v["notes"], field + ".notes", LIMITS["notes"])
        out["notes"] = t or None
    if "hyperparameters" in v:
        h = v["hyperparameters"]
        if h is not None and not _is_obj(h):
            raise RecordError('{}.hyperparameters 必须是对象，例如 {{"lr": 0.001}}'.format(field))
        if len(json.dumps(h, ensure_ascii=False, separators=(",", ":"))) > LIMITS["jsonBytes"]:
            raise RecordError("{}.hyperparameters 太大了".format(field))
        out["hyperparameters"] = h
    if "status" in v:
        if v["status"] not in EXPERIMENT_STATUSES:
            raise RecordError("{}.status 只能是：{}".format(field, "、".join(EXPERIMENT_STATUSES)))
        out["status"] = v["status"]
    if "results" in v:
        out["results"] = parse_results_table(v["results"], field + ".results")
    return out


def validate_record(rec):
    """Check a record and return it in canonical form, or raise RecordError."""
    if not _is_obj(rec):
        raise RecordError("记录必须是 JSON 对象")
    fv = rec.get("format_version")
    if isinstance(fv, bool) or not isinstance(fv, (int, float)) or fv != FORMAT_VERSION:
        raise RecordError(
            "记录格式版本是 {}，这个 PaperPilot 只认 {}。请更新 PaperPilot 或远端工具。".format(
                fv, FORMAT_VERSION
            )
        )
    record_id = _text(rec.get("record_id"), "record_id", LIMITS["shortText"], True)
    experiment_id = _text(rec.get("experiment_id"), "experiment_id", LIMITS["shortText"], True)
    src = rec.get("source") if _is_obj(rec.get("source")) else {}
    source = {k: _text(src.get(k), "source." + k, LIMITS["shortText"]) for k in ("host", "client", "session_id", "tool")}
    base = {"format_version": FORMAT_VERSION, "record_id": record_id, "experiment_id": experiment_id, "source": source}
    op = rec.get("op")
    if op == "create_experiment":
        base.update(
            op=op,
            project_id=_text(rec.get("project_id"), "project_id", LIMITS["shortText"], True),
            payload=_fields(rec.get("payload"), "payload", True),
        )
        return base
    if op == "update_experiment":
        payload_in = rec.get("payload")
        if not _is_obj(payload_in):
            raise RecordError("payload 必须是对象")
        payload = {}
        if "fields" in payload_in:
            f = _fields(payload_in["fields"], "payload.fields", False)
            if f:
                payload["fields"] = f
        if "append_results" in payload_in:
            a = payload_in["append_results"]
            if not _is_obj(a):
                raise RecordError("append_results 必须是 { methods, metric_names? }")
            names = _metric_names(a["metric_names"], "append_results.metric_names") if "metric_names" in a else None
            if not isinstance(a.get("methods"), list) or len(a["methods"]) == 0:
                raise RecordError("append_results.methods 必须是非空数组")
            payload["append_results"] = {"metric_names": names, "methods": a["methods"]}
        if not payload:
            raise RecordError("没有要改的内容：请至少传一个字段，或 append_results")
        base_updated = _text(rec.get("base_updated_at"), "base_updated_at", LIMITS["shortText"])
        base_record = _text(rec.get("base_record_id"), "base_record_id", LIMITS["shortText"])
        if "fields" in payload and not base_updated and not base_record:
            raise RecordError(
                "修改实验字段时必须带上 expected_updated_at（先用 get_experiment 读取实验，取它的 updated_at）。只追加结果行时可以不带。"
            )
        base.update(op=op, base_updated_at=base_updated, base_record_id=base_record, payload=payload)
        return base
    raise RecordError("不认识的操作 {}，只能是 create_experiment 或 update_experiment".format(op))


# ─── Manifest (pushed by PaperPilot) ─────────────────────────────────────


def load_manifest():
    path = os.path.join(home(), "manifest.json")
    try:
        with io.open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if _is_obj(data) else None
    except (IOError, OSError, ValueError):
        return None


def _imported_since_manifest():
    """Names in done/ that PaperPilot imported after it last pushed the
    manifest, i.e. records the manifest cannot reflect yet. Older ones are
    left out: the manifest is the truth for them (the experiment may even
    have been deleted in PaperPilot since)."""
    try:
        since = os.path.getmtime(os.path.join(home(), "manifest.json"))
    except OSError:
        since = 0
    names = set()
    folder = outbox("done")
    if os.path.isdir(folder):
        for name in os.listdir(folder):
            try:
                if UUID_FILE.match(name) and os.path.getmtime(os.path.join(folder, name)) >= since:
                    names.add(name)
            except OSError:
                pass
    return names


def manifest_experiment(manifest, experiment_id):
    for p in (manifest or {}).get("projects", []):
        for e in p.get("experiments", []):
            if e.get("id") == experiment_id:
                return p, e
    return None, None


# ─── Outbox ──────────────────────────────────────────────────────────────


def _read_records(sub):
    """Records in one outbox folder, oldest first, as (file name, record or None)."""
    folder = outbox(sub)
    if not os.path.isdir(folder):
        return []
    out = []
    for name in os.listdir(folder):
        path = os.path.join(folder, name)
        if not UUID_FILE.match(name) or os.path.islink(path) or not os.path.isfile(path):
            continue
        try:
            if os.path.getsize(path) > MAX_RECORD_BYTES:
                out.append((name, None))
                continue
            with io.open(path, "r", encoding="utf-8") as f:
                out.append((name, json.load(f)))
        except (IOError, OSError, ValueError):
            out.append((name, None))
    out.sort(key=lambda x: ((x[1] or {}).get("seq") or 0, x[0]))
    return out


def _next_seq():
    """Strictly increasing across processes on this server (flock where available)."""
    path = outbox("seq")
    with io.open(path, "a+", encoding="utf-8") as f:
        try:
            import fcntl

            fcntl.flock(f.fileno(), fcntl.LOCK_EX)
        except ImportError:
            pass
        f.seek(0)
        raw = f.read().strip()
        seq = (int(raw) if raw.isdigit() else 0) + 1
        f.seek(0)
        f.truncate()
        f.write(str(seq))
        f.flush()
        os.fsync(f.fileno())
        return seq


def write_record(rec):
    """Validate, then write tmp/ → pending/ atomically. Returns the record as written."""
    ensure_dirs()
    validate_record(rec)
    rec["seq"] = _next_seq()
    rec["created_at"] = now_iso()
    name = rec["record_id"] + ".json"
    tmp = os.path.join(outbox("tmp"), name)
    with io.open(tmp, "w", encoding="utf-8") as f:
        f.write(json.dumps(rec, ensure_ascii=False, indent=1))
        f.flush()
        os.fsync(f.fileno())
    os.rename(tmp, os.path.join(outbox("pending"), name))
    return rec


def last_own_record(experiment_id, subs=("pending", "held")):
    """The newest record this server wrote for an experiment and PaperPilot has
    not reported back on yet (pending or held), as the base for the next change.
    With subs=("done",): the newest one PaperPilot has already imported."""
    latest = None
    fresh = _imported_since_manifest() if "done" in subs else None
    for sub in subs:
        for name, rec in _read_records(sub):
            if sub == "done" and name not in fresh:
                continue
            if rec and rec.get("experiment_id") == experiment_id:
                if latest is None or (rec.get("seq") or 0) > (latest.get("seq") or 0):
                    latest = rec
    return latest


def pending_creates(subs=("pending", "held")):
    out = []
    fresh = _imported_since_manifest() if "done" in subs else None
    for sub in subs:
        for name, rec in _read_records(sub):
            if sub == "done" and name not in fresh:
                continue
            if rec and rec.get("op") == "create_experiment":
                out.append(rec)
    return out


def _source(client, session_id, tool):
    return {"host": socket.gethostname(), "client": client, "session_id": session_id, "tool": tool}


def _check_format(manifest):
    accepted = (manifest or {}).get("accepted_format_versions")
    if isinstance(accepted, list) and len(accepted) == 2 and not (accepted[0] <= FORMAT_VERSION <= accepted[1]):
        raise RecordError(
            "PaperPilot 只接受格式版本 {}–{}，这个工具写的是 {}。请把 PaperPilot 和服务器上的工具更新到同一版本（在 PaperPilot 里重新安装）。".format(
                accepted[0], accepted[1], FORMAT_VERSION
            )
        )


def create_experiment(args, client="cli", session_id=None):
    manifest = load_manifest()
    _check_format(manifest)
    project_id = args.get("project_id")
    if manifest and project_id not in [p.get("id") for p in manifest.get("projects", [])]:
        raise RecordError("没有 ID 为 {} 的项目。先调用 list_projects 查看 PaperPilot 共享给这台服务器的项目。".format(project_id))
    payload = {k: args[k] for k in ("name", "experiment_type", "dataset", "model", "hyperparameters", "notes", "status", "results") if k in args and args[k] is not None}
    payload.setdefault("experiment_type", "other")
    rec = {
        "format_version": FORMAT_VERSION,
        "record_id": str(uuid.uuid4()),
        "op": "create_experiment",
        "project_id": project_id,
        "experiment_id": str(uuid.uuid4()),
        "source": _source(client, session_id, "create_experiment"),
        "payload": payload,
    }
    return write_record(rec)


def _known_table(experiment_id, manifest):
    """Metric names of an experiment's table as far as this server knows."""
    own = _own_table(experiment_id, ("pending", "held"))
    if own:
        return own
    _, e = manifest_experiment(manifest, experiment_id)
    if e:
        return e.get("metric_names") or None
    # Imported already, but the manifest has not caught up (or is not pushed).
    return _own_table(experiment_id, ("done",))


def _own_table(experiment_id, subs):
    own = None
    fresh = _imported_since_manifest() if "done" in subs else None
    for sub in subs:
        for name, rec in _read_records(sub):
            if sub == "done" and name not in fresh:
                continue
            if not rec or rec.get("experiment_id") != experiment_id:
                continue
            p = rec.get("payload") or {}
            table = (p.get("fields") or p).get("results") if rec.get("op") == "update_experiment" else p.get("results")
            if table and table.get("metric_names"):
                own = table["metric_names"]
            a = p.get("append_results") or {}
            if a.get("metric_names") and own is None:
                own = a["metric_names"]
    return own


def update_experiment(args, client="cli", session_id=None):
    manifest = load_manifest()
    _check_format(manifest)
    experiment_id = args.get("experiment_id")
    _, known = manifest_experiment(manifest, experiment_id)
    own = last_own_record(experiment_id)
    if not own and not known:
        # Imported by PaperPilot but not in the manifest yet (a sync in
        # progress, or manifest push turned off): build on that record.
        own = last_own_record(experiment_id, ("done",))
    if not known and not own and manifest:
        raise RecordError("没有 ID 为 {} 的实验。先调用 list_experiments 查看可用的实验 ID。".format(experiment_id))
    fields = {k: args[k] for k in ("name", "experiment_type", "dataset", "model", "hyperparameters", "notes", "status", "results") if k in args}
    payload = {}
    if fields:
        payload["fields"] = fields
    if args.get("append_results"):
        payload["append_results"] = args["append_results"]
    rec = {
        "format_version": FORMAT_VERSION,
        "record_id": str(uuid.uuid4()),
        "op": "update_experiment",
        "experiment_id": experiment_id,
        "source": _source(client, session_id, "update_experiment"),
        "payload": payload,
    }
    # Base the change on this server's own unreported record if there is one,
    # otherwise on the version PaperPilot last pushed in the manifest.
    if own:
        rec["base_record_id"] = own["record_id"]
    elif known and known.get("updated_at"):
        rec["base_updated_at"] = known["updated_at"]
    if fields and "base_record_id" not in rec and "base_updated_at" not in rec:
        raise RecordError("这台服务器还没有这个实验的版本信息，只能追加结果行。请在 PaperPilot 里同步一次后再改字段。")
    return write_record(rec)


def outbox_status(limit=20):
    out = {}
    for sub in ("pending", "held", "done", "rejected"):
        out[sub] = len(_read_records(sub))
    reasons = []
    for sub in ("rejected", "held"):
        folder = outbox(sub)
        for name, rec in _read_records(sub)[-limit:]:
            reason_path = os.path.join(folder, name[:-5] + ".reason.txt")
            try:
                with io.open(reason_path, "r", encoding="utf-8") as f:
                    reason = f.read().strip()
            except (IOError, OSError):
                reason = ""
            reasons.append(
                {
                    "state": sub,
                    "record_id": name[:-5],
                    "op": (rec or {}).get("op"),
                    "experiment_id": (rec or {}).get("experiment_id"),
                    "name": ((rec or {}).get("payload") or {}).get("name"),
                    "reason": reason,
                }
            )
    out["problems"] = reasons
    manifest = load_manifest()
    out["last_synced_at"] = (manifest or {}).get("generated_at")
    return out


# ─── Commands PaperPilot runs over SSH (input on stdin, never in the command line) ───


def cmd_export(limit):
    """Pending records for PaperPilot to apply, oldest first, as raw text."""
    ensure_dirs()
    records = []
    for name, _ in _read_records("pending")[:limit]:
        path = os.path.join(outbox("pending"), name)
        try:
            if os.path.getsize(path) > MAX_RECORD_BYTES:
                records.append({"name": name, "error": "记录超过 1 MB"})
                continue
            with io.open(path, "r", encoding="utf-8") as f:
                records.append({"name": name, "text": f.read()})
        except (IOError, OSError, UnicodeDecodeError) as e:
            records.append({"name": name, "error": str(e)})
    held = [name for name, _ in _read_records("held")]
    json.dump(
        {"tool_version": TOOL_VERSION, "format_version": FORMAT_VERSION, "records": records, "held": held},
        sys.stdout,
        ensure_ascii=False,
    )


def _move(name, target, reason=None):
    if not isinstance(name, str) or not UUID_FILE.match(name):
        return False
    for sub in ("pending", "held"):
        src = os.path.join(outbox(sub), name)
        if os.path.isfile(src) and not os.path.islink(src):
            if reason is not None:
                with io.open(os.path.join(outbox(target), name[:-5] + ".reason.txt"), "w", encoding="utf-8") as f:
                    f.write(reason)
            dest = os.path.join(outbox(target), name)
            os.rename(src, dest)
            # mtime = when PaperPilot reported back (see _imported_since_manifest).
            os.utime(dest, None)
            old_reason = os.path.join(outbox(sub), name[:-5] + ".reason.txt")
            if sub == "held" and os.path.isfile(old_reason):
                os.remove(old_reason)
            return True
    return False


def cmd_ack():
    """stdin: {"done": [name], "rejected": [{name, reason}], "held": [{name, reason}]}"""
    ensure_dirs()
    data = json.load(io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8"))
    moved = 0
    for name in data.get("done", []):
        moved += _move(name, "done")
    for item in data.get("rejected", []):
        moved += _move(item.get("name", ""), "rejected", item.get("reason", ""))
    for item in data.get("held", []):
        name = item.get("name", "")
        if os.path.isfile(os.path.join(outbox("pending"), name)):
            moved += _move(name, "held", item.get("reason", ""))
    json.dump({"moved": moved}, sys.stdout)


def cmd_manifest():
    """stdin: the manifest JSON. Written atomically."""
    data = json.load(io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8"))
    if not _is_obj(data):
        raise SystemExit("manifest must be a JSON object")
    ensure_dirs()
    path = os.path.join(home(), "manifest.json")
    tmp = path + ".tmp"
    with io.open(tmp, "w", encoding="utf-8") as f:
        f.write(json.dumps(data, ensure_ascii=False, indent=1))
    os.rename(tmp, path)
    json.dump({"ok": True}, sys.stdout)


def cmd_version():
    json.dump(
        {"tool_version": TOOL_VERSION, "format_version": FORMAT_VERSION, "python": sys.version.split()[0]},
        sys.stdout,
    )


# ─── MCP over stdio (newline-delimited JSON-RPC 2.0) ─────────────────────

PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"]

_cell_schema = {"type": ["number", "string"]}
_row_schema = {
    "type": "object",
    "properties": {"name": {"type": "string"}, "values": {"type": "array", "items": _cell_schema}},
    "required": ["name", "values"],
}
_table_schema = {
    "type": "object",
    "description": "Results as a methods × metrics table",
    "properties": {"metric_names": {"type": "array", "items": {"type": "string"}}, "methods": {"type": "array", "items": _row_schema}},
    "required": ["metric_names", "methods"],
}
_field_props = {
    "dataset": {"type": "string"},
    "model": {"type": "string"},
    "hyperparameters": {"type": "object", "description": 'e.g. {"lr": 0.001}'},
    "notes": {"type": "string"},
    "status": {"type": "string", "enum": EXPERIMENT_STATUSES},
}
_READ = {"readOnlyHint": True, "destructiveHint": False, "openWorldHint": False}
_WRITE = {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": False, "openWorldHint": False}

TOOLS = [
    {
        "name": "list_projects",
        "description": "Projects the user shared with this server from PaperPilot, with their phase. "
        "This is a snapshot from the last sync, not live data.",
        "inputSchema": {"type": "object", "properties": {}},
        "annotations": _READ,
    },
    {
        "name": "list_experiments",
        "description": "Experiments of one project as of the last sync (id, name, type, status, metric columns, "
        "updated_at), plus experiments created on this server that PaperPilot has not imported yet.",
        "inputSchema": {"type": "object", "properties": {"project_id": {"type": "string"}}, "required": ["project_id"]},
        "annotations": _READ,
    },
    {
        "name": "create_experiment",
        "description": "Record a new experiment, optionally with results. It is queued on this server and imported "
        "the next time PaperPilot syncs; the returned experiment_id works for update_experiment right away.",
        "inputSchema": {
            "type": "object",
            "properties": dict(
                {
                    "project_id": {"type": "string"},
                    "name": {"type": "string"},
                    "experiment_type": {"type": "string", "enum": EXPERIMENT_TYPES},
                    "results": _table_schema,
                },
                **_field_props
            ),
            "required": ["project_id", "name", "experiment_type"],
        },
        "annotations": _WRITE,
    },
    {
        "name": "update_experiment",
        "description": "Change some fields of an experiment, and/or append method rows to its results table "
        "(values in the table's metric order). Queued until PaperPilot syncs. If someone changed the experiment "
        "in PaperPilot meanwhile, a field change waits for the user to decide; appended rows still go in.",
        "inputSchema": {
            "type": "object",
            "properties": dict(
                {
                    "experiment_id": {"type": "string"},
                    "name": {"type": "string"},
                    "experiment_type": {"type": "string", "enum": EXPERIMENT_TYPES},
                    "results": _table_schema,
                    "append_results": {
                        "type": "object",
                        "properties": {
                            "metric_names": {"type": "array", "items": {"type": "string"}, "description": "Only when there is no table yet"},
                            "methods": {"type": "array", "items": _row_schema},
                        },
                        "required": ["methods"],
                    },
                },
                **_field_props
            ),
            "required": ["experiment_id"],
        },
        "annotations": _WRITE,
    },
    {
        "name": "get_outbox_status",
        "description": "How many records are waiting, imported, held for the user or rejected, with the reason "
        "for each problem. Check it after a sync to fix and resend rejected records.",
        "inputSchema": {"type": "object", "properties": {}},
        "annotations": _READ,
    },
]


def _tool_list_projects(_args, _ctx):
    manifest = load_manifest()
    if not manifest:
        raise RecordError(
            "PaperPilot 还没有把项目同步到这台服务器。请让用户在 PaperPilot「设置 → 远程服务器」里绑定项目并同步一次。"
            "没有快照时仍可以用 create_experiment 新建实验，但需要用户告诉你项目 ID。"
        )
    return {
        "synced_at": manifest.get("generated_at"),
        "projects": [{k: p.get(k) for k in ("id", "title", "phase", "target_venue")} for p in manifest.get("projects", [])],
    }


def _tool_list_experiments(args, _ctx):
    manifest = load_manifest()
    project_id = args.get("project_id")
    project = None
    for p in (manifest or {}).get("projects", []):
        if p.get("id") == project_id:
            project = p
    if manifest and project is None:
        raise RecordError("没有 ID 为 {} 的项目。先调用 list_projects。".format(project_id))
    exps = [dict(e, synced=True) for e in (project or {}).get("experiments", [])]
    listed = set(e.get("id") for e in exps)
    for rec in pending_creates() + pending_creates(("done",)):
        if rec.get("project_id") == project_id and rec.get("experiment_id") not in listed:
            listed.add(rec.get("experiment_id"))
            p = rec.get("payload") or {}
            exps.append(
                {
                    "id": rec.get("experiment_id"),
                    "name": p.get("name"),
                    "type": p.get("experiment_type"),
                    "status": p.get("status", "running"),
                    "metric_names": (p.get("results") or {}).get("metric_names"),
                    "synced": False,
                }
            )
    return {"synced_at": (manifest or {}).get("generated_at"), "experiments": exps}


def _tool_create(args, ctx):
    rec = create_experiment(args, ctx.get("client"), ctx.get("session_id"))
    return {"status": "queued", "experiment_id": rec["experiment_id"], "record_id": rec["record_id"],
            "note": "PaperPilot 下次同步时导入。"}


def _tool_update(args, ctx):
    rec = update_experiment(args, ctx.get("client"), ctx.get("session_id"))
    return {"status": "queued", "experiment_id": rec["experiment_id"], "record_id": rec["record_id"],
            "note": "PaperPilot 下次同步时导入。"}


def _tool_status(_args, _ctx):
    return outbox_status()


TOOL_HANDLERS = {
    "list_projects": _tool_list_projects,
    "list_experiments": _tool_list_experiments,
    "create_experiment": _tool_create,
    "update_experiment": _tool_update,
    "get_outbox_status": _tool_status,
}


def handle_message(msg, ctx):
    """One JSON-RPC message in; the response dict out, or None for notifications."""
    if not _is_obj(msg):
        return {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid Request"}}
    method = msg.get("method")
    mid = msg.get("id")
    params = msg.get("params") or {}
    if mid is None:
        return None  # notification, e.g. notifications/initialized

    def result(r):
        return {"jsonrpc": "2.0", "id": mid, "result": r}

    if method == "initialize":
        requested = params.get("protocolVersion")
        ctx["client"] = ((params.get("clientInfo") or {}).get("name")) or "agent"
        return result(
            {
                "protocolVersion": requested if requested in PROTOCOL_VERSIONS else PROTOCOL_VERSIONS[0],
                "capabilities": {"tools": {}},
                "serverInfo": {"name": SERVER_NAME, "version": TOOL_VERSION},
                "instructions": "PaperPilot outbox on this server. Records you write are imported into the user's "
                "PaperPilot the next time it syncs over SSH; the user sees and can undo each one. "
                "Start with list_projects. Nothing can be deleted and progress cannot be changed from here.",
            }
        )
    if method == "ping":
        return result({})
    if method == "tools/list":
        return result({"tools": TOOLS})
    if method == "tools/call":
        name = params.get("name")
        handler = TOOL_HANDLERS.get(name)
        if not handler:
            return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32602, "message": "Unknown tool: {}".format(name)}}
        try:
            data = handler(params.get("arguments") or {}, ctx)
            text = json.dumps(data, ensure_ascii=False)
            return result({"content": [{"type": "text", "text": text}], "isError": False})
        except RecordError as e:
            return result({"content": [{"type": "text", "text": str(e)}], "isError": True})
        except Exception as e:  # noqa: BLE001 — a tool failure must not end the session
            return result({"content": [{"type": "text", "text": "写入失败：{}".format(e)}], "isError": True})
    return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": "Method not found: {}".format(method)}}


def run_mcp():
    ctx = {"session_id": str(uuid.uuid4()), "client": "agent"}
    stdin = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8")
    stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", newline="\n")
    for line in stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except ValueError:
            resp = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}
        else:
            if isinstance(msg, list):
                resp = [r for r in (handle_message(m, ctx) for m in msg) if r is not None] or None
            else:
                resp = handle_message(msg, ctx)
        if resp is not None:
            stdout.write(json.dumps(resp, ensure_ascii=False) + "\n")
            stdout.flush()


# ─── CLI ─────────────────────────────────────────────────────────────────


def _parse_metrics(text):
    """'acc=0.912,f1=0.874' → (["acc", "f1"], ["0.912", "0.874"])"""
    names, values = [], []
    for part in (text or "").split(","):
        part = part.strip()
        if not part:
            continue
        if "=" not in part:
            raise RecordError("--metrics 的格式是 name=value,name=value，例如 acc=0.912,f1=0.874")
        k, v = part.split("=", 1)
        names.append(k.strip())
        values.append(v.strip())
    if not names:
        raise RecordError("--metrics 不能为空")
    return names, values


def _row_for_table(table_names, names, values):
    if table_names is None:
        return names, values
    if sorted(table_names) != sorted(names):
        raise RecordError(
            "指标对不上：结果表的列是 {}，你给的是 {}。".format(", ".join(table_names), ", ".join(names))
        )
    by_name = dict(zip(names, values))
    return None, [by_name[n] for n in table_names]


def main(argv=None):
    parser = argparse.ArgumentParser(prog="pp-outbox", description="PaperPilot outbox on this server")
    sub = parser.add_subparsers(dest="cmd")
    sub.add_parser("mcp", help="run the MCP server over stdio")
    sub.add_parser("projects", help="list projects shared with this server")
    p = sub.add_parser("experiments", help="list experiments of a project")
    p.add_argument("--project", required=True)
    p = sub.add_parser("create", help="record a new experiment")
    p.add_argument("--project", required=True)
    p.add_argument("--name", required=True)
    p.add_argument("--type", default="other", choices=EXPERIMENT_TYPES)
    p.add_argument("--dataset")
    p.add_argument("--model")
    p.add_argument("--status", choices=EXPERIMENT_STATUSES)
    p.add_argument("--notes")
    p.add_argument("--method", help="first results row: method name")
    p.add_argument("--metrics", help="first results row: name=value,name=value")
    p = sub.add_parser("add-result", help="append one method row to an experiment's results")
    p.add_argument("--experiment", required=True)
    p.add_argument("--method", required=True)
    p.add_argument("--metrics", required=True, help="name=value,name=value")
    p = sub.add_parser("set", help="change an experiment's status or notes")
    p.add_argument("--experiment", required=True)
    p.add_argument("--status", choices=EXPERIMENT_STATUSES)
    p.add_argument("--notes")
    sub.add_parser("status", help="what is waiting, imported, held or rejected")
    p = sub.add_parser("_export")
    p.add_argument("--limit", type=int, default=500)
    sub.add_parser("_ack")
    sub.add_parser("_manifest")
    sub.add_parser("_version")
    args = parser.parse_args(argv)

    def show(data):
        print(json.dumps(data, ensure_ascii=False, indent=2))

    try:
        if args.cmd == "mcp":
            run_mcp()
        elif args.cmd == "projects":
            show(_tool_list_projects({}, {}))
        elif args.cmd == "experiments":
            show(_tool_list_experiments({"project_id": args.project}, {}))
        elif args.cmd == "create":
            fields = {"project_id": args.project, "name": args.name, "experiment_type": args.type}
            for k in ("dataset", "model", "status", "notes"):
                if getattr(args, k) is not None:
                    fields[k] = getattr(args, k)
            if args.metrics or args.method:
                if not (args.metrics and args.method):
                    raise RecordError("--method 和 --metrics 要一起给")
                names, values = _parse_metrics(args.metrics)
                fields["results"] = {"metric_names": names, "methods": [{"name": args.method, "values": values}]}
            rec = create_experiment(fields)
            print(rec["experiment_id"])
        elif args.cmd == "add-result":
            names, values = _parse_metrics(args.metrics)
            table = _known_table(args.experiment, load_manifest())
            new_names, row = _row_for_table(table, names, values)
            append = {"methods": [{"name": args.method, "values": row}]}
            if new_names:
                append["metric_names"] = new_names
            update_experiment({"experiment_id": args.experiment, "append_results": append})
            print("queued")
        elif args.cmd == "set":
            fields = {"experiment_id": args.experiment}
            for k in ("status", "notes"):
                if getattr(args, k) is not None:
                    fields[k] = getattr(args, k)
            if len(fields) == 1:
                raise RecordError("没有要改的内容：请给 --status 或 --notes")
            update_experiment(fields)
            print("queued")
        elif args.cmd == "status":
            show(outbox_status())
        elif args.cmd == "_export":
            cmd_export(max(1, min(args.limit, 500)))
        elif args.cmd == "_ack":
            cmd_ack()
        elif args.cmd == "_manifest":
            cmd_manifest()
        elif args.cmd == "_version":
            cmd_version()
        else:
            parser.print_help()
            return 2
    except RecordError as e:
        print("pp-outbox: {}".format(e), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
