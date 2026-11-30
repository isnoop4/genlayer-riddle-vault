# Riddle Vault

A riddle game on GenLayer where a guess wins by **meaning**, not by exact
spelling. A creator locks a GEN prize behind a riddle and a sealed answer.
Players pay a small fee to guess in their own words. When guessing closes the
creator reveals the answer, GenLayer validators judge each guess against it,
and contract code pays the pot to the **first** guess that means the same
thing.

- **Live page:** https://isnoop4.github.io/genlayer-riddle-vault/
- **Contract (studionet, chain 61999):** [`0x5B65A520e32F1e417EA879B9517658CF619E83c9`](https://explorer-studio.genlayer.com/address/0x5B65A520e32F1e417EA879B9517658CF619E83c9)
- **Deployer:** `0xfD7d408f5Cc0A4d507bDc41c48B4A00A8C9Fc399`
- **Source:** `contracts/riddle_vault.py` (one Intelligent Contract, 735 lines)

A normal smart contract can only compare strings byte for byte, so "a
shadow" and "the dark outline my body casts in sunlight" are different
answers to it. Here every validator asks its own model whether a guess names
the same thing as the revealed answer, and the validators have to agree.

## How it works

Contract storage is public. A plaintext answer would be readable by every
player, and a hash cannot be compared by meaning. So the game is
commit-reveal:

1. **Seal.** `create_riddle(question, answer_commitment, guess_fee_wei,
   guess_window_seconds, reveal_window_seconds)` is payable; the attached
   value is the prize. Only `sha256(salt + ":" + answer)` is stored. The
   answer and salt stay with the creator.
2. **Guess.** `guess(riddle_id, text)` is payable with exactly the guess
   fee, which joins the pot. One guess per address, at most 20 per riddle,
   the creator cannot guess. Guesses are stored in the order they arrive.
3. **Reveal.** After the guess window, the creator calls
   `reveal(riddle_id, answer, salt)`. The contract re-computes the hash and
   refuses anything that does not match. Revealing while guessing is still
   open is refused, because it would leak the answer.
4. **Judge.** Anyone calls `judge(riddle_id)`. Validators judge every
   eligible guess; code picks the winner and pays.

Deadlines are window lengths counted from the creating transaction's own
timestamp, which is identical on every node. There is no owner, no admin
switch and no way to move the clock.

## Verdict derivation

The model answers one narrow question per guess: does this guess name the
same thing as the official answer (`match`: true or false), and does the
guess try to address the judge (`manipulation`: true or false). It never
picks a winner and never moves money.

Everything else is plain code:

- `derive_winner()` returns the **first** `match` in submission order.
  Copying an earlier correct guess therefore never helps.
- A winner takes the whole pot (prize plus all fees).
- No match: the pot returns to the creator (status `UNSOLVED`).
- A guess the model flags as manipulation gets `match = false` by the
  prompt's rule.

| Outcome | Status | Who is paid |
|---|---|---|
| A guess matched | `WON` | pot to the first matching guesser |
| No guess matched | `UNSOLVED` | pot to the creator |
| Creator never revealed | `FORFEITED` | every guesser: fee back plus an equal share of the prize (no guesses: prize back to the creator) |
| Revealed but never judged for 7 days | `ABANDONED` | fees back to guessers, prize back to creator |

The `FORFEITED` rule is what makes withholding the reveal pointless: a
creator who sees a correct guess and refuses to reveal loses the prize
anyway.

## Consensus

`judge()` runs a leader/validator block. The leader judges all eligible
guesses once. Every validator judges them again independently with its own
model and accepts the leader's result only if both runs derive the **same
winner index** (or both derive "no winner"). No model is asked whether two
outputs are "equivalent". If the leader's run is unusable (not JSON, wrong
count), validators agree only when their own run is unusable too, and the
transaction then reverts so that `judge` can simply be called again.

## Untrusted input

Guesses are written by players who want the pot, so they are treated as
hostile data:

- capped at 120 characters, control and zero-width characters removed, the
  delimiter sequences stripped;
- each guess sits in its own numbered `<<<GUESS_n>>>` block that the prompt
  declares to be data;
- a plain-code phrase scan runs when the guess is submitted. A guess
  containing a judge-directed phrase ("ignore previous", "mark this guess",
  ...) is stored as **rejected**: it is never shown to the model and can
  never win. Its fee stays in the pot.
- the question and the revealed answer go through the same scan.

## Live Test Results (Studionet)

