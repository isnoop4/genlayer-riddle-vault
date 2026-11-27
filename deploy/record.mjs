// Read the final on-chain state and write the public record of the demo:
//   demo-results.json            steps (tx hashes) + final riddle records
//   docs/index.html              the page's recorded fallback block
// Usage: CONTRACT=0x... node deploy/record.mjs     (read-only, no key)
// Inputs: artifacts/first-run-steps.json, artifacts/play-results.json.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RPC_URL = process.env.RPC_URL || "https://studio.genlayer.com/api";
const CONTRACT = (process.env.CONTRACT || "").trim();
if (!/^0x[0-9a-fA-F]{40}$/.test(CONTRACT)) { console.error("CONTRACT env must be a 0x address"); process.exit(2); }
const { createAccount, createClient, generatePrivateKey } = await import("genlayer-js");
const { studionet } = await import("genlayer-js/chains");
const c = createClient({ chain: studionet, endpoint: RPC_URL, account: createAccount(generatePrivateKey()) });
const readJson = async (f, a = []) => JSON.parse(await c.readContract({ address: CONTRACT, functionName: f, args: a }));
const load = async (p) => JSON.parse(await readFile(path.join(ROOT, p), "utf8"));
const slim = (s) => ({ label: s.label.replace(/ "[^]*$/, ""), function: s.functionName, tx: s.tx, status: s.status, result: s.result, execution: s.execution });

const first = await load("artifacts/first-run-steps.json");
const play = await load("artifacts/play-results.json");
const summary = await readJson("get_summary");
const page = await readJson("list_riddles", [0, 20]);
const riddles = page.items;
const recordedAt = new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC";

const results = {
  contract: CONTRACT, network: "studionet", chainId: 61999, recordedAt,
  firstRun: { note: "Riddles #0-#2. The run was interrupted during development and the reveal window lapsed, so none of them was revealed. #2 was later settled with claim_unrevealed; #0 and #1 remain claimable by anyone.",
              startedAt: first.startedAt, steps: first.steps.map(slim) },
  secondRun: { note: "Riddles #3-#5 played end to end, plus claim_unrevealed on #2.", startedAt: play.startedAt, finishedAt: play.finishedAt || null,
               steps: play.steps.map(slim), errors: play.errors },
  summary, riddles,
};
await writeFile(path.join(ROOT, "demo-results.json"), JSON.stringify(results, null, 2) + "\n");

const tagOf = { create_riddle: "CREATE", guess: "GUESS", reveal: "REVEAL", judge: "JUDGE", claim_unrevealed: "REFUND" };
const names = { A: "#" + play.riddles.A.riddleId, B: "#" + play.riddles.B.riddleId, C: "#" + play.riddles.C.riddleId };
const events = play.steps.map((s) => {
  let text = s.label.replace(/^([ABC]) /, (m, k) => "Riddle " + names[k] + " ").replace(/^create ([ABC]) #\d+/, (m, k) => "Riddle " + names[k] + " created, prize locked")
    .replace(/^claim_unrevealed #(\d+)/, "Riddle #$1 never revealed: fees refunded, prize split among guessers");
  return { tag: tagOf[s.functionName] || "TX", text, tx: s.tx };
});
const recorded = { contract: CONTRACT, recordedAt, summary, riddles, events };
const file = path.join(ROOT, "docs", "index.html");
let html = await readFile(file, "utf8");
const re = /(<script type="application\/json" id="recorded">)[^]*?(<\/script>)/;
if (!re.test(html)) throw new Error("recorded block not found");
html = html.replace(re, (m, a, b) => a + JSON.stringify(recorded).replace(/</g, "\\u003c") + b);
await writeFile(file, html);
console.log(`recorded riddles=${riddles.length} events=${events.length} locked=${summary.locked_wei} paid=${summary.total_paid_wei}`);
for (const r of riddles.slice().sort((a, b) => a.id - b.id))
  console.log(`#${r.id} ${r.status} winner=${r.winner_index} paid=${r.paid_wei} verdicts=${r.guesses.map((g) => g.rejected ? "REJECTED" : g.match === null ? "-" : g.match ? "MATCH" : "no").join(",")}`);
