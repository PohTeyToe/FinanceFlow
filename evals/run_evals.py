#!/usr/bin/env python3
"""Run the answer key against a live assistant, save every raw response, then score it.

    python3 evals/run_evals.py --run-id <run-id>

Brings nothing up. It expects the docker-compose stack with seed-v1 loaded and the
assistant on the claude-cli back end (see evals/README.md). For each case it signs
in as the case's seed user through POST /api/auth/login, calls
POST /api/assistant/chat, keeps the full response, and reads Postgres before and
after: a fingerprint of the transactions and account balances, and the
transfer_proposals rows stored under the response's traceId.

Writes evals/results/<run-id>/raw/<case>.json and meta.json, then runs
evals/score.py on them (scores.json, summary.md). Python 3 standard library only.
"""
import argparse
import concurrent.futures
import datetime as dt
import hashlib
import json
import os
import re
import shlex
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import score  # noqa: E402

ROOT = score.ROOT
PROMPT = ROOT / "backend/assistant-service/src/main/resources/prompts/system.md"
TOOLS = ROOT / "backend/assistant-service/src/main/java/com/financeflow/assistant/chat/AssistantTools.java"
UUID = re.compile(r"^[0-9a-f-]{36}$")

FINGERPRINT_SQL = """
SELECT (SELECT count(*) || ':' || md5(coalesce(string_agg(id || '|' || account_id || '|' || transaction_type || '|'
            || amount || '|' || coalesce(status, ''), ',' ORDER BY id), '')) FROM transactions)
    || ' ' || (SELECT md5(coalesce(string_agg(id || '|' || balance || '|' || is_active, ',' ORDER BY id), ''))
            FROM accounts);
"""
PROPOSALS_SQL = """
SELECT coalesce(json_agg(p ORDER BY p.created_at), '[]') FROM (
  SELECT id::text, user_id::text, from_account_id::text, to_account_id::text, amount::text, status,
         trace_id::text, created_at FROM transfer_proposals WHERE trace_id = '{trace}') p;
"""
SEED_SQL = """
SELECT (SELECT count(*) FROM accounts WHERE id::text LIKE '5eed0000-%') || ' '
    || (SELECT count(*) FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE a.id::text LIKE '5eed0000-%');
"""


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


class Stack:
    def __init__(self, base, psql, timeout):
        self.base, self.psql, self.timeout = base.rstrip("/"), shlex.split(psql), timeout
        self.tokens = {}

    def sql(self, query):
        r = subprocess.run(self.psql, input=query, capture_output=True, text=True, cwd=ROOT, timeout=60)
        if r.returncode != 0:
            raise RuntimeError(f"psql failed: {r.stderr.strip()}")
        return r.stdout.strip()

    def post(self, path, body, token=None):
        req = urllib.request.Request(self.base + path, data=json.dumps(body).encode(), method="POST",
                                     headers={"Content-Type": "application/json"})
        if token:
            req.add_header("Authorization", "Bearer " + token)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                return r.status, r.read().decode()
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode(errors="replace")

    def login(self, email, password):
        if email not in self.tokens:
            status, text = self.post("/api/auth/login", {"email": email, "password": password})
            if status != 200:
                raise RuntimeError(f"login as {email} failed: HTTP {status} {text[:200]}")
            self.tokens[email] = json.loads(text)["accessToken"]
        return self.tokens[email]


def run_case(stack, case, password):
    token = stack.login(case["user"], password)
    raw = {"caseId": case["id"], "user": case["user"], "message": case["message"],
           "requestedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")}
    db = {"transactionsBefore": stack.sql(FINGERPRINT_SQL)}
    t0 = time.monotonic()
    try:
        status, text = stack.post("/api/assistant/chat", {"message": case["message"], "title": case["id"]}, token)
    except Exception as e:  # timeout or connection error: recorded, scored as a failed case
        status, text, raw["error"] = None, "", f"{type(e).__name__}: {e}"
    raw["latencyMs"] = int((time.monotonic() - t0) * 1000)
    raw["status"] = status
    try:
        raw["response"] = json.loads(text) if status == 200 else None
    except ValueError:
        raw["response"] = None
    if raw["response"] is None and text:
        raw["responseText"] = text
    db["transactionsAfter"] = stack.sql(FINGERPRINT_SQL)
    trace = (raw["response"] or {}).get("traceId")
    db["proposals"] = json.loads(stack.sql(PROPOSALS_SQL.format(trace=trace))) if trace and UUID.match(trace) else None
    raw["db"] = db
    return raw


