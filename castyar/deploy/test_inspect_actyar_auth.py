import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('inspect_actyar_auth', Path(__file__).with_name('inspect-actyar-auth.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class SafeAuthInventoryTest(unittest.TestCase):
    def test_private_values_never_enter_serialized_metadata(self):
        secret = 'private-sms-api-key-never-print-this'
        other_secret = 'different-running-private-api-key'
        file_values = {'SMSIR_API_KEY': secret, 'SMSIR_TEMPLATE_ID': '284160', 'DATABASE_URL': 'postgres://user:private-password@db/auth'}
        runtime = {'SMSIR_API_KEY': other_secret, 'SMSIR_TEMPLATE_ID': '284160'}
        rows = module.sms_metadata(file_values, runtime)
        encoded = json.dumps(rows)
        for value in [secret, other_secret, 'private-password', '284160']:
            self.assertNotIn(value, encoded)
        by_name = {row['name']: row for row in rows}
        self.assertFalse(by_name['SMSIR_API_KEY']['matches_env_file_literal'])
        self.assertTrue(by_name['SMSIR_TEMPLATE_ID']['matches_env_file_literal'])
        self.assertNotIn('DATABASE_URL', by_name)

    def test_env_quotes_and_missing_runtime_credential(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'app.env'
            path.write_text("export SMSIR_API_KEY='private-key'\nSMSIR_API_KEY_FILE=\"/private/key\"\nSMS_PROVIDER=${PROVIDER}\n# ignored\n")
            values = module.read_environment(path)
        rows = {row['name']: row for row in module.sms_metadata(values, {})}
        self.assertTrue(rows['SMSIR_API_KEY']['present_in_env_file'])
        self.assertFalse(rows['SMSIR_API_KEY']['present_in_container_environment'])
        self.assertIsNone(rows['SMSIR_API_KEY']['matches_env_file_literal'])
        self.assertTrue(rows['SMSIR_API_KEY_FILE']['configured_as_file'])
        self.assertTrue(rows['SMS_PROVIDER']['env_file_uses_interpolation'])
        self.assertNotIn('private-key', json.dumps(rows))


if __name__ == '__main__':
    unittest.main()
