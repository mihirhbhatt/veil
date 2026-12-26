#!/usr/bin/env python3
"""Generate Veil's CycloneDX SBOM (docs/sbom.cyclonedx.json).

Zero third-party dependencies: standard library only. Inventory = the shipped
source files (extension, engine, Python backend, landing page) with SHA-256
hashes, so reviewers can verify a downloaded tree against the SBOM.
Run:  python3 scripts/gen-sbom.py
"""
import hashlib
import json
import pathlib
import uuid
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "sbom.cyclonedx.json"

PATHS = [
    "privacy.js",
    "engine_bridge.js",
    "skills.py",
    "providers.py",
    "veil_cli.py",
    "server.py",
    "security_checks.py",
    "app.js",
    "extension/manifest.json",
    "extension/src/privacy.js",
    "extension/src/content.js",
    "extension/src/background.js",
    "extension/src/docx.js",
    "extension/src/pdf.js",
    "extension/src/popup.html",
    "extension/src/popup.css",
    "extension/src/popup.js",
    "extension/src/welcome.html",
    "extension/src/secure-composer.html",
    "extension/src/secure-composer.css",
    "extension/src/secure-composer.js",
    "extension/icons/icon.svg",
    "site/index.html",
    "site/privacy.html",
]
DESCRIPTIONS = {
    "privacy.js": "Shared pattern/checksum detection engine (single source of truth)",
    "engine_bridge.js": "Local Node.js bridge to the shared detection engine",
    "skills.py": "Python CLI/backend skills using the shared detector",
    "extension/src/content.js": "Extension content script: badge, panel, warning, Shield overlay, attachment watching",
    "extension/src/background.js": "Extension service worker: settings defaults, menus, custom-domain registration, Shield relay",
    "extension/src/docx.js": "On-device DOCX text extraction (body, comments, headers/footers, properties)",
    "extension/src/pdf.js": "On-device basic PDF text extraction (FlateDecode content streams)",
    "extension/src/secure-composer.js": "Shield Mode private composer page logic (extension origin)",
    "extension/manifest.json": "MV3 manifest: least-privilege permissions",
}


def sha256(path: pathlib.Path) -> str:
    data = path.read_bytes()
    if b"\r\n" in data:
        raise ValueError(f"{path} contains CRLF line endings; convert it to LF before generating the SBOM")
    return hashlib.sha256(data).hexdigest()


def main() -> None:
    manifest = json.loads((ROOT / "extension" / "manifest.json").read_text(encoding="utf-8"))
    version = str(manifest.get("version", "0.0.0"))
    components = []
    for rel in PATHS:
        path = ROOT / rel
        if not path.is_file():
            continue
        components.append({
            "bom-ref": f"veil:{rel}",
            "type": "file",
            "name": rel,
            "version": version,
            "description": DESCRIPTIONS.get(rel, "Veil shipped source file"),
            "hashes": [{"alg": "SHA-256", "content": sha256(path)}],
            "properties": [
                {"name": "veil:path", "value": rel},
                {"name": "veil:thirdParty", "value": "false"},
            ],
        })
    bom = {
        "bomFormat": "CycloneDX",
        "specVersion": "1.6",
        "serialNumber": "urn:uuid:" + str(uuid.uuid5(uuid.NAMESPACE_URL, f"https://github.com/mihirhbhatt/veil@{version}")),
        "version": 1,
        "metadata": {
            "timestamp": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "tools": [{"service": {"name": "scripts/gen-sbom.py", "version": "1", "group": "veil"}}],
            "component": {
                "bom-ref": "veil:extension",
                "type": "application",
                "name": "Veil — Cloak sensitive data before AI (Chrome extension)",
                "version": version,
                "description": "Local-first MV3 extension + shared engine. No third-party runtime dependencies; platform APIs only.",
                "externalReferences": [
                    {"type": "website", "url": "https://github.com/mihirhbhatt/veil"},
                    {"type": "vcs", "url": "https://github.com/mihirhbhatt/veil"},
                ],
                "properties": [
                    {"name": "veil:thirdPartyDependencies", "value": "none (extension runtime)"},
                    {"name": "veil:language", "value": "JavaScript (browser), Python (local backend/CLI)"},
                ],
            },
        },
        "components": components,
        "dependencies": [{
            "ref": "veil:extension",
            "dependsOn": [c["bom-ref"] for c in components],
        }],
    }
    OUT.write_text(json.dumps(bom, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)} with {len(components)} components (version {version})")


if __name__ == "__main__":
    main()
