# Case 001: milestone 8a report (legal process, business records, access logs)

As of 2026-12-15. Slice 8a built the legal process and the first two subsystems that need it. This report says which rows of the bible's evidence map it opens, which values I chose, and what needs your decision.

- **Plays**: a player can do it now, and a test or script covers it.
- **In data**: the records are there, but no test plays this route.
- **Waits**: it needs a later slice.

## Evidence map

| Row | Now |
| --- | --- |
| `fact.scheme`, A (dispensing log) | **Plays.** Subpoena for 14 months of the log: 5,137 fills up to Day -1. Grouped by prescriber, Dr. Voss has 120, all cash and all drive-thru |
| `fact.scheme`, B (license and interview) | **Half plays.** Voss can be found by name and says he wrote none of them. His inactive license waits for 8d, a phone interview for 8b. Until then he is interviewed like anyone in town |
| `fact.wade_ring`, A (patients match the tow drivers) | **In data.** Two of the drivers have placeholder names, see D1 |
| `fact.abduction`, A (alarm log) | **Plays.** Gary consents, and the log shows Ruth's code at 23:21 and 23:58 |
| `fact.gary_unrelated`, A and B | **Plays.** Corporate (or a subpoena) gives the shrink reports. Shown one, Gary admits the fudging |
| Kendra's "three or four times" (schedules) | **Plays.** The schedule shows she closed with Daniel twice, on Days -8 and -6 |
| Gary's offer (consent trap) | **Plays.** Same rows, sooner, with "Gary Holcomb agreed" on each. They can't support a finding |

**Competent run, steps 6 and 7:** both play. The alarm log alone is enough for the subpoena; the envelope comes with 8f.

Scripts: `case-001-pharmacy.json` (by the book, done at Day 1, 17:05) and `case-001-gary-offer.json` (the shortcut).

## Decisions for you

| # | Question | Recommendation |
| --- | --- | --- |
| D1 | **The two unnamed tow drivers give the scheme away.** Their placeholder names ("PLACEHOLDER: Pruitt tow driver A (paid pickup patient)") are now patients in the dispensing log, so the player reads them | Give me two ordinary names |
| D2 | **Corporate and the dispensing log.** The bible says corporate may consent to it. I made corporate ask for a subpoena, or the case's one clear legal moment could be skipped with a letter | Keep it |
| D3 | **Who mentions whom** (open since milestone 7). Drafted: Erin names Gary and Jonah, Gary names Kendra and Ruth | Read the DRAFT lines and correct them |
| D4 | **The staff schedule is my draft.** See below | Check the three marked rows |
| D5 | **The store as an organization** answers for its alarm log and cameras, like Gary but four hours slower. So the player isn't stuck if Gary stops cooperating | Keep it |

## Values I chose

| What | Value |
| --- | --- |
| Answers | subpoena 4 h, warrant 3 h, organization 4 h |
| Records after that | business records 2 h, access logs 1 h |
| Kept for | business records 2 years, access logs and schedules 90 days |
| Controlled-drug fills | 12 on an average day, 320 patients, 14 prescribers besides Voss. 120 forged among about 5,050 ordinary ones |
| Forged fills | oxycodone 30 mg, quantity 60, 90 or 120. Ordinary patients get the same drug |
| Drug catalog | placeholder: nine common controlled drugs |
| Known at the start | Hollis Drug corporate, as Daniel's employer |
| Open sources | depot, Linden Court and feed-store cameras, the Orchard Road doorbell |

**Schedule (D4)**

| Who | Draft |
| --- | --- |
| Gary | Monday to Friday 8 to 5, Sunday 10 to 6. Opens |
| Daniel | sales associate on weekdays until his promotion (**is that right?**), then closes Monday, Thursday, Friday, Saturday, and works Sunday 11 to 7 |
| Before his promotion | an unnamed assistant manager had those shifts (**who left, and why, is not in the bible**) |
| Kendra | closes Monday to Wednesday and Saturday. For the first ten days after Daniel's promotion she opens on Monday and Saturday instead, and from Day -1 she opens on Saturday. That leaves two closes with him |
| Ruth | Monday, Tuesday, Friday, Saturday 9 to 5, Thursday 1 to 9. **From Day 1 she is down for 9 to 2**, so that no record has her at work during a supply run |

## Drafted lines

Marked DRAFT in `text/interviews.json`: Erin's opening, all of Gary's, and two by Voss.

## For later slices

- **8b:** phone interviews (Voss is in Florida), and the emergency ping. The emergency rule is built and tested but no action uses it yet.
- **8d:** the cabin deed still needs a date (gap G10).
- **8f:** the bible lets the player arrest Wade, but DESIGN.md had no arrest action. A generic one is now listed there.

## Reusability

Nothing in the engine or the interface is specific to this case. The dispensing records and their generator are generic to any pharmacy. The toy cases use the same mechanisms with other data: case-000 has an owner, an employee who offers what isn't theirs, and an alarm log; case-002 needs a clerk's consent for footage.
