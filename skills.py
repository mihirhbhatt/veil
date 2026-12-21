"""Local backend privacy skills for Veil's CLI/agent integrations.

The server must be loopback-bound in normal use. Raw input to `veil.cloak` is
processed locally and is never included in audit records. Token maps are
short-lived, process-memory only, and uncloak is disabled without a separate
server-side approval token.
"""
from __future__ import annotations

import hashlib
import hmac
import os
import re
import secrets
import threading
import time
import unicodedata
from collections import OrderedDict, deque
from datetime import datetime, timezone
from typing import Any

MAX_TEXT_CHARS = 100_000

PATTERNS = [
    ("CREDENTIAL", "Possible credential", re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16}|sk-[A-Za-z0-9_-]{20,})\b"), None),
    ("CREDENTIAL", "Possible credential", re.compile(r"-----BEGIN ((?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY)-----[\s\S]*?-----END \1-----"), None),
    ("EMAIL", "Email", re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I), None),
    ("CARD", "Possible payment card", re.compile(r"\b(?:\d[ -]?){13,19}\b"), "luhn"),
    ("GOV_ID", "Possible SSN", re.compile(r"\b\d{3}[- ]\d{2}[- ]\d{4}\b"), "ssn"),
    ("GOV_ID", "Possible SIN", re.compile(r"\b\d{3}[- ]?\d{3}[- ]?\d{3}\b"), "luhn"),
    ("PHONE", "Phone", re.compile(r"(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}"), "phone"),
    ("ADDRESS", "Street address", re.compile(r"\b\d{1,6}\s+(?:[A-Z0-9][\w.'’\-]*\s+){0,5}(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|court|ct|crescent|cres|way|trail|trl|place|pl|parkway|pkwy)\b\.?", re.I), None),
]
PRIORITY = {"CREDENTIAL": -2, "ACCOUNT": -1, "CARD": 0, "CARD_EXPIRY": 0, "GOV_ID": 1, "EMAIL": 2, "PHONE": 3, "ADDRESS": 4, "NAME": 5, "CUSTOM": 9}
CAPTURED_VALUES = [
    ("CREDENTIAL", "Possible credential", re.compile(r"""\b(?:[A-Z0-9]+[_-])*(?:password|passwd|pwd|api[_-]?key|access[_-]?token|client[_-]?secret|secret[_-]?access[_-]?key|secret[_-]?key|token)["']?[ \t]*[:=][ \t]*(?:"((?:\\[^\r\n]|[^"\\\r\n])+)"|'((?:\\[^\r\n]|[^'\\\r\n])+)'|([^\s"'`,;}\]]+))""", re.I)),
    ("CREDENTIAL", "Possible credential", re.compile(r"\bBearer[ \t]+([A-Z0-9._~+/=-]{8,})", re.I)),
    ("CREDENTIAL", "Card security code", re.compile(r"""\b(?:cvv2?|cvc2?|cid|(?:card[ _-]+)?security[ _-]+code)["']?(?:[ \t]*[:=#][ \t]*|[ \t]+)["']?([0-9]+)""", re.I)),
    ("NAME", "Possible name", re.compile(r"""\b(?:(?:full|first|last|legal|customer|client|patient|employee|account)[ _-]+)?name\b["']?[ \t]*[:=][ \t]*["']?([^\W\d_](?:[^\W\d_]|[\u0300-\u036f'’.-])*(?:[ \t]+(?!(?:(?:full|first|last|legal|customer|client|patient|employee|account)[ _-]+)?name\b["']?[ \t]*[:=])[^\W\d_](?:[^\W\d_]|[\u0300-\u036f'’.-])*)*)""", re.I)),
    ("ACCOUNT", "Possible account number", re.compile(r"""\b(?:bank[ _-]+)?(?:account|acct)(?:[ _-]*(?:number|no\.?|num))?["']?(?:[ \t]*[:=#][ \t]*|[ \t]+)["']?([0-9](?:[0-9 -]*[0-9])?)""", re.I)),
    ("CARD", "Possible payment card", re.compile(r"""\b(?:(?:credit|debit)[ _-]+)?card(?:[ _-]*(?:number|no\.?|num))?["']?(?:[ \t]*[:=#][ \t]*|[ \t]+)["']?([0-9](?:[0-9 -]*[0-9])?)""", re.I)),
    ("CARD_EXPIRY", "Possible card expiry", re.compile(r"""\b(?:exp(?:iry|iration)?(?:[ _-]+date)?|valid[ _-]+thru)["']?(?:[ \t]*[:=][ \t]*|[ \t]+)["']?((?:0?[1-9]|1[0-2])[ \t]*[/-][ \t]*(?:[0-9]{4}|[0-9]{2}))(?![0-9])""", re.I)),
]


