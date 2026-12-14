# Case 001: milestone 3b report (truth stress test)

As of 2026-12-14. The Case 001 bible's ground truth has been translated into `settings/bellwether/` and `cases/case-001/`, then checked with `npm run case:check -- cases/case-001 --seeds 5 --copresence` and the three `case:run` scripts. This report lists what the validators found, every value I had to choose, and the engine gaps the translation exposed.

**Status: checks clean.** After the checkpoint you approved every recommended fix (2026-12-14). They are applied to the bible and the data, and the case loads, bakes and validates with no errors or warnings on its own seed and five others, with no unreviewed co-presence. `tests/case-001.test.ts` keeps it that way.

## What exists now

| | Count |
| --- | --- |
| Setting `bellwether` | 16 places, 8 organizations, 15 sources, 19 road edges, 3 retention overrides |
| Case entities | 18 characters (12 named + 6 unnamed placeholders), 4 places, 1 source, 6 vehicles, 11 phones, 4 accounts, 3 social accounts, 7 objects, 2 properties |
| Facts | 40: the bible's 12, 22 minor (texture, secrets, mistakes), 6 false (lies, payoff story, tip) |
| Events | 575 baked: 91 authored + 484 from 2 series (118 forged fills, each with its pickup, Route 9 pass and next-day deposit; 6 monthly shrink reports) |
| Behaviors | 17 rules (threat clock 5, suspicion 4, reactions 8), 5 scheduled changes (parking ticket, tow, 3 supply runs) |
| Outcomes | 5, as in the bible |

**Scripts** (`tests/fixtures/scripts/case-001-*.json`):

| Script | What it does | Result |
| --- | --- | --- |
| idle | No actions | Stage 1 at T+24, tail on Day 3, strike D4 00:02 (T+64.0) |
| loud | Media appeal at T0 | Stage 1 at T+1, Wade's call to a driver and the false tip by T+4, Lyle's tip D2 09:00, tail on Day 2, strike D3 00:02 (T+40.0) |
| quiet | Interview Erin; visit the apartment, Linden Court, the store | Same as idle: nothing alarms Wade, and the cabin can't be reached before milestone 8 |

Each run's log validates (physical and knowledge, appended events included).

## Findings and decisions

All recommended fixes were approved and are applied to the bible *and* the data:

| Finding | What changed |
| --- | --- |
| F1 | Wade calls Travis on Day 0 at 10:15 (conveys the copies exist); Travis reports back at 14:50 (conveys the search). New `case-001:phone.travis`. Bible timeline and evidence map (phone-records path for the search) |
| F2 | Ruth calls Cody on Day 0 at 07:30 and tells him Daniel is settled at the cabin (conveys `fact.location`). Bible timeline |
| F3 | Daniel and Maya break up on Day -7; he tells Erin at the Day -4 envelope visit (see below) |
| F4 | New generic `knowledge.asserts` (in-world lie, G1). Ruth asserts the payoff story instead of a fifth `lieWith`. Bible lies section notes it |
| F5 | Lyle fills the outside tank on Day 2, 10:00 and sees no one: the delivery lists Daniel as `unseen` (new generic field, G7). Bible timeline |
| F6 | Travis's tail sighting, trip back and strike drive list Ruth and/or Daniel as `unseen` |
| F7 | Bible: Kendra's mistake is about what she saw; exposed by the schedule and pharmacy-area CCTV, not the alarm log |
| F8 | Bible: the tail moves to Day 2 if Stage 1 fires early (before its default T+24) |
| F9 | The ending is now "Rescued"; who faces charges depends on the evidence. Manifest label and bible endings table |
| F10 | Setting: a back street links the depot side street to Main St (7 min) past no reader; Ruth uses it. Bible timeline |
| F11 | Setting override reasons: both depot systems record to the bus line's depot recorder, which overwrites after 14 days. Bible scheduled-changes table |
| F12 | Ruth's Route 9 pass leaving the tow lot on Day -2 now supports `fact.wade_threat`. Bible evidence-map cell reworded |
| F13 | The tip rule first logs Wade's call to the driver (Stage 1 + 2 h 40), then the tip 20 min later. Bible malicious-tip text |

