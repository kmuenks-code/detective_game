# Case 001: milestone 10 report (findings, endings, debrief)

As of 2026-12-17. The player now writes findings, files a report, reaches an ending that depends on what they proved, and reads a debrief. This report says how Case 001 uses that, which texts and values I wrote, and what needs your decision. How it works in general is in `docs/CASE_AUTHORING.md` §27.

## What changed in the case

| What | Now |
| --- | --- |
| Finding Daniel | Doesn't end the case. The player goes on until they file their report or Day 4, 08:00 |
| Full resolution | Daniel found before Day 3, 08:00, and the report **proves** Wade's part. Holding a record that shows it is no longer enough |
| Rescued, Late rescue | Decided by when he was found |
| Daniel afterwards | Taken to the Harlan County ER and can't be interviewed. The hospital says he was admitted, if asked |
| The others afterwards | No supply runs to the cabin, no tail, no strike |
| "No ticket" and "no card use" | Can be cited as checks that show he didn't leave by choice (bible's evidence map) |

## Endings

| Run | Ending | Report |
| --- | --- | --- |
| `competent`, now with the arrests of Ruth, Cody and Wade | Full resolution | Well supported, nothing missing |
| The same without accusing Wade | Rescued | 1 matter missing |
| `deed`, `area-search`, `lyle`, `propane` | Rescued | Proves where he was kept and nothing else: 5 matters missing |
| `late-rescue` | Late rescue | |

Tests in `tests/case-001-map.test.ts` also cover accusing Gary (not borne out), and proving the scheme with records Gary had no right to release (not supported).

## Decisions for you

| # | Question | Recommendation |
| --- | --- | --- |
| D1 | **Only the exact charge counts.** Accusing Ruth of "Drug conspiracy" instead of "Drug diversion" is wrong, and so is accusing Travis of it. The bible gives them other charges | Accept "Drug conspiracy" for Ruth too, since she took part in it. Leave Travis as he is |
| D2 | **Daniel can be accused of blackmail**, which is true. The player can also write it as "demanded money from Ruth" | Keep both |
| D3 | **The overall line says whether the report was right.** With one finding, "your conclusions are sound, but…" tells the player it was. The shared hint about testimony does too | Keep it. Anyone who filed has finished this game, and it names nothing new |
| D4 | **Full resolution needs only Wade's part proven**, not Ruth's or Cody's | Keep it. It is the hardest part, and the bible asks for nothing else |
| D5 | **Filing early costs nothing once Daniel is found**, since no one is in danger any more | Keep it |

## What I wrote (all DRAFT)

### Endings

| Ending | Text |
| --- | --- |
| Strike: Wade's man reached the cabin first | Daniel Mercer is dead. Somebody reached him before you did. |
| Full resolution | Daniel Mercer is alive, and the doctors expect him to recover fully. Everyone who had a hand in this faces charges. |
| Rescued (who faces charges depends on the evidence) | Daniel Mercer is alive. The people who held him face charges. Whether anyone else does rests on what you could prove. |
| Late rescue | Daniel Mercer is alive, but he was reached late. He will carry the damage for the rest of his life. |
| Ran out of time | Three days on, the case is closed unsolved. You never reached Daniel Mercer. |

### Questions above the report

- What happened to Daniel Mercer, and where is he?
- Who is responsible?

### Hints

| Text | Shown when |
| --- | --- |
| Someone close to Daniel had more to tell you. You never asked whether he'd left anything with anyone. | The player doesn't know of the envelope |
| One of your public actions reached people you hadn't identified yet, and it cost you time. | An appeal was made, and Wade grew suspicious before Day 2, 08:00 |
| Daniel's phone went somewhere. You never asked its carrier where. | The carrier was never asked about Daniel's phone |
| Daniel's car was never searched. A car can show who drove it last. | Daniel's car was never searched |
| The place Daniel worked keeps records of who comes and goes and of what it sells. Hardly any of them were looked at. | No access log or business record is held |
| Nobody's bank or card records were ever asked for. Money leaves a trail. | No bank records were requested |
| Look one step beyond the people you named. Who did they call, and who paid whom? | The scheme or the abduction is proven, and Wade's part isn't |
| When a life is in danger, you can go in without waiting for a court. It takes a record that points to the place. | Daniel was never found |
| Daniel was found late. Some of the records that led to him could have been asked for on the first day. | Daniel was found after Day 3, 08:00 |

The first two follow the examples in DESIGN §6.7. There are eight shared hints as well, in `rules/world-rules.json`.

### Shared by every case

| What | Value |
| --- | --- |
| Sentences | 13, listed in the guide (§27.1) |
| Offenses | 14, each with a line that says what it covers |
| Proof | 1 record, or 2 for an accusation, and an accusation can't rest on what people say alone |
| Times | right within 2 hours |
| Limits | 8 records in a finding, 20 findings in a report, 6 hints |
| Overall lines | 6, in `assessment.overall` |

### After the rescue

| What | Value |
| --- | --- |
| Daniel leaves the cabin | 20 minutes after he is found |
| The drive to the hospital | 45 minutes |
| Admitted | 50 minutes after leaving |

## Known gaps

- **Nothing checks that a declared absence really holds.** If the log had a ticket in Daniel's name, the check could never show anything and no one would be told. I checked both of his in a run. The solvability checker should cover it.
- **The solvability checker** isn't built. The authoring guide had it in milestone 10 and DESIGN in milestone 11. I suggest building it first in milestone 11, because it needs the claims made here.
- **Reliability** counts only through the testimony rule. A weak record and a strong one otherwise count the same.
