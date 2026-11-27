// Deploy RiddleVault to GenLayer studionet (chain 61999).
// Usage:
//   PRIVATE_KEY=0x<testnet key> node deploy/deploy.mjs
// The key is read from the environment only. This script never prints it
// and never writes it anywhere. Use a testnet-only key.
// Optional env: RPC_URL (default https://studio.genlayer.com/api)
// Output: deployment.json in the repo root (addresses and tx hash only).
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RPC_URL = process.env.RPC_URL || "https://studio.genlayer.com/api";
const PRIVATE_KEY = (process.env.PRIVATE_KEY || "").trim();
if (!/^0x[0-9a-fA-F]{64}$/.test(PRIVATE_KEY)) {
  console.error("PRIVATE_KEY env must be 0x + 64 hex (a testnet-only key).");
  process.exit(2);
}

const { createAccount, createClient } = await import("genlayer-js");
const { studionet } = await import("genlayer-js/chains");
const { TransactionStatus } = await import("genlayer-js/types");

const account = createAccount(PRIVATE_KEY);
console.log("Deployer:", account.address);
const client = createClient({ chain: studionet, endpoint: RPC_URL, account });

const code = await readFile(path.join(ROOT, "contracts", "riddle_vault.py"), "utf-8");
// Studionet charges protocol fees: every deploy must carry a fee
// distribution and its fee value. Unused budget is refunded at finalization.
const est = await client.estimateTransactionFees();
const fees = { distribution: est.distribution, feeValue: est.feeValue };
console.log(`Deploying riddle_vault.py (fee deposit ${est.feeValue} wei) …`);
const deployTx = await client.deployContract({ code, args: [], fees });
console.log("deploy tx:", deployTx);
let finalized = true;
try {
  await client.waitForTransactionReceipt({ hash: deployTx, status: TransactionStatus.FINALIZED, retries: 150, interval: 5000 });
} catch (e) {
  finalized = false;
  console.log("  wait timed out (the tx may still finalize):", String(e.message).slice(0, 160));
}

// On fee-charging studionet the outer EVM receipt's `to` is the consensus
// contract, so the contract address is read from the GenLayer transaction.
const deployed = await client.getTransaction({ hash: deployTx });
const execution = deployed?.txExecutionResultName;
console.log(`  status ${deployed?.statusName}, result ${deployed?.result_name}, execution ${execution}`);
if (execution !== "FINISHED_WITH_RETURN") {
  throw new Error("deploy did not execute cleanly (" + execution + "); nothing was written");
}
const contract = deployed?.to_address || deployed?.recipient;
if (!/^0x[0-9a-fA-F]{40}$/.test(contract || "")) {
  throw new Error("could not resolve the contract address from the deploy transaction");
}
console.log("Contract:", contract);

// Prove the contract answers, and that its commitment is the same sha256 a
// client computes locally (dummy inputs: a read reaches the RPC node).
const read = (functionName, args = []) => client.readContract({ address: contract, functionName, args });
const summary = JSON.parse(await read("get_summary"));
const local = createHash("sha256").update("demo-salt-0000:demo answer", "utf8").digest("hex");
const onchain = await read("commitment_for", ["demo answer", "demo-salt-0000"]);
console.log(`  get_summary: ${summary.riddles} riddle(s); commitment check ${onchain === local ? "matches" : "DIFFERS"}`);
if (onchain !== local) throw new Error("the contract's commitment differs from the local sha256");

await writeFile(path.join(ROOT, "deployment.json"), JSON.stringify({
  network: "studionet",
  chainId: 61999,
  rpc: RPC_URL,
  deployer: account.address,
  deployTx,
  deployFinalized: finalized,
  deployResult: deployed?.result_name || null,
  contractAddress: contract,
  explorer: `https://explorer-studio.genlayer.com/address/${contract}`,
  commitmentCheck: "sha256(salt + ':' + answer) matches a local computation",
  verified: true,
}, null, 2) + "\n");
console.log("Wrote deployment.json");