The original findings follow, as reported at the checkpoint.

### Found by the validators

**F1. Wade knows about the apartment search, but nothing tells him** (knowledge). Wade's lie "Travis was at the tow lot all Sunday" needs Wade to know the search happened, and the bible says Travis searched "on Wade's behalf", but no instruction or report is logged.
*Recommended:* add two calls on Day 0. Wade calls Travis after Ruth's 09:30 call (about 10:15), and Travis reports back after the search (about 14:50, conveying the search). Travis needs a phone. This also gives the player phone records linking Wade to the search.

**F2. Cody knows where Daniel is held, but nothing tells him** (knowledge, new). The bible has Cody "give up the cabin", but Cody leaves in Daniel's car at 00:10 and never goes to the cabin. The Day -2 planning call happens before the cabin exists in the story.
*Options:* (a) Ruth calls Cody after she gets home on Day 0, about 07:30, and tells him Daniel is settled at the cabin. That adds one more Ruth–Cody phone record. (b) The Day -2 plan names the cabin: reword `fact.hiding_plan` to include it, and give Cody the plan instead of the location (his testimony then supports the plan; the player infers the place). *Recommended: (a).*

**F3. Erin thinks Daniel "may have left over Maya", but has no source** (knowledge). **Decided and applied.** Daniel and Maya broke up on Day -7, which I chose to match "in the last week", logged as a conversation between them. Daniel tells Erin about it during the Day -4 envelope visit (the handoff conveys `fact.daniel_maya_breakup`). Erin and Maya both know the breakup and volunteer it. Erin's "maybe he left over her" is her own reading, written as interview text at milestone 7. `fact.daniel_left_over_maya` is removed. The bible's cast, timeline and red-herring text are updated. The breakup feeds the voluntary-departure red herring.

**F4. Five lies against a budget of four** (noise). Ruth's payoff story to Wade ("I paid him $10,000, he took the early bus") needs a `lieWith` for her call to be allowed to convey it, so it counts as a fifth lie. The bible's four are lies told to the player; this one is told to another character.
*Options:* (a) a generic way to write in-world lies that the player-facing budget doesn't count (gap G1); (b) raise the budget to 5 and add the payoff story to the bible's lies table. *Recommended: (a).*

**F5. Lyle delivers propane while Daniel is inside** (co-presence). The bible doesn't say when the emergency fill happens; I chose Day 2, 10:00. Lyle and Daniel are then both at the cabin with no event between them.
*Options:* (a) the tank is outside, Lyle fills it and sees no one, and the pair is marked as reviewed (gap G7); (b) Lyle notices something (a light, a sound), which gives him a stronger tip; (c) a different delivery time. *Recommended: (a)*, unless you want Lyle's tip to carry more.

**F6. Travis is at the cabin while Ruth and Daniel are there** (co-presence). This is expected: he tails Ruth and watches from the road. *Recommended:* mark it as reviewed (gap G7). No content change.

### Found by reading the data against the timeline

**F7. Kendra's "mistake" may be right.** The bible says Daniel lingered "twice" and Kendra's "three or four times" is wrong, exposed by CCTV and the alarm log. But the log has Daniel in the store late four times: Day -9 (photographing the dispensing log until 23:05), Day -8 and Day -6 (lingering, Kendra present), and Day -3 (the confrontation). The alarm log shows four late closes, so it supports her.
*Recommended:* her mistake is about what she *saw*: she closed with him only twice. Her statement is exposed by the employee schedule and the pharmacy CCTV, not by the alarm log. The data already works this way; only the bible's "Exposed by" column changes.

