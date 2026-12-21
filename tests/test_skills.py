import json
import unittest

from skills import PrivacySkills, SkillError, skill_definitions, skill_examples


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