class SkillError(ValueError):
    """A safe, user-displayable skill error."""


def _digits(value: str) -> str:
    return re.sub(r"\D", "", value)


def _luhn(value: str) -> bool:
    digits = _digits(value)
    if not digits:
        return False
    total = 0
    double = False
    for char in reversed(digits):
        number = int(char)
        if double:
            number *= 2
            if number > 9:
                number -= 9
        total += number
        double = not double
    return total % 10 == 0


def _validate(rule: str | None, value: str, text: str, start: int) -> bool:
    if rule == "luhn":
        digit_count = len(_digits(value))
        return (9 <= digit_count <= 19) and _luhn(value)
    if rule == "ssn":
        digits = _digits(value)
        return not digits.startswith(("000", "666", "9"))
    if rule == "phone":
        before = text[start - 1] if start else ""
        end = start + len(value)
        after = text[end] if end < len(text) else ""
        return not before.isdigit() and not after.isdigit()
    return True


def _find_matches(text: str, manual: list[str] | None = None) -> list[dict[str, Any]]:
    if not isinstance(text, str):
        raise SkillError("Skill input must include a text string.")
    if len(text) > MAX_TEXT_CHARS:
        raise SkillError(f"Text exceeds the {MAX_TEXT_CHARS:,}-character limit.")
    if manual is None:
        manual = []
    if not isinstance(manual, list) or len(manual) > 100 or any(not isinstance(term, str) for term in manual):
        raise SkillError("Manual terms must be an array of at most 100 strings.")
    candidates: list[dict[str, Any]] = []
    for entity_type, label, pattern in CAPTURED_VALUES:
        for match in pattern.finditer(text):
            group = next(index for index, value in enumerate(match.groups(), 1) if value)
            value = match.group(group).rstrip(".'’-") if entity_type == "NAME" else match.group(group)
            if not value:
                continue
            candidates.append({
                "start": match.start(group),
                "end": match.start(group) + len(value),
                "value": value,
                "type": entity_type,
                "label": label,
            })
    for item in list(candidates):
        if item["type"] not in {"NAME", "ACCOUNT"}:
            continue
        for match in re.finditer(re.escape(item["value"]), text, re.I):
            before = text[match.start() - 1] if match.start() else ""
            after = text[match.end()] if match.end() < len(text) else ""
            if any(char and (char.isalnum() or char == "_" or unicodedata.category(char).startswith("M")) for char in (before, after)):
                continue
            candidates.append({
                "start": match.start(),
                "end": match.end(),
                "value": match.group(),
                "type": item["type"],
                "label": item["label"],
            })
    for entity_type, label, pattern, rule in PATTERNS:
        for match in pattern.finditer(text):
            value = match.group(0)
            if _validate(rule, value, text, match.start()):
                candidates.append({
                    "start": match.start(),
                    "end": match.end(),
                    "value": value,
                    "type": entity_type,
                    "label": label,
                })
    lower = text.casefold()
    for term_value in (manual or []):
        if not isinstance(term_value, str):
            continue
        term = term_value.strip()
        if not term:
            continue
        needle = term.casefold()
        offset = 0
        while offset < len(text):
            start = lower.find(needle, offset)
            if start < 0:
                break
            candidates.append({
                "start": start,
                "end": start + len(term),
                "value": text[start:start + len(term)],
                "type": "CUSTOM",
                "label": "Manually selected",
            })
            offset = start + max(len(needle), 1)
    # Keep entire overlapping sensitive ranges, with credentials taking precedence.
    for entity_type in ("CREDENTIAL", "ACCOUNT", "CARD", "CARD_EXPIRY", "NAME"):
        i = 0
        while i < len(candidates):
            current = candidates[i]
            if current["type"] == entity_type:
                j = 0
                while j < len(candidates):
                    other = candidates[j]
                    if j != i and current["start"] < other["end"] and current["end"] > other["start"]:
                        current["start"] = min(current["start"], other["start"])
                        current["end"] = max(current["end"], other["end"])
                        candidates.pop(j)
                        if j < i:
                            i -= 1
                        j = 0
                    else:
                        j += 1
                current["value"] = text[current["start"]:current["end"]]
            i += 1
    candidates.sort(key=lambda item: (item["start"], PRIORITY.get(item["type"], 9), -(item["end"] - item["start"])))
    accepted: list[dict[str, Any]] = []
    for candidate in candidates:
        if any(candidate["start"] < item["end"] and candidate["end"] > item["start"] for item in accepted):
            continue
        accepted.append(candidate)
    return sorted(accepted, key=lambda item: item["start"])


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _audit_ref(vault_id: str | None) -> str | None:
    if not vault_id:
        return None
    return hashlib.sha256(vault_id.encode("utf-8")).hexdigest()[:12]


