"""Deploy the CI build and independently read its testnet instance executable."""
import hashlib
import json
import os
from pathlib import Path

from stellar_sdk import Account, Address, Keypair, Network, SorobanServer, TransactionBuilder, scval, xdr
from stellar_sdk.contract import AssembledTransaction, ContractClient


def verify(server, contract_id, digest, tx_hash, commit, destination):
    manifest = {
        "commit_sha": commit,
        "network": "testnet",
        "contract_id": contract_id,
        "wasm_sha256": digest,
        "deployment_tx_hash": tx_hash,
    }
    try:
        key = xdr.SCVal(xdr.SCValType.SCV_LEDGER_KEY_CONTRACT_INSTANCE)
        entry = server.get_contract_data(contract_id, key)
        if entry is None:
            raise RuntimeError("Missing contract instance")
        data = xdr.LedgerEntryData.from_xdr(entry.xdr).contract_data
        if data.contract != Address(contract_id).to_xdr_sc_address() or data.key != key:
            raise RuntimeError("Unexpected instance key")
        actual = data.val.instance.executable.wasm_hash.hash.hex()
        manifest["deployed_wasm_sha256"] = actual
        if actual != digest:
            raise RuntimeError("Deployed WASM digest mismatch")
    finally:
        # Never serialize RPC responses, environment variables or exceptions.
        destination.write_text(json.dumps(manifest, indent=2) + "\n")


def main():
    server = SorobanServer("https://soroban-testnet.stellar.org")
    signer = Keypair.from_secret(os.environ["STELLAR_DEPLOYER_SECRET_KEY"])
    source = signer.public_key
    network = Network.TESTNET_NETWORK_PASSPHRASE
    wasm = Path(os.environ["WASM_PATH"]).read_bytes()
    digest = hashlib.sha256(wasm).hexdigest()
    uploaded = ContractClient.upload_contract_wasm(wasm, source, signer, server, network)
    if uploaded.hex() != digest:
        raise RuntimeError("Upload digest mismatch")

    builder = (
        TransactionBuilder(Account(source, 0), network, base_fee=100)
        .append_create_contract_op(uploaded, source)
        .set_timeout(300)
    )
    deployment = AssembledTransaction(builder, server, signer)
    result = deployment.simulate().sign_and_submit(force=True)
    contract_id = scval.from_address(result).address
    tx_hash = deployment.built_transaction.hash_hex()
    if tx_hash != deployment.send_transaction_response.hash:
        raise RuntimeError("Unexpected deployment transaction hash")
    verify(server, contract_id, digest, tx_hash, os.environ["GITHUB_SHA"],
           Path("deployment-manifest.json"))
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        print(f"contract_id={contract_id}", file=output)


if __name__ == "__main__":
    main()
