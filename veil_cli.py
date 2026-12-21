#!/usr/bin/env python3
"""Veil CLI for local privacy skills used by agent/CLI workflows."""
from __future__ import annotations

import argparse
import ipaddress
import json
import os
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import ProxyHandler, Request, build_opener

DEFAULT_ENDPOINT = "http://127.0.0.1:8000"


class CLIError(RuntimeError):
    pass


def _endpoint(args) -> str:
    base = (args.endpoint or os.getenv("VEIL_SKILL_URL") or DEFAULT_ENDPOINT).rstrip("/")
    parsed = urlparse(base)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise CLIError("Endpoint must be an http(s) URL.")
    try:
        local = parsed.hostname.lower() == "localhost" or ipaddress.ip_address(parsed.hostname).is_loopback
    except ValueError:
        local = False
    allow_remote = bool(args.allow_remote or os.getenv("VEIL_ALLOW_REMOTE") == "1")
    if not local and not allow_remote:
        raise CLIError("Refusing a non-loopback endpoint. Use --allow-remote only if you intentionally trust that server.")
    return base


def _request(args, method: str, path: str, payload: dict | None = None, approval: str | None = None) -> dict:
    url = _endpoint(args) + path
    headers = {"Accept": "application/json"}
    body = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        body = json.dumps(payload).encode("utf-8")
    if approval:
        headers["X-Veil-Uncloak-Token"] = approval
    request = Request(url, data=body, headers=headers, method=method)
    # Never route local privacy data through inherited HTTP proxy settings.
    opener = build_opener(ProxyHandler({}))
    try:
        with opener.open(request, timeout=30) as response:
            content = response.read(2_000_000)
    except HTTPError as exc:
        try:
            message = json.loads(exc.read().decode("utf-8")).get("error", "Request failed.")
        except Exception:
            message = "Request failed with HTTP " + str(exc.code) + "."
        raise CLIError(message) from None
    except URLError:
        raise CLIError("Could not reach Veil. Start the local server with `python3 server.py` first.") from None
    try:
        result = json.loads(content.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise CLIError("Veil returned an unreadable response.") from None
    if not isinstance(result, dict):
        raise CLIError("Veil returned an unexpected response.")
    return result


def _read_text(args) -> str:
    if args.text is not None:
        return args.text
    if sys.stdin.isatty():
        raise CLIError("Provide text through stdin (recommended) or use --text for non-sensitive test input.")
    value = sys.stdin.read()
    if not value:
        raise CLIError("No input text received.")
    return value


def _manual(args) -> list[str]:
    return list(args.manual or [])


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="veil", description="Local privacy skills for AI and CLI workflows")
    parser.add_argument("--endpoint", help="Local Veil server URL (default: http://127.0.0.1:8000)")
    parser.add_argument("--allow-remote", action="store_true", help="Allow sending input to a non-loopback server; use only if trusted")
    commands = parser.add_subparsers(dest="command", required=True)

    commands.add_parser("skills", help="List backend skills and their schemas")
    commands.add_parser("examples", help="Show example skill workflows")
    security_cmd = commands.add_parser("security-check", help="Run local configuration and commercial-readiness checks")
    security_cmd.add_argument("--format", choices=["text", "json"], default="text")

    inspect_cmd = commands.add_parser("inspect", help="Detect sensitive patterns without returning matched values")
    inspect_cmd.add_argument("--text", help="Test input; prefer piping from stdin for real data")
    inspect_cmd.add_argument("--manual", action="append", help="Exact term to include in detection; may be repeated")

    cloak_cmd = commands.add_parser("cloak", help="Cloak input locally before an agent/model sees it")
    cloak_cmd.add_argument("--text", help="Test input; prefer piping from stdin for real data")
    cloak_cmd.add_argument("--manual", action="append", help="Exact term to cloak; may be repeated")
    cloak_cmd.add_argument("--strategy", choices=["tokenize", "mask", "hash"], default="tokenize")
    cloak_cmd.add_argument("--format", choices=["json", "text"], default="json")

    uncloak_cmd = commands.add_parser("uncloak", help="Restore tokens after explicit operator authorization")
    uncloak_cmd.add_argument("--vault-id", required=True)
    uncloak_cmd.add_argument("--text", help="Model output; otherwise read from stdin")
    uncloak_cmd.add_argument("--confirm", action="store_true", help="Confirm that restoration is approved by the operator")

    audit_cmd = commands.add_parser("audit", help="Show metadata-only local audit events")
    audit_cmd.add_argument("--limit", type=int, default=100)
    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    try:
        if args.command == "skills":
            response = _request(args, "GET", "/api/skills")
            for tool in response.get("tools", []):
                print(f"{tool['name']}\n  {tool['description']}")
                for example in tool.get("examples", []):
                    if example.get("safe_text"):
                        print("  Example safe_text: " + example["safe_text"])
            return 0

        if args.command == "examples":
            response = _request(args, "GET", "/api/skills/examples")
            print(json.dumps(response, ensure_ascii=False, indent=2))
            return 0

        if args.command == "security-check":
            report = _request(args, "GET", "/api/security/checks")
            if args.format == "json":
                print(json.dumps(report, ensure_ascii=False, indent=2))
            else:
                summary = report.get("summary", {})
                profile = report.get("profile", {})
                print("VEIL SECURITY SELF-CHECK — " + report.get("overall", "UNKNOWN"))
                print("Profile: " + profile.get("deployment", "unspecified") + " | " + profile.get("jurisdiction", "unspecified"))
                warning_count = summary.get("warnings", 0)
                print("Summary: {controls} controls · {blockers} blockers · {warnings} {warning_label}".format(
                    controls=summary.get("controls", 0),
                    blockers=summary.get("blockers", 0),
                    warnings=warning_count,
                    warning_label="warning" if warning_count == 1 else "warnings",
                ))
                framework_summary = report.get("framework_summary", {})
                print("Frameworks: {count} readiness tracks · no certifications issued".format(count=framework_summary.get("frameworks", 0)))
                labels = {"pass": "PASS", "warning": "WARN", "blocker": "BLOCKER"}
                for control in report.get("controls", []):
                    print(f"[{labels.get(control.get('result'), 'INFO')}] {control.get('title')}: {control.get('detail')}")
                print("\nFRAMEWORK READINESS (not certification)")
                for framework in report.get("frameworks", []):
                    print(f"[{framework.get('status', 'NOT ASSESSED')}] {framework.get('name')}")
                    print("  Applicability: " + framework.get("applicability", ""))
                    for gap in framework.get("current_gaps", []):
                        print("  OPEN GAP: " + gap)
                    for evidence in framework.get("evidence_to_prepare", []):
                        print("  EVIDENCE TO PREPARE (not submitted): " + evidence)
                print("\nBrowser checklist statuses are local, self-reported, and not included in this CLI/API report.")
                print("\n" + report.get("disclaimer", ""))
            return 1 if report.get("summary", {}).get("blockers", 0) else 0

        if args.command == "inspect":

            result = _request(args, "POST", "/api/skills/run", {
                "name": "veil.inspect",
                "arguments": {"text": _read_text(args), "manual": _manual(args)},
            })
            print(json.dumps(result["result"], ensure_ascii=False, indent=2))
            return 0

        if args.command == "cloak":
            result = _request(args, "POST", "/api/skills/run", {
                "name": "veil.cloak",
                "arguments": {"text": _read_text(args), "strategy": args.strategy, "manual": _manual(args)},
            })["result"]
            if args.format == "text":
                sys.stdout.write(result["safe_text"])
                if not result["safe_text"].endswith("\n"):
                    sys.stdout.write("\n")
                if result.get("vault_id"):
                    print("vault_id=" + result["vault_id"], file=sys.stderr)
            else:
                print(json.dumps(result, ensure_ascii=False, indent=2))
            return 0

        if args.command == "uncloak":
            if not args.confirm:
                raise CLIError("Restoration needs operator approval. Re-run with --confirm after reviewing the output.")
            token = os.getenv("VEIL_UNCLOAK_TOKEN", "")
            if not token:
                raise CLIError("Uncloak is disabled. Set VEIL_UNCLOAK_TOKEN on the local server and CLI process.")
            result = _request(args, "POST", "/api/skills/run", {
                "name": "veil.uncloak",
                "arguments": {"vault_id": args.vault_id, "text": _read_text(args)},
            }, approval=token)
            print(result["result"]["text"])
            return 0

        if args.command == "audit":
            result = _request(args, "POST", "/api/skills/run", {
                "name": "veil.audit",
                "arguments": {"limit": args.limit},
            })
            print(json.dumps(result["result"], ensure_ascii=False, indent=2))
            return 0

        parser.error("Unknown command")
    except CLIError as exc:
        print("veil: " + str(exc), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