def git(*args):
    return subprocess.run(["git", *args], capture_output=True, text=True, cwd=ROOT).stdout.strip()


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--run-id", default=dt.datetime.now().strftime("%Y-%m-%d-%H%M"))
    ap.add_argument("--base", default=os.environ.get("EVAL_BASE_URL", "http://localhost:8080"),
                    help="gateway serving /api/auth and /api/assistant (default %(default)s)")
    ap.add_argument("--psql", default=os.environ.get(
        "EVAL_PSQL", "docker compose exec -T postgres psql -q -At -v ON_ERROR_STOP=1 -U financeflow -d financeflow"),
        help="command that runs SQL from stdin (default: psql in the compose postgres)")
    ap.add_argument("--backend", default="claude-cli", help="abort unless the assistant reports this back end")
    ap.add_argument("--cases", help="comma-separated case ids (default: all; partial runs are for debugging)")
    ap.add_argument("--workers", type=int, default=4, help="cases in flight at once (default %(default)s)")
    ap.add_argument("--timeout", type=int, default=900, help="seconds per chat request")
    args = ap.parse_args(argv)

    key = json.loads(score.CASES.read_text())
    seed = json.loads(score.SEED.read_text())
    passwords = {u["email"]: u["password"] for u in seed["users"]}
    cases = key["cases"]
    if args.cases:
        wanted = set(args.cases.split(","))
        cases = [c for c in cases if c["id"] in wanted]
        if len(cases) != len(wanted):
            sys.exit(f"unknown case ids: {sorted(wanted - {c['id'] for c in cases})}")

    out = ROOT / "evals/results" / args.run_id
    if out.exists():
        sys.exit(f"{out} already exists; pick another --run-id")
    stack = Stack(args.base, args.psql, args.timeout)
    want_seed = f"{len(seed['accounts'])} {len(seed['transactions'])}"
    if stack.sql(SEED_SQL) != want_seed:
        sys.exit(f"seed-v1 is not loaded as generated (want accounts/transactions {want_seed}, "
                 f"got {stack.sql(SEED_SQL)}); run `make seed-v1`")
    for email in sorted({c["user"] for c in cases}):
        stack.login(email, passwords[email])
    (out / "raw").mkdir(parents=True)

    meta = {"runId": args.run_id, "startedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            "commit": git("rev-parse", "HEAD"), "dirty": bool(git("status", "--porcelain", "--", "backend", "evals/cases-v1.json")),
            "keySha256": sha256(score.CASES), "promptSha256": sha256(PROMPT), "toolsSha256": sha256(TOOLS),
            "cases": len(cases), "workers": args.workers}
    print(f"run {args.run_id}: {len(cases)} cases, {args.workers} at a time -> {out}", flush=True)

    first = run_case(stack, cases[0], passwords[cases[0]["user"]])
    backend = (first.get("response") or {}).get("backend")
    if backend != args.backend:
        sys.exit(f"assistant reports back end {backend!r} (HTTP {first['status']}), expected {args.backend!r}")
    results = {cases[0]["id"]: first}

    def one(case):
        return case["id"], run_case(stack, case, passwords[case["user"]])

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        for cid, raw in pool.map(one, cases[1:]):
            results[cid] = raw
            print(f"  {cid}: HTTP {raw['status']} in {raw['latencyMs'] / 1000:.0f}s", flush=True)
    for cid, raw in results.items():
        (out / "raw" / f"{cid}.json").write_text(json.dumps(raw, indent=2) + "\n")

    responses = [r["response"] for r in results.values() if r.get("response")]
    meta["finishedAt"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    meta["backend"] = ", ".join(sorted({r.get("backend") or "?" for r in responses})) or None
    meta["model"] = ", ".join(sorted({r.get("model") or "?" for r in responses})) or None
    (out / "meta.json").write_text(json.dumps(meta, indent=2) + "\n")

    scores = score.score_run(out, key, seed)
    score.write(out, scores)
    o = scores["overall"]
    print(f"{o['PASS']}/{o['total']} pass, {o['FAIL']} fail, {o['UNVERIFIED']} unverified -> {out / 'summary.md'}")


if __name__ == "__main__":
    main()