def skill_definitions() -> list[dict[str, Any]]:
    """Return tool descriptions suitable for a local agent skill registry."""
    return [
        {
            "name": "veil.inspect",
            "description": "Detect common sensitive values locally. Returns types and offsets, never the matched values.",
            "examples": [{
                "input": {"text": "Email morgan@example.test about 125 King Street."},
                "output_summary": {"counts": {"EMAIL": 1, "ADDRESS": 1}, "total": 2, "matched_values_returned": False},
            }],
            "input_schema": {
                "type": "object",
                "properties": {
                    "text": {"type": "string", "description": "Text to inspect. Processed by the local Veil server."},
                    "manual": {"type": "array", "items": {"type": "string"}, "description": "Optional exact terms to treat as sensitive, such as names."},
                },
                "required": ["text"],
            },
        },
        {
            "name": "veil.cloak",
            "description": "Replace detected values with reversible per-session tokens, masks, or one-way HMAC tags. Detected credentials are always irreversibly masked. Raw input is processed locally; token maps expire from memory.",
            "examples": [{
                "input": {"text": "Email Morgan at morgan@example.test", "manual": ["Morgan"], "strategy": "tokenize"},
                "safe_text": "Email [CUSTOM_1] at [EMAIL_1]",
                "note": "Keep vault_id in local orchestration state; give the model safe_text only.",
            }, {
                "input": {"text": "Email morgan@example.test", "strategy": "mask"},
                "safe_text": "Email [MASKED_EMAIL]",
                "note": "Mask is irreversible; no vault_id is created.",
            }],
            "input_schema": {
                "type": "object",
                "properties": {
                    "text": {"type": "string"},
                    "strategy": {"type": "string", "enum": ["tokenize", "mask", "hash"]},
                    "manual": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["text"],
            },
        },
        {
            "name": "veil.uncloak",
            "description": "Restore tokens from an in-memory vault. Requires a separate random local VEIL_UNCLOAK_TOKEN of at least 32 characters; never expose it to an agent/model.",
            "examples": [{
                "input": {"vault_id": "<vault_id returned by veil.cloak>", "text": "Reply to [EMAIL_1]"},
                "output": "Reply to the original email value",
                "note": "The CLI also requires --confirm; the vault expires after the configured TTL.",
            }],
            "input_schema": {
                "type": "object",
                "properties": {
                    "vault_id": {"type": "string"},
                    "text": {"type": "string"},
                },
                "required": ["vault_id", "text"],
            },
        },
        {
            "name": "veil.audit",
            "description": "List recent metadata-only cloak/uncloak events. Audit entries never contain raw prompt text or mapped values.",
            "examples": [{"input": {}, "output_summary": {"events": [{"action": "cloak", "counts": {"EMAIL": 1}, "raw_values_logged": False}]}}],
            "input_schema": {"type": "object", "properties": {}}, 
        },
    ]


def skill_examples() -> dict[str, Any]:
    """Curated end-to-end examples for humans and local agent orchestrators."""
    return {
        "notice": "Examples use synthetic values. Keep vault_id in local orchestration state and never send it or the approval secret in model prompts.",
        "workflows": [
            {
                "title": "Inspect before deciding",
                "goal": "Check whether text contains common patterns without returning the matched values.",
                "cli": ["printf 'Email morgan@example.test about 125 King Street' | ./veil inspect"],
                "skill_call": {"name": "veil.inspect", "arguments": {"text": "Email morgan@example.test about 125 King Street"}},
                "expected_summary": {"counts": {"EMAIL": 1, "ADDRESS": 1}, "matched_values_returned": False},
            },
            {
                "title": "Cloak before an agent or model call",
                "goal": "Replace private details, then pass only safe_text to the model.",
                "cli": ["printf 'Email Morgan at morgan@example.test' | ./veil cloak --manual Morgan"],
                "skill_call": {"name": "veil.cloak", "arguments": {"text": "Email Morgan at morgan@example.test", "manual": ["Morgan"], "strategy": "tokenize"}},
                "expected_safe_text": "Email [CUSTOM_1] at [EMAIL_1]",
                "orchestration_rule": "Store vault_id outside the prompt. Send result.safe_text only; never send the raw input, token map, or uncloak secret to the model.",
            },
            {
                "title": "Choose one-way protection for logs",
                "goal": "Use mask or hash when the original value must never be restored.",
                "skill_calls": [
                    {"name": "veil.cloak", "arguments": {"text": "Email morgan@example.test", "strategy": "mask"}},
                    {"name": "veil.cloak", "arguments": {"text": "Email morgan@example.test", "strategy": "hash"}},
                ],
                "expected_formats": {"mask": "Email [MASKED_EMAIL]", "hash": "Email [EMAIL_HASH_<keyed-digest>]"},
                "note": "Hash tags are HMAC-based and one-way; a new server process uses a new key.",
            },
            {
                "title": "Restore a response after human approval",
                "goal": "Restore a token only after a trusted operator approves it.",
                "cli": ["printf 'Reply to [EMAIL_1]' | ./veil uncloak --vault-id '<vault_id>' --confirm"],
                "skill_call": {"name": "veil.uncloak", "arguments": {"vault_id": "<vault_id returned by cloak>", "text": "Reply to [EMAIL_1]"}},
                "authorization": "Set VEIL_UNCLOAK_TOKEN on the local server and trusted CLI process. Keep it out of model context and untrusted agent environments.",
            },
            {
                "title": "Review metadata-only audit events",
                "goal": "Check operation types and counts without exposing raw prompt content.",
                "cli": ["./veil audit"],
                "skill_call": {"name": "veil.audit", "arguments": {}},
                "expected_fields": ["time", "action", "strategy", "vault_ref", "counts"],
            },
        ],
    }


class PrivacySkills:
    def __init__(self, *, ttl_seconds: int = 1800, max_vaults: int = 256, uncloak_token: str | None = None):
        self.ttl_seconds = max(60, int(ttl_seconds))
        self.max_vaults = max(8, int(max_vaults))
        configured_token = uncloak_token if uncloak_token is not None else os.getenv("VEIL_UNCLOAK_TOKEN", "")
        self.uncloak_token_configured = bool(configured_token)
        self.uncloak_token_strength = "missing" if not configured_token else ("strong" if len(configured_token) >= 32 else "weak")
        # Weak tokens fail closed; never expose the configured value in status or logs.
        self.uncloak_token = configured_token if self.uncloak_token_strength == "strong" else ""
        self._hash_key = secrets.token_bytes(32)
        self._vaults: OrderedDict[str, dict[str, Any]] = OrderedDict()
        self._events: deque[dict[str, Any]] = deque(maxlen=500)
        self._lock = threading.RLock()

    def _purge_expired(self) -> None:
        now = time.time()
        expired = [key for key, value in self._vaults.items() if value["expires_at"] <= now]
        for key in expired:
            self._vaults.pop(key, None)

    def _record(self, action: str, *, strategy: str | None = None, vault_id: str | None = None, counts: dict[str, int] | None = None, restored: int | None = None) -> None:
        self._events.append({
            "time": _utc_now(),
            "action": action,
            "strategy": strategy,
            "vault_ref": _audit_ref(vault_id),
            "counts": counts or {},
            "restored_tokens": restored,
        })

    @staticmethod
    def _counts(matches: list[dict[str, Any]]) -> dict[str, int]:
        counts: dict[str, int] = {}
        for item in matches:
            counts[item["type"]] = counts.get(item["type"], 0) + 1
        return counts

    @staticmethod
    def _public_findings(matches: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [
            {"type": item["type"], "label": item["label"], "start": item["start"], "end": item["end"]}
            for item in matches
        ]

    def inspect(self, text: str, manual: list[str] | None = None) -> dict[str, Any]:
        matches = _find_matches(text, manual)
        counts = self._counts(matches)
        with self._lock:
            self._record("inspect", counts=counts)
        return {
            "findings": self._public_findings(matches),
            "counts": counts,
            "total": len(matches),
            "limitations": "Pattern-based detection only; unlabeled names, account numbers, card details, and unusual identifiers may require manual terms.",
        }

    def cloak(self, text: str, strategy: str = "tokenize", manual: list[str] | None = None) -> dict[str, Any]:
        if not isinstance(strategy, str) or strategy not in {"tokenize", "mask", "hash"}:
            raise SkillError("Strategy must be tokenize, mask, or hash.")
        matches = _find_matches(text, manual)
        counts = self._counts(matches)
        token_to_value: dict[str, str] = {}
        value_to_token: dict[str, str] = {}
        counters: dict[str, int] = {}
        items: list[dict[str, str]] = []
        seen: set[str] = set()
        safe_parts: list[str] = []
        cursor = 0

        for item in matches:
            safe_parts.append(text[cursor:item["start"]])
            raw = item["value"]
            entity_type = item["type"]
            normalized = entity_type + "\0" + raw.casefold()
            if entity_type == "CREDENTIAL":
                replacement = "[MASKED_CREDENTIAL]"
            elif strategy == "tokenize":
                if normalized not in value_to_token:
                    counters[entity_type] = counters.get(entity_type, 0) + 1
                    token = f"[{entity_type}_{counters[entity_type]}]"
                    value_to_token[normalized] = token
                    token_to_value[token] = raw
                replacement = value_to_token[normalized]
            elif strategy == "mask":
                replacement = f"[MASKED_{entity_type}]"
            else:
                digest = hmac.new(self._hash_key, normalized.encode("utf-8"), hashlib.sha256).hexdigest()[:12].upper()
                replacement = f"[{entity_type}_HASH_{digest}]"
            safe_parts.append(replacement)
            if replacement not in seen:
                items.append({"type": entity_type, "label": item["label"], "token": replacement})
                seen.add(replacement)
            cursor = item["end"]
        safe_parts.append(text[cursor:])
        safe_text = "".join(safe_parts)

        vault_id: str | None = None
        if strategy == "tokenize" and token_to_value:
            vault_id = secrets.token_urlsafe(24)
            with self._lock:
                self._purge_expired()
                while len(self._vaults) >= self.max_vaults:
                    self._vaults.popitem(last=False)
                self._vaults[vault_id] = {
                    "tokens": token_to_value,
                    "created_at": time.time(),
                    "expires_at": time.time() + self.ttl_seconds,
                }
                self._record("cloak", strategy=strategy, vault_id=vault_id, counts=counts)
        else:
            with self._lock:
                self._record("cloak", strategy=strategy, counts=counts)

        return {
            "safe_text": safe_text,
            "strategy": strategy,
            "vault_id": vault_id,
            "findings": items,
            "counts": counts,
            "total": len(matches),
            "vault_expires_in_seconds": self.ttl_seconds if vault_id else None,
        }

    def uncloak(self, vault_id: str, text: str, approval_token: str | None = None) -> dict[str, Any]:
        if not isinstance(vault_id, str) or not vault_id:
            raise SkillError("A valid vault_id is required.")
        if not self.uncloak_token:
            raise SkillError("Uncloak is disabled. Configure a random VEIL_UNCLOAK_TOKEN of at least 32 characters on the local server first.")
        if not approval_token or not hmac.compare_digest(str(approval_token), str(self.uncloak_token)):
            with self._lock:
                self._record("uncloak_denied", vault_id=vault_id)
            raise SkillError("Uncloak approval was denied.")
        if not isinstance(text, str) or len(text) > MAX_TEXT_CHARS:
            raise SkillError("Text is missing or exceeds the size limit.")
        with self._lock:
            self._purge_expired()
            vault = self._vaults.get(vault_id)
            if not vault:
                raise SkillError("Vault not found or expired. Cloak again to create a new vault.")
            self._vaults.move_to_end(vault_id)
            token_map = dict(vault["tokens"])
            self._record("uncloak", vault_id=vault_id, restored=sum(1 for token in token_map if token in text))
        restored_text = text
        for token, original in sorted(token_map.items(), key=lambda pair: len(pair[0]), reverse=True):
            restored_text = restored_text.replace(token, original)
        return {"text": restored_text, "vault_id": vault_id, "restored_tokens": sum(1 for token in token_map if token in text)}

    def audit(self, limit: int = 100) -> dict[str, Any]:
        try:
            count = max(1, min(int(limit), 500))
        except (TypeError, ValueError):
            count = 100
        with self._lock:
            events = list(self._events)[-count:]
        return {"events": events, "total": len(events), "note": "Metadata only; raw text and original values are never recorded."}

    def run(self, name: str, arguments: dict[str, Any], *, approval_token: str | None = None) -> dict[str, Any]:
        if not isinstance(arguments, dict):
            raise SkillError("Skill arguments must be a JSON object.")
        if name == "veil.inspect":
            return self.inspect(arguments.get("text"), arguments.get("manual"))
        if name == "veil.cloak":
            return self.cloak(arguments.get("text"), arguments.get("strategy", "tokenize"), arguments.get("manual"))
        if name == "veil.uncloak":
            return self.uncloak(arguments.get("vault_id", ""), arguments.get("text"), approval_token)
        if name == "veil.audit":
            return self.audit(arguments.get("limit", 100))
        raise SkillError("Unknown skill. Use GET /api/skills to list available skills.")
