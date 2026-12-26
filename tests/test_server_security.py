import json
import subprocess
import sys
import threading
import unittest
import urllib.error
from pathlib import Path
import urllib.request
from unittest.mock import patch

from server import Handler, VeilServer


class ServerSecurityTests(unittest.TestCase):
    def start(self, demo=False):
        server = VeilServer(("127.0.0.1", 0), Handler, demo=demo)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(thread.join, 2)
        self.addCleanup(server.shutdown)
        return f"http://127.0.0.1:{server.server_address[1]}", server

    @staticmethod
    def opener():
        return urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def test_security_report_and_headers(self):
        base, _ = self.start()
        with self.opener().open(base + "/api/security/checks") as response:
            report = json.load(response)
            self.assertEqual(response.headers.get("X-Content-Type-Options"), "nosniff")
            self.assertIn("default-src 'self'", response.headers.get("Content-Security-Policy", ""))
            self.assertIn("camera=()", response.headers.get("Permissions-Policy", ""))
        self.assertEqual(report["overall"], "PROTOTYPE_ONLY")
        self.assertFalse(report["commercial_use_approved"])
        self.assertGreater(report["summary"]["blockers"], 0)

    def test_security_check_cli_exits_nonzero_with_known_blockers(self):
        base, _ = self.start()
        result = subprocess.run(
            [sys.executable, "veil_cli.py", "--endpoint", base, "security-check", "--format", "json"],
            cwd=str(Path(__file__).resolve().parents[1]),
            capture_output=True,
            text=True,
            timeout=10,
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("PROTOTYPE_ONLY", result.stdout)
        self.assertIn("commercial_use_approved", result.stdout)

    def test_unrecognized_host_is_rejected(self):
        base, server = self.start()
        port = server.server_address[1]
        request = urllib.request.Request(base + "/api/security/checks", headers={"Host": f"untrusted.example:{port}"})
        with self.assertRaises(urllib.error.HTTPError) as caught:
            self.opener().open(request)
        self.assertEqual(caught.exception.code, 421)

    def test_local_skill_cloaks_without_logging_values(self):
        base, _ = self.start()
        body = json.dumps({"name": "veil.cloak", "arguments": {"text": "Email synthetic@example.test"}}).encode()
        request = urllib.request.Request(base + "/api/skills/run", data=body, headers={"Content-Type": "application/json"}, method="POST")
        with self.opener().open(request) as response:
            result = json.load(response)["result"]
        self.assertEqual(result["safe_text"], "Email [EMAIL_1]")
        self.assertNotIn("synthetic@example.test", result["safe_text"])

    def test_cli_cloaks_through_local_server(self):
        base, _ = self.start()
        result = subprocess.run(
            [sys.executable, "veil_cli.py", "--endpoint", base, "cloak", "--format", "text"],
            cwd=str(Path(__file__).resolve().parents[1]),
            input="Email synthetic@example.test", capture_output=True, text=True, timeout=20,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "Email [EMAIL_1]")
        self.assertNotIn("synthetic@example.test", result.stderr)

    def test_detection_engine_failure_returns_service_unavailable(self):
        base, _ = self.start()
        body = json.dumps({"name": "veil.cloak", "arguments": {"text": "synthetic@example.test"}}).encode()
        request = urllib.request.Request(base + "/api/skills/run", data=body, headers={"Content-Type": "application/json"}, method="POST")
        with patch("skills.subprocess.run", side_effect=FileNotFoundError):
            with self.assertRaises(urllib.error.HTTPError) as caught:
                self.opener().open(request)
        self.assertEqual(caught.exception.code, 503)
        self.assertNotIn("synthetic@example.test", caught.exception.read().decode("utf-8"))

    def test_chat_rejects_cross_origin_post(self):
        base, server = self.start()
        port = server.server_address[1]
        body = json.dumps({"messages": [{"role": "user", "content": "synthetic"}]}).encode()
        request = urllib.request.Request(
            base + "/api/chat", data=body,
            headers={"Content-Type": "application/json", "Origin": "https://untrusted.example", "Host": f"127.0.0.1:{port}"},
            method="POST",
        )
        with self.assertRaises(urllib.error.HTTPError) as caught:
            self.opener().open(request)
        self.assertEqual(caught.exception.code, 403)

    def test_non_loopback_start_is_refused_outside_demo_mode(self):
        result = subprocess.run(
            [sys.executable, "server.py", "--host", "0.0.0.0", "--port", "8000"],
            cwd=str(Path(__file__).resolve().parents[1]),
            capture_output=True,
            text=True,
            timeout=10,
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("non-loopback binding is disabled", result.stderr)

    def test_demo_rejects_skill_execution(self):
        base, _ = self.start(demo=True)
        request = urllib.request.Request(
            base + "/api/skills/run", data=b"{}",
            headers={"Content-Type": "application/json"}, method="POST",
        )
        with self.assertRaises(urllib.error.HTTPError) as caught:
            self.opener().open(request)
        self.assertEqual(caught.exception.code, 403)


if __name__ == "__main__":
    unittest.main()
