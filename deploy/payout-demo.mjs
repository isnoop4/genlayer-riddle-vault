// Payout proof for Riddle Vault on a deployed contract: one riddle that is
// won and one that stays unsolved, each checked by balances.
// Usage:
//   CONTRACT=0x... node deploy/payout-demo.mjs
// No key is needed: the creator, the two players and the account that calls
// judge are fresh throwaway accounts, generated in memory, funded through
// Studio's sim_fundAccount and discarded. Answers and salts are public once
// revealed, so nothing secret is written.
//
// A payout counts only if the GEN arrived. judge() is sent by an account
// that is neither the winner nor the creator, so the payee never pays a fee
// in that transaction: the payee's balance must rise by exactly the pot and
// the contract's must fall by exactly the pot, or the run stops.
//
// Every write is sent once, one at a time, and never re-sent.
// Output: payout-results.json in the repo root (tx hashes, balances and
// on-chain records only).
import { createHash, randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, process.env.OUT_FILE || "payout-results.json");
const RPC_URL = process.env.RPC_URL || "https://studio.genlayer.com/api";
const CONTRACT = (process.env.CONTRACT || "").trim();
const GUESS_SECONDS = Number(process.env.GUESS_SECONDS || 240);
const REVEAL_SECONDS = Number(process.env.REVEAL_SECONDS || 900);
if (!/^0x[0-9a-fA-F]{40}$/.test(CONTRACT)) { console.error("CONTRACT env must be a 0x address"); process.exit(2); }

const { createAccount, createClient, generatePrivateKey } = await import("genlayer-js");
const { studionet } = await import("genlayer-js/chains");
const { TransactionStatus } = await import("genlayer-js/types");

