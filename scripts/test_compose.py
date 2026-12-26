"""Checks how docker-compose.yml handles the signing key and ports. Needs Docker; starts only the jwt-key container.

    python3 -m unittest scripts/test_compose.py -v
"""
import base64
import json
import os
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PROJECT = "financeflow-compose-test"
SERVICES = ["auth-service", "account-service", "transaction-service", "analytics-service", "assistant-service",
            "api-gateway"]


def compose(*args, secret=""):
    env = {**os.environ, "JWT_SECRET": secret}
    return subprocess.run(["docker", "compose", "-p", PROJECT, *args], cwd=ROOT, env=env, capture_output=True,
                          text=True)


def make_key(secret=""):
    return compose("run", "--rm", "--no-deps", "jwt-key", secret=secret)


def as_service_user(command):
    """What a service sees: the same volume, read as the user the service images run as."""
    run = compose("run", "--rm", "--no-deps", "--user", "1001:1001", "jwt-key", command)
    return run.stdout


class ComposeTest(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        run = compose("config", "--format", "json")
        assert run.returncode == 0, run.stderr
        cls.config = json.loads(run.stdout)["services"]

    def setUp(self):
        compose("down", "-v")
        self.addCleanup(compose, "down", "-v")

    def test_every_port_is_published_on_this_machine_only(self):
        ports = [(name, p) for name, s in self.config.items() for p in s.get("ports", [])]
        self.assertTrue(ports)
        for name, port in ports:
            self.assertEqual(port.get("host_ip"), "127.0.0.1", f"{name} {port['published']}")

    def test_services_wait_for_the_key_and_have_no_other(self):
        for name in SERVICES:
            service = self.config[name]
            self.assertNotIn("JWT_SECRET", service["environment"], name)
            self.assertEqual(service["depends_on"]["jwt-key"]["condition"], "service_completed_successfully", name)

    def test_no_service_carries_a_default_key(self):
        files = sorted(ROOT.glob("backend/*/src/main/resources/application*.yml"))
        self.assertTrue(files)
        for path in files:
            # Not ${JWT_SECRET} either: with nothing set, Spring would take those characters as the key.
            for setting in re.findall(r"\$\{JWT_SECRET[^}]*\}", path.read_text(encoding="utf-8")):
                self.assertEqual(setting, "${JWT_SECRET:}", path)

    def test_first_start_makes_a_random_key_and_later_starts_keep_it(self):
        self.assertEqual(make_key().returncode, 0)
        first = as_service_user("cat /run/jwt/JWT_SECRET")
        self.assertGreaterEqual(len(base64.b64decode(first, validate=True)), 32)

        self.assertEqual(make_key().returncode, 0)
        self.assertEqual(as_service_user("cat /run/jwt/JWT_SECRET"), first)

        compose("down", "-v")
        self.assertEqual(make_key().returncode, 0)
        self.assertNotEqual(as_service_user("cat /run/jwt/JWT_SECRET"), first)

    def test_a_key_from_env_is_used_and_a_bad_one_stops_the_start(self):
        own = base64.b64encode(b"made up, for this test only 0123456789").decode()
        self.assertEqual(make_key(own).returncode, 0)
        self.assertEqual(as_service_user("cat /run/jwt/JWT_SECRET"), own)

        published = [base64.b64encode(k).decode() for k in (
            b"your-256-bit-secret-key-for-development-only-change-in-production",
            b"your-super-secret-jwt-key-that-is-at-least-256-bits-long")]
        for bad in ("too-short", "c2hvcnQ=", "not base64 at all, but long enough to look like a key", "-" + own[1:],
                    "_" + own[1:], own + "!!!", own + " " + own, own + "\n" + own, own + "=" + own, *published):
            run = make_key(bad)
            self.assertNotEqual(run.returncode, 0, bad)
            self.assertIn("openssl rand -base64 48", run.stdout + run.stderr)
        self.assertEqual(as_service_user("cat /run/jwt/JWT_SECRET"), own)

    def test_the_key_container_leaves_no_unused_volume(self):
        container = compose("run", "-d", "--no-deps", "jwt-key").stdout.strip().splitlines()[-1]
        self.addCleanup(subprocess.run, ["docker", "rm", "-f", "-v", container], capture_output=True)
        mounts = subprocess.run(["docker", "inspect", "-f", "{{json .Mounts}}", container], capture_output=True,
                                text=True, check=True).stdout
        self.assertEqual([m["Destination"] for m in json.loads(mounts) if m["Type"] == "volume"], ["/run/jwt"])


if __name__ == "__main__":
    unittest.main()
