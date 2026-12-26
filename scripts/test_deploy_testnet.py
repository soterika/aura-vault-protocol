import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

from stellar_sdk import Address, xdr

from deploy_testnet import verify


class ManifestTests(unittest.TestCase):
    def test_instance_digest(self):
        contract = Address.from_raw_contract(bytes(32))
        key = xdr.SCVal(xdr.SCValType.SCV_LEDGER_KEY_CONTRACT_INSTANCE)
        for actual in ["aa" * 32, "bb" * 32]:
            with self.subTest(actual=actual), tempfile.TemporaryDirectory() as tmp:
                executable = xdr.ContractExecutable(
                    xdr.ContractExecutableType.CONTRACT_EXECUTABLE_WASM,
                    xdr.Hash(bytes.fromhex(actual)),
                )
                instance = xdr.SCVal(
                    xdr.SCValType.SCV_CONTRACT_INSTANCE,
                    instance=xdr.SCContractInstance(executable, None),
                )
                data = xdr.ContractDataEntry(
                    xdr.ExtensionPoint(0), contract.to_xdr_sc_address(), key,
                    xdr.ContractDataDurability.PERSISTENT, instance,
                )
                entry = xdr.LedgerEntryData(xdr.LedgerEntryType.CONTRACT_DATA, contract_data=data)
                server = Mock()
                server.get_contract_data.return_value = SimpleNamespace(xdr=entry.to_xdr())
                path = Path(tmp) / "manifest.json"
                args = (server, contract.address, "aa" * 32, "cc" * 32, "dd" * 20, path)
                if actual == "aa" * 32:
                    verify(*args)
                else:
                    with self.assertRaisesRegex(RuntimeError, "digest mismatch"):
                        verify(*args)
                server.get_contract_data.assert_called_once_with(contract.address, key)
                self.assertEqual(json.loads(path.read_text()), {
                    "commit_sha": "dd" * 20, "network": "testnet",
                    "contract_id": contract.address, "deployment_tx_hash": "cc" * 32,
                    "wasm_sha256": "aa" * 32, "deployed_wasm_sha256": actual,
                })


if __name__ == "__main__":
    unittest.main()
