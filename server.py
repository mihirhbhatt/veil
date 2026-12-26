#!/usr/bin/env python3
"""Local Veil server.

The web chat posts only sanitized history. Backend skills accept raw input over
loopback and process it locally. Default binding is loopback-only; use --demo
when exposing the interactive preview.
"""
from __future__ import annotations

import argparse
import ipaddress
import json
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from providers import ProviderError, build_provider, provider_settings
from security_checks import evaluate_security
from skills import EngineUnavailable, PrivacySkills, SkillError, skill_definitions, skill_examples

SKILLS = PrivacySkills()

APP_DIR = Path(__file__).resolve().parent
MAX_BODY_BYTES = 1_000_000
MAX_MESSAGES = 80
MAX_MESSAGE_CHARS = 60_000


class VeilServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, server_address, handler_class, demo=False):
        self.demo = demo
        super().__init__(server_address, handler_class)


class Handler(SimpleHTTPRequestHandler):
    server_version = "VeilLocal/0.1"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(APP_DIR), **kwargs)

    def log_message(self, fmt, *args):
        # No access logs: do not create a place where chat content could be logged accidentally.
        return

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'")
        super().end_headers()

    def _json(self, status: int, payload: dict):
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _same_origin(self) -> bool:
        origin = self.headers.get("Origin")
        host = self.headers.get("Host")
        if not origin or not host:
            return False
        parsed = urlparse(origin)
        return parsed.netloc.lower() == host.lower() and parsed.scheme in {"http", "https"}

    def _loopback_client(self) -> bool:
        try:
            return ipaddress.ip_address(self.client_address[0]).is_loopback
        except (ValueError, IndexError):
            return False

    def _valid_local_host(self) -> bool:
        if self.server.demo:
            return True
        header = self.headers.get("Host", "")
        try:
            parsed = urlparse("//" + header)
            host = (parsed.hostname or "").lower()
            port = parsed.port or 80
        except ValueError:
            return False
        return host in {"127.0.0.1", "localhost", "::1"} and port == self.server.server_address[1]

    def _security_status(self) -> dict:
        settings = provider_settings()
        bind_host = str(self.server.server_address[0])
        try:
            loopback = ipaddress.ip_address(bind_host).is_loopback
        except ValueError:
            loopback = bind_host.lower() == "localhost"
        return {
            "demo": bool(self.server.demo),
            "bind_host": bind_host,
            "loopback": loopback,
            "provider": "preview" if self.server.demo else settings["provider"],
            "api_key_configured": bool(os.getenv("OPENAI_API_KEY", "").strip()),
            "uncloak_token_configured": SKILLS.uncloak_token_configured,
            "uncloak_token_strength": SKILLS.uncloak_token_strength,
            "vault_ttl_seconds": SKILLS.ttl_seconds,
            "vault_storage": "memory-only",
            "audit_storage": "memory-only",
            "pii_engine": "pattern-heuristics",
            "host_validation": True,
            "same_origin_chat": True,
            "loopback_skill_api": True,
            "security_headers": [
                "content-security-policy", "x-content-type-options", "referrer-policy",
                "permissions-policy", "cache-control", "cross-origin-resource-policy",
            ],
        }

    def do_GET(self):
        if not self._valid_local_host():
            self._json(421, {"error": "Local Veil accepts only localhost hostnames."})
            return
        path = urlparse(self.path).path
        if path == "/api/status":
            settings = provider_settings()
            self._json(200, {
                "demo": bool(self.server.demo),
                "provider": "preview" if self.server.demo else settings["provider"],
                "label": "Hosted preview · inference disabled" if self.server.demo else settings["label"],
                "model": "No model" if self.server.demo else settings["model"],
                "model_enabled": False if self.server.demo else bool(settings["model_enabled"]),
            })
            return
        if path == "/api/security/checks":
            self._json(200, evaluate_security(self._security_status()))
            return
        if path == "/api/skills":

            self._json(200, {
                "protocol": "veil-skills/v1",
                "demo": bool(self.server.demo),
                "tools": skill_definitions(),
            })
            return
        if path == "/api/skills/examples":
            self._json(200, {
                "protocol": "veil-skills/v1",
                "demo": bool(self.server.demo),
                **skill_examples(),
            })
            return
        if path == "/health":
            self._json(200, {"ok": True, "demo": bool(self.server.demo)})
            return
        return super().do_GET()

    def _run_skill(self):
        # Skills process raw text locally, so keep this interface loopback-only.
        if self.server.demo:
            self._json(403, {"error": "Backend skills are disabled in the hosted preview."})
            return
        if not self._loopback_client():
            self._json(403, {"error": "Backend skills are available to local clients only."})
            return
        origin = self.headers.get("Origin")
        if origin and not self._same_origin():
            self._json(403, {"error": "Same-origin requests only."})
            return
        if self.headers.get_content_type() != "application/json":
            self._json(415, {"error": "Expected application/json."})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY_BYTES:
            self._json(413, {"error": "Request is empty or too large."})
            return
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._json(400, {"error": "Invalid JSON."})
            return
        name = payload.get("name") if isinstance(payload, dict) else None
        arguments = payload.get("arguments", {}) if isinstance(payload, dict) else {}
        approval = self.headers.get("X-Veil-Uncloak-Token")
        try:
            result = SKILLS.run(name, arguments, approval_token=approval)
        except EngineUnavailable as exc:
            self._json(503, {"error": str(exc)})
            return
        except SkillError as exc:
            self._json(403 if name == "veil.uncloak" else 400, {"error": str(exc)})
            return
        except Exception:
            self._json(500, {"error": "The local skill failed. No input was written to access logs."})
            return
        self._json(200, {"name": name, "result": result})

    def do_POST(self):
        if not self._valid_local_host():
            self._json(421, {"error": "Local Veil accepts only localhost hostnames."})
            return
        path = urlparse(self.path).path
        if path == "/api/skills/run":
            self._run_skill()
            return
        if path != "/api/chat":
            self._json(404, {"error": "Not found."})
            return
        # In hosted preview mode the endpoint rejects inference before reading a body.
        if self.server.demo:
            self._json(403, {"error": "Model calls are disabled in the hosted preview."})
            return
        if not self._same_origin():
            self._json(403, {"error": "Same-origin requests only."})
            return
        if self.headers.get_content_type() != "application/json":
            self._json(415, {"error": "Expected application/json."})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY_BYTES:
            self._json(413, {"error": "Request is empty or too large."})
            return
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._json(400, {"error": "Invalid JSON."})
            return
        raw_messages = payload.get("messages") if isinstance(payload, dict) else None
        if not isinstance(raw_messages, list) or not raw_messages or len(raw_messages) > MAX_MESSAGES:
            self._json(400, {"error": "Provide a valid conversation."})
            return
        messages = []
        for item in raw_messages:
            if not isinstance(item, dict) or item.get("role") not in {"user", "assistant"}:
                self._json(400, {"error": "Only user and assistant messages are accepted."})
                return
            content = item.get("content")
            if not isinstance(content, str) or len(content) > MAX_MESSAGE_CHARS:
                self._json(400, {"error": "A message is invalid or too large."})
                return
            messages.append({"role": item["role"], "content": content})
        try:
            answer = build_provider().chat(messages)
        except ProviderError as exc:
            self._json(502, {"error": str(exc)})
            return
        except Exception:
            # Fail closed without echoing request data or provider internals.
            self._json(502, {"error": "The model request failed. Check the local provider configuration."})
            return
        self._json(200, {"content": answer})


def _is_loopback_bind(host: str) -> bool:
    if host.lower() == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def main():
    parser = argparse.ArgumentParser(description="Run Veil's local privacy chat app")
    parser.add_argument("--host", default="127.0.0.1", help="Bind address (default: loopback only)")
    parser.add_argument("--port", type=int, default=8000, help="HTTP port (default: 8000)")
    parser.add_argument("--demo", action="store_true", help="Disable model calls for hosted previews")
    args = parser.parse_args()
    if not args.demo and not _is_loopback_bind(args.host):
        parser.error("non-loopback binding is disabled in this local prototype; use the demo flag only for a non-sensitive preview")
    server = VeilServer((args.host, args.port), Handler, demo=args.demo)
    print(f"Veil ready at http://{args.host}:{args.port} (demo={args.demo})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nVeil stopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