const GEN = 10n ** 18n;
const TENTH = GEN / 10n;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rpc = async (method, params) => {
  const r = await fetch(RPC_URL, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(`${method} failed: ${j.error.message}`);
  return j.result;
};
const balanceOf = async (address) => BigInt(await rpc("eth_getBalance", [address, "latest"]));
const actor = async (role) => {
  const account = createAccount(generatePrivateKey());
  await rpc("sim_fundAccount", [account.address, 10 * 1e18]);
  console.log(`  ${role}: ${account.address} (throwaway, funded)`);
  return { role, account, client: createClient({ chain: studionet, endpoint: RPC_URL, account }) };
};
const reader = createClient({ chain: studionet, endpoint: RPC_URL });
const read = async (functionName, args = []) => {
  for (let i = 0; ; i++) {
    try { return await reader.readContract({ address: CONTRACT, functionName, args }); }
    catch (e) { if (i >= 2 || /rate limit/i.test(String(e?.message))) throw e; await sleep(4000); }
  }
};
const riddleOf = async (id) => JSON.parse(await read("get_riddle", [id]));

const run = { contract: CONTRACT, rpc: RPC_URL, startedAt: new Date().toISOString(), riddles: [] };
const big = (k, v) => (typeof v === "bigint" ? v.toString() : v);
const save = () => writeFile(OUT, JSON.stringify(run, big, 2) + "\n");

async function send(record, who, label, functionName, args, value = 0n) {
  let est;
  try { est = await who.client.estimateTransactionFeesForWrite({ address: CONTRACT, functionName, args, value }); }
  catch { est = await who.client.estimateTransactionFees(); }
  const fees = { distribution: est.distribution, feeValue: est.feeValue };
  if (est.messageAllocations) fees.messageAllocations = est.messageAllocations;
  const hash = await who.client.writeContract({ address: CONTRACT, functionName, args, value, fees });
  const step = { label, functionName, from: who.account.address, value: value.toString(), tx: hash };
  record.steps.push(step); await save();
  try { await who.client.waitForTransactionReceipt({ hash, status: TransactionStatus.FINALIZED, retries: 150, interval: 5000 }); }
  catch (e) { console.log(`    wait problem (${String(e.message).slice(0, 80)}); reading the transaction directly`); }
  let t = null;
  for (let i = 0; i < 6 && !t; i++) { try { t = await who.client.getTransaction({ hash }); } catch { await sleep(5000); } }
  step.status = t?.statusName; step.result = t?.result_name; step.execution = t?.txExecutionResultName;
  console.log(`  ${label}: ${hash} ${step.status} / ${step.result} / ${step.execution}`);
  await save();
  if (step.status !== "FINALIZED" || step.execution !== "FINISHED_WITH_RETURN") throw new Error(`${label} did not execute cleanly; stopping`);
  return step;
}

async function play(spec) {
  console.log(`\n[riddle] ${spec.name}`);
  const record = { name: spec.name, expected: spec.expected, steps: [] };
  run.riddles.push(record);
  const creator = await actor("creator");
  const players = [];
  for (let i = 0; i < spec.guesses.length; i++) players.push(await actor(`player ${i + 1}`));
  const caller = await actor("judge caller");
  const salt = randomBytes(12).toString("hex");
  const commitment = createHash("sha256").update(`${salt}:${spec.answer}`).digest("hex");
  if (String(await read("commitment_for", [spec.answer, salt])).replace(/^0x/, "") !== commitment) throw new Error("commitment check failed");

  const before = Number(await read("get_riddle_count"));
  await send(record, creator, "create_riddle", "create_riddle", [spec.question, commitment, spec.fee, GUESS_SECONDS, REVEAL_SECONDS], spec.prize);
  const id = before;
  const created = await riddleOf(id);
  if (created.creator.toLowerCase() !== creator.account.address.toLowerCase()) throw new Error("riddle read-back does not match");
  record.riddleId = id; record.creator = creator.account.address; record.question = spec.question;
  for (let i = 0; i < players.length; i++) {
    await send(record, players[i], `guess ${i + 1}`, "guess", [id, spec.guesses[i]], spec.fee);
  }
  record.players = players.map((p) => p.account.address);
  for (;;) {
    const r = await riddleOf(id);
    const left = r.guess_deadline - Math.floor(Date.now() / 1000);
    if (r.phase !== "GUESSING" && left < 0) break;
    console.log(`  guessing closes in about ${Math.max(left, 0)} s, waiting`);
    await sleep(Math.min(Math.max(left, 5), 30) * 1000);
  }
  await send(record, creator, "reveal", "reveal", [id, spec.answer, salt]);
  record.answer = spec.answer; record.salt = salt;

  const pot = spec.prize + spec.fee * BigInt(players.length);
  const payee = spec.expected === "WON" ? players[spec.winner].account.address : creator.account.address;
  const balBefore = { payee: await balanceOf(payee), contract: await balanceOf(CONTRACT) };
  const step = await send(record, caller, "judge", "judge", [id]);
  const balAfter = { payee: await balanceOf(payee), contract: await balanceOf(CONTRACT) };
  const end = await riddleOf(id);
  const payeeChange = balAfter.payee - balBefore.payee, contractChange = balAfter.contract - balBefore.contract;
  const asExpected = end.status === spec.expected && (spec.expected !== "WON" || end.winner.toLowerCase() === payee.toLowerCase());
  const arrived = payeeChange === pot && contractChange === -pot;
  step.payout = { payee, payeeRole: spec.expected === "WON" ? `player ${spec.winner + 1} (winner)` : "creator",
    payeeIsSender: false, amount: pot, before: balBefore, after: balAfter, payeeChange, contractChange, arrived };
  record.final = { status: end.status, winner_index: end.winner_index, winner: end.winner, paid_wei: end.paid_wei, note: end.note,
    guesses: end.guesses.map((g) => ({ index: g.index, player: g.player, text: g.text, rejected: g.rejected === true, match: g.match ?? null })) };
  record.asExpected = asExpected;
  console.log(`  status ${end.status}, winner index ${end.winner_index}; balance: payee ${payeeChange} wei, contract ${contractChange} wei, arrived ${arrived}`);
  await save();
  if (!arrived) throw new Error("the pot did not arrive in the payee's balance; stopping");
  if (!asExpected) throw new Error(`riddle ended ${end.status}, expected ${spec.expected}; stopping`);
}

await play({ name: "won by a reworded guess", expected: "WON", winner: 1,
  question: "I have two hands and a face, but no arms and no eyes. What am I?",
  answer: "a clock", guesses: ["a mirror", "a wall clock that tells the time"], prize: GEN, fee: 2n * TENTH });
await play({ name: "unsolved, pot back to the creator", expected: "UNSOLVED",
  question: "The more you take of me, the more you leave behind. What am I?",
  answer: "footsteps", guesses: ["money", "photographs"], prize: 5n * TENTH, fee: TENTH });

run.summary = JSON.parse(await read("get_summary"));
run.contractBalanceAfter = await balanceOf(CONTRACT);
run.finishedAt = new Date().toISOString();
await save();
console.log(`\ncontract balance now ${run.contractBalanceAfter} wei`);
console.log("Wrote", path.basename(OUT));
