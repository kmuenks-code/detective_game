# The Missing — Case 001 Case Bible

As of 2026-12-14. Requirements reference for the engine: see DESIGN.md §8 for how to use this document during engine work.

## Overview

Case 001 is a standalone, tutorial-weight missing-person case: Daniel Mercer, 29, is alive and hidden by the pharmacist he tried to blackmail, and the player has 72 in-game hours to find him before the drug ring that pharmacist works for does.

**Premise.** Daniel, a newly promoted assistant manager at a Bellwether, Ohio drug store, discovers that pharmacist Ruth Kessler has been filling forged opioid prescriptions. He tries to blackmail her. Ruth is not a hardened criminal; she was coerced into the scheme by Wade Pruitt to protect her son Cody. When Wade decides Daniel must die, Ruth and Cody grab Daniel first, stage his voluntary departure, and hide him in a remote hunting cabin. Ruth tells Wade that Daniel took a payoff and left town.

**Case parameters**

| Parameter | Value |
| --- | --- |
| Time limit | 72 in-game hours from the report (T0) |
| Season | Mid-December, cold nights below freezing |
| Named characters | 12 |
| Locations | 7 primary |
| Red herrings | 2 (voluntary departure; store manager's shrink fudging) |
| Deliberate lies | 4 (Ruth, Cody, Wade, Travis via Wade), plus 1 malicious tip |
| Target play time | 45 to 75 minutes |
| Competent-run target | Daniel found by about T+40 |

**Tutorial goals.** Each Tier 1 subsystem has at least one meaningful use. Footage retention is generous, red herrings can be ruled out within a few actions, and there is one clear legal-process moment (the pharmacy dispensing-records subpoena). The best ending requires the player to find Daniel alive and support charges against Ruth, Cody and Wade with properly obtained evidence.

**What the player learns.** Check the obvious theory instead of accepting it. Follow vehicles across cameras, plate readers and registrations. Pull records early. Confront liars with evidence, not accusations. Loud actions have consequences.

## Setting and locations

Bellwether is a small fictional town in Ohio, about 12,000 people, with one main commercial corridor, a bus depot, and rural county roads leading into the next county. Seven locations carry the case; everything else is background.

| ID | Location | Role in the case | Key evidence sources |
| --- | --- | --- | --- |
| loc.store | Hollis Drug, Main St (front of store, pharmacy, rear lot and loading dock) | Scheme hub; abduction site (rear loading dock) | Front, pharmacy-area and drive-thru CCTV (the rear dock camera is broken), alarm log, register logins, dispensing records, schedules |
| loc.apartment | Daniel's apartment, Linden Court | Tossed by Wade's enforcer on Day 0 | Physical scene, neighbor canvass, building camera |
| loc.bus\_depot | Bellwether bus depot | Staged departure; Daniel's car left in lot | Depot CCTV, ticket records, lot plate reader |
| loc.tow\_lot | Pruitt Towing and Recovery | Wade's base; pill handoffs | Business records, LLC filings, plate readers on Route 9 |
| loc.ruth\_home | Ruth's house, Orchard Rd | Ruth's phone stays here on cabin runs | Doorbell camera across street, cell-site data |
| loc.cabin | Kessler hunting cabin, Harlan County. DRAFT (milestone 8d report): bought about 15 years ago by Ruth's husband, Martin Kessler; in his estate for about 4 years | Where Daniel is held | Property deed, search operations, propane delivery |
| loc.feed\_store | Harlan Farm and Feed | Ruth's supply runs | Card transactions, store CCTV, clerk |

**Supporting locations** (texture, minor evidence): The Lantern bar (Jonah's workplace), Erin's house, Dr. Voss's former clinic (now closed), Cody's tire shop job, the Route 9 and County Road 14 plate readers, and the Bellwether police station, where the player starts (DRAFT, milestone 8d report).

**Travel.** Bellwether locations are 5 to 15 minutes apart. The cabin is about 55 minutes from town, down County Road 14 and an unpaved lane. Only one plate reader sits on that route, at the CR-14 junction.

## Cast

Twelve named characters: four inside the scheme, two red-herring anchors, and six witnesses who each hold one or two key pieces.

| Character | Age | Case role | What they know | What they hide or get wrong | Disclosure |
| --- | --- | --- | --- | --- | --- |
| Daniel Mercer | 29 | Victim | Everything about the scheme and the abduction | n/a (found at the end) | None: in hospital after the rescue, can't be interviewed (decided 2026-12-17) |
| Erin Mercer | 33 | Reporting party, Daniel's sister | Daniel missed Sunday dinner; he gave her a sealed envelope on Day -4 | Doesn't know what the envelope is; thinks Daniel may have left over Maya (he told her on Day -4 that they had just broken up) | Volunteers basics; mentions the envelope only if asked about anything Daniel gave her or seemed worried about |
| Ruth Kessler | 56 | Perpetrator (sympathetic), captor | The scheme, Wade, the abduction, the cabin | Lies that Daniel resigned in person and said he was leaving town; protects Cody above all | Stonewalls early. Breaks when shown that Wade's people are hunting Daniel or that Cody is exposed. A ransacked apartment alone doesn't do it: the record has to point to Wade's people (the neighbor's statement, the tow truck, Wade's calls with Travis). She then says where the cabin is, and no more: she doesn't go there (decided 2026-12-17) |
| Cody Kessler | 26 | Accomplice, Ruth's son | The grab, the car drop, the cabin | Lies about his whereabouts on the night of Day -1 (claims he was home) | Cracks when confronted with depot CCTV or his cell-site data; gives up the cabin to shield Ruth |
| Wade Pruitt | 47 | Ring handler, owner of Pruitt Towing | The scheme; believes Daniel took a payoff, growing suspicious | Denies knowing Ruth beyond "towed her car once" | Never confesses; caught by records and by Ruth and Cody flipping |
| Travis Dunn | 34 | Wade's enforcer, tow driver, pill pickup "patient" | Tossed Daniel's apartment; tails Ruth after T+48 | Denies being near Linden Court | Refuses interview; evidence-only |
| Dr. Alan Voss | 78 | Identity-misuse victim, retired prescriber | Retired 3 years ago, moved to Florida | Nothing | Phone interview: confirms he wrote none of these prescriptions |
| Gary Holcomb | 51 | Store manager, red herring | Inventory gaps exist; promoted Daniel | Has been fudging shrink reports to hit corporate targets; evasive about inventory | Admits the fudging when shown that his adjustments don't match the controlled-drug gaps |
| Maya Torres | 28 | Daniel's ex, red-herring support | They broke up on Day -7; Daniel talked constantly about leaving Bellwether | Honest; mistakes the date of their last call by a day | Volunteers freely |
| Jonah Reyes | 30 | Bartender at The Lantern, friend | Daniel said on Day -5 he was "about to come into some money" and "one of the bosses is dirty" | Honest; slightly off on the time (says about 10 pm, was 9:15 pm) | Volunteers the money line; the "dirty boss" line if asked about work |
| Kendra Shaw | 27 | Shift lead, passed over for promotion | Saw Daniel lingering in the pharmacy area after close twice that week | Posted angry things about Daniel's promotion | Defensive at first; cooperative once she sees she isn't a suspect |
| Lyle Hatcher | 61 | Propane delivery driver, Harlan County | Ruth called on Day 1 for an emergency propane fill at a cabin "nobody uses in winter" | Honest | Calls the tip line on Day 2 if a media appeal ran; otherwise found through Ruth's financial records |

### Descriptions and police records

Approved for milestone 6.5. A page shows these only once a record does. The other five minor characters get engine-made descriptions until milestone 11, as do home addresses not listed here.

| Character | Height | Build | Weight | Home address | Criminal record |
| --- | --- | --- | --- | --- | --- |
| Daniel | 183 cm | slight | 68 kg | Linden Court, Apt 3 | none |
| Erin | 168 cm | medium | 62 kg | | none |
| Ruth | 163 cm | medium | 66 kg | 214 Orchard Rd | none |
| Cody | 170 cm | heavy | 91 kg | | none (the old field contact with Travis, no arrest) |
| Wade | 185 cm | medium | 84 kg | | none |
| Travis | 188 cm | heavy | 104 kg | | Misdemeanor assault, 6 years ago, convicted |
| Voss | 173 cm | medium | 70 kg | Florida | none |
| Gary | 175 cm | heavy | 92 kg | | none |
| Maya | 165 cm | slight | 57 kg | | none |
| Jonah | 178 cm | medium | 75 kg | | Drunk driving, 4 years ago, convicted |
| Kendra | 170 cm | medium | 64 kg | | none |
| Lyle | 177 cm | medium | 82 kg | | Hunting without a license, 11 years ago, fined |
| Denise Novak (Linden Court neighbor) | 160 cm | slight | 54 kg | | none |

- **The depot driver** reads as average height, heavy. That rules out Daniel (tall, slight) and Travis (tall, heavy), but fits both Cody and Gary, so a description narrows it down without settling it. The Linden Court neighbor is short and slight on purpose: they are on camera beside Travis on Day 0, and must not look like the depot driver.
- **The three records** have nothing to do with the case. They are ordinary background that a suspicious reader can make too much of.

**Background population.** Store customers and drive-thru pickups, Wade's other tow drivers (two more are paid pickup "patients": Dale Burkett and Ron Tillis), Linden Court neighbors, depot travelers, and town traffic generate the volume around these twelve. Four of them have names of their own: Denise Novak (the Linden Court neighbor), Neil Garrison (the depot traveler), Owen Strand (the young man on the 05:40 bus) and Brooke Ellison (Kendra's friend).

## Ground-truth timeline

Daniel disappeared at about 23:30 on Saturday (Day -1); Erin reports him missing Monday at 08:00 (Day 1), which is T0. Days are counted from T0's day. Every row becomes one or more authored world events.

| When | Event | Actors | Trail it leaves |
| --- | --- | --- | --- |
| Month -14 | Cody owes Wade a drug debt and is caught running pills for him. Wade gives Ruth a choice: fill "a few" prescriptions or Cody pays another way. | Wade, Ruth, Cody | Cody's old police field contact; first forged Voss prescriptions in dispensing records |
| Months -14 to 0 | Ruth fills forged Voss prescriptions about twice a week. Wade's tow drivers pick up at the drive-thru as "patients". Wade pays Cody's debt down, then keeps Ruth in. | Ruth, Wade, Travis, 2 drivers | Dispensing records; drive-thru CCTV; tow-truck plate-reader hits; cash deposits to Pruitt Towing |
| Day -20 | Daniel is promoted to assistant manager and starts closing shifts. Kendra posts angrily about it. | Daniel, Gary, Kendra | HR schedule; Kendra's posts |
| Day -9, 22:30 | During close, Daniel finds the controlled-drug count doesn't reconcile and Voss's name repeats. He photographs the dispensing log. | Daniel | Register/system login after close; photos on Daniel's phone (phone missing) and in the envelope |
| Day -7 | Daniel and Maya break up, less than a week before he vanishes. | Daniel, Maya | Maya's and Erin's accounts (supports the voluntary-departure theory) |
| Days -8 to -4 | Daniel watches drive-thru pickups and notes the same tow drivers. He lingers in the pharmacy after close twice. | Daniel, Kendra (witness) | Store CCTV; Kendra's knowledge |
| Day -5, 21:15 | At The Lantern, Daniel tells Jonah he's "about to come into some money" and "one of the bosses is dirty". | Daniel, Jonah | Bar card transaction; Jonah's knowledge |
| Day -4, 18:00 | Daniel gives Erin a sealed envelope: "just hold this for me." It holds printed photos of the log and a list of pickup dates and truck numbers. He also tells her he and Maya broke up. | Daniel, Erin | Envelope (physical evidence) |
| Day -4 | Daniel posts about quitting and starting over somewhere new. | Daniel | Social posts |
| Day -3, 22:20 | After close, Daniel confronts Ruth in the back office: $25,000 in 72 hours, and copies exist "if anything happens to me." | Daniel, Ruth | Both badged out late (alarm log) |
| Day -3, 22:40 | Ruth calls Pruitt Towing's business line from her own cell, 11 minutes. | Ruth, Wade | Phone records |
| Day -2, 13:10 | Ruth meets Wade at the tow lot. Wade tells her to set up a payment meeting so he can "handle it." Ruth understands he means to kill Daniel. | Ruth, Wade | Ruth's plate on Route 9 reader; cell-site data |
| Day -2, 19:45 | Ruth texts Daniel: "Sat after close. Back door. I'll have it." | Ruth, Daniel | Phone records (text metadata); content needs warrant |
| Day -2, 21:00 | Ruth tells Cody everything. They decide to get Daniel out first and hide him. | Ruth, Cody | Call record (Ruth to Cody, 34 min) |
| Day -1, 22:14 | Daniel closes up and arms the alarm. | Daniel | Alarm log; front CCTV |
| Day -1, 22:35 | Ruth leaves home in her car, leaving her phone behind. | Ruth | Doorbell camera across the street (her car leaving); her phone stationary at home |
| Day -1, 22:50 | Cody parks his own car on a side street two blocks from the bus depot, then Ruth drives him back toward the store. She comes and goes by the back street to Main St, which passes no reader. | Cody, Ruth | Cody's plate on depot-area reader; Ruth's car on Main St CCTV |
| Day -1, 23:21 | Ruth disarms the store alarm with her code. The rear dock camera has been broken for four months. | Ruth | Alarm log (Ruth's code); maintenance ticket Gary never closed |
| Day -1, 23:30 | Daniel drives back and parks in the rear lot. Ruth and Cody tell him Wade's men are coming. Daniel panics, struggles, and falls down the loading-dock stairs, breaking his ankle and striking his head. | Daniel, Ruth, Cody | Blood traces and a broken phone case piece on the dock stairs (physical) |
| Day -1, 23:45 | They put Daniel in Ruth's car. Cody takes Daniel's keys and phone. | Ruth, Cody | Daniel's phone's last tower ping near the store |
| Day -1, 23:58 | Ruth rearms the alarm. | Ruth | Alarm log |
| Day 0, 00:20 | Cody drives Daniel's car to the bus depot lot, powers off Daniel's phone and leaves it in the glovebox, then walks to his own car. | Cody | Depot lot plate reader (Daniel's plate); depot CCTV (hooded driver, wrong build); Daniel's phone's last ping at the depot; Cody's plate leaving the depot area 00:41 |
| Day 0, 00:15 to 01:40 | Ruth drives Daniel to the Harlan County cabin. She left her own phone at home before the evening began. | Ruth, Daniel | Ruth's plate at the CR-14 junction reader 00:58; Ruth's phone stationary at home all night |
| Day 0, 07:30 | Ruth calls Cody: Daniel is settled at the cabin. | Ruth, Cody | Call record (Ruth to Cody) |
| Day 0, 09:30 | Ruth calls Wade: she paid Daniel $10,000 and he left on the early bus. | Ruth, Wade | Phone records |
| Day 0, 10:15 | Wade calls Travis and sends him to find Daniel's copies. | Wade, Travis | Call record (Wade to Travis) |
| Day 0, 11:00 | Daniel misses his shift. Gary calls twice and texts. | Gary | Phone records |
| Day 0, 14:05 | Travis searches Daniel's apartment for the copies. Leaves the TV and laptop; takes papers and a backup drive. | Travis | Apartment scene; neighbor saw a man in a tow-company jacket; building camera catches a tow truck on Linden Court 13:58 |
| Day 0, 14:50 | Travis calls Wade to report the search. | Travis, Wade | Call record (Travis to Wade) |
| Day 0, 18:00 | Daniel misses Sunday dinner at Erin's; she calls and texts repeatedly. | Erin | Phone records |
| Day 1, 08:00 | **T0.** Erin files the missing-person report. | Erin | Case briefing |
| Day 1, 17:30 | Ruth's first supply run: space heater, blankets, groceries, first-aid supplies at Harlan Farm and Feed; she arranges an emergency propane fill for the cabin. | Ruth, Lyle | Card transaction; store CCTV; propane company order; CR-14 reader |
| Day 2, 10:00 | Lyle fills the cabin's outside propane tank. The cabin is shut and he sees no one. | Lyle | Propane company delivery record |
| Day 2 and Day 3 | Ruth makes one supply run each evening (see Clocks). | Ruth | Same trail each run |

## Clocks and world reactions

Two clocks run at once: Daniel's condition worsens on a fixed schedule, and Wade's threat clock fires at T+64 by default but can be pulled forward to about T+40 by loud player actions.

### Daniel's condition (fixed)

| Tier | Window | State | Diegetic cue |
| --- | --- | --- | --- |
| Stable | T0 to T+24 | Broken ankle, concussion, cold but sheltered | Overcast, highs near 34°F |
| Worsening | T+24 to T+48 | Swelling, fever starting, Ruth's first-aid supplies running short | Temperature drops into the 20s |
| Serious | T+48 to T+66 | Infection, dehydration | Snow begins Day 2 night |
| Critical | T+66 onward | Needs a hospital within hours | Hard freeze, wind advisory |

If the clock runs out with no strike, Ruth panics and leaves Daniel at the Harlan County ER at T+75 and flees with Cody. Daniel lives; the case is a failure.

### Wade's threat clock (reactive)

| Stage | Default timing | What happens | Trail |
| --- | --- | --- | --- |
| 0. Calm | T0 | Wade mostly believes Ruth's payoff story | None |
| 1. Suspicious | T+24 | Wade calls Ruth three times in two hours | Phone records spike |
| 2. Tailing | Ruth's Day 3 run, T+57.5 | Travis follows Ruth to the cabin | Travis's plate at the CR-14 reader minutes after Ruth's |
| 3. Strike | About T+64 | Travis returns to the cabin at night | Fail state if the player hasn't reached Daniel |

**Accelerators.** Each adds suspicion. At 2 points, Stage 1 fires immediately. If Stage 1 fires early (before its default T+24), the tail happens on Ruth's Day 2 run (T+33.5) and the strike lands at about T+40.

| Player action | Suspicion |
| --- | --- |
| Media appeal | +2 |
| Interview Wade or visit the tow lot | +1 |
| Interview Ruth without holding at least one contradicting record | +1 |
| Subpoena Pruitt Towing's bank records | +1 |

**Ways to stop the strike.** Reach the cabin first, or arrest Wade or Travis before Stage 3 with sufficient justification. Arresting Wade cancels the strike, and Travis flees the county.

### Reactive behaviors

- After the player interviews Ruth: Ruth calls Cody within 30 minutes, and her next supply run moves two hours earlier.
- After the player interviews Cody: Cody calls Ruth, then deletes their text thread. Phone records show the deleted messages as missing.
- After the player interviews Gary: Gary emails the district manager a revised shrink report (texture; shows up in business records).
- After the player interviews Kendra: Kendra deletes her angry posts. A friend's repost preserves one.
- Media appeal before Day 2 at 18:00: tip volume triples, and Lyle Hatcher calls the tip line about the unusual cabin propane order.

### Scheduled world changes

| When | Change |
| --- | --- |
| Day 1, 10:00 | Daniel's car gets a parking ticket in the depot lot (appears in police records) |
| Day 1, 17:30; Day 2, 17:30; Day 3, 17:30 | Ruth's supply runs (T+9.5, T+33.5, T+57.5) |
| T+30 | Linden Court building camera overwrites the Day 0 tow-truck footage. In-world reason: the landlord's cheap DVR keeps only 48 hours. This is the case's one "pull it early" lesson |
| Store CCTV | 30-day retention |
| Depot CCTV and lot plate reader | 14-day retention. In-world reason: both record to the bus line's depot recorder, which overwrites after 14 days |

**Car tow.** On Day 2 at 08:00 (T+24), the city's contract tower, Pruitt Towing, removes Daniel's ticketed car from the depot lot. After that, examining the car means visiting Wade's tow lot (+1 suspicion). Searching it early is the quiet path.

## Critical facts

Twelve facts define the solution; six are critical, and the assessment grades the player's submitted findings against these.

| ID | Fact | Importance | Needed for |
| --- | --- | --- | --- |
| fact.not\_voluntary | Daniel did not leave town voluntarily | Critical | Ruling out the main red herring |
| fact.scheme | Ruth filled forged opioid prescriptions under Dr. Voss's credentials | Critical | Motive; charges against Ruth |
| fact.wade\_ring | Wade Pruitt runs the operation; his tow drivers made the pickups | Critical | Charges against Wade |
| fact.blackmail | Daniel found the scheme and demanded $25,000 from Ruth | Critical | Motive |
| fact.abduction | Ruth and Cody took Daniel from the store's rear dock on Day -1 at about 23:30 | Critical | Charges; sequence of events |
| fact.location | Daniel is held at the Kessler cabin in Harlan County | Critical | Rescue |
| fact.car\_staged | Cody, not Daniel, drove Daniel's car to the bus depot | Supporting | Disproving voluntary departure; breaking Cody |
| fact.apartment\_search | Travis searched Daniel's apartment for the copies on Wade's behalf | Supporting | Tying Wade to the threat |
| fact.wade\_threat | Wade intended to kill Daniel and is still looking for him | Supporting | Exigent authority; breaking Ruth |
| fact.coercion | Wade coerced Ruth through Cody's debt | Supporting | Mitigation; full picture |
| fact.voss\_innocent | Dr. Voss wrote none of the forged prescriptions | Supporting | Thoroughness |
| fact.gary\_unrelated | Gary's shrink fudging is unrelated to the drug gaps | Supporting | Ruling out the second red herring |

## Evidence map

**What each record proves (decided 2026-12-17).** Most records below only *point to* a fact: a car going by, a call without its words, a deposit, a code used at a door. Pointers of two different kinds prove a finding, and of three an accusation. A few records *show* it by themselves: a confession, a blood match, the envelope, the dispensing log for the scheme, a thing found in place. Which is which is in `truth/facts.json`, and the differences from this map are in `case-001-m11b-report.md`.

Every critical fact has at least two independent paths, and the cabin location has four; testimony from Ruth or Cody is always a bonus path, never the only one.

| Fact | Path A | Path B | Path C (and more) | Legal basis |
| --- | --- | --- | --- | --- |
| fact.not\_voluntary | **Travel + CCTV:** no ticket bought in Daniel's name or card; depot CCTV at 00:22 shows a hooded driver, visibly shorter and heavier than Daniel, leaving the car and walking away from the depot; no bus departs until 05:40 | **Financial + phone:** no card activity after Day -1; $3,100 savings untouched; Daniel's phone's last ping is at the depot, then nothing | **Car search:** Daniel's phone, powered off, in the glovebox; his wallet is missing (Cody kept it: the wallet and keys are under the driver's seat of his pickup, parked at the tire shop where he works, and take a warrant. Decided 2026-12-17) | None for CCTV and ticket checks; subpoena for financial; exigent for the phone ping and car search |
| fact.car\_staged | **Plate readers:** Cody's plate near the depot at 22:50 and leaving at 00:41 | **Location data:** Cody's historical cell-site data at the depot sector 00:20 to 00:40 | **Interview:** Cody confesses when shown A or B | None for plate readers; subpoena for cell-site |
| fact.scheme | **Business records:** dispensing log shows about two Voss prescriptions a week for 14 months, all cash, all drive-thru pickups | **Public records + interview:** Voss's license went inactive 3 years ago; Voss confirms by phone he wrote none of them | **Physical:** Erin's envelope holds Daniel's photos of the log. **Interview:** Ruth, once broken | Subpoena for dispensing records (the tutorial's legal moment) |
| fact.wade\_ring | **Registration + records:** the "patients" in the dispensing log match the three drivers listed on the registrations of Pruitt Towing's tow trucks (registered to its LLC); drive-thru CCTV shows Pruitt tow trucks at pickup times | **Phone records:** Ruth calls Pruitt Towing's business line Day -3 at 22:40 and Day 0 at 09:30 | **Financial:** Pruitt Towing cash deposits track the pickup schedule. **Police records:** Cody's field contact 14 months ago, with Travis Dunn in the same car | Subpoena for phone and bank records; the bank subpoena adds threat-clock suspicion |
| fact.blackmail | **Physical:** Erin's envelope (photos plus pickup dates and truck numbers) | **Interview + phone:** Jonah's "come into some money" and "one of the bosses is dirty"; Ruth's text to Daniel Day -2, "Sat after close. Back door. I'll have it." | **Access log:** Daniel and Ruth both inside the store late on Day -3 | Consent from Erin for the envelope; warrant for text content |
| fact.abduction | **Access log + CCTV:** Ruth's alarm code disarms at 23:21 and rearms at 23:58; Main St CCTV shows her car turning into the rear lot | **Physical:** blood on the dock stairs (lab matches Daniel against Erin's reference sample) and a phone-case fragment that fits Daniel's phone | **Location:** Daniel's phone pings near the store at 23:45 before going to the depot. **Interview:** Cody | Consent from Gary (store manager) for the alarm log and dock search |
| fact.location | **Public records + plate readers:** a deed to a Harlan County parcel in Ruth's late husband's estate ("Estate of Martin Kessler", DRAFT); Ruth's car at the CR-14 junction reader Day 0 00:58 and on each supply run | **Financial:** Ruth's card at Harlan Farm and Feed (Day 1, 17:31) and an emergency propane order delivered to the cabin address | **Tip or interview:** Lyle Hatcher. **Interview:** Cody or Ruth. **Search operations:** confirm the parcel | Subpoena for financial; exigent entry once Daniel is placed at the cabin |
| fact.apartment\_search | **CCTV:** building camera shows a Pruitt tow truck on Linden Court at 13:58 Day 0 (lost at T+30) | **Canvass:** neighbor saw a man in a tow-company jacket; scene shows electronics left behind, papers taken | **Plate readers:** Travis's truck on Route 9 heading toward Linden Court at 13:50. **Phone records:** Wade's calls with Travis before and after the search | None for CCTV, canvass and plate readers; subpoena for phone records |
| fact.wade\_threat | **Phone records + plate readers:** Ruth's call to Wade right after the confrontation, then her visit to the tow lot next day (Route 9 reader); Wade's call to Travis on Day 0; Stage 1 call spike | **Apartment search** (above) | **Interview:** Ruth. **Plate readers:** Travis behind Ruth at CR-14, if tailing has begun | Subpoena |
| fact.coercion | **Police records:** Cody's old field contact with Travis | **Interview:** Ruth or Cody | n/a (supporting only) | None |
| fact.voss\_innocent | **Public records:** inactive license; Florida property purchase 3 years ago | **Interview:** Voss by phone | n/a | None |
| fact.gary\_unrelated | **Business records:** Gary's shrink adjustments are all in cosmetics and general merchandise, none in controlled drugs | **Interview:** Gary admits it when shown A | n/a | Consent from corporate |

### Why Ruth's phone is a dead end on purpose

Ruth leaves her phone at home on every cabin run. Her cell-site data shows the phone sitting at home all night while plate readers put her car on CR-14. The mismatch teaches the player that a missing signal can be evidence.

### Competent run (reference path, about T+38)

1. Interview Erin; learn about the envelope; collect it with consent.
2. Check travel and institutional records; ping Daniel's phone (exigent); find the car at the depot.
3. Pull depot CCTV and the lot plate reader; spot the wrong-build driver.
4. Search the car before the Day 2 tow; recover Daniel's phone.
5. Interview Jonah and Kendra; focus on the pharmacy.
6. Get Gary's consent for the alarm log; see Ruth's 23:21 disarm.
7. Subpoena the dispensing records using the envelope and alarm log as justification.
8. Run plate searches near the depot that night; find Cody's plate.
9. Look up property records for the Kessler family; find the Harlan County parcel.
10. Subpoena Ruth's financial records; find the feed store and propane order.
11. Confront Cody with the depot evidence; he confirms the cabin.
12. Exigent entry at the cabin; recover Daniel; arrest Ruth, Cody and, with the registration and phone evidence, Wade.

## Lies, mistakes and red herrings

The case has four deliberate lies, one malicious tip, five honest mistakes and two red herrings; each one traces to a character and is exposed by at least one record.

### Deliberate lies

| Who | The lie | Why | Exposed by |
| --- | --- | --- | --- |
| Ruth | "Daniel told me Saturday he was quitting and leaving town." | Supports the staged departure; protects Cody | Alarm log, her text to Daniel, depot CCTV |
| Cody | "I was home all night Saturday." | Protects himself and Ruth | Plate readers near the depot; cell-site data |
| Wade | "I barely know Ruth. Towed her car once." | Hides the ring | Phone records; registrations of the pickup drivers |
| Travis | Claims he was at the tow lot all Sunday afternoon (via Wade, since Travis won't talk) | Hides the apartment search | Building camera; Route 9 plate reader |

**In-world lie (not told to the player):** Ruth tells Wade on Day 0 that she paid Daniel $10,000 and he took the early bus. It isn't one of the four: the player only hears it if Wade repeats it.

### Malicious tip

Once Wade's threat clock reaches Stage 1, Wade phones one of his tow drivers, who calls the tip line claiming he saw Daniel at the Columbus bus station on Monday morning. Wade wants police looking elsewhere while Travis hunts. The tip's phone number is registered to a Pruitt Towing employee, which the player can find with a records lookup; phone records also show Wade's call to that driver 20 minutes before the tip.

### Honest mistakes

| Who | Mistake | Truth |
| --- | --- | --- |
| Jonah | Daniel came in "around 10" | 21:15 (bar card transaction) |
| Maya | Last talked to Daniel "Thursday" | Wednesday (phone records) |
| Kendra | Saw Daniel stay late "three or four times" | She closed with him only twice (employee schedule, pharmacy-area CCTV). The alarm log shows four late closes, two without her, so it doesn't settle it |
| Linden Court neighbor | The tow truck was "red" | Dark maroon, Pruitt's fleet color |
| Depot traveler (tip) | Saw "a young guy with a duffel" board the 05:40 bus | A different passenger; ticket records show who |

### Red herrings

**1. Voluntary departure.** Ruth and Cody staged it deliberately, and Daniel's own posts, his recent breakup with Maya and Maya's account make it plausible. It is the first theory any officer would reach. Ruled out by fact.not\_voluntary paths A to C.

**2. Gary Holcomb.** Gary's anxious missed-shift texts, his evasiveness about inventory, and a real gap in the store's numbers make him look like the man Daniel caught. His actual secret is fudging shrink reports to hit corporate targets. Ruled out because his adjustments are in cosmetics and general merchandise, never in controlled drugs.

**Texture suspect.** Kendra's angry posts about Daniel's promotion invite a quick look. She is cooperative once questioned, and her information points the player at the pharmacy.

## Engine gaps and subsystem additions

The case fits the existing design with two new generic subsystems, three Tier 2 promotions, and two small engine mechanisms; none of them are case-specific.

### New generic subsystems

| Subsystem | What it covers | Legal basis | Reuse in later cases |
| --- | --- | --- | --- |
| Business records | Pharmacy dispensing logs, employee schedules, shrink and inventory reports, maintenance tickets, payroll. Projects `dispense`, `shift`, `inventory_adjust` and `ticket` events | Consent from someone with authority over that record, or subpoena | Employer records in almost any case |
| Access logs (Tier 2, promoted) | Alarm arm and disarm by user code; register and system logins; badge swipes | Consent from the business, or subpoena | Any workplace or building |

**Who can consent matters.** Gary can consent to the alarm log and store CCTV, but not to the pharmacy's controlled-drug records: only the pharmacist-in-charge (Ruth) or corporate can. Gary offers to "just pull the pharmacy logs" for the player. Accepting makes that evidence improperly obtained. It's a tutorial trap the debrief explains. This needs a per-record `consentAuthority` field in the subsystem schema.

### Tier 2 subsystems promoted for Case 001

- **Travel and transit:** bus ticket sales only. Proves nobody bought Daniel a ticket.
- **Institutional checks:** hospitals and jails. Quick negative results; a natural first action.
- **Media appeal:** boosts tips, triggers Lyle's call, and adds threat-clock suspicion.

### New engine mechanisms

1. **Case counters.** A generic named counter (here `suspicion`) that actions increment and that the `Condition` language can test (`{ counterAtLeast: ["suspicion", 2] }`). Behavior rules fire on thresholds. This drives Wade's threat clock without case code.
2. **Entity relocation on schedule.** A scheduled event that moves an entity (Daniel's car moves from the depot lot to the tow lot at T+24) and changes which actions can reach it. The scheduler likely covers this already; confirm the action-availability conditions can check an entity's current location.

### Checks on existing systems

- **Physical evidence:** lab comparison needs a reference sample from a relative (Erin). Make sure "compare item A against reference B" is a generic lab action.
- **Tip line:** the malicious tip is generated by a behavior rule, not the background tip generator. Confirm tips can come from either source.
- **Outcomes:** the manifest needs multiple named endings, including two fail states triggered by world events, not just the clock.

## Outcomes and assessment

The best ending needs Daniel found before T+48 and admissible support for charges against Ruth, Cody and Wade; five named endings cover the rest.

### Endings

| Ending | Trigger | Daniel's state | Who faces charges |
| --- | --- | --- | --- |
| Full resolution | Daniel reached before T+48; Wade's role supported with admissible evidence | Stable or worsening; full recovery | Ruth, Cody, Wade, Travis |
| Rescued | Daniel reached before the strike and short of critical, without Full resolution | Any tier short of critical | Ruth and Cody; Wade and Travis only as far as admissible evidence supports (Wade walks if it doesn't: "right but can't prove it") |
| Late rescue | Daniel reached in the critical tier | Survives with lasting injury | Depends on evidence |
| Strike (fail) | Threat clock reaches Stage 3 before the player reaches the cabin | Killed | Travis and Wade, only if already supported |
| Ran out of time (fail) | T+72 passes with no rescue and no strike | Left at the Harlan County ER at T+75; Ruth and Cody flee | None at case end |

### Findings the player submits

- **Central question:** where Daniel is and his status.
- **Sequence of events:** blackmail, the Day -1 abduction, the staged car, the hiding place.
- **Responsible parties:** Ruth (drug diversion; unlawful restraint), Cody (unlawful restraint; evidence tampering), Wade (drug conspiracy), Travis (burglary of Daniel's apartment).
- **Wider claims (optional, graded for thoroughness):** Voss is a victim of identity misuse; Ruth acted under coercion; Gary's fudging is unrelated.

### What the assessment checks

- **Support:** each claim cites evidence derived from events that establish it, at enough reliability. Testimony alone is weak support for the charges against Wade.
- **Legal basis:** pharmacy records pulled through Gary's informal offer don't count. Exigent authority used on anything other than locating Daniel is flagged.
- **Thoroughness:** did the player rule out voluntary departure and Gary with evidence, or just move on?
- **Restraint:** how much suspicion the player generated, and whether loud actions put Daniel at risk.

### Debrief

The debrief hints at what could have gone better without revealing the solution, so the case stays worth replaying. It names the kind of lead or procedure the player missed, never the fact it would have revealed. There is no epilogue interview with Daniel; the full story is never told outright.

**Debrief rules**

- Name the procedure, not the payoff: which subsystem, person or timing was neglected, not what it held.
- Reference only things the player already encountered, or the general category of a source they never touched.
- Never name an unconfirmed culprit, location or motive.
- Grade findings as supported, unsupported or missing, without saying what the correct finding was.

**Example hints**

- "A camera near a key location was overwritten before you requested it. Some recorders keep footage for only a day or two."
- "Someone close to Daniel had more to tell you. You never asked whether he'd left anything with anyone."
- "One of your public actions reached people you hadn't identified yet, and it cost you time."
- "Key records were obtained from someone without authority to release them. They couldn't support your findings."
- "Your conclusion about one person rests on testimony alone. Records could have backed it up."

## Open questions

- [x] Alternate climax: can a broken Ruth drive the player to the cabin herself, or does she only give the location? Decided 2026-12-17: she only says where it is.
- [x] What does Ron Tillis say when asked? Decided 2026-12-17: he repeats the Columbus story, turns evasive about Wade, and never admits it was a lie.
- [x] Is the malicious Columbus tip worth its complexity in a tutorial case, or should it be cut? Decided 2026-12-16: it stays.
- [x] Should the threat clock be readable only through records (current design), or get a subtle diegetic hint? Decided 2026-12-17: only through records.
- [ ] Volume targets for generators: dispensing-log size over 14 months, drive-thru traffic, depot lot turnover, tip count without an appeal. Today's numbers stay until the playtests (11c).
- [x] Calendar dates: which date Day 1 (a Monday) falls on. December 14 (in the manifest and the briefing).
- [ ] Cast names are placeholders until approved; location names are approved for now.
