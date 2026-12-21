import unittest

from security_checks import evaluate_security


BASE_STATUS = {
    "demo": False,
    "bind_host": "127.0.0.1",
    "loopback": True,
    "provider": "ollama",
    "api_key_configured": False,
    "uncloak_token_configured": False,
    "uncloak_token_strength": "missing",
    "vault_ttl_seconds": 1800,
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


class SecurityCheckTests(unittest.TestCase):
    def test_local_baseline_passes_safe_configuration_but_remains_prototype_only(self):
        report = evaluate_security(BASE_STATUS)
        self.assertEqual(report["overall"], "PROTOTYPE_ONLY")
        self.assertFalse(report["commercial_use_approved"])
        self.assertIn("no native desktop installer", report["profile"]["deployment"])
        self.assertEqual(report["framework_summary"]["frameworks"], 6)
        controls = {item["id"]: item for item in report["controls"]}
        self.assertEqual(controls["network-bind"]["result"], "pass")
        self.assertEqual(controls["request-boundary"]["result"], "pass")
        self.assertEqual(controls["audit-evidence"]["result"], "blocker")
        framework_ids = {item["id"] for item in report["frameworks"]}
        self.assertEqual(framework_ids, {"canada-privacy", "soc2", "iso27001", "gdpr", "pci-dss", "hipaa"})
        self.assertEqual(report["framework_summary"]["certifications_issued"], 0)
        for framework in report["frameworks"]:
            self.assertTrue(framework["applicability"])
            self.assertTrue(framework["current_gaps"])
            self.assertTrue(framework["evidence_to_prepare"])
            self.assertTrue(framework["nature"])

    def test_non_loopback_service_is_a_blocker(self):
        status = dict(BASE_STATUS, bind_host="0.0.0.0", loopback=False)
        report = evaluate_security(status)
        control = next(item for item in report["controls"] if item["id"] == "network-bind")
        self.assertEqual(control["result"], "blocker")

    def test_weak_uncloak_secret_is_a_blocker(self):
        status = dict(BASE_STATUS, uncloak_token_configured=True, uncloak_token_strength="weak")
        report = evaluate_security(status)
        control = next(item for item in report["controls"] if item["id"] == "uncloak-approval")
        self.assertEqual(control["result"], "blocker")

    def test_demo_mode_is_not_marked_as_a_private_deployment(self):
        status = dict(BASE_STATUS, demo=True, bind_host="0.0.0.0", loopback=False)
        report = evaluate_security(status)
        controls = {item["id"]: item for item in report["controls"]}
        self.assertEqual(controls["network-bind"]["result"], "pass")
        self.assertEqual(controls["data-entry"]["result"], "warning")
        self.assertEqual(report["overall"], "PROTOTYPE_ONLY")


if __name__ == "__main__":
    unittest.main()
