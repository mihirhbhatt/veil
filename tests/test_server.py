import os
import unittest

from providers import provider_settings


class ProviderSettingsTests(unittest.TestCase):
    def test_ollama_is_the_default_and_uses_no_key(self):
        old = {key: os.environ.get(key) for key in ("PROVIDER", "OLLAMA_MODEL", "OPENAI_API_KEY")}
        try:
            os.environ.pop("PROVIDER", None)
            os.environ.pop("OLLAMA_MODEL", None)
            os.environ.pop("OPENAI_API_KEY", None)
            settings = provider_settings()
            self.assertEqual(settings["provider"], "ollama")
            self.assertEqual(settings["model"], "llama3.2:3b")
            self.assertTrue(settings["model_enabled"])
        finally:
            for key, value in old.items():
                if value is None:
                    os.environ.pop(key, None)
                else:
                    os.environ[key] = value

    def test_api_mode_requires_a_key(self):
        old = {key: os.environ.get(key) for key in ("PROVIDER", "OPENAI_API_KEY")}
        try:
            os.environ["PROVIDER"] = "openai_compatible"
            os.environ.pop("OPENAI_API_KEY", None)
            self.assertFalse(provider_settings()["model_enabled"])
            os.environ["OPENAI_API_KEY"] = "example-key"
            self.assertTrue(provider_settings()["model_enabled"])
        finally:
            for key, value in old.items():
                if value is None:
                    os.environ.pop(key, None)
                else:
                    os.environ[key] = value


if __name__ == "__main__":
    unittest.main()
