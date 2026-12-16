# Case 001: milestone 8b report (phone records and location data)

As of 2026-12-15. Slice 8b built phone records, location data and the emergency ping. This report says which rows of the bible's evidence map it opens, which values I chose, and what needs your decision.

- **Plays**: a player can do it now, and a test or script covers it.
- **In data**: the records are there, but no test plays this route.
- **Waits**: it needs a later slice.

## Evidence map

| Row | Now |
| --- | --- |
| `fact.not_voluntary`, B (Daniel's phone) | **Plays.** Emergency ping at Day 1, 08:30: off, last seen in the bus depot's area on Day 0 at 00:20. Nothing after that but calls nobody answers. His card and savings wait for 8c |
| `fact.car_staged`, B (Cody's past locations) | **Plays.** In the depot's area from 22:48 to 23:01 and from 00:19 to 00:41. Shown to him, it breaks "home all night", and he gives up the cabin |
| `fact.wade_ring`, B (Ruth's calls) | **Plays.** Pruitt Towing's line on Day -3 at 22:40 (11 min) and Day 0 at 09:30 (6 min). The line is in the company's name and used by Wade |
| `fact.wade_threat`, A (calls and tow lot) | **In data.** Wade's call to Travis on Day 0, the Stage 1 calls to Ruth, and Ruth's phone near the tow lot on Day -2 |
| `fact.abduction`, C (Daniel's phone near the store) | **In data, weaker than the bible.** The record says "Town center" until 00:10, not the store |
| Ruth's phone at home while her car is on CR-14 | **Plays.** Checked for the night of the abduction and every supply run |
| Cody deletes his thread with Ruth | **Plays.** His texts come back as deleted, hers still have the words |
| Travis at Linden Court on Day 0 | **In data.** His past locations contradict "at the tow lot all afternoon" |

Scripts: `case-001-ping.json`, `case-001-phones.json` (Ruth's alarm code → her calls → Cody → the cabin, done at Day 2, 03:55) and `case-001-dump.json`.

## Decisions for you

| # | Question | Recommendation |
| --- | --- | --- |
| D1 | **Four people still had placeholder names**, which a number lookup could now show | Done: Denise Novak (Linden Court neighbor), Neil Garrison (depot traveler), Owen Strand (the 05:40 bus) and Brooke Ellison (Kendra's friend) |
| D2 | **Who lets you see their phone.** Drafted: Erin, Maya, Jonah and Gary agree when asked. Ruth, Cody, Wade and Travis decline | Keep it |
| D3 | **Wording of three story texts** to Daniel on Day 0: one from Gary, two from Erin. See below | Correct the lines |
| D4 | **The six tower areas** are my draft. See below | Check that the cabin's area (Harlan County, along CR-14) doesn't say too much |
| D5 | **Cody's home area.** The bible doesn't say where he lives. I put him in Orchard Road's area, where Ruth lives, away from the depot and the tow lot | Keep it, or tell me where he lives |

**Texts (D3)**

| Who | Draft |
| --- | --- |
| Gary | "You were on at 11. Where are you?" |
| Erin | "Dinner's on the table. Are you close?" |
| Erin | "Daniel, please call me. I don't care how late it is." |

**Tower areas (D4)**

| Area | Places |
| --- | --- |
| Town center | Main St, Hollis Drug, The Lantern, Voss's old clinic, the tire shop |
| Bus depot area | the depot, its lot, the road in, the side street |
| Linden Court area | Linden Court, Daniel's apartment |
| Orchard Rd area | Ruth's and Erin's houses |
| Route 9 area | Pruitt Towing, the Route 9 reader |
| Harlan County, along CR-14 | the junction, the feed store, the ER, the cabin |

Homes, the cabin and the side street where Cody parked are never mentioned by an area.

## Values I chose

| What | Value |
| --- | --- |
| Kept for | calls and locations 1 year, wording of texts 10 days (your decision) |
| Records after the court's answer | calls and locations 4 h, wording and tower dump 6 h, ping 15 min |
| Number lookups | 10 min |
| Most phones in one dump | 3,000 rows; more than that asks for a shorter window |
| Phones in the depot's area at midnight on Day 0 | about 30, Cody's and Daniel's among them |
| Ordinary contacts | Erin, Jonah, Gary and (until the breakup) Maya with Daniel; Ruth with Cody; Wade with Travis and both drivers. **None between Ruth and Wade**, so their story calls are the only ones |
| Wording of ordinary texts | placeholder: 30 short lines |
| Tow drivers | Dale Burkett and Ron Tillis |

## Changed on the way

- **A flaw from 8a is fixed.** Ordinary patients and prescribers were names without a person, so a search by name found only the people who matter. Now everyone named in a record can be found.
- **`evt.daniel_phone_off`** was a ping with a note. It is now a phone being switched off, so nothing after 00:20 can exist.
- **Phones are actors** of 71 more places in the story data. `case:check` now warns when an event leaves open where someone's phone was.
- **Old saves of this case can't be continued**, because its data changed. The game says so.

## Known limits

- **Filtering a dump by time** goes by when a phone arrived. Between 00:15 and 00:45 that shows Cody and Daniel alone, and not the phones that were there all evening.
- **After T0, a reaction can come at short notice.** If a rule sends someone off while their phone is on an ordinary errand, an earlier record can still say it was there minutes before.
- **Reading Daniel's recovered phone** comes with the car search in 8f.

## Reusability

Nothing in the engine or the interface is specific to this case. case-000 covers consent, the order of requests, saves, deletion and emergencies. case-002 places its driver's phone at the crossing, with data only.