**F8. The acceleration rule always fires.** "If Stage 1 fires before T+30, the tail happens on Day 2", but Stage 1's default time is T+24, which is before T+30. Then the default T+64 strike could never happen. I implemented "before T+24", meaning Stage 1 fired early because of suspicion. *Recommended:* reword the bible to match.

**F9. A gap in the endings.** Full resolution needs Daniel reached before T+48 with Wade supported. "Rescued, ring intact" covers any rescue before T+66, but its table row says Wade walks. So a rescue at T+50 with Wade's role supported gets an ending that says he walks.
*Options:* (a) relabel that ending as "Rescued" and let the assessment grade who faces charges; (b) add a sixth ending; (c) extend Full resolution to T+66. *Recommended: (a).*

**F10. Ruth's car must pass the depot-area plate reader.** To pick up Cody on the side street at 22:52, Ruth's car has to come through the depot approach (the only other way in is through the depot lot, which has its own reader and camera). The bible lists only Cody's plate there. Right now her pass isn't logged, and no validator can notice an unlogged pass.
*Options:* (a) log her car on the approach reader around 22:51 and 23:00. That is a fourth path for the abduction and makes the case easier. (b) Change the setting so the side street has an unwatched way to Main St. *Recommended: (b)*, if the bible means that reader to point only at Cody.

**F11. Depot retention has no in-world reason.** Depot CCTV and the lot plate reader keep 14 days, against a world default of 30 for CCTV. There is also no world default for plate readers. The override reasons are marked OPEN.
*Recommended:* a reason such as "the bus line's recorder overwrites after 14 days". Plate-reader retention defaults go into `world-rules.json` at milestone 4.

**F12. Ruth's Day -3 call as evidence of Wade's threat.** The evidence map lists "Ruth's call to Wade right after the confrontation" as a path for `fact.wade_threat`. But the timeline has Wade's intent formed at the Day -2 tow-lot meeting. I logged the Day -3 call as supporting `wade_ring` only, and the Day -2 meeting as `wade_threat`.
*Recommended:* reword that evidence-map cell to "the Day -3 call, then her visit to the tow lot next day (Route 9 reader)".

**F13. Who tells the tow driver to phone in the false tip?** Same pattern as F1, but nothing flags it, because tip claims aren't facts yet (gap G2).
*Recommended:* the tip rule first logs a short Wade→driver call. That is a phone record linking Wade to the tip, alongside the bible's existing registration lookup.

## Values I chose

The bible doesn't state these. All are in the data with a note, and any of them can change.

