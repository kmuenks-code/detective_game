# Case 001: milestone 8d report (public, court and police records)

As of 2026-12-16. Slice 8d built deeds, business registrations, professional licenses, court filings and other public filings, and the rest of the police records. This report says which rows of the bible's evidence map it opens, which values I chose, and what needs your decision.

- **Plays**: a player can do it now, and a test or script covers it.

## Evidence map

| Row | Now |
| --- | --- |
| `fact.location`, A (the deed) | **Plays.** "Kessler" in the property records returns Ruth's house and a cabin in Harlan County, owned by the estate of Martin Kessler. Nothing says the two belong together. The player can then drive to the cabin |
| `fact.scheme`, B and `fact.voss_innocent`, A (the license) | **Plays.** Inactive since Day -1095, "Retired". Every other prescriber and pharmacist in the dispensing log has an active license. His Florida purchase is on file too |
| Pruitt Towing's LLC filing | **Plays.** It names Wade Pruitt as the owner |
| Daniel's parking ticket | **Plays.** On file from Day 1, 10:00 |
| Where his car went | **Plays.** The tow is on file once it has happened, on Day 2 from 08:00, with both places |

Script: `case-001-deed.json` (license, LLC, deeds, cabin).

## Decisions for you

| # | Question | Recommendation |
| --- | --- | --- |
| D1 | **The cabin can be reached early on Day 1.** Search "Kessler" at 08:00, get the deed at 08:30, and Daniel is rescued at 09:25, with the ring intact. The player has to suspect Ruth first | Keep it for now. Emergency entry in 8f will ask for a reason to go in |
| D2 | **Sellers and prices** on the cabin's, Ruth's and Voss's deeds were blank, while ordinary deeds have both | Drafted, as you asked. See the values below |
| D3 | **Owners of Bellwether's shops.** Nobody wrote any, so each has a townsperson as its owner. "Hollis Drug corporate" has one too | Fine as background. Put an owner in the setting if one should come back in a later case |
| D4 | **Liens, permits and council minutes can't be cited** to a court, like deeds | Keep it |

## Values I chose (all DRAFT)

| What | Value |
| --- | --- |
| Starting place | Bellwether police station, 2 minutes from Main St, so 55 from the cabin as in the bible. Before, the first drive always took 15 minutes |
| Martin Kessler bought the cabin | Day -5567, about 15 years before the case |
| Passed to his estate | Day -1475, about 4 years before |
| Cabin: seller and price | Harold Peterson, $38,500. The estate's own deed has no price, because it was inherited |
| Ruth's house: seller and price | Carol Baker, $84,000 |
| Voss's Florida home: seller and price | Linda Murphy, $289,000. The deed still has no street address |
| Cabin address | "Lot off County Road 14" |
| Ruth bought 214 Orchard Rd | Day -6936, about 19 years before. Without it, her purchase was drawn at random and fell in the middle of the scheme, like a clue |
| Daniel, Cody and Denise Novak | rent their homes, so they have no deed |
| The ticket | "Parked overnight in a short-stay lot", $25 |
| Time | property 30 min, courts 30, other filings 30, businesses 20, licenses 15, police log 15, vehicle check 10 |
| Ordinary police calls | about 24 a week in town, some with a report |
| Council | Tuesday evenings |

Who owns homes, old court cases, and what people call the police about are placeholder values in `rules/world-rules.json`.

## Known limits

- **One set of registers and one police department** cover Bellwether, Harlan County and Florida.
- **No ordinary tickets or calls where a camera looks on**, because its footage wouldn't show them. The bus depot has one, so Daniel's ticket is the only one in the log there.
- **Old saves of this case can't be continued**, because its data changed. The game says so.

## Reusability

Nothing in the engine or the interface is specific to this case. case-000 covers all five searches, a warrant, a tow and a landlord's lawsuit. case-002 now opens with a hit-and-run report and the 911 call before it, with data only.
