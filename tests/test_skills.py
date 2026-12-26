import json
import subprocess
import unittest
from unittest.mock import patch

from skills import EngineUnavailable, PrivacySkills, SkillError, skill_definitions, skill_examples


class PrivacySkillsTests(unittest.TestCase):
    def test_skill_registry_is_agent_readable(self):
        names = {tool["name"] for tool in skill_definitions()}
        self.assertEqual(names, {"veil.inspect", "veil.cloak", "veil.uncloak", "veil.audit"})
        self.assertIn("input_schema", skill_definitions()[0])
        self.assertTrue(all(tool.get("examples") for tool in skill_definitions()))
        workflow_titles = {item["title"] for item in skill_examples()["workflows"]}
        self.assertIn("Cloak before an agent or model call", workflow_titles)

    def test_inspect_reports_types_without_values(self):
        service = PrivacySkills()
        source = "Email Alex at alex@example.test or call 416-555-0100."
        result = service.inspect(source, ["Alex"])
        self.assertGreaterEqual(result["total"], 3)
        serialized = json.dumps(result)
        self.assertNotIn("alex@example.test", serialized)
        self.assertNotIn("416-555-0100", serialized)
        self.assertIn("CUSTOM", result["counts"])

    def test_shared_engine_matches_extension_and_preserves_unicode_offsets(self):
        source = "🛡 Email Morgan at morgan@example.test; password=secret123"
        manual = ["Morgan"]
        script = (
            "const p=require('./extension/src/privacy.js');"
            "const d=JSON.parse(require('node:fs').readFileSync(0,'utf8'));"
            "process.stdout.write(JSON.stringify(p.redact(d.text,p.createVault(),d.manual).safe));"
        )
        extension = subprocess.run(
            ["node", "-e", script], input=json.dumps({"text": source, "manual": manual}),
            capture_output=True, text=True, encoding="utf-8", check=True,
        )
        service = PrivacySkills()
        self.assertEqual(service.cloak(source, manual=manual)["safe_text"], json.loads(extension.stdout))
        findings = service.inspect(source, manual=manual)["findings"]
        email = next(item for item in findings if item["type"] == "EMAIL")
        self.assertEqual(source[email["start"]:email["end"]], "morgan@example.test")

    def test_detection_failure_never_returns_or_records_unprotected_text(self):
        service = PrivacySkills()
        for error in (FileNotFoundError(), subprocess.TimeoutExpired("node", 15)):
            with self.subTest(error=type(error).__name__), patch("skills.subprocess.run", side_effect=error):
                with self.assertRaises(EngineUnavailable):
                    service.inspect("Email synthetic@example.test")
                with self.assertRaises(EngineUnavailable):
                    service.cloak("Email synthetic@example.test")
        invalid = subprocess.CompletedProcess(["node"], 0, stdout=b"invalid", stderr=b"")
        with patch("skills.subprocess.run", return_value=invalid):
            with self.assertRaises(EngineUnavailable):
                service.cloak("Email synthetic@example.test")
        self.assertEqual(service.audit()["total"], 0)

    def test_tokenize_and_authorized_uncloak(self):
        service = PrivacySkills(uncloak_token="local-approval-secret-must-be-at-least-32-chars")
        source = "Contact Alex at alex@example.test."
        cloaked = service.cloak(source, manual=["Alex"])
        safe = cloaked["safe_text"]
        self.assertNotIn("alex@example.test", safe)
        self.assertNotIn("Alex", safe)
        self.assertIsNotNone(cloaked["vault_id"])
        with self.assertRaises(SkillError):
            service.uncloak(cloaked["vault_id"], safe, "wrong")
        restored = service.uncloak(cloaked["vault_id"], safe, "local-approval-secret-must-be-at-least-32-chars")
        self.assertEqual(restored["text"], source)

    def test_mask_and_hash_are_not_reversible(self):
        service = PrivacySkills()
        source = "Email alex@example.test"
        for strategy in ("mask", "hash"):
            result = service.cloak(source, strategy=strategy)
            self.assertNotIn("alex@example.test", result["safe_text"])
            self.assertIsNone(result["vault_id"])

    def test_credentials_are_irreversibly_masked_for_every_strategy(self):
        service = PrivacySkills(uncloak_token="local-approval-secret-must-be-at-least-32-chars")
        samples = [
            'password="two words"',
            'password="word\\"suffix"',
            'api_key: "example-secret-value"',
            "OPENAI_API_KEY=example-secret-value",
            "AWS_SECRET_ACCESS_KEY=example-secret-value",
            "Authorization: Bearer abcdefgh.12345678",
            "ghp_abcdefghijklmnopqrstuvwxyz123456",
            "-----BEGIN PRIVATE KEY-----\nsynthetic-key-data\n-----END PRIVATE KEY-----",
        ]
        for sample in samples:
            for strategy in ("tokenize", "mask", "hash"):
                with self.subTest(sample=sample, strategy=strategy):
                    inspected = service.inspect(sample)
                    self.assertIn("CREDENTIAL", inspected["counts"])
                    result = service.cloak(sample, strategy=strategy)
                    self.assertIn("[MASKED_CREDENTIAL]", result["safe_text"])
                    if "suffix" in sample:
                        self.assertNotIn("suffix", result["safe_text"])
                    self.assertIsNone(result["vault_id"])
                    self.assertNotIn("example-secret-value", json.dumps(inspected))

    def test_credentials_take_priority_over_overlapping_manual_terms(self):
        service = PrivacySkills()
        result = service.cloak("password=alex@example.test", manual=["password=alex"])
        self.assertEqual(result["safe_text"], "[MASKED_CREDENTIAL]")
        self.assertIsNone(result["vault_id"])
        self.assertEqual(service.inspect("A password policy is important")["total"], 0)

    def test_mixed_credential_and_email_restores_only_email(self):
        approval = "local-approval-secret-must-be-at-least-32-chars"
        service = PrivacySkills(uncloak_token=approval)
        source = "Email alex@example.test; password=secret123"
        inspected = service.inspect(source)
        credential = next(item for item in inspected["findings"] if item["type"] == "CREDENTIAL")
        self.assertEqual(source[credential["start"]:credential["end"]], "secret123")
        result = service.cloak(source)
        self.assertEqual(result["counts"], {"EMAIL": 1, "CREDENTIAL": 1})
        restored = service.uncloak(result["vault_id"], result["safe_text"], approval)
        self.assertEqual(restored["text"], "Email alex@example.test; password=[MASKED_CREDENTIAL]")
        self.assertNotIn("secret123", json.dumps(service.audit()))

    def test_labeled_names_accounts_and_card_details(self):
        approval = "local-approval-secret-must-be-at-least-32-chars"
        service = PrivacySkills(uncloak_token=approval)
        source = ("Name: Renée O'Neil; account number: 1234-5678; personal: alex@example.test; "
                  "work: alex@company.test; card number: 1234 5678 9012 3456; expiry: 12/28; CVV: 123")
        inspected = service.inspect(source)
        for kind in ("NAME", "ACCOUNT", "EMAIL", "CARD", "CARD_EXPIRY", "CREDENTIAL"):
            self.assertIn(kind, inspected["counts"])
        result = service.cloak(source)
        for value in ("Renée O'Neil", "1234-5678", "alex@example.test", "alex@company.test",
                      "1234 5678 9012 3456", "12/28", "CVV: 123"):
            self.assertNotIn(value, result["safe_text"])
            self.assertNotIn(value, json.dumps(inspected, ensure_ascii=False))
        restored = service.uncloak(result["vault_id"], result["safe_text"], approval)["text"]
        self.assertIn("Renée O'Neil", restored)
        self.assertIn("CVV: [MASKED_CREDENTIAL]", restored)

    def test_labeled_values_repeat_and_overlap_manual_terms(self):
        service = PrivacySkills()
        source = "Name: Morgan Reyes; Morgan Reyes owns account no: 12345678; number 12345678."
        result = service.cloak(source)
        self.assertNotIn("Morgan Reyes", result["safe_text"])
        self.assertNotIn("12345678", result["safe_text"])
        adjacent = service.cloak("First name: Morgan Last name: Reyes. Morgan and Reyes.")
        self.assertNotIn("Morgan", adjacent["safe_text"])
        self.assertNotIn("Reyes", adjacent["safe_text"])
        self.assertTrue(service.cloak("Name: 'Morgan'; Morgan.")["safe_text"].endswith("[NAME_1]."))
        overlap = service.cloak("Account number: 123456789012345", manual=["Account number: 1234"])
        self.assertNotIn("56789012345", overlap["safe_text"])
        self.assertEqual(service.inspect("The account balance is 37.")["total"], 0)

    def test_global_identifiers_phones_and_postal_codes(self):
        service = PrivacySkills()
        cases = [
            ("IBAN GB29 NWBK 6016 1331 9268 19", "ACCOUNT"),
            ("IBAN DE89370400440532013000", "ACCOUNT"),
            ("UK NI AB123456C", "GOV_ID"),
            ("NHS 999 999 9999", "GOV_ID"),
            ("PAN AAAPL1234C", "GOV_ID"),
            ("Aadhaar 2345 6789 0123", "GOV_ID"),
            ("Spanish DNI 12345678Z", "GOV_ID"),
            ("French NIR 1551275123456 06", "GOV_ID"),
            ("CPF 529.982.247-25", "GOV_ID"),
            ("Canadian postal K1A 0B1", "ADDRESS"),
            ("postcode SW1A 1AA", "ADDRESS"),
            ("ZIP code: 90210", "ADDRESS"),
            ("PIN code: 110001", "ADDRESS"),
            ("Call +91 98765 43210", "PHONE"),
            ("Call +44 20 7946 0958", "PHONE"),
            ("Call +442079460958", "PHONE"),
            ("Rue de Rivoli 12", "ADDRESS"),
            ("Calle Mayor 5", "ADDRESS"),
            ("Hauptstrasse 12", "ADDRESS"),
        ]
        for source, entity_type in cases:
            with self.subTest(source=source):
                inspected = service.inspect(source)
                self.assertIn(entity_type, inspected["counts"], source)
                cloaked = service.cloak(source)
                lookup = service._vaults[cloaked["vault_id"]]["tokens"] if cloaked["vault_id"] else {}
                restored = source
                for token, original in lookup.items():
                    restored = restored.replace(token, original)
                self.assertEqual(restored, source)
        fake = service.cloak("Fake IBAN GB29 NWBK 6016 1331 9268 18 should stay")
        self.assertEqual(fake["total"], 0)
        plain = service.cloak("balance 37 and code 123456 and date 2026-01-15")
        self.assertEqual(plain["total"], 0)
        for source in ("Passwort: geheim123", "contraseña=clave123456", "senha: segredo123"):
            with self.subTest(source=source):
                self.assertIn("[MASKED_CREDENTIAL]", service.cloak(source)["safe_text"])

    def test_secret_formats_and_confidential_wording(self):
        service = PrivacySkills()
        masked_cases = [
            ("JWT eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart123456", "eyJhbGciOiJIUzI1NiJ9"),
            ("db postgres://admin:supersecret@db.internal:5432/prod", "supersecret"),
            ("hook https://hooks.slack.com/services/T000/B000/XXXXsecret", "XXXXsecret"),
            ("key pk_live_51H7examplekey1234", "pk_live_51H7examplekey1234"),
            ("key glpat-1234567890abcdef", "glpat-1234567890abcdef"),
            ("token Xk9pQ2mZ7vR4sT8wY3nB6hJ5fD8saQ2", "Xk9pQ2mZ7vR4sT8wY3nB6hJ5fD8saQ2"),
            ("-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC", "MIIEvQIBADANBgkqhkiG9w0BAQEFAASC"),
        ]
        for source, secret in masked_cases:
            with self.subTest(source=source):
                result = service.cloak(source)
                self.assertIn("[MASKED_CREDENTIAL]", result["safe_text"])
                self.assertNotIn(secret, result["safe_text"])
        typed_cases = [
            ("Steuer-ID: 12345678903", "GOV_ID"),
            ("passport C12345678", "GOV_ID"),
            ("driver licence D123456789", "GOV_ID"),
            ("GPS 43.651070, -79.347015", "ADDRESS"),
            ("server 192.168.1.10", "NETWORK"),
            ("https://wiki.internal.corp/runbook", "NETWORK"),
            ("strictly confidential board deck", "SENSITIVE"),
            ("patient diagnosis attached", "SENSITIVE"),
        ]
        for source, entity_type in typed_cases:
            with self.subTest(source=source):
                self.assertIn(entity_type, service.inspect(source)["counts"])
        self.assertEqual(service.cloak("Steuer-ID: 12345678900")["counts"].get("GOV_ID", 0), 0)
        self.assertEqual(service.cloak("commit a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8 is public")["total"], 0)
        self.assertEqual(service.cloak("uuid 550e8400-e29b-41d4-a716-446655440000 trace")["total"], 0)
        self.assertEqual(service.cloak("ordinary text about passports and driving licences")["total"], 0)

    def test_uncloak_disabled_without_strong_server_token(self):
        service = PrivacySkills(uncloak_token="short")
        self.assertEqual(service.uncloak_token_strength, "weak")
        result = service.cloak("Contact alex@example.test")
        with self.assertRaisesRegex(SkillError, "32 characters"):
            service.uncloak(result["vault_id"], result["safe_text"], "short")

    def test_audit_has_metadata_only(self):
        service = PrivacySkills()
        secret = "alex@example.test"
        service.cloak("Contact " + secret)
        audit = json.dumps(service.audit())
        self.assertNotIn(secret, audit)
        self.assertIn('"action": "cloak"', audit)


if __name__ == "__main__":
    unittest.main()