- **Dates.** T0 is Mon 2026-12-14 08:00 (you chose). Day -1 is Saturday, Day -4 is Wednesday (it matches Maya's "Thursday" mistake), Day -5 is Tuesday.
- **Month -14.** Cody's field contact with Travis: Day -427, 23:10. Wade's ultimatum to Ruth and Cody at the tow lot: Day -425, 18:00. First fills: from Day -424.
- **The scheme series.** Fills on Saturdays at 14:00 and Tuesdays at 16:20, ±25 min. Each fill has a pickup at +20 min, a Route 9 pass at +35 and a cash deposit at +18 h. The drivers cycle Travis → driver A → driver B. Days -8 and -5 are authored, because Daniel watched those two pickups.
- **Gary.** An inventory report and shrink adjustment every 30 days from Day -180, at 09:00. The dock-camera ticket was opened Day -121 ("four months").
- **Voss.** License inactive Day -1095. Florida purchase Day -1090.
- **Days -20 to -3.** The promotion was announced Day -20, 09:30, with Kendra present (she has to learn it somehow). Kendra posted at 21:30, and her friend reposted Day -19. On Day -9, Daniel photographed the log 22:40–22:55 and armed the alarm at 23:05. Lingering: Day -8 22:20–22:50 and Day -6 22:20–22:45. The envelope was prepared at the apartment Day -4, 15:30. Maya's call: Day -4, 20:30–20:55. Badge-outs after the confrontation: 22:37 and 22:38.
- **Abduction night.**
  - Daniel passes Main St at 22:16 leaving and at 23:28 returning.
  - Cody is on the approach at 22:48, and Ruth picks him up at 22:52. Her car is on Main St at 23:08.
  - Struggle 23:30–23:40. Loading 23:45. Cody takes the keys, phone and wallet at 23:46.
  - Cody drives Daniel's car 00:10–00:19, then walks to his car 00:22–00:36.
  - Ruth's return trip: CR-14 at 02:32, home at 03:20.
  - Ruth's phone stays home from Day -1 18:00 to Day 0 07:00. Cody carries his own phone all night, which matches his cell-site data.
- **Day 0.**
  - Ticket for the 05:40 bus bought 05:20, and the traveler sees the passenger at 05:38.
  - Gary calls at 11:10 and 11:35 and texts at 11:40.
  - Travis: Route 9 at 13:50 and 14:46, Linden Court 13:58–14:38. The neighbor sees him at 14:02.
  - Erin calls at 18:30 and 19:15 and texts at 18:35 and 21:40.
- **Supply runs.** Ruth leaves home at 16:30 without her phone and passes CR-14 at +47. She is at the feed store 17:28–17:45 (card at 17:31) and at the cabin 18:05–19:20, and is home at 20:25 (CR-14 at 19:37). The propane call is Day 1 at 20:40, from home; the delivery is Day 2 at 10:00 (F5).
- **Threat clock.**
  - Stage 1: Wade's calls at +0, +50 min and +1 h 50.
  - Malicious tip 3 h after Stage 1.
  - Tail: Travis at CR-14 4 min after Ruth, watching the cabin at +50.
  - Strike: Travis leaves 5 h 30 after the tail and arrives 75 min later, so the strike lands at T+40.0 or T+64.0.
- **Reactions.**
  - Ruth calls Cody 20 min after her interview. Her "next run" is the next one at least 2 h away (an interview less than 2 h before a run moves the following one).
  - Cody calls Ruth 15 min after his interview.
  - Gary sends the revised report 1 h after his interview. Kendra deletes her posts 30 min after hers.
  - Lyle's tip comes from Day 2, 09:00.
- **Travel.** From Main St: Ruth's home 8 min, Erin's 10. The cabin is 15 min from the CR-14 junction and 18 from the feed store. The store-to-cabin route is 54 min, against the bible's "about 55". The setting's road graph is in `settings/bellwether/world/roads.json`.
- **Placeholders.** Names for the six unnamed people. Make, color and plate for the non-Pruitt vehicles; the Pruitt trucks are dark maroon. The briefing.
- **Daniel's condition** is written as time windows in the outcomes (T+48, T+66), not as a counter, because it's fixed in the bible.

## Engine gaps (generic fixes proposed, none built)

| Gap | Seen in | Proposal | When |
| --- | --- | --- | --- |
| G1. Lies between characters count as player-facing lies | F4 | **Built:** `knowledge.asserts` (CASE_AUTHORING §6.3) | Done in 3b |
| G2. Tips aren't evidence | F13, malicious tip, Lyle | Register a `tip_call` event type with `payload.claims: FactId[]`; the tip line projects it at M4 | M4 |
| G3. Consent authority held by an organization | Corporate consent for the dispensing log and for `gary_unrelated` | `consentAuthority` on organizations, plus an action to contact one | M4 / M8 |
| G4. Red herrings that are theories | Voluntary departure | Manifest `redHerrings: [{ id, ruledOutBy: FactId[] }]`, counted with character red herrings | M10 |
| G5. Facts established by a pattern | "Two Voss fills a week for 14 months"; deposits tracking pickups | Support that needs N instances of a series | M10 |
| G6. A source that is down for a window | Dock camera broken since Day -121 | `outages: [{ from, to, reason }]` on sources (or `source_down` events), so CCTV projection returns nothing | M4 |
| G7. No way to mark a co-presence pair as reviewed | F5, F6 | **Built:** `unseen` on events and templates (CASE_AUTHORING §6.2, §12.4) | Done in 3b |
| G8. A belief that is the character's own inference | F3 | Interview layer (theories are text, sourced from true facts) | M7 |
| G9. Run validation and knowledge that arrives later | A run that ends before the Day 1 propane call reports "Lyle has no source" | The run check should ignore entries whose source comes after the run ends (the character doesn't know yet); this goes with runtime `knownFrom` | M7 |
| G10. Public-record events | The cabin deed in Ruth's late husband's estate has no dated event | A dated probate/deed event once public records exist; *needs a date from you* | M8 |

## Waiting on later milestones (not translated)

- Interview text, disclosure topics and Gary's "I'll pull the pharmacy logs" consent trap (M7, M4/M8).
- Generators: dispensing-log volume, drive-thru traffic, depot lot turnover, tip volume with and without an appeal (bible open question).
- Actions: arrest (stops the strike), subpoenas (including the bank subpoena's +1 suspicion), exigent entry, phone ping, lab comparison with Erin's sample, search operations, records and registration lookups, institutional checks, ticket records (M4, M8, M10).
- "Late rescue" and "Ran out of time" can't be reached yet: the strike always lands by T+64, and arrest doesn't exist.
- The Harlan County ER drop at T+75 is after the time limit, so it is case-end text, not an event.
- Weather cues for Daniel's condition tiers.

## Engine changes made during 3b

Milestone 3b's generic part, tested on case-000 and fixtures:

- **Time notation:**
  - Times can be written as `"D-1 23:30"` or `"T+2d 09:30"`, and durations as `"1h 50m"`.
  - New manifest field `t0DayNumber`.
  - Debug output prints `D-1 23:30 (T-1d 08:30)`.
- **Road-graph travel:** travel times are shortest paths over the edges, with a warning for an edge that is longer than a route through other places.
- **Setting packages:** `settings/<id>/` holds shared places, organizations, sources, roads and overrides, using `campaign:` ids.
- **Event series:** truth that repeats is written once. Instance ids are `<template>.s<k>`.
- **`case:check` runs a baseline run:** the case is played with no actions until it ends, and the physical and knowledge checks run on that run's log. This is how events appended after T0 (the supply runs) get checked.
- **Co-presence report (`--copresence`):** it uses the baseline run's log, so it sees the propane delivery. It is printed even when the case has errors, together with the warnings.
- **In-world lies (`knowledge.asserts`) and reviewed co-presence (`unseen`)**, added after the checkpoint for F4, F5 and F6.

## Bible id → data id

| Bible | Data |
| --- | --- |
| loc.store | `campaign:loc.hollis_drug` (+ `hollis_drug_drive_thru`, `main_st`) |
| loc.apartment | `case-001:loc.daniel_apartment` (+ `campaign:loc.linden_court`) |
| loc.bus\_depot | `campaign:loc.bus_depot` (+ `bus_depot_lot`, `depot_side_street`, `depot_approach`) |
| loc.tow\_lot | `campaign:loc.pruitt_towing` (+ `route9`) |
| loc.ruth\_home | `case-001:loc.ruth_home` (+ `case-001:src.orchard_rd_doorbell`) |
| loc.cabin | `case-001:loc.kessler_cabin` (+ `campaign:loc.cr14_junction`, `case-001:prop.kessler_cabin_parcel`) |
| loc.feed\_store | `campaign:loc.harlan_feed` |
| fact.x | `case-001:fact.x` (same slugs) |
| Characters | `case-001:char.<first name>`; unnamed: `driver_a`, `driver_b`, `neighbor`, `depot_traveler`, `bus_passenger`, `kendra_friend` |
