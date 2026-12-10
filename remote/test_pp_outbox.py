"""Tests for pp_outbox.py. Run: python3 -m unittest discover -s remote -p 'test_*.py'

Also run from vitest (remote/__tests__/python.test.ts) so CI covers them.
"""

import glob
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pp_outbox  # noqa: E402

SCRIPT = os.path.join(HERE, "pp_outbox.py")
FIXTURES = os.path.join(HERE, "..", "shared", "__tests__", "fixtures", "records")


class FixtureTest(unittest.TestCase):
    """The same fixtures as shared/__tests__/agentRecordFixtures.test.ts."""

    def _load(self, kind):
        files = sorted(glob.glob(os.path.join(FIXTURES, kind, "*.json")))
        self.assertTrue(files, "no fixtures in " + kind)
        for path in files:
            with io.open(path, encoding="utf-8") as f:
                yield os.path.basename(path), json.load(f)

    def test_valid(self):
        for name, rec in self._load("valid"):
            with self.subTest(name=name):
                pp_outbox.validate_record(rec)

    def test_invalid(self):
        for name, rec in self._load("invalid"):
            with self.subTest(name=name):
                with self.assertRaises(pp_outbox.RecordError):
                    pp_outbox.validate_record(rec)


class OutboxTest(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.mkdtemp(prefix="pp-outbox-")
        self.env = dict(os.environ, PAPERPILOT_HOME=self.home)
        os.environ["PAPERPILOT_HOME"] = self.home

    def tearDown(self):
        shutil.rmtree(self.home, ignore_errors=True)

    def run_cli(self, *args, stdin=None, ok=True):
        p = subprocess.run(
            [sys.executable, SCRIPT] + list(args),
            input=(stdin or "").encode("utf-8"),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env=self.env,
        )
        if ok:
            self.assertEqual(p.returncode, 0, p.stderr.decode("utf-8"))
        return p.returncode, p.stdout.decode("utf-8"), p.stderr.decode("utf-8")

    def records(self, sub):
        out = []
        for path in sorted(glob.glob(os.path.join(self.home, "outbox", sub, "*.json"))):
            with io.open(path, encoding="utf-8") as f:
                out.append(json.load(f))
        return sorted(out, key=lambda r: r["seq"])

    def push_manifest(self, experiments=None):
        manifest = {
            "generated_at": "2026-12-10T12:00:00",
            "accepted_format_versions": [1, 1],
            "projects": [
                {"id": "p1", "title": "Diffusion", "phase": "experiment", "experiments": experiments or []}
            ],
        }
        self.run_cli("_manifest", stdin=json.dumps(manifest))

    def test_cli_create_append_set_chain(self):
        self.push_manifest()
        _, out, _ = self.run_cli("create", "--project", "p1", "--name", "Run 1", "--type", "ablation",
                                 "--method", "Ours", "--metrics", "acc=0.91,f1=0.87")
        exp_id = out.strip()
        self.run_cli("add-result", "--experiment", exp_id, "--method", "Base", "--metrics", "f1=0.80,acc=0.85")
        self.run_cli("set", "--experiment", exp_id, "--status", "done")
        create, append, status = self.records("pending")
        self.assertEqual([create["seq"], append["seq"], status["seq"]], sorted([create["seq"], append["seq"], status["seq"]]))
        self.assertEqual(create["payload"]["results"]["metric_names"], ["acc", "f1"])
        # Values are put in the table's column order, whatever order they were typed in.
        self.assertEqual(append["payload"]["append_results"]["methods"][0]["values"], ["0.85", "0.80"])
        self.assertNotIn("metric_names", append["payload"]["append_results"])
        # A field change before PaperPilot synced is based on this server's own last record.
        self.assertEqual(status["base_record_id"], append["record_id"])
        for rec in (create, append, status):
            pp_outbox.validate_record(rec)

    def test_unknown_project_and_metric_mismatch(self):
        self.push_manifest()
        code, _, err = self.run_cli("create", "--project", "nope", "--name", "x", ok=False)
        self.assertEqual(code, 1)
        self.assertIn("list_projects", err)
        _, out, _ = self.run_cli("create", "--project", "p1", "--name", "x", "--method", "m", "--metrics", "acc=1")
        code, _, err = self.run_cli("add-result", "--experiment", out.strip(), "--method", "n", "--metrics", "f1=1", ok=False)
        self.assertEqual(code, 1)
        self.assertIn("指标对不上", err)

    def test_update_uses_manifest_version_when_nothing_is_pending(self):
        self.push_manifest([{"id": "e9", "name": "Old", "metric_names": ["acc"], "updated_at": "2026-12-10 11:00:00.001"}])
        self.run_cli("set", "--experiment", "e9", "--notes", "rerun")
        (rec,) = self.records("pending")
        self.assertEqual(rec["base_updated_at"], "2026-12-10 11:00:00.001")
        self.assertNotIn("base_record_id", rec)

    def test_imported_create_stays_known_until_the_manifest_catches_up(self):
        # Found on a real server: a sync acked the create (pending -> done)
        # before the new manifest arrived, and add-result in that gap said
        # the experiment did not exist.
        self.push_manifest()
        _, out, _ = self.run_cli("create", "--project", "p1", "--name", "Run", "--method", "Ours", "--metrics", "acc=1,f1=2")
        exp_id = out.strip()
        (create,) = self.records("pending")
        self.run_cli("_ack", stdin=json.dumps({"done": [create["record_id"] + ".json"]}))
        self.run_cli("add-result", "--experiment", exp_id, "--method", "Base", "--metrics", "f1=3,acc=4")
        self.run_cli("set", "--experiment", exp_id, "--status", "done")
        append, status = self.records("pending")
        self.assertEqual(append["payload"]["append_results"]["methods"][0]["values"], ["4", "3"])
        self.assertEqual(append["base_record_id"], create["record_id"])
        self.assertEqual(status["base_record_id"], append["record_id"])
        ids = [e["id"] for e in json.loads(self.run_cli("experiments", "--project", "p1")[1])["experiments"]]
        self.assertEqual(ids, [exp_id])
        # Once a newer manifest is pushed, it is the truth again: an experiment
        # deleted in PaperPilot no longer shows up from done/.
        os.utime(os.path.join(self.home, "outbox", "done", create["record_id"] + ".json"), (1, 1))
        self.push_manifest()
        ids = [e["id"] for e in json.loads(self.run_cli("experiments", "--project", "p1")[1])["experiments"]]
        self.assertEqual(ids, [])

    def test_export_ack_and_status(self):
        self.push_manifest()
        ids = [self.run_cli("create", "--project", "p1", "--name", "r%d" % i)[1].strip() for i in range(3)]
        _, out, _ = self.run_cli("_export")
        data = json.loads(out)
        names = [r["name"] for r in data["records"]]
        self.assertEqual(len(names), 3)
        self.assertEqual([json.loads(r["text"])["experiment_id"] for r in data["records"]], ids)
        ack = {"done": [names[0]], "rejected": [{"name": names[1], "reason": "bad"}], "held": [{"name": names[2], "reason": "conflict"}]}
        self.run_cli("_ack", stdin=json.dumps(ack))
        self.assertEqual(len(self.records("done")), 1)
        self.assertEqual(len(self.records("rejected")), 1)
        self.assertEqual(len(self.records("held")), 1)
        _, out, _ = self.run_cli("status")
        status = json.loads(out)
        self.assertEqual((status["pending"], status["held"], status["done"], status["rejected"]), (0, 1, 1, 1))
        self.assertEqual(sorted(p["reason"] for p in status["problems"]), ["bad", "conflict"])
        # A held record is acked later, once the user resolved it.
        self.run_cli("_ack", stdin=json.dumps({"done": [names[2]]}))
        self.assertEqual(len(self.records("done")), 2)
        self.assertFalse(glob.glob(os.path.join(self.home, "outbox", "held", "*")))
        # Names that are not record files are ignored.
        _, out, _ = self.run_cli("_ack", stdin=json.dumps({"done": ["../manifest.json", "x"]}))
        self.assertEqual(json.loads(out)["moved"], 0)

    def test_export_skips_symlinks_and_foreign_files(self):
        self.push_manifest()
        self.run_cli("create", "--project", "p1", "--name", "real")
        pending = os.path.join(self.home, "outbox", "pending")
        with open(os.path.join(pending, "notes.txt"), "w") as f:
            f.write("x")
        os.symlink("/etc/hostname", os.path.join(pending, "00000000-0000-0000-0000-000000000000.json"))
        _, out, _ = self.run_cli("_export")
        self.assertEqual(len(json.loads(out)["records"]), 1)

    def test_refuses_when_paperpilot_needs_a_newer_format(self):
        manifest = {"accepted_format_versions": [2, 3], "projects": [{"id": "p1", "experiments": []}]}
        self.run_cli("_manifest", stdin=json.dumps(manifest))
        code, _, err = self.run_cli("create", "--project", "p1", "--name", "x", ok=False)
        self.assertEqual(code, 1)
        self.assertIn("格式版本", err)

    def test_mcp_session(self):
        self.push_manifest()
        msgs = [
            {"jsonrpc": "2.0", "id": 1, "method": "initialize",
             "params": {"protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": {"name": "Codex", "version": "1"}}},
            {"jsonrpc": "2.0", "method": "notifications/initialized"},
            {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
            {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "list_projects", "arguments": {}}},
            {"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "create_experiment", "arguments": {
                "project_id": "p1", "name": "从 agent 来的", "experiment_type": "comparison",
                "results": {"metric_names": ["acc"], "methods": [{"name": "Ours", "values": [0.9]}]}}}},
            {"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "create_experiment", "arguments": {
                "project_id": "zzz", "name": "x", "experiment_type": "other"}}},
            {"jsonrpc": "2.0", "id": 6, "method": "tools/call", "params": {"name": "get_outbox_status", "arguments": {}}},
            {"jsonrpc": "2.0", "id": 7, "method": "nope"},
        ]
        stdin = "\n".join(json.dumps(m, ensure_ascii=False) for m in msgs) + "\n"
        _, out, _ = self.run_cli("mcp", stdin=stdin)
        replies = {r["id"]: r for r in (json.loads(line) for line in out.splitlines() if line.strip())}
        self.assertEqual(sorted(replies), [1, 2, 3, 4, 5, 6, 7])
        self.assertEqual(replies[1]["result"]["protocolVersion"], "2025-03-26")
        self.assertEqual(len(replies[2]["result"]["tools"]), 5)
        self.assertIn("Diffusion", replies[3]["result"]["content"][0]["text"])
        self.assertFalse(replies[4]["result"]["isError"])
        self.assertTrue(replies[5]["result"]["isError"])
        self.assertEqual(json.loads(replies[6]["result"]["content"][0]["text"])["pending"], 1)
        self.assertEqual(replies[7]["error"]["code"], -32601)
        (rec,) = self.records("pending")
        self.assertEqual(rec["source"]["client"], "Codex")
        self.assertEqual(rec["payload"]["name"], "从 agent 来的")


if __name__ == "__main__":
    unittest.main()
