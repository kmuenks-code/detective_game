# Case 001: milestone 8f report (physical evidence, searches, arrests)

As of 2026-12-16. Slice 8f built going into places, searches, the lab, search units, emergency entry and arrests. It is the last slice of milestone 8, so this report also covers the whole evidence map. It says which endings play, which texts and values I wrote, and what needs your decision.

## Evidence map

**Every row of the bible's evidence map plays, except one:** Ruth's own confession. Her interview text comes in milestone 11.

`tests/case-001-map.test.ts` has a test for each row: the record arrives, supports its fact, and has the legal basis the bible expects.

## Endings

| Run | Ending | When |
| --- | --- | --- |
| `competent`: the bible's twelve steps | Full resolution | Day 2, 13:24 (T+29 h), nothing improper, suspicion 0 |
| `deed`: the deed, then Ruth's plate at the junction | Rescued | Day 1, 12:10 |
| `area-search`: a team over the woods | Rescued | Day 1, 15:20 |
| `lyle`: his tip after an appeal | Rescued | Day 2, 12:35 |
| `propane`: the rush order | Rescued | Day 2, about 14:00 |
| `late-rescue`: Ruth arrested, cabin reached the last night | Late rescue | Day 4, 04:09 |
| `arrest-wade` | Ran out of time | No strike: Wade can't order it and Travis leaves the county |
| `arrest-ruth` | Ran out of time | No supply runs, so nobody to tail and no strike |
| `arrest-weak`: grounds that show nothing | Strike | The court refuses, and the strike comes as it always did |

Late rescue and Ran out of time couldn't happen before this milestone.

## Decisions for you

| # | Question | Recommendation |
| --- | --- | --- |
| D1 | **The fastest lawful rescue is Day 1 at 11:15**, 3¼ hours in. It takes someone who already suspects Ruth: search the deeds for Kessler, then her plate. Nothing in the first hour points to her, so it is a lucky guess or a replay | Keep it for now. Look at it again after the first playtests (milestone 11) |
| D2 | **Any car seen at the junction counts as a reason to enter the cabin**, not only Ruth's. The rule sees who passed the only road there, and can't know who the player suspects | Keep it. Few cars pass there, and the player must already know the cabin |
| D3 | **Finding Daniel ends the case**, so the bible's step 12 (arrests after the rescue) can't be played | Change it with the submission flow in milestone 10 |
| D4 | **Erin's envelope no longer proves Wade's part.** My data said it did, but the evidence map doesn't list it for that fact. It still proves the scheme | Keep the map's version |
| D5 | **Daniel's wallet and keys can't be found anywhere**, because the bible doesn't say where they are | Tell me where they are, or leave them out |

## Changes to the case

| What | Now |
| --- | --- |
| Dock | The blood and the piece of phone case take a search, with Gary's consent or a warrant |
| Daniel's car | His phone is in the glovebox. After the tow the car can still be searched at Wade's lot, which adds 1 suspicion |
| Envelope | What is in it shows only once the player has it. Erin agrees to hand it over |
| Cabin | A visit shows the outside only. It is named for the road, because a search team can find it before anyone knows whose it is |
| Who can be arrested | Ruth, Cody, Wade and Travis, for the charges the bible gives them |
| Strike | Split into the drive and the arrival, so an arrest can still stop it while Travis is on the road |
| Propane delivery | Happens on Lyle's own account once Ruth has ordered it, even if she is arrested since |

## What I wrote (all DRAFT)

| What | Text or value |
| --- | --- |
| Places | "Cabin off County Road 14", "Woods off County Road 14" |
| Apartment scene | Drawers pulled out, a desk gone through, the TV and laptop left |
| Daniel's phone, as found | "Powered off, in the glovebox" |
| Envelope | "Printed photos of the dispensing log, and a list of pickup dates and truck numbers" |
| Travis leaving | His truck passes Route 9 three hours after Wade's arrest |
| Weather | overcast from Day 1, snow from Day 2 at 20:00, hard freeze from Day 4 at 02:00, read from the bible's table of Daniel's condition |
| Lab | 12 hours for a comparison |
| Arrest | 3 hours for the court, then 1 hour |
| Search units | 2 ground teams, 1 dog team, 1 drone, for 2, 4 or 8 hours |
| Chance per hour in woods | team 15%, dogs 25%, drone 8%, less in snow (a drone can't fly in it) |

## Known limits

- **Chain of custody** isn't a reliability score, as DESIGN §6.2 once had it. A thing was obtained properly or not.
- **"Used lately"** on a building a team finds proves nothing by itself. It is a reason to go in.
- **Photos and app data** on a recovered phone aren't built (Tier 2).
- **Old saves of this case can't be continued**, because its data changed. The game says so.

## Reusability

Nothing in the engine or the interface is specific to this case. case-000 covers every new action. case-002 got a paint-chip comparison and an arrest with data only.
