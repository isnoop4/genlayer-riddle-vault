// Read-only state of a deployed RiddleVault. No key needed.
// Usage: CONTRACT=0x... node deploy/state.mjs
// Prints one short line per riddle and per guess (no free text).
const RPC_URL = process.env.RPC_URL || "https://studio.genlayer.com/api";
const CONTRACT = (process.env.CONTRACT || "").trim();
if (!/^0x[0-9a-fA-F]{40}$/.test(CONTRACT)) { console.error("CONTRACT env must be a 0x address"); process.exit(2); }
const { createAccount, createClient, generatePrivateKey } = await import("genlayer-js");
const { studionet } = await import("genlayer-js/chains");
const c = createClient({ chain: studionet, endpoint: RPC_URL, account: createAccount(generatePrivateKey()) });
const readJson = async (f, a = []) => JSON.parse(await c.readContract({ address: CONTRACT, functionName: f, args: a }));
const gen = (w) => Number(BigInt(w) / 10n ** 14n) / 10000;
const s = await readJson("get_summary");
console.log(`summary riddles=${s.riddles} locked=${gen(s.locked_wei)} paid=${gen(s.total_paid_wei)} balance=${gen(s.balance_wei)}`);
const page = await readJson("list_riddles", [0, 50]);
for (const r of page.items.slice().sort((a, b) => a.id - b.id)) {
  console.log(`#${r.id} status=${r.status} phase=${r.phase} pot=${gen(r.pot_wei)} prize=${gen(r.prize_wei)} guesses=${r.guesses.length} winner=${r.winner_index} guessBy=${new Date(r.guess_deadline * 1000).toISOString()} revealBy=${new Date(r.reveal_deadline * 1000).toISOString()}`);
  for (const g of r.guesses) console.log(`   g${g.index + 1} ${g.rejected ? "REJECTED" : g.match === null ? "unjudged" : g.match ? "MATCH" : "no-match"} refund=${gen(g.refund_wei || 0)} payout=${gen(g.payout_wei || 0)}`);
}