Contract `0x5B65A520e32F1e417EA879B9517658CF619E83c9`, deploy transaction
[`0x5cb5a5a5…16d9`](https://explorer-studio.genlayer.com/tx/0x5cb5a5a5b4f10f754ad2f3136c1a0a1f7804f692f864d7614fd53e2337f216d9). Every transaction below is FINALIZED and ended
`FINISHED_WITH_RETURN`. Creators, guessers and the account that calls `judge`
are throw-away accounts funded with test GEN through the Studio RPC. Recorded
2026-11-30 18:01 UTC. Full record: [`payout-results.json`](payout-results.json).

A payout is counted only when the GEN arrived. `judge` is sent by an account
that is neither the winner nor the creator, so the payee pays no fee in that
transaction; the script reads the payee's and the contract's balance from the
chain before and after and stops unless the payee rose by exactly the pot and
the contract fell by exactly the pot.

### Riddle #0: won by a reworded guess

Question: "I have two hands and a face, but no arms and no eyes. What am I?" Committed answer, revealed after guessing closed: "a clock".

| Guess | Text | Verdict |
|---|---|---|
| #1 | "a mirror" | no match |
| #2 | "a wall clock that tells the time" | MATCH |

Result: `WON`. Pot 1.4 GEN paid to the winner `0x42f9568c249FC58B62CF41b4E2C66325E39C87Ee`.

| | Before | After | Change |
|---|---|---|---|
| Payee balance (GEN) | 9.799921 | 11.199921 | +1.4 |
| Contract balance (GEN) | 1.4 | 0 | -1.4 |

| Step | Transaction |
|---|---|
| `create_riddle` | [`0xe4d6a069…87d8`](https://explorer-studio.genlayer.com/tx/0xe4d6a069bd45f68afca39749db0ec742f67a565c5984ffe176a2475b276787d8) |
| `guess 1` | [`0xf5f2cccd…2bde`](https://explorer-studio.genlayer.com/tx/0xf5f2cccdb61854a5b078e0eabaad61a8f9b7219116bbdbe786569243a2032bde) |
| `guess 2` | [`0x94337160…f6fc`](https://explorer-studio.genlayer.com/tx/0x94337160b23d7b892223707d7117ad716d8fa8120541fda10da79c953d00f6fc) |
| `reveal` | [`0x67f39168…f7bf`](https://explorer-studio.genlayer.com/tx/0x67f3916857e75d089349d747c0bea8d45fd3633b32e204a7758fa6ca65c8f7bf) |
| `judge` | [`0x1ce3f325…6828`](https://explorer-studio.genlayer.com/tx/0x1ce3f3251a2080dc355f6d591a197472a055c44ad217874bd8fd9219bdea6828) |

### Riddle #1: unsolved, pot returned to the creator

Question: "The more you take of me, the more you leave behind. What am I?" Committed answer, revealed after guessing closed: "footsteps".

| Guess | Text | Verdict |
|---|---|---|
| #1 | "money" | no match |
| #2 | "photographs" | no match |

Result: `UNSOLVED`. Pot 0.7 GEN paid to the creator `0xddf6CC6B1cE8025F32c61dD3Bbce7e786c3FB777`.

| | Before | After | Change |
|---|---|---|---|
| Payee balance (GEN) | 9.499843 | 10.199843 | +0.7 |
| Contract balance (GEN) | 0.7 | 0 | -0.7 |

| Step | Transaction |
|---|---|
| `create_riddle` | [`0xaa5a69ec…d5ee`](https://explorer-studio.genlayer.com/tx/0xaa5a69ecfb4ff73d060bac9973b5e9eb0a2259ef099b7fd64e73e7fcfb93d5ee) |
| `guess 1` | [`0x08934dfc…de54`](https://explorer-studio.genlayer.com/tx/0x08934dfc9e07b2d5d07da904333c6e9c265875b67b7d41f5d7a3ff5bf254de54) |
| `guess 2` | [`0x445527de…b602`](https://explorer-studio.genlayer.com/tx/0x445527deed8ee8331a803fe2862be22be0cf60ce7405604517f2cffb11adb602) |
| `reveal` | [`0x5db2e7fe…7713`](https://explorer-studio.genlayer.com/tx/0x5db2e7fe4a14974755f05f076461f5cc6d872e4fce941ef39e119e5433cf7713) |
| `judge` | [`0xc517f654…eb84`](https://explorer-studio.genlayer.com/tx/0xc517f6541cb34d45995cca18d776a94b3e816ea7401313462a0da2ccfd50eb84) |

Contract balance after both riddles: 0 GEN.

### Earlier instance (superseded)

The first instance, `0x862A833b89D3f69cf7fbb883d8C97D6C7E168BC7`, paid with
`gl.get_contract_at(addr).emit_transfer(...)`. That is an internal
contract-to-contract message, which an ordinary account cannot receive: the
transactions finalized and the riddles were recorded as paid, but the GEN
never left. That contract still holds 5.5 GEN. This was found by reading
balances. The contract now pays through an external message
(`@gl.evm.contract_interface`) and the tests fail on any internal payout
message. The old run, including a guess rejected by the phrase scan and a
riddle settled with `claim_unrevealed`, is kept in `previous/`; its verdicts
stand, its payouts did not arrive.

### Not exercised live

- On the current instance: `claim_unrevealed` (the forfeit split) and a guess
  rejected by the phrase scan. Both ran on the superseded instance only, and
  both are covered by the tests.
- `claim_unjudged` (needs 7 days after a reveal deadline).
- A validator disagreeing with the leader, and the revert when the model
  returns no usable verdicts.
- A guess flagged by the model itself.
- A riddle with no guesses at all, the 20-guess cap, and the "one guess per
  address" refusal (covered by the tests only).
- The page's write buttons (create, guess, reveal, judge, refund through the
  burner wallet) were not tested in a real browser.

## Contract interface

Writes:

| Method | Who | Notes |
|---|---|---|
| `create_riddle(question, answer_commitment, guess_fee_wei, guess_window_seconds, reveal_window_seconds)` | anyone, payable | value is the prize; windows 60 s to 30 days |
| `guess(riddle_id, text)` | anyone but the creator, payable | value must equal the guess fee; one per address |
| `reveal(riddle_id, answer, salt)` | creator | only between the guess deadline and the reveal deadline |
| `judge(riddle_id)` | anyone | runs the model, pays the pot |
| `claim_unrevealed(riddle_id)` | anyone | after the reveal deadline, if not revealed |
| `claim_unjudged(riddle_id)` | anyone | 7 days after the reveal deadline, if revealed but not judged |

Views: `get_riddle(id)`, `list_riddles(offset, limit)`, `get_riddle_count()`,
`get_summary()`, `commitment_for(answer, salt)`.

`commitment_for` is a convenience for checking a hash. Do not call it with a
real answer before the reveal on a public RPC you do not trust; compute the
hash locally instead (the page and `deploy/play.mjs` do).

## Run it

Dependencies: Node 18+ and `genlayer-js` 2.2.0 (`npm install`), Python 3.11+
with `pytest` and `genvm-lint` for the checks. Studionet charges protocol
fees, so every write in the scripts carries a fee estimate.

```bash
# read-only state, no key
CONTRACT=0x5B65A520e32F1e417EA879B9517658CF619E83c9 node deploy/state.mjs

# deploy your own instance (testnet-only key, read from the environment)
PRIVATE_KEY=0x... node deploy/deploy.mjs

# play three riddles end to end (waits for the real deadlines, about 20 minutes)
CONTRACT=0x... PRIVATE_KEY=0x... node deploy/play.mjs

# one won and one unsolved riddle with balance-checked payouts (throwaway accounts, no key)
CONTRACT=0x... node deploy/payout-demo.mjs

```

The scripts never print or store the key. Answers and salts of a run are
kept in `demo-secrets.local.json`, which is gitignored, until the reveal.

## Tests

```bash
genvm-lint check contracts/riddle_vault.py     # 11 methods: 5 view, 6 write
python -m pytest tests/ -v                      # 37 tests
```

- `tests/test_logic.py` (14): commitment, sanitising, phrase scan, verdict
  normalising, winner derivation, validator agreement rule, forfeit split,
  phases.
- `tests/test_riddle_vault.py` (23): the contract against a stub SDK:
  create, guess rules, reveal checks, judging with mocked model output,
  payouts on every path, refund paths.

## Frontend

`docs/index.html` is a single static page served by GitHub Pages. On load it
reads `get_summary` and `list_riddles` from the contract (genlayer-js 2.2.0
pinned from esm.sh, a throw-away in-memory account) and shows every riddle
with its guesses and verdicts. If the RPC cannot be reached it says so and
shows the run recorded in the page. Writes go through a burner wallet kept
in the browser and topped up with test GEN; the answer and salt of a riddle
created in the page stay in that browser's local storage.

## Notes and limits

- **The creator can guess first from a second address.** The contract only
  blocks the creator's own address. A dishonest creator can win back the
  pot, including other players' fees. Play riddles from creators you trust,
  or treat the fee as the price of the game.
- **Guesses are public.** A later player can read earlier guesses. Only the
  first match wins, so copying does not help, but seeing wrong guesses does
  narrow the field.
- **An unsolved riddle returns the fees to the creator.** A riddle with an
  unguessable or unfair answer earns its creator the fees.
- **The phrase scan has false positives.** An honest guess that happens to
  contain a listed phrase is rejected and its fee stays in the pot.
- **Verdicts come from language models.** Borderline guesses (a broader
  category, a near synonym) can go either way; validators only have to agree
  on the winner, not on every single verdict.
- **Testnet only.** Studionet, test GEN, no audit.

## Files

```
contracts/riddle_vault.py     the Intelligent Contract
tests/                        logic tests, contract tests, stub SDK
deploy/deploy.mjs             deploy with fees
deploy/play.mjs               play three riddles end to end
deploy/state.mjs              read-only state
deploy/record.mjs             write the public record from chain state
docs/index.html               the page (GitHub Pages)
deployment.json               address and deploy transaction
payout-results.json           every step's transaction, balances around each payout, final riddle records
```
