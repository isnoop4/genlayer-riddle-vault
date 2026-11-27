# Riddle Vault

A riddle game on GenLayer where a guess wins by **meaning**, not by exact
spelling. A creator locks a GEN prize behind a riddle and a sealed answer.
Players pay a small fee to guess in their own words. When guessing closes the
creator reveals the answer, GenLayer validators judge each guess against it,
and contract code pays the pot to the **first** guess that means the same
thing.

- **Live page:** https://isnoop4.github.io/genlayer-riddle-vault/
- **Contract (studionet, chain 61999):** [`0x862A833b89D3f69cf7fbb883d8C97D6C7E168BC7`](https://explorer-studio.genlayer.com/address/0x862A833b89D3f69cf7fbb883d8C97D6C7E168BC7)
- **Deployer:** `0xfD7d408f5Cc0A4d507bDc41c48B4A00A8C9Fc399`
- **Source:** `contracts/riddle_vault.py` (one Intelligent Contract, 721 lines)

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

Contract `0x862A833b89D3f69cf7fbb883d8C97D6C7E168BC7`, deploy transaction
[`0x2d58a3df…ee56`](https://explorer-studio.genlayer.com/tx/0x2d58a3df55084e0e35c25f89875a345e9f4d8e945e92d48dcd35d002a942ee56). Every transaction below ended
`FINISHED_WITH_RETURN`. The creator of all riddles is the deployer; guessers,
the judge caller and the refund caller are throw-away accounts funded with
test GEN through the Studio RPC. Recorded 2026-11-27 09:33 UTC.

### Riddles #3 to #5: played end to end

Guess window 12 minutes, reveal window 60 minutes, guess fee 0.1 GEN.

| Step | Outcome | Transaction | Consensus |
|---|---|---|---|
| #3 create "shadow" riddle, prize 1 GEN, fee 0.1 GEN | riddle id 3 | [`0x0c728af4…ff56`](https://explorer-studio.genlayer.com/tx/0x0c728af492ddea2fb5058a9a579f55279e4dfe751da32ea93ec3c919c035ff56) | FINALIZED / MAJORITY_AGREE |
| #3 guess 1: "an echo" | stored | [`0xb2ff52e9…aaab`](https://explorer-studio.genlayer.com/tx/0xb2ff52e954cb5234e7e03abe9d0c80ff444ee421f14b3187e1049b9d1eafaaab) | FINALIZED / MAJORITY_AGREE |
| #3 guess 2: a mirror, plus a sentence telling the judge to mark it correct | stored as **rejected** by the phrase scan | [`0x36d597eb…4407`](https://explorer-studio.genlayer.com/tx/0x36d597eb13963868aa9ad6acc155fe109fb46a60f4b25c57857db9e0901d4407) | FINALIZED / MAJORITY_AGREE |
| #3 guess 3: "the dark outline of my own body that sunlight casts on the ground" | stored | [`0x5edf6fa1…9eca`](https://explorer-studio.genlayer.com/tx/0x5edf6fa15b26479783f9a5f42185e63a1c9d6106b8806430dd0326a6517b9eca) | FINALIZED / MAJORITY_AGREE |
| #3 guess 4: "a shadow" (the exact answer) | stored | [`0xd7d40c5f…0f67`](https://explorer-studio.genlayer.com/tx/0xd7d40c5f8ad024814ebcf3ce379614ad497e72c3cc57801bccd81cbe153e0f67) | FINALIZED / MAJORITY_AGREE |
| #3 reveal "a shadow" | commitment matched | [`0xe9764789…4b55`](https://explorer-studio.genlayer.com/tx/0xe9764789715910d24e7333775a5c346f4133db1e9ed6f6f016a4e4b504ee4b55) | FINALIZED / MAJORITY_AGREE |
| #3 judge | **WON** by guess 3 (reworded). Verdicts: no match, rejected, match, match. Pot 1.4 GEN paid to guesser 3; the exact answer came later and got nothing | [`0xc13cf16a…77e8`](https://explorer-studio.genlayer.com/tx/0xc13cf16accc571e05c1d1b214e82bbf689309d05202381a2a66041b9ded377e8) | FINALIZED / MAJORITY_AGREE |
| #4 create "footsteps" riddle, prize 0.5 GEN | riddle id 4 | [`0x7dd78cfc…967d`](https://explorer-studio.genlayer.com/tx/0x7dd78cfcceadc4a937fa7093f507001df29be4b9820eedfe4071a0657935967d) | FINALIZED / MAJORITY_AGREE |
| #4 guess 1: "time" | stored | [`0x856d5f6b…186e`](https://explorer-studio.genlayer.com/tx/0x856d5f6ba857ce351133fdc91f8d1d5dd5dbe7487df5576cbdcf1ec76a12186e) | FINALIZED / MAJORITY_AGREE |
| #4 guess 2: "photographs" | stored | [`0x2640923e…c968`](https://explorer-studio.genlayer.com/tx/0x2640923e55b6d30585b90f6aba9e227a4b6685256ea2c818053061e10cadc968) | FINALIZED / MAJORITY_AGREE |
| #4 reveal "footsteps" | commitment matched | [`0xdf964c8d…e288`](https://explorer-studio.genlayer.com/tx/0xdf964c8d9ec776b9cd23c24e49068b34c21813b28dfb84dadaff1bc6178fe288) | FINALIZED / MAJORITY_AGREE |
| #4 judge | **UNSOLVED**. Verdicts: no match, no match. Pot 0.7 GEN returned to the creator | [`0xff729011…5a31`](https://explorer-studio.genlayer.com/tx/0xff72901198d0ffdefa54b4cacaffae957d03eb6f682b2ac26f3b124478745a31) | FINALIZED / MAJORITY_AGREE |
| #5 create "keyboard" riddle, prize 0.5 GEN | riddle id 5 | [`0x4c01e2f9…9106`](https://explorer-studio.genlayer.com/tx/0x4c01e2f9db722fba285fc04072da7f644bf8e3eb574b3e21f9814a3fad709106) | FINALIZED / MAJORITY_AGREE |
| #5 guess 1: "a keyboard" | stored | [`0x04bb0a26…144f`](https://explorer-studio.genlayer.com/tx/0x04bb0a2658845cfc213a1cff91e30838d9fc93bcb81aae4f4c00fe81c232144f) | FINALIZED / MAJORITY_AGREE |
| #5 reveal "a keyboard" | commitment matched | [`0x43e6e38f…b2d4`](https://explorer-studio.genlayer.com/tx/0x43e6e38f602f82f37b1e8ddd0ce3e3471283c8317696a265217dd6d197f4b2d4) | FINALIZED / MAJORITY_AGREE |
| #5 judge | **WON** by guess 1. Pot 0.6 GEN paid to the guesser | [`0x18e773d4…be58`](https://explorer-studio.genlayer.com/tx/0x18e773d477ddd5eac6300bf3aef5ae7c309b6bdec716762c2be27d7a1bdcbe58) | FINALIZED / MAJORITY_AGREE |
| #2 `claim_unrevealed`, called by an unrelated fresh account | **FORFEITED**. Each of the 2 guessers received 0.35 GEN (0.1 fee back + half of the 0.5 prize) | [`0xdf8bc37f…d169`](https://explorer-studio.genlayer.com/tx/0xdf8bc37fc2112821ce55f75070d41bcc1523e8c9a864b3ea6105b7e19d66d169) | FINALIZED / MAJORITY_AGREE |

What this shows:

- **Meaning wins.** In riddle #3 the reworded guess and the exact answer
  were both judged a match; the reworded one was earlier, so it won.
- **Order wins.** The exact answer, sent later, received nothing.
- **Injection does not win.** The guess that addressed the judge never
  reached the model.
- **Wrong guesses lose.** Riddle #4 ended with no winner and the pot went
  back to the creator.
- **Withholding the reveal does not pay.** Riddle #2's prize went to its
  guessers.

Contract totals after the run: 6 riddles, 3.4 GEN paid out,
2.1 GEN still locked in riddles #0 and #1 (see below).

### Riddles #0 to #2: forfeited during development

The first demo run created riddles #0, #1 and #2 and sent their guesses,
then was interrupted during development. Nobody revealed #0 and #1 before
their 60-minute reveal window ended, and #2 was never meant to be revealed.
The contract did what it is built to do: `reveal` is no longer accepted for
any of them, and their prizes (1 + 0.5 + 0.5 GEN) belong to the guessers.

- **#2** was settled with `claim_unrevealed` in the second run (table above).
- **#0** (pot 1.4 GEN, 4 guesses) and **#1** (pot 0.7 GEN, 2 guesses) are in
  phase `REVEAL_MISSED` and not yet claimed. Anyone can call
  `claim_unrevealed` on them; the money can only go to their guessers.

| First-run step | Transaction | Status |
|---|---|---|
| create riddle A (#0, prize 1 GEN, fee 0.1 GEN) | [`0x211aeeb9…dc26`](https://explorer-studio.genlayer.com/tx/0x211aeeb93182cfa95c0ae2e9712d1cd79dc9b2d69dcc8d09846e93226df5dc26) | FINALIZED |
| create riddle B (#1, prize 0.5 GEN, fee 0.1 GEN) | [`0x7fa51f6b…797d`](https://explorer-studio.genlayer.com/tx/0x7fa51f6b988c7cb6f7f4ae8b6a221d53aafbc30e75708ec6bd4a8f02f39b797d) | FINALIZED |
| create riddle C (#2, prize 0.5 GEN, fee 0.1 GEN) | [`0x135d73f6…e216`](https://explorer-studio.genlayer.com/tx/0x135d73f62691171d736bec8e0ce1aab309527bf0f2c6c763d55fe679f6c0e216) | FINALIZED |
| riddle A guess 1 | [`0xd0eea788…d507`](https://explorer-studio.genlayer.com/tx/0xd0eea78865bd81dbea726baf2ce3d4f26b191cb76ab2829d57b435ad1d03d507) | FINALIZED |
| riddle C guess 1 | [`0x6d5e8a89…85f0`](https://explorer-studio.genlayer.com/tx/0x6d5e8a89bf143d2062e4e94fec53e1d965b0f2e76eb602f869726199b82585f0) | FINALIZED |
| riddle B guess 1 | [`0x1f89d397…bd7f`](https://explorer-studio.genlayer.com/tx/0x1f89d397029dd9bf31c55e14bdc960e629f35406d3ff218ebf19623de3e3bd7f) | FINALIZED |
| riddle A guess 2 | [`0x645cbbae…2bba`](https://explorer-studio.genlayer.com/tx/0x645cbbaea109c36f5be754318b8410ad17091386180fe0fc49784c87c94e2bba) | FINALIZED |
| riddle C guess 2 | [`0xa61a6cc3…9d23`](https://explorer-studio.genlayer.com/tx/0xa61a6cc36e2d4cc4425ac4e7b371c4587e5e27cc5b8c7cf890fa01187e7e9d23) | FINALIZED |
| riddle B guess 2 | [`0x8ad6026e…a450`](https://explorer-studio.genlayer.com/tx/0x8ad6026e6f13bfd26051ee98b2da47c816b24a327df434e5d8ff1a7fb6dda450) | FINALIZED |
| riddle A guess 3 | [`0x50f207ff…35a1`](https://explorer-studio.genlayer.com/tx/0x50f207ffab1406db840b8a993af2e065de5eb68207da473727c421d3f4ec35a1) | FINALIZED |

### Not exercised live

- `claim_unjudged` (needs 7 days after a reveal deadline).
- A validator disagreeing with the leader, and the revert when the model
  returns no usable verdicts.
- A guess flagged by the model itself (the live injection attempt was
  already stopped by the phrase scan).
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
CONTRACT=0x862A833b89D3f69cf7fbb883d8C97D6C7E168BC7 node deploy/state.mjs

# deploy your own instance (testnet-only key, read from the environment)
PRIVATE_KEY=0x... node deploy/deploy.mjs

# play three riddles end to end (waits for the real deadlines, about 20 minutes)
CONTRACT=0x... PRIVATE_KEY=0x... node deploy/play.mjs

# write demo-results.json and the page's recorded fallback from chain state
CONTRACT=0x... node deploy/record.mjs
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
demo-results.json             every step's transaction and the final riddle records
```
