# Case 001: milestone 8c report (money, tickets and institutions)

As of 2026-12-16. Slice 8c built bank records, bus tickets and the check of hospitals, jails, shelters and morgues. This report says which rows of the bible's evidence map it opens, which values I chose, and what needs your decision.

- **Plays**: a player can do it now, and a test or script covers it.
- **In data**: the records are there, but no test plays this route.

## Evidence map

| Row | Now |
| --- | --- |
| `fact.not_voluntary`, A (no ticket) | **Plays.** No ticket in Daniel's name. The first bus on Day 0 leaves at 05:40 |
| `fact.not_voluntary`, B (no card use) | **Plays.** Nothing on any card after Day -1, on every seed tested. Savings: $3,100, not used in 90 days |
| `fact.wade_ring`, C (cash deposits) | **Plays.** All 120 forged fills have a deposit 18 hours later, in step with the number of pills. Pruitt Towing's ordinary cash is paid in over the counter, the ring's at a machine |
| `fact.location`, B (feed store and propane) | **Plays.** Harlan Farm and Feed on Day 1 at 17:31, then the propane company at 20:45. Its order book says "Kessler cabin", taken by Lyle Hatcher |
| Jonah's mistake about the time | **Plays.** The Lantern charged Daniel's card on Day -5 at 21:15 |
| The depot traveler's mistake | **In data.** The only ticket for that bus is Owen Strand's. No interview text for the traveler yet |
| +1 suspicion for Pruitt Towing's bank records | **Plays.** Once, when the records arrive. Not if the court refuses |

Scripts: `case-001-daniel.json` (the first checks, done at Day 1, 16:45) and `case-001-propane.json` (Ruth's alarm code → her bank records → the order book → the cabin). The second one ends with Daniel rescued and the ring intact, on Day 2 in the afternoon.

## Decisions for you

| # | Question | Recommendation |
| --- | --- | --- |
| D1 | **"No ticket" and "no card use" can't be cited.** Every record comes from an event, and nothing happened. The player sees it on Daniel's page and in "last used", but can't attach it to a theory | At milestone 10, let a finding accept a **check that was made**: the action log already says who was checked, when and with what result |
| D2 | **What the ring's pills bring in.** Drafted at $20 a pill: $1,200, $1,800 or $2,400 a fill | Keep it, or give me a price |
| D3 | **How exact the pattern is.** Every deposit is the same 18 hours after its fill, and exactly in proportion | Vary both a little if playtests find it too easy |
| D4 | **Visiting the propane office.** The bank record names the company and its office. The player drives there (about 50 minutes) to learn that it keeps an order book | Keep it: it makes the second step a decision |
| D5 | **Cody's debt to Wade** isn't in anyone's bank records, because the bible gives no amounts or dates | Leave it to the interviews, unless you want it on paper |
| D6 | **New names and places** in Bellwether, below | Change any you like |

## Values I chose (all DRAFT)

| What | Value |
| --- | --- |
| Ruth at the feed store | $214.86 on Day 1, $63.40 on Day 2, $58.15 on Day 3 |
| Propane | $389.00, by phone on Ruth's credit card |
| Daniel at The Lantern | $18.50 |
| Bus to Columbus | 05:40, 09:30, 13:45 and 18:20 every day, 85 minutes, $22 |
| Kept for | bank records and orders 2 years, tickets 90 days |
| Time | ticket check 10 min, institutions 20 min, ticket sales 1 h, bank records 4 h after the court's 4 h |
| Shops | Main Street Grocery, Diner and Hardware; Bellwether Dollar Store; Linden Street Market and Pizza; Orchard Road Market and Gas; Route 9 Gas and Grill; Depot Cafe; Harlan County Gas and Grocery |
| Institutions | Harlan County ER, County jail, Bellwether shelter, County morgue |
| Propane order book | about 6 ordinary orders a day, some of them emergency fills |

Balances, amounts and how often people shop are placeholder values in `rules/world-rules.json`.

## Changed on the way

- **Account types** in the case data were free text ("debit card"). They are now `checking`, `savings`, `credit_card` and `business`.
- **The fills on Days -8 and -5** had no deposit. Both have one now.
- **Deposits after Saturday fills** fall on Sunday at 08:00, when a bank is closed, so all of the ring's are at a machine.
- **Owen Strand** now gets off in Columbus, so his phone leaves town with him.
- **An order** can name a real place to deliver to, and who took it.
- **Wide tables** in the evidence browser scroll by themselves instead of the whole page.
- **Old saves of this case can't be continued**, because its data changed. The game says so.

## Known limits

- **Other people may board the 05:40 bus** on other seeds. On the case's own seed, Owen Strand is the only one.
- **Account numbers show four digits**, and two accounts in town can share them. None of the case's own accounts does.
- **Pharmacies:** Hollis Drug is the only one and has cameras, so nobody's ordinary card records show a purchase there.
- **The ticket check** asks every ticket seller in the case. With more than one line, the player can't choose.

## Reusability

Nothing in the engine or the interface is specific to this case. case-000 covers a granted and a refused subpoena, a business behind on its rent, and tickets. case-002 finds its cyclist in the county hospital, with data only.
