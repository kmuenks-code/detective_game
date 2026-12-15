# Case 001: milestone 7 report (interviews)

As of 2026-12-15. Milestone 7 built interviews. This report walks every row of the bible that relies on what someone says, and says what plays today, what is missing, and what needs your decision.

- **Plays**: a player who knows the person can do it now, and a test covers it.
- **Wired**: the knowledge, disclosure and questions are in data, but the person has no lines yet, so they answer as if they knew nothing.
- **Waits**: it needs a subsystem from a later milestone.

Drafted lines: **Erin, Jonah and Cody** (`cases/case-001/text/interviews.json`, each marked DRAFT). Everyone else is wired without lines, and `case:check` lists them as warnings.

**Status: D1, D2 and D4 are applied (2026-12-15).** "Applied" says what changed. D3, D5 and D6 are still open.

## Applied

| # | What changed |
| --- | --- |
| D1 | Cody breaks only when shown one of his pickup's two reads at the depot, or the footage of the hooded driver. Daniel's car, read or on camera, means nothing to him |
| D2 | Ruth breaks when shown any of those, or Cody's own confession ("Cody is exposed"). She also breaks on Wade's call to Travis, any record of the apartment search (including the neighbor's account), or Travis's truck behind her on CR-14 ("Wade's people are hunting Daniel"). Her own car on Route 9 or CR-14 no longer works |
| D4 | The depot lot **and** the road into the depot are now part of the bus depot in the Bellwether setting. Two links were needed, not one: Daniel's plate leads to the lot, and the lot has to lead to the depot before the depot can reveal the reader. The path now plays from T0: plate search, lot, depot, reader, registration, Cody |

**For milestone 8:** the bible also lets Cody's cell-site data break him. Those records don't exist yet, so his unlock (and Ruth's) needs one more line when they do. Wade's call to Travis is already listed and will work once phone records are built.

## Decisions for you

The table keeps the wording from before the fixes.

| # | Question | Recommendation |
| --- | --- | --- |
| D1 (applied) | **Cody breaks too easily.** His unlock accepts any record that supports `car_staged`, which includes a plate read of *Daniel's* car in the depot lot. The player can get that read in the first half hour without knowing anything about Cody. The bible wants Cody's own plate, the depot footage or his cell-site data | Accept only records of Cody himself: the two reads of his pickup, the footage of the hooded driver, and (from M8) his cell-site records. Data only, no engine change |
| D2 (applied) | **Ruth breaks too easily**, in the same way. Any `car_staged` record opens her, and so does any `wade_threat` record, which includes a read of *her own* car leaving Route 9 after the tow-lot meeting | Same fix as D1 for "Cody is exposed". For "Wade's people are hunting Daniel", accept records of Wade's and Travis's side only (Wade's call to Travis, the apartment search, the tail on CR-14) |
| D3 | **Nobody names Jonah, Kendra, Gary or Ruth.** Erin names Maya. The bible has the player interview Jonah and Kendra early (step 5), but not how they hear of them | Tell me who mentions whom. One option: Erin or Maya names Jonah, and the missed shift leads to Gary, who names Kendra and Ruth as staff |
| D4 (applied) | **The depot-approach plate reader can't be found.** It holds Cody's two reads, but visiting the depot lot reveals only the lot's own camera and reader. This dates from M4; the tests start with the reader already known | Make the depot approach part of the bus depot (one link in the Bellwether setting), so a visit to the depot reveals it |
| D5 | **Daniel's interview.** The cast table says a final interview confirms the story; the outcomes section says there is no epilogue interview | Follow the outcomes section. He is unreachable until the cabin is visited, and the case ends there, so he needs no lines |
| D6 | **Starting moods.** Everyone starts with the same stance. The bible calls Ruth stonewalling, Gary evasive and Kendra "defensive at first" | Play the three drafts first, then set `interview.stance` per person |

## What changed in the data

- **Facts** have an `about` list (who and what they concern), so "What can you tell me about …?" reaches them.
- **Questions** were narrowed where the bible asks for it: Erin's envelope, Cody's lie and what follows it, Ruth's lie, Wade's two lies, and what Kendra saw.
- **Travis** refuses to be interviewed. **Daniel** can't be reached.
- The four lies, the five mistakes and every disclosure level are unchanged from milestone 3b.

## Evidence map rows that use an interview

| Fact / path | What the bible says | Status | Notes |
| --- | --- | --- | --- |
| car_staged, C | Cody confesses when shown plate reads or cell-site data | **Plays** | Shown his own read at the depot, he drops "home all night" and admits the car |
| abduction, C | Cody | **Plays** | Asked about Daniel or the store after he breaks |
| location, C | Lyle; Cody or Ruth | Cody **plays**; Lyle and Ruth **wired** | Cody's statement makes the cabin known, and visiting it ends the case as "Rescued". Lyle is found through the propane order (M8) |
| coercion, B | Ruth or Cody | Cody **plays**; Ruth **wired** | Asked about Wade |
| wade_threat, C | Ruth | **Wired** | Cody also tells it: he has had it from Ruth since Day -2 |
| blackmail, B | Jonah's two lines, plus Ruth's text | Jonah **plays**; the text **waits** (M8) | See G1 |
| scheme, B | Voss says he wrote none of the prescriptions | **Wired** | He becomes known through the dispensing records (M8) |
| scheme, C | Ruth, once broken | **Wired** | |
| voss_innocent, B | Voss by phone | **Wired** | Interviews need no travel, so Florida is no obstacle |
| gary_unrelated, B | Gary admits the fudging when shown his adjustments | **Waits** (M8) | His unlock needs the shrink records |
| apartment_search, B | A neighbor saw a man in a tow jacket | **Wired** | Finding the neighbor is a canvass (M8) |
| not_voluntary, wade_ring | No interview path | n/a | |

## Lies

| Who | Lie | Status |
| --- | --- | --- |
| Cody | "Home all night Saturday" | **Plays**: whereabouts for that night, himself, either car, or the depot |
| Ruth | "He told me Saturday he was quitting" | **Wired**: asked about Daniel, last contact with him, how he seemed, or the dock |
| Wade | "Towed her car once" | **Wired**: asked about Ruth or how he knows her. He never gives up the truth, as intended |
| Travis, through Wade | "At the tow lot all Sunday" | **Wired**: Wade, asked about Travis, his truck or Linden Court |

A statement never says whether it is true. Lies, mistakes and truths look the same and carry the same reliability.

## Honest mistakes

| Who | Mistake | Status |
| --- | --- | --- |
| Jonah | "Around 10" for 21:15 | **Plays**: he says 22:00, from the event and his 45-minute offset |
| Maya | "Thursday" for Wednesday | **Wired**: her one-day offset makes `{day}` print Thursday |
| Kendra | "Three or four times" for twice | **Wired**: the wrong count has to be written into her line |
| Neighbor | "Red" truck | **Wired**: same |
| Depot traveler | Takes the passenger for Daniel | **Waits**: he is a tip (M8) |

## Reactions

Reactions to an interview now happen when it **ends**. Ruth's call to Cody, Cody's call and deleted texts, Gary's revised report, Kendra's deleted posts and the suspicion counter needed no data change.

An attempt that doesn't reach someone (Ruth on a supply run) triggers nothing. A refusal does count as having tried.

## Engine gaps

| Gap | Detail | Proposal |
| --- | --- | --- |
| G1. Testimony that adds up to a critical fact | Jonah's statements support only what he says ("come into some money", "one of the bosses is dirty"), not `blackmail`. That is deliberate: one sentence shouldn't prove a critical fact | At M10, let a finding be supported by several minor facts together |
| G2. "Where were you?" for people with no alibi written | Anyone without a fact for that night answers as if they didn't know | Optional wording for "nothing to report" per question, or whereabouts facts for the main cast |
| G3. Gary's offer to pull the pharmacy logs | An interview can't offer consent yet | M8, with the legal process |

G8 from the 3b report (a character's own theory) is closed: Erin's "maybe he left over that" is wording on a true fact. G9 (a short run reporting "no source" for Lyle) is fixed.

## How it was checked

- `case:check` with five extra seeds: no errors. The only warnings are the missing lines.
- `tests/case-001.test.ts`, "interviews (milestone 7)": Erin, Jonah, Travis, Daniel, Ruth on her supply run, and Cody from plate read to cabin. Cody's test starts from T0. Jonah's starts with Jonah known (D3). "What breaks Cody and Ruth" shows each of them the records that should work and the ones that shouldn't.
- `tests/fixtures/scripts/case-001-interviews.json` plays Erin and Maya from T0 and passes the run checks.
