# Case authoring guide

How to write a case for The Missing as data. This guide grows with the engine. Each section says which milestone added it, and which parts the engine only validates so far rather than runs.

Start with "From idea to case" below. The worked example throughout is the toy case in `cases/case-000/` ("The Borrowed Van"). It is a test fixture with placeholder content, not a playable case.

Check a case at any time:

```
npm run case:check -- cases/case-000
npm run case:check                                   # every case in cases/
```

This loads every file, validates it against the schemas and runs the cross-reference checks, then **bakes** the world (authored events plus background generators, §11) and runs the world-consistency validators (§12). It reports each problem as `file: path: message`, for example `truth/events.json: events[3].actors[0]: Unknown entity "case-000:char.ghost"`.

```
npm run case:solve -- cases/case-000                # prove it can be solved, by playing it (§12.5)
npm run case:check -- cases/case-000 --seeds 20     # also bake and validate 20 other seeds
npm run case:check -- cases/case-000 --out build/   # write build/case-000/baked.json to read the baked log
npm run case:check -- cases/case-001 --copresence   # also list characters placed together with no event between them (§12.4)
```

The summary shows how many events each generator made (and the average per hour, for tuning volume), how many generated vehicles recur, the bake hash, and any event types the engine doesn't know (§6.2), so typos stand out.

Play a case from a script of player commands, to see its rules and schedule at work:

```
npm run case:run -- cases/case-000 --script tests/fixtures/scripts/case-000-loud.json --god
```

It prints each command with the clock, what the player learned and what arrived in the inbox. `--god` also prints what the player can't see: rules fired, events appended, counters, scheduled changes and relocations. It ends with the outcome, the state hash (same script, same hash) and a validation of the run's whole log, appended events included (§12.3). Scripts are `{ "description"?, "seed"?, "campaignFlags"?, "commands": [...] }`; the commands are in §7.6.

> Status (milestone 11b): records that only point to a fact (`pointers`, §6.1 and §27.5), a question's own lines for not answering (`nothing`, §18.1), and people who dodge a subject for good (§18.2). Milestone 11a: the solvability checker, `case:solve` (§12.5). Milestone 10: findings, the report, graded endings and the debrief (§27). Milestone 9: the player's board and notebook, and flags, notes and tags on records (§26). Nothing for case authors to write. Milestone 8f: physical evidence, searches, the lab, search units and arrests (§25). Milestone 8e: social media, the tip line, the canvass and appeals (§24). Milestone 8d: public and police records (§23, §17.3). Milestone 8c: bank records, tickets and institutional checks (§22), with ordinary spending (§11.6) and bus passengers (§11.7). Milestone 8b.5: names declared as data (§14.7), one town shared by the cases of a setting (§5.5) and additions to it (§5.6), death (§6.5), bulk records of any kind (§11.5), and the commands and checks for starting a case. Milestone 8b: phone records and location data (§21), and ordinary phone life (§11.4). Milestone 8a: the legal process and consent (§19), business records and access logs (§20), and generators for workplaces and pharmacies (§11.2, §11.3). Milestone 7: interviews (§18). Milestone 6: the player's timeline workspace and saves (§16). Milestone 5: evidence projection for CCTV, plate readers and registration (§14), and the evidence browser with cross-reference and saved filters (§15). Earlier status (milestone 3b): schemas, the Condition language, ids, time (with a readable notation, §3), the case loader and its integrity checks, setting packages (§5.4), the travel road graph, event series (§6.4), the vehicle traffic generator, baking, the physical, knowledge and noise-budget validators, and the **runtime**: clock, travel, standard actions, the inbox, scheduled changes, counters, behavior rules and terminal outcomes (§7.6). `case:check` also validates a baseline run and can list co-presence (§12). Evidence projection starts at milestone 4: until then, records requests come back empty. Case 001's truth is in `cases/case-001/` (a data stress test, see `docs/cases/case-001-3b-report.md`).

---

## From idea to case

**1. Decide where it happens.** In a town the game already has (a setting, §5.4), you share its places, businesses, roads and residents. Otherwise the case is a town of its own.

**2. Start it.**

```
npm run case:new -- case-003 --setting bellwether     # leave out --setting for a town of its own
```

This copies `templates/case/` to `cases/case-003/`: two people, one event and one fact, which already loads, checks clean and can be played. Replace everything marked `PLACEHOLDER`. Nothing in the engine, the tests or the game needs to be told about the case: all three find it by its folder.

**3. Write what really happened, then what people know.** In this order, running `case:check` after each step:

| Step | Folder | Section |
|---|---|---|
| Places, people, vehicles, and the sources that keep records | `world/` | §5, §14, §20, §21 |
| The hidden story as events and facts | `truth/` | §6.1, §6.2, §6.4 |
| Who knows, believes and hides what | `knowledge/` | §6.3 |
| Ordinary life around it, so the story doesn't stand out | `generators/` | §11 |
| What happens after T0, by itself or in reaction to the player | `behaviors/` | §7 |
| What people say | `text/` | §18 |
| How each important fact can be stated, and what the player hears at the end | `truth/`, `manifest.json`, `text/` | §27 |
| What solves the case, and what loses it | `manifest.json` | §7.5 |

**4. When you need a name that doesn't exist**, look first, then decide:

```
npm run case:vocab -- cases/case-003     # every event type, link, attribute, source type and kind of record you can use
```

| You need | It is |
|---|---|
| A simple event (a break-in, an auction), a relationship, an attribute | **data**: `vocabulary/` (§14.7) |
| A kind of written record (a guest register, a loan book) | **data**: a declared record kind (§14.7), with ordinary entries from `record_log` (§11.5) |
| A new question to ask people, an action only this case has, a counter, a reaction | **data** (§18.1, §7.4, §8, §7.1) |
| Something true of the whole town, or a person who recurs across cases | **data**: the setting (§5.4) |
| A different cost, deadline or retention in this case | **data**: an override with an in-world reason (§9) |
| An event that moves people or things in a new way | **engine change** |
| A new type of source, or a record the player gets by its own kind of request | **engine change**: a subsystem (§14) |
| A new kind of ordinary background activity, other than entries in a log | **engine change**: a generator (§11) |
| A condition or effect that isn't in §7.3 or §10 | **engine change** |

An engine change is made once, for every case, and never mentions the case that needed it. Raise it as an engine gap with what the case has to express, rather than working around it.

**5. Check it.**

- `case:check` with `--seeds 20` and `--copresence` (§12). `npm test` and the checks on GitHub run every case on its own seed and three others.
- A script per way the case can go (`case:run`, §12.3): a competent detective's, one that alarms the culprit, and one that runs out of time.
- `case:solve` (§12.5), once the truth, the records and the interviews are in: each critical fact can be proven in two ways, lawfully, and the best ending reached in time. A case fresh from the template fails it, and so does `npm test`, until its main fact has a second route.
- **By hand:** whether a player would think of a route. That a way exists doesn't make it findable.

**Not possible yet:** records of subsystems still to be built (`case:check` lists them under "awaiting subsystem"); more than one police department, phone company, bank or set of public registers; a record of something that **isn't** there (a finding can cite the check instead, §27.4, but a court, the board and the timeline can't); plates from outside the US.

---

## 1. Package layout

```
cases/<case-id>/
  manifest.json          id, title, briefing, time limit, subsystems, counters, noise, outcomes, campaign links
  world/                 { "entities": [...], "characters": [...], "travel": [...], "additions": [...] }
  truth/                 { "events": [...], "series": [...], "facts": [...] }
  knowledge/             { "knowledge": [ { "character": ..., "entries": [...] } ], "topics": [...] }
  behaviors/             { "rules": [...], "schedule": [...] }
  actions/               { "actions": [...] }   only actions unique to this case (§7.4)
  overrides/             { "overrides": [...] }
  generators/            { "generators": [...] }
  text/                  { "interviews": [...], "hints": [...] }   what people say (§18.4) and what the debrief may hint (§27.6)
  vocabulary/            { "eventTypes": [...], "linkTypes": [...], "attributes": [...], "recordKinds": [...] }   names of its own (§14.7)
```

- Every data file is a JSON object. Its keys are the collections its folder may hold, and each value is an array. Split collections across as many files as you like: all `.json` files in a folder, subfolders included, are merged in path order.
- Any other key, or any file outside these folders, is an error.
- Every object is **strict**: an unknown or misspelled field is an error, not something silently ignored.
- Campaign-level defaults live in `rules/world-rules.json` (see §9). Names every case can use beyond the engine's own live in `rules/vocabulary.json` (§14.7). Standard actions shared by every case live in `rules/actions.json` (§7.4).
- Places, organizations, sources and roads shared by several cases live in a **setting package** under `settings/` (§5.4).

---

## 2. Ids

Every id is namespaced: `<namespace>:<kind>.<slug>`.

| Part | Rule | Example |
|---|---|---|
| namespace | `campaign` or `case-NNN` (three digits) | `case-000` |
| kind | one of the kinds below; says what the id points at | `veh` |
| slug | lowercase letters, digits, `_`, separated by `.` | `van`, `stage.one` |

| Kind | Used for | Kind | Used for |
|---|---|---|---|
| `char` | character | `evt` | world event |
| `loc` | location | `fact` | fact |
| `veh` | vehicle | `ev` | evidence item (created at runtime) |
| `phone` | phone | `act` | action |
| `acct` | account | `outcome` | outcome |
| `org` | organization | `rule` | behavior rule |
| `obj` | object | `sched` | scheduled change |
| `social` | social media account | `ctr` | case counter |
| `prop` | property | `flag` | campaign flag |
| `src` | record source (camera, plate reader, records system) | `topic` | interview question (§18.1) |
| | | `gen` | background generator (§11) |
| | | `series` | event series (§6.4) |

Rules the loader enforces:

- Everything a case **defines** uses the case's own namespace (`case-000:...`).
- A case may **reference** its own ids and campaign ids, never another case's ids.
- The campaign ids a case can reference today are flags it declares in `manifest.campaign.imports`, standard actions (`campaign:act.*`, §7.4) of subsystems it lists, and entities defined by the setting it loads (§5.4). Other campaign data arrives with the campaign layer (milestone 13).
- Ids are unique across the whole case, whatever their kind.
- An entity's id kind must match its `kind` (a `vehicle` needs a `veh.` id).
- Slugs starting with `gen.` are reserved for generated data (`case-000:evt.gen.…`, `case-000:veh.gen.…`). Authored ids can't use them, so generated ids never collide with yours.

Subsystem ids (`cctv`, `interviews`...), event types and resolver keys are plain lowercase slugs, not namespaced. They name engine mechanisms, not case content.

---

## 3. Time

- **`GameTime`** is a whole number of **minutes relative to T0**, the moment the case opens. Negative values are the past. A ground-truth timeline usually starts well before T0.
- **`Duration`** is a whole, non-negative number of minutes.
- `manifest.t0Calendar` (optional, for display only) gives T0's calendar date and time, e.g. `"2026-12-14T08:00"`.

In case-000, T0 is 07:00, so the van is taken at `-415` (00:05 that morning) and the case runs for `timeLimit: 2880` (48 hours).

Debug output writes times as offsets from T0: `T-0d 06:55` is 6 h 55 min before T0, not a clock time. With `t0DayNumber` set, it adds the day form: `D-1 23:30 (T-1d 08:30)`.

**Readable notation (milestone 3b).** Anywhere a time or duration goes, a string works too. The loader converts it to minutes before anything else reads it:

| Form | Meaning | Example |
|---|---|---|
| `"D<day> HH:MM"` | a clock time on a numbered day. Needs `t0Calendar` (for T0's time of day) and `t0DayNumber` (T0's day number) | `"D-1 23:30"` with T0 = `D1 08:00` is `-1950` |
| `"T±<n>d HH:MM"` | an offset from T0, the same form debug output prints | `"T+2d 09:30"` is `3450` |
| `"<n>d <n>h <n>m"` | a duration; any parts, in that order; may be negative where a value can (`shiftScheduled.by`) | `"1h 50m"`, `"30d"`, `"-2h"` |

- Time keys: `t`, `tEnd`, `at`, `timeBefore`, `timeAfter`, `before`, `after`, `since`, `until`, `absentFrom` (generators, §11.2), and `from` / `to` in windows. Duration keys: `offset`, `duration`, `delay`, `withinLast`, `timeLimit`, `by`, `minutes`, `jitter`, `every`.
- Nothing inside `payload`, `attrs`, `distortion` or `routine` is converted.
- A malformed string, or a day form without the manifest fields, is an error at its path. Numbers keep working.

Case 001 sets `t0Calendar: "2026-12-14T08:00"` and `t0DayNumber: 1`, so the report is `D1 08:00`, the abduction `D-1 23:30`.

---

## 4. manifest.json

| Field | Type | Notes |
|---|---|---|
| `schemaVersion` | `1` | |
| `id` | case namespace | `"case-000"`. All ids the case defines must use it |
| `title`, `briefing` | string | |
| `timeLimit` | Duration > 0 | minutes from T0 until the clock runs out |
| `t0Calendar` | ISO local datetime | when T0 is on the calendar, e.g. `"2026-03-10T07:00"`. **Required if the case has generators**: they follow the time of day and the day of the week. Otherwise optional, display only |
| `t0DayNumber` | int, optional | the day number of T0's calendar day, for the `"D<day> HH:MM"` notation (§3). Case 001: `1` (the report is filed on Day 1) |
| `setting` | slug, optional | the setting package to load from `settings/<setting>/` (§5.4) |
| `plates` | `{ home, outOfState? }`, optional | plate states (§5.1), **only for a case with no setting**: a setting sets its own (§5.4), and giving both is a load error. Required (here or in the setting) when the case has any vehicle or `vehicle_traffic` generator. `home` is a USPS state code (`"OH"`); `outOfState` is `{ share, states }`, the share (0–1) of background vehicles with plates from elsewhere and the relative weight of each state (`{ "PA": 2, "MI": 1 }`). The toy cases use `{ "home": "OH" }` (case-000) and `{ "home": "MN" }` (case-002) |
| `seed` | string, optional | the bake seed (§11). Defaults to the case id. Fixed per case: every player gets the same world |
| `subsystems` | slug[] (≥ 1) | evidence subsystems this case uses. Every action, consent authority and `hasEvidenceMatching.category` must name one of these. The case gets the standard actions of these subsystems |
| `startLocation` | `loc` id, optional | where the player is at T0 (the station, say). Without it, the first trip takes world rules `travel.defaultMinutes` |
| `knownAtStart` | entity id[], default `[]` | what the briefing tells the player about: the only targets available at T0. Everything else must be discovered |
| `recordsAtStart` | event id[], default `[]` | events whose records the player already holds at T0, such as the report that opened the case (milestone 6.5, §17.3). Each must be an authored event at or before T0, of a type a listed subsystem keeps a record of: `missing_person_report`, `criminal_offense`, `police_field_contact` |
| `counters` | CounterDef[] | see §8 |
| `noise` | NoiseSettings | overrides world-rules noise defaults (§9) |
| `outcomes` | OutcomeDef[] (≥ 1) | see §7.5 |
| `exigency` | `{ subject, when? }[]`, optional | who is in danger, and while what holds: what makes an emergency claim justified (§19.4) |
| `weather` | `{ from, is }[]`, default `[]` | the weather from each time on, in order: a name in world rules `search.weather`. It changes what search units can find (§25.6) |
| `report.questions` | string[], default `[]` | the case's own questions, shown above the player's report (§27.5). They may name only what is known at the start |
| `campaign.imports` | `campaign:flag.*`[] | flags this case may read with `campaignFlag` |
| `campaign.exports` | `campaign:flag.*`[] | flags this case may set at the end (milestone 13) |

---

## 5. world/: entities and characters

### 5.1 Entities

```json
{
  "id": "case-000:veh.van",
  "kind": "vehicle",
  "attrs": { "bodyType": "van", "color": "white", "plate": "TOY-001" },
  "links": [{ "rel": "registered_to", "to": "case-000:org.bakery" }],
  "initialLocation": "case-000:loc.river_lot"
}
```

| Field | Type | Notes |
|---|---|---|
| `id` | entity id | kind prefix must match `kind` |
| `kind` | `location` `vehicle` `phone` `account` `organization` `object` `social_account` `property` `source` | characters go in `characters` |
| `attrs` | JSON object, default `{}` | only **registered** attributes for the entity's kind (§14.1): plate, color, address, camera quality... A typo is a load error |
| `links` | `{ rel, to }[]`, default `[]` | `rel` is a registered link type (`owned_by`, `employed_by`, `covers`, `registered_to`...) joining the kinds it is registered for; `to` must exist |
| `consentAuthority` | `{ subsystem, sourceIds[] }[]`, optional | organizations only: the records it releases when asked in writing (§19.2). It wants a court order for any other |
| `initialLocation` | `loc` id, optional | where a movable entity is **at T0**. Afterwards it changes only through relocation effects (§7.3); conditions test it with `entityAt` |

**Vehicle attributes.** `plate`, `plateState`, `color`, `bodyType` (`sedan`, `pickup`, `van`, `tow_truck`...), `make` and `registeredSince` (a GameTime), the same keys generated vehicles get, so cameras, plate readers and registration lookups treat authored and background vehicles alike. `plateState` is the issuing state as a USPS code (`"OH"`, `"PA"`; the 50 states and DC). Leave it out for a local vehicle: the loader fills in the home state (`plates.home` of the setting or case, §4, §5.4). Give it only for an out-of-state plate. A plate is unique **within its state** across all vehicles, generated ones included: `TOY-001` may exist in Ohio and Pennsylvania, but not twice in Ohio. A `registered_to` link (to a character or organization) makes a registration record (§14.4).

**Places with parts.** When different parts of one place are seen by different cameras, or matter separately (a store's pharmacy, its rear lot), make each part a location of its own with a `part_of` link to the whole, and travel-table edges between them (usually 1 minute). Put each event at the part where it happens. A camera `covers` the parts it sees; a visit to the whole reveals its parts and their cameras (§7.4). The engine doesn't otherwise treat a part as inside its whole: an event at the pharmacy is not "at the store" for cameras covering only the store.

**Display.** The player sees an entity by its `name` attribute (characters: their `name` field), and on its card the attributes the vocabulary marks public (`description`, `address`, a vehicle's plate and look). Give places and sources a `name`: without one the UI falls back to the id's slug (`src.main_st_camera` shows as "main st camera"), so an id should never say more than the player may know. Use `description` for player-facing text and `note` for author notes.

**Sources** (`kind: "source"`, `src.` ids) are anything evidence comes from: cameras, plate readers, a pharmacy's dispensing system, a phone carrier. Characters can hold consent authority over them (§5.2). A source's `attrs.sourceType` (`cctv`, `plate_reader`, or a type of a subsystem still to be built, §14.1) picks its standard actions and its world-rules retention; `attrs.retention` names a different retention key when this source keeps records for a different time, e.g. the toy bakery camera's `"retention": "cctv_budget_recorder"`, set by an override with an in-world reason (§9). The key must exist in the effective world rules.

### 5.2 Characters

| Field | Type | Notes |
|---|---|---|
| `id` | `char` id | |
| `kind` | `"character"` | |
| `name` | string | |
| `attrs`, `links`, `initialLocation` | as for entities | |
| `profile.age` | int ≥ 0 | |
| `profile.job` | entity id, optional | usually an `org` |
| `profile.personality` | string[] | |
| `profile.routine` | RoutineBlock[] | `{ from, to, location, activity?, days? }`. `from`/`to` are minutes since midnight (`to > from`; split blocks that cross midnight); `days` 0 = Sunday. Used by generators (milestone 2) |
| `motivations` | string[] | |
| `secrets` | `{ factId, relatedToCase, protectiveness }[]` | `protectiveness` 0–1 |
| `caseRole` | `victim` `perpetrator` `conspirator` `witness` `beneficiary` `bystander` `red_herring` | hidden |
| `knowledge` | KnowledgeEntry[] | may also (or instead) be written in `knowledge/` (§6) |
| `consentAuthority` | `{ subsystem, sourceIds[] }[]` | records this character may lawfully consent to release (§19.2). An optional `when` (conditions, all of them) says what it takes before they agree |
| `offers` | same shape, optional | records they would hand over although they have **no** authority to (§19.2). Naming one they do have authority over is a load error |
| `interview` | `{ stance?, refuses?, unreachable? }`, optional | how they take to being interviewed, where it differs from world rules (§18.3) |
| `charges` | `{ charge, facts[] }[]`, optional | what they can be arrested for, and the true facts that make it up (§25.7). Hidden. Leave it out for anyone who did nothing |

Behavior rules are not part of the character. They live in `behaviors/` and name the character as `owner`.

### 5.3 Travel table

```json
{ "travel": [{ "between": ["case-000:loc.main_street", "case-000:loc.river_lot"], "minutes": 6 }] }
```

- Symmetric: one entry covers both directions. Each pair at most once.
- `minutes` is the **fastest** way between the two places (usually driving). It's a lower bound: a slower trip (walking) is fine, a faster one is physically impossible and fails the physical-consistency check (§12).
- **It's a road graph** (milestone 3b): each entry is an edge, and the time between any two places is the shortest path over the edges. A town needs only its real road links, not every pair. Places with no path between them take world rules `travel.defaultMinutes`. A place to itself is 0.
- An edge longer than a path through other places is a warning: it can never be used, so it's probably a typo.
- The setting's roads and the case's travel entries form one graph.
- The player's travel (milestone 3) uses the same graph.

### 5.4 Setting packages (milestone 3b)

Places and things that outlive one case (the town's streets, its drug store, the bus depot and their cameras) go in a setting package, so later cases in the same town reuse them unchanged:

```
settings/<setting-id>/
  setting.json           { "schemaVersion": 1, "id": "bellwether", "name": "Bellwether, Ohio", "seed"?, "asOf"?, "plates"?, "description"? }
  world/                 { "entities": [...], "characters": [...], "travel": [...] }
  vocabulary/            names for every case in the setting (§14.7)
  overrides/             { "overrides": [...] }    world-rule overrides with in-world reasons (§9)
```

- A case loads one with `manifest.setting`. `case:check` reads it from `settings/` next to `rules/`.
- Setting data defines only `campaign:` ids and references nothing case-scoped. Events and facts belong to cases.
- **Recurring people** (milestone 8b.5). `characters` says who someone is for every case: name, look, age (as of `asOf`), job, home, relationships. It can't say what they have to do with a case: `secrets`, `knowledge`, `motivations`, `caseRole`, `offers`, `interview` and `initialLocation` are load errors here. The case adds those (§5.6).
- A case references the setting's entities by their `campaign:` ids, e.g. `campaign:loc.hollis_drug`.
- Setting overrides apply before the case's; a case may override a setting value again, with its own reason.
- Errors name the setting's files, e.g. `settings/bellwether/world/roads.json: travel[3]: …`.
- Rule of thumb: put it in the setting if it would still exist, unchanged, in a later case in this town.
- **Plates.** `setting.json` `plates` sets the town's plate states, the same shape as the case manifest's (§4): the home state, and the share and mix of out-of-state traffic. It's a fact about the town, so a case in a setting doesn't set its own. Bellwether: `{ "home": "OH", "outOfState": { "share": 0.05, "states": { "IN": 1, "KY": 1, "MI": 1, "PA": 1, "WV": 1 } } }`, Ohio's neighboring states.

### 5.5 The town's people (milestone 8b.5)

Everyone else in town is made from **the town's seed**: `setting.json` `seed` (default: the setting's id). Each resident's name, age, look, car, plate, phone number, home area and old offenses are fixed by it, so the stranger whose plate turns up in one case is the same person, with the same car and number, in the next. They have `campaign:` ids (`campaign:char.gen.0042`). A case without a setting is a town of its own, with the case's seed and ids.

- **The case's seed** decides who drives past where and when, and who ordinarily calls whom. A case's world holds only the residents it meets.
- **`asOf`** is the date the setting describes its people at. Ages and old records count from it, so everyone is older in a later case. A case can't start before it.
- **Changing a setting's `seed`, or the fleet and names in world rules, changes every resident of every case in it**, and ends their saves.
- Your own plates and numbers win: a resident who would have had yours gets another, and `case:check` warns, because in another case of the setting that resident still has it. Phone numbers from `555-0100` to `555-0199` are never given to residents (`background.phones.reserved`), so use those.
- **Businesses and recurring people have one number too.** If your case writes a phone for one (to say who answers it) and leaves the number out, it gets the number they have everywhere. Where you write several, the first by id does.
- Refer to residents only through generators. Their ids are reserved; anyone your story needs is a character you write.

### 5.6 Additions (milestone 8b.5)

What a case adds to something its setting defines, in `world/`:

```json
{ "additions": [{ "to": "campaign:org.library", "consentAuthority": [{ "subsystem": "business_records", "sourceIds": ["case-003:src.library_loans"] }] }] }
```

| Field | For |
|---|---|
| `to` | a `campaign:` entity or character of the setting. One entry each |
| `attrs`, `links`, `initialLocation` | anything |
| `consentAuthority` | people and organizations, on top of what they may already consent to |
| `secrets`, `motivations`, `caseRole`, `offers`, `interview` | people |

Additions may name case data. They can't change what the setting already says: an attribute, a starting location or a one-of-a-kind link (`lives_at`, `owned_by`...) that is there already is a load error. A recurring person's knowledge goes in `knowledge/` as for anyone.

---

## 6. truth/ and knowledge/

### 6.1 Facts

```json
{ "id": "case-000:fact.employee_home_all_night", "statement": "The employee was at home all night.", "truth": false, "importance": "none" }
```

| Field | Type | Notes |
|---|---|---|
| `statement` | string | for assessment and debugging, never shown as a clue |
| `truth` | boolean | `false` facts exist so characters can assert them (lies, mistaken beliefs) |
| `importance` | `critical` `supporting` `minor` `none` | |
| `claims` | FactClaim[], default none | how a finding can state the fact (§27.3). True facts only |
| `absences` | FactAbsence[], default none | checks that show it by finding nothing (§27.4). True facts only |
| `pointers` | EvidenceMatch[], default none | records that only **point to** the fact and don't show it by themselves (below). True facts only |
| `about` | entity ids, default none | who and what it concerns. "What can you tell me about …?" reaches the fact through these (§18.1). Hidden from the player |
| `refutedBy` | fact ids, optional | false facts only: the true ones that expose it. Needed for a false tip (a `tip_call` that conveys it). A lie is exposed by the fact it covers, so it needs this only if something else does it. Read by `case:solve` (§12.5), never by the game |

**Showing and pointing.** A record shows a fact if its event establishes it (`facts`), unless it matches one of the fact's `pointers`. Then it only points to it, and the report needs pointers of several kinds (§27.5).

```json
"pointers": [
  { "category": "vehicles", "establishesFact": "case-002:fact.driver_was_driving" },
  { "category": "interviews", "establishesFact": "case-002:fact.some_other_fact" }
]
```

- Each entry takes the fields of `hasEvidenceMatching` (§10). The second example adds records that aren't tagged with the fact at all.
- Ask of each kind of record: **if this were all the player had, would it settle the matter?** A car going by, a call without its words and a cash deposit don't. A confession, a blood match and a thing found in place do.
- **Pointers matter only to the report.** A court, an arrest and a person shown the record treat it like any other.
- Leave at least one way to show each critical fact, or pointers of enough kinds. `case:solve` proves it, and warns about a pointer that matches nothing.

### 6.2 World events

Everything the player can ever find derives from these. There are no standalone clues.

| Field | Type | Notes |
|---|---|---|
| `id` | `evt` id | |
| `t` | GameTime | start |
| `tEnd` | GameTime, optional | must be ≥ `t` |
| `type` | slug | a **registered** event type (§14.1): `vehicle_pass`, `call`, `meeting`, `source_outage`... An unknown type is a load error |
| `actors` | entity ids, default `[]` | |
| `location` | `loc` id, optional | |
| `payload` | JSON object, default `{}` | type-specific details |
| `tags` | ≥ 1 of `core` `conspiracy` `coincidental` `background` `red_herring` | |
| `facts` | `fact` ids, default `[]` | facts this event **establishes**. Must all be `truth: true`; false facts enter the world only through what characters say. Every character among the `actors` learns them (§6.3) |
| `conveys` | `fact` ids, default `[]` | facts **passed on** in this event (a call, a text, a conversation). At least one character actor must already know each fact, or be lying with it (`lieWith` or `asserts`, §6.3); the other character actors learn it. Conveyed facts may be false: this is how a lie or a rumor spreads |
| `unseen` | `char` ids, optional | characters who were at this location during the event but whom the actors didn't meet (someone inside while a delivery is made outside). Marks a reviewed co-presence (§12.4); teaches nothing; cameras don't see them in this event. Can't list the event's own actors |
| `concealed` | `char` ids, optional | actors whose faces can't be made out (a hood, a mask, a dark cab window). Cameras record them as a description with `face: "hidden"` and never name them. Must be actors of the event |

The loader sorts events by `t`, then by `id`.

**Event types.** Every type is registered by the subsystem that reads it (§14.1). A type checks its `payload` and says which actors the event physically **places** where, which the physical-consistency check and cameras use:

| Presence | Means | Examples |
|---|---|---|
| colocated | every actor is at `location` during `[t, tEnd]` (if the event has a location) | `vehicle_pass` (payload `{ vehicle, direction? }`; `vehicle` must also be an actor), `vehicle_parked`, `sighting` (these three need a `location`), `meeting`, `conversation`, `strike`, `delivery`... |
| movement | actors are at `payload.from` at `t` and at `location` at `tEnd` | `trip` (`{ from, mode? }`), `entity_relocated` (`{ entity, from?, orderedBy? }`; `entity` must also be an actor) |
| remote | actors aren't placed (they may be anywhere) | `call`, `text`, `source_outage`, `vehicle_registration`, `tip_call` |

The full list, with each type's payload and owner, is in `engine/subsystems/*.vocab.ts`. `npm run case:vocab` prints it. If no type fits, declare one (§14.7), unless it has to move people or things: that is an engine change (see "From idea to case").

- **Occupants.** In `trip` and `vehicle_pass`, people riding in a vehicle that is also an actor are inside it: cameras see the vehicle, not them.
- **Not observable.** Some types exist only as records (`cell_ping`, `phone_stationary`, `phone_off`): no camera sees their actors.
- Only characters, vehicles, phones and objects are placed. Organizations, accounts and sources have no position.
- Presence is never inferred from links. The story places a phone only by events it's an actor in (§21.3), so a phone can sit at home while its owner's car is on a plate reader.
- `vehicle_pass` payloads hold the vehicle id only. Plate, color and body type come from the vehicle entity, so every record of the pass agrees.
- **Outages.** `source_outage` (actors `[source]`, `t` to `tEnd`, payload `{ reason? }` with a slug reason such as `broken`) takes a camera or reader offline: a pull over that time returns a gap record derived from the outage event, and nothing recorded during it. Attach facts to it like any event (`fact.dock_camera_broken`).
- **What an event leaves behind** (§25.2). Any event at a place can have `scene`: what whoever goes in there sees of it. Any event with an object among its actors can have `condition` (how the thing is found) and `contents` (what a document says). Nobody sees these until the police go in, or have the thing.
- **Tips.** `tip_call` has the caller's words in `claim`, and `conveys` lists the facts they claim, true or false (§24.1).

### 6.3 Knowledge

Knowledge can sit inline on a character or in `knowledge/` files (one entry per character, merged in):

```json
{
  "character": "case-000:char.employee",
  "entries": [
    {
      "factId": "case-000:fact.employee_took_van",
      "belief": "true",
      "disclosure": {
        "default": "if_confronted",
        "lieWith": "case-000:fact.employee_home_all_night",
        "unlockedBy": [{ "hasEvidenceMatching": { "establishesFact": "case-000:fact.employee_took_van" } }]
      }
    }
  ]
}
```

| Field | Type | Notes |
|---|---|---|
| `factId` | `fact` id | a character has at most one entry per fact |
| `belief` | `true` `false` `distorted` `uncertain` | |
| `distortion` | JSON object, optional | how the memory is off (an honest mistake). `timeOffsetMinutes` and `dayOffset` change the time a statement gives; anything else is a note for whoever writes the line (§18.4) |
| `disclosure.default` | `volunteer` `if_asked` `if_pressed` `if_confronted` `never` | what each one takes: §18.2 |
| `disclosure.unlockedBy` | Condition[], optional | any one of these unlocks the truth. Evidence here means a record **shown to this character** (§18.2) |
| `disclosure.lieWith` | `fact` id, optional | a **false** fact asserted instead until unlocked (a deliberate lie to the player; counts against `noise.deliberateLies`) |
| `asserts` | boolean, optional | an **in-world lie**: the character made up this false fact and tells it to other characters as true (a cover story told to an accomplice). Needs `belief: "false"` and a false fact. Needs no source; lets the character `conveys` it. Not counted against `noise.deliberateLies` |
| `disclosure.topics` | list, optional | only these questions reach it: `topic` ids, or `{ topic, subject?, window? }` (§18.1). Without it, open questions about what the fact is `about` do |

**Every knowledge entry needs a source in the event log** (knowledge consistency, §12). A character has a fact from the earliest of:

- an event that establishes it (`facts`) with the character among its `actors` (they took part or saw it), or
- an event that `conveys` it with the character among its actors, where another actor already had it or is lying with it.

A false fact can only arrive through `conveys`. A `lieWith` or `asserts` fact needs no source: the liar asserts it without believing it. In Case 001, Ruth `asserts` the payoff story and conveys it to Wade on a call; Wade then believes it (`belief: "true"`), sourced by that call. The bake records each entry's earliest time (`knownFrom`); in an interview, a character never tells something before they learned it.

In case-000, the owner's secret `owner_behind_on_rent` is sourced by a `letter_received` event a week before T0.

### 6.4 Event series (milestone 3b)

Truth that repeats (a forged prescription filled twice a week for 14 months, a monthly report) is written once as a series in `truth/`. Each occurrence fires a group of event templates together, so correlated events stay together:

```json
{
  "id": "case-001:series.forged_fills",
  "recurrence": {
    "from": "D-424 00:00", "to": "D-1 00:00",
    "weekly": [{ "weekday": 6, "time": "14:00" }, { "weekday": 2, "time": "16:20" }],
    "jitter": "25m",
    "except": [{ "from": "D-8 00:00", "to": "D-7 00:00" }]
  },
  "slots": { "pickup": { "order": "cycle", "values": [{ "driver": "case-001:char.travis", "truck": "case-001:veh.travis_truck" }] } },
  "events": [
    { "id": "case-001:evt.forged_fill", "type": "dispense", "actors": ["case-001:char.ruth"], "location": "campaign:loc.hollis_drug", "tags": ["conspiracy"], "facts": ["case-001:fact.scheme"] },
    { "id": "case-001:evt.forged_pickup", "offset": "20m", "type": "pickup", "actors": ["$pickup.driver", "$pickup.truck"], "location": "campaign:loc.hollis_drug_drive_thru", "tags": ["conspiracy"] }
  ]
}
```

| Field | Notes |
|---|---|
| `recurrence.from`, `to` | occurrences fall in `[from, to)` |
| `recurrence.weekly` | `{ weekday, time }[]`, 0 = Sunday. Needs `t0Calendar` |
| `recurrence.every` | or a fixed interval from `from` (give exactly one of `weekly` or `every`) |
| `recurrence.jitter` | each occurrence moves by a seeded whole number of minutes in `[-jitter, +jitter]` |
| `recurrence.except` | windows with no occurrences (nominal times, before jitter): use them where the same thing is authored as single events |
| `slots` | named values that change per occurrence: `cycle` (in turn) or `random` (seeded). Templates refer to them as `"$slot.field"` in `actors`, `location` and `payload` |
| `events` | event templates: like world events with `offset` (from the occurrence) and `duration` instead of `t` / `tEnd` |

- Instance ids are `<template id>.s<k>` (k = 1, 2, … in time order). `eventOccurred` on the template id matches every instance.
- Series expand at bake time, before generators, and are validated like any baked event. The load check tries each template with every slot value.

### 6.5 Death (milestone 8b.5)

```json
{ "id": "case-003:evt.death", "t": "D-1 22:40", "type": "death", "actors": ["case-003:char.victim", "case-003:phone.victim"], "location": "case-003:loc.yard", "payload": { "deceased": "case-003:char.victim", "cause": "a fall" }, "tags": ["core"] }
```

`deceased` must be one of the actors; whoever else is an actor was there. `cause` is your note and no record shows it. A death can be authored, scheduled, or brought about by a rule. From that moment on:

- **They can't be interviewed.** The player gets the same "couldn't be reached" as for anyone who is out, at the same cost in time, so nothing is given away.
- **Their phone lies where it was**, and sends and answers nothing. It still gets texts and missed calls. It moves or goes off only when an event says so (`phone_stationary`, a `trip` with the phone as an actor, `phone_off`).
- **They do no shifts and learn nothing.** A `staff_activity` shift is still scheduled; they just don't show up.
- **The body can still be moved, found and seen**: they may be an actor of a `trip`, `entity_relocated`, `loading` or `sighting`.

`case:check` reports as errors: dying twice, and taking part after death in an event only the living can (`npm run case:vocab` marks those "living people only"). Knowing a fact learned only after their death is an error too. It warns when nothing says where they died, or where their phone was.

Two limits. A death after T0 doesn't take back the badge and login records already made for later shifts, so end that person's shifts with `absentFrom`, or keep the death clear of them. And a recurring person who dies in one case is alive in every other unless that case says otherwise.

---

## 7. behaviors/, actions/, outcomes

The engine validates all of these at load and runs them during a game (milestone 3). §7.6 describes exactly how and in what order.

### 7.1 Behavior rules

```json
{
  "id": "case-000:rule.employee_moves_van",
  "owner": "case-000:char.employee",
  "trigger": { "all": [{ "counterAtLeast": ["case-000:ctr.alert", 1] }, { "entityAt": ["case-000:veh.van", "case-000:loc.river_lot"] }] },
  "delay": 60,
  "effects": [ ... ]
}
```

| Field | Type | Notes |
|---|---|---|
| `owner` | `char` id, optional | whose behavior this is |
| `description` | string, optional | |
| `trigger` | Condition | covers player actions (`actionTaken`), clock times (`timeAfter`) and counter thresholds (`counterAtLeast`), alone or combined |
| `once` | boolean, default `true` | `false` = repeatable: fires again each time the trigger goes from false to true (§7.6) |
| `delay` | Duration, default `0` | effects happen this long after the trigger becomes true. The trigger is not checked again when they land (`unless` is) |
| `unless` | Condition, optional | checked when the effects are about to land: if it holds, they don't. Use it when an arrest should stop something (§25.7) |
| `effects` | Effect[] (≥ 1) | §7.3 |

**Escalation chains** are rules gated on earlier rules: `{ "ruleFired": { "id": "...", "before": 1440 } }`. In case-000, `rule.van_sold` only fires if `rule.employee_moves_van` fired before T+24h.

**Conditional counter changes** are rules too: trigger on the action plus whatever condition applies, then use an `adjustCounter` effect. For example, "+1 suspicion if the player interviews X without holding a contradicting record" is a rule whose trigger combines `actionTaken` with `not` + `hasEvidenceMatching`.

**Reacting to every occurrence.** `actionTaken` stays true forever once the action is taken, so a repeatable rule on it would fire only once. Use a relative window instead: `{ "actionTaken": { "id": "campaign:act.media_appeal", "withinLast": 0 } }` is true only at the moment an appeal completes, so with `"once": false` the rule fires once per appeal (case-000's `rule.appeal_alarms_employee`). The same works for events ("on the first supply run after Stage 1": `all` of `ruleFired` and `eventOccurred` with `withinLast: 0`).

**Repeatable rules get unique event ids.** An event appended by a `once: false` rule gets the id `<template id>.n<k>`, where k is that rule's firing count (`case-000:evt.employee_calls_owner.n1`, `.n2`...). `eventOccurred` with the template id matches every instance. Authored ids may not look like these.

### 7.2 Scheduled changes

```json
{ "id": "case-000:sched.van_impounded", "at": 1440, "when": { "entityAt": ["case-000:veh.van", "case-000:loc.river_lot"] }, "effects": [ ... ] }
```

These fire when the clock reaches `at`. A `shiftScheduled` effect can move that time. `when` is an optional guard checked at that moment; if it is false, the change is skipped.

### 7.3 Effects

| `type` | Fields | Does |
|---|---|---|
| `adjustCounter` | `counter`, `delta` (≠ 0) | changes a case counter, clamped to its min/max |
| `appendEvents` | `events`: EventTemplate[] | adds pre-authored world events to the log |
| `relocateEntity` | `entity`, `to` (`loc`) | moves an entity at once. The entity needs an `initialLocation`. The same effect list **must** also append an `entity_relocated` event for it (`location` = `to`, `payload.from` = where it was), so the move can show up in evidence (load error otherwise) |
| `shiftScheduled` | `target` (`sched` id), `by` (minutes, ≠ 0; negative = earlier) | reschedules a scheduled change that hasn't happened yet. Shifted into the past, it happens at once |

An **EventTemplate** is a world event without `t`/`tEnd`. Instead it has `offset` (default 0) and an optional `duration`, both measured from when the effect lands (`t = landing time + offset`, `tEnd = t + duration`). Template ids are real event ids: they count toward uniqueness, and conditions can reference them (`eventOccurred`).

### 7.4 Actions

**Standard actions** are defined once, for every case, in `rules/actions.json` (`campaign:act.*`). A case gets the standard actions of each subsystem in its manifest, and its rules and outcomes refer to them by id:

| Id | Subsystem | Target | Time |
|---|---|---|---|
| `campaign:act.visit` | `field` | a location (on site) | travel + `actionTimes.visit` |
| `campaign:act.interview` | `interviews` | a character | `actionTimes.interview`, then `interview_question` for each question or record shown (§18) |
| `campaign:act.request_footage` | `cctv` | a source with `sourceType: cctv`; takes a time `window`; consent or subpoena | `actionTimes.request_filing`, results after `requestTimes.cctv` |
| `campaign:act.pull_plate_reads` | `vehicles` | a source with `sourceType: plate_reader`; a `window` | `actionTimes.request_filing`, results after `requestTimes.plate_reader` |
| `campaign:act.search_plate_reads` | `vehicles` | none; a `window` and query `plate` (a pattern, §14.3, and an optional `state`); searches every reader | as above |
| `campaign:act.registration_lookup` | `vehicles` | none; query `registration` (`plate?`, `state?`, `bodyType?`, `color?`, `make?`: a plate or a make is required) | `actionTimes.registration_lookup`, immediate |
| `campaign:act.vehicles_by_owner` | `vehicles` | a known character or organization: vehicles registered to it, or listing it as a driver | `actionTimes.registration_lookup`, immediate |
| `campaign:act.find_person` | `driver_licenses` | none; query `person_name` (`name`, with `*` for any letters): the licenses of people with that name, who become known. More than `licenses.maxResults` matches return only `too_many_matches` | `actionTimes.license_lookup`, immediate |
| `campaign:act.request_business_records` | `business_records` | a source with `sourceType: business_records`; a `window` and query `record_type` (one kind, or any); consent or subpoena | `actionTimes.request_filing`, results after `requestTimes.business_records` |
| `campaign:act.request_access_log` | `access_logs` | a source with `sourceType: access_log`; a `window`; consent or subpoena | `actionTimes.request_filing`, results after `requestTimes.access_log` |
| `campaign:act.number_lookup` | `phone` | none; query `phone_number` (`number`, with `?` for one digit and `*` for any run; at least four known digits): whose name it is in | `actionTimes.number_lookup`, immediate |
| `campaign:act.numbers_of` | `phone` | a known character or organization: the numbers in their name, or that they use | as above |
| `campaign:act.request_call_records` | `phone` | a known phone; a `window`; consent or subpoena | `actionTimes.request_filing`, results after `requestTimes.call_records` |
| `campaign:act.request_texts` | `phone` | a known phone; a `window`; consent or warrant | as above, `requestTimes.text_wording` |
| `campaign:act.ping_phone` | `location_data` | a known phone; consent, warrant or emergency | as above, `requestTimes.phone_ping` |
| `campaign:act.request_phone_locations` | `location_data` | a known phone; a `window`; consent or subpoena | as above, `requestTimes.phone_locations` |
| `campaign:act.tower_dump` | `location_data` | a known source with `sourceType: cell_tower`; a `window`; warrant | as above, `requestTimes.tower_dump` |
| `campaign:act.canvass` | `canvass` | a location (on site) | travel + `actionTimes.canvass` |
| `campaign:act.find_accounts` | `social` | none; query `name` (shown name or handle, `*` for any letters) and `platform?` | `actionTimes.social_search`, immediate |
| `campaign:act.view_posts` | `social` | a known social account; a `window` | as above |
| `campaign:act.search_posts` | `social` | none; a `window`, query `words` and `platform?` | as above |
| `campaign:act.request_account_records` | `social` | a known social account; a `window`; consent or warrant | `actionTimes.request_filing`, results after `requestTimes.social_records` |
| `campaign:act.media_appeal` | `media` | a known person or vehicle | `actionTimes.media_appeal` |
| `campaign:act.enter_place` | `physical` | a known private place (on site); consent, warrant or emergency | travel + `actionTimes.enter_place` |
| `campaign:act.search_place` | `physical` | a known place without `terrain` (on site); consent or warrant, none on open ground | travel + `actionTimes.search_place` |
| `campaign:act.search_vehicle` | `physical` | a known vehicle, where the player last saw it; consent, warrant or emergency | travel + `actionTimes.search_vehicle` |
| `campaign:act.collect_item` | `physical` | a known object the police don't hold, where the player last saw it; consent or warrant, none on open ground | travel + `actionTimes.collect_item` |
| `campaign:act.reference_sample` | `physical` | a known person or vehicle; consent or warrant | `actionTimes.reference_sample` |
| `campaign:act.lab_compare` | `physical` | an object the police hold, `against` something else they hold or have a sample of | `actionTimes.request_filing`, results after `requestTimes.lab_comparison` |
| `campaign:act.read_phone` | `phone` | a phone the police hold; a `window`; consent or warrant | `actionTimes.read_phone` |
| `campaign:act.area_search` | `search_ops` | a known place with `terrain`; query `search_units` (`unit`, `hours`) | `actionTimes.request_filing`, results after the hours asked for |
| `campaign:act.arrest` | `arrest` | a known person; warrant | `actionTimes.request_filing`, then `requestTimes.arrest` after the court's answer |

**Desks.** The UI groups actions by desk, the office the player goes to: Field, People, Vehicles / DMV, Cameras, Phones & Digital, Records, Business & Financial, Public (§14.6). An action's desk is its subsystem's, so case data never names a desk, and a case-local action sits on the desk of the subsystem it names.

Their times come from world rules (§9), so the same action costs the same in every case. A case changes one only with an override and an in-world reason. Reactions to standard actions (an appeal alarming someone) are case **behavior rules**, not changes to the action. A case may not define an action whose slug repeats a standard action's (`case-000:act.interview` is an error).

**Case-local actions** (`actions/`) are for what is truly unique to the case:

```json
{ "id": "case-000:act.examine", "label": "Examine", "subsystem": "interviews", "timeCost": 10, "target": { "kinds": ["vehicle"] }, "onSite": true, "resolve": "interview" }
```

| Field | Type | Notes |
|---|---|---|
| `label` | string | |
| `subsystem` | slug | must be in `manifest.subsystems` |
| `timeCost` | Duration, or `{ "rule": key }` | player time. `{ rule }` reads world rules `actionTimes[key]`; standard actions must use it |
| `processingTime` | Duration or `{ "rule": key }`, optional | async: results arrive in the inbox this long after the action completes. `{ rule }` reads `requestTimes[key]` |
| `target` | `{ kinds: EntityKind[], attrs? }`, optional | what it can be aimed at. The player must know the entity; `attrs` must match exactly (`{ "sourceType": "cctv" }`). `has` and `lacks` name attributes it must or must not have, whatever the value; `held` says whether the police must, or must not, already have it |
| `params.against` | like `target`, optional | the player picks a second thing as well (what to compare the target with) |
| `onSite` | boolean, default `false` | the player travels first: to the place itself, or to where they **last saw** a thing (a visit reveals what is there). If the thing has moved by the time they arrive, the action comes back `not_there` and the time is spent |
| `params.window` | boolean, default `false` | the player gives a time window `{ from, to }` (e.g. hours of footage). It can't reach past the moment of the request |
| `params.query` | slug, optional | the player fills in a query registered by the action's subsystem (`plate`, `registration`, §14). It is validated before the action is taken |
| `prerequisites` | Condition[] | all must hold for the action to be offered |
| `authorization` | `{ kinds, justification }`, optional | the player must invoke one of these legal bases (`none` `consent` `subpoena` `warrant` `exigent`), unless the target is a source marked `release: "open"` (§19). `justification`: extra conditions a court wants the cited records to meet. `citesEmergency`: an emergency takes records to cite (§19.4). `needsCharge`: the records must show something the target did (§25.7) |
| `availability` | Condition[] | e.g. an entity at a reachable location. Don't hand-write retention deadlines: a records request already knows how long its source keeps records |
| `effects` | `{ counter, delta }[]` | unconditional counter changes (case-local actions only). Use a behavior rule for conditional ones |
| `resolve` | slug | resolver key, registered by the action's own subsystem: `visit` (field), `interview` (interviews), `media_appeal` (media), `cctv_pull` (cctv), `plate_reader_pull`, `plate_reader_search`, `registration_lookup`, `registration_by_owner` (vehicles), `license_by_name` (driver_licenses), `business_records`, `access_log`. Unknown keys, or a key of another subsystem, are a load error |

**Resolvers** turn a completed action into what the player gets: evidence records (§14), entities revealed, and **result notes** (codes the UI words: `overwritten`, `too_many_matches`, `no_records`). `visit` reveals the things currently there (only the outside of a private place, and nothing that takes a search, §25.1), the place's parts and the place it is part of (`part_of` between locations, any depth), and the sources covering any of them: a visit to a store reveals its pharmacy and the camera over it. A records request records when it was filed, and the resolver gets `retainedFrom = filed − retention of the source`: records older than that were overwritten before the player asked, and the result carries an `overwritten` note. That is how the "pull it early" lesson works, with no scheduled "footage deleted" event.

### 7.5 Outcomes (in manifest.json)

| Field | Type | Notes |
|---|---|---|
| `id` | `outcome` id | |
| `label` | string | the author's name for it. The player never sees it |
| `text` | string | what the player reads at the end (§27.5). It says how the case ended, never what really happened |
| `trigger` | Condition | can test the clock, counters, world events, player state |
| `priority` | int, unique | checked from highest to lowest; the first match wins |
| `terminal` | boolean | ends the case the moment its trigger holds (fail states, early successes). Such an ending comes before any report, so it can't use `established` or `reported` |
| `goal` | boolean, default `false` | the best ending: at most one, and `case:solve` (§12.5) needs it. Priority can't say it, since a fail state often comes first. The game never reads it |

A case closes in one of three ways:

| How | Which ending |
|---|---|
| A **terminal** outcome's trigger holds | That one, for good. The player can still file a report, and it is graded, but the ending stands |
| The **time limit** | Decided when the player files their report, from what held at the time limit and what the report proves |
| The player **files the report** early (§27.5) | The world runs on to the time limit without them, then it is decided the same way |

It is the first outcome by priority whose trigger holds, terminal or not. If none holds, the player reads world rules `assessment.noEnding`.

**Make a success non-terminal if there is more to do after it.** Finding a missing person is not the end of a case that also asks who did it: test `personFound` with a window (§10) and what the report `established`, and let the player go on. Then say what stops once they are found (`unless`, `when`).

### 7.6 How a case runs (runtime semantics)

A game is a deterministic simulation: the baked world, the player's commands, and nothing else. Same seed, same commands, same state hash.

**Commands** (also the format of `case:run` scripts):

```json
{ "type": "act", "action": "campaign:act.request_footage", "target": "case-000:src.main_st_camera",
  "window": { "from": -480, "to": -360 } }
{ "type": "act", "action": "campaign:act.request_footage", "target": "case-000:src.bakery_camera",
  "window": { "from": -480, "to": -360 }, "authorization": "consent", "consentFrom": "case-000:char.owner" }
{ "type": "act", "action": "campaign:act.request_access_log", "target": "case-000:src.bakery_alarm",
  "window": { "from": -480, "to": -360 }, "authorization": "subpoena", "citations": ["case-000:ev.r3_1"] }
{ "type": "wait", "minutes": 240 }
{ "type": "wait", "until": "inbox" }
{ "type": "save_query", "name": "The van", "query": { "involving": ["case-000:veh.van"] } }
{ "type": "delete_query", "id": "q1" }
{ "type": "timeline_add", "entry": { "lane": "confirmed", "from": -409, "text": "The van passes Main Street",
  "place": "case-000:loc.main_street", "entities": ["case-000:veh.van"], "evidence": ["case-000:ev.r1_3"] } }
{ "type": "timeline_edit", "id": "t1", "entry": { "lane": "reported", "from": -420, "text": "…" } }
{ "type": "timeline_delete", "id": "t1" }
```

Interviews have their own commands: `interview_ask`, `interview_present` and `interview_end` (§18.6). `file_report` (§27.5) is the last command that plays: once it is given, no action or wait is accepted.

`save_query`, `delete_query` (milestone 5), the `timeline_*` commands (milestone 6), `set_note` (§17.4), and `mark_record`, the `board_*` and the `notebook_*` commands (milestone 9, §26.4), and the `finding_*` commands (milestone 10, §27.7) are **workspace** commands. They keep the player's own work (saved evidence filters, §15; the timeline, §16; notes, marks, the board and the notebook, §26; findings, §27) in player state, take no game time, are not logged as actions, and work after the case ends. Findings are the exception: filing the report locks them. They are part of the state hash, so scripts that use them replay exactly.

**An action** starts at the current clock. On-site actions travel first (the travel table from the player's location), and the player arrives (and has `visited` the place) before the action's own time runs. The action **completes** at start + travel + time cost. That is when it is logged and when `actionTaken` sees it. A records request then waits `processingTime` and arrives in the inbox. One that a court or an organization must allow first waits for the answer, which arrives in the inbox too (§19).

**Time jumps** between the moments anything can change: the times named in conditions, event times, scheduled changes, delayed effects, inbox arrivals, the player's arrival and completion, and the time limit. Nothing is missed in between: a rule with `timeAfter: 300` fires at exactly T+300 even if the player is mid-drive.

**At each moment, in this order:**

1. Scheduled changes that are due, in id order. `when` is checked now; false = skipped for good.
2. Delayed rule effects that are due.
3. Records requests that are ready arrive in the inbox.
4. The player's own steps: arriving on site, completing the action.
5. Behavior rules, in id order. Steps 1, 2 and 5 repeat until nothing more happens, so rules chain within the same minute (case-000: an appeal raises `alert`, which fires `employee_moves_van`, which lets `van_sold` fire, all at once). More than 64 rounds is an error: the rules keep triggering each other.
6. Terminal outcomes, highest priority first. If one holds, the case ends now, even mid-action.

**Rules fire on the rising edge.** A rule fires when its trigger is true and it is *armed*. Firing disarms it. It re-arms the next time its trigger is seen false. `once: true` rules (the default) never fire again. `ruleFired` records the moment the trigger fired, not when delayed effects land.

**Counters** start at their `initial` value and are clamped to `min`/`max`. Relocations take effect at once (the logged `entity_relocated` event can span the drive with its `duration`).

**What the player knows.** At T0: the `knownAtStart` entities and the start location. Visiting a place reveals what is there. A record's places (the street a camera covers) and the entities a result reveals (a registration's owner) become known when the record arrives. Action targets must be known entities. Hidden state (counters, fired rules, appended events, where things really are) never reaches the player: the UI gets only player state (`engine/public.ts`).



---

## 8. Case counters

A counter is a named integer that the world runtime owns, for example an antagonist's suspicion. It is **never shown to the player**. Its effects surface only as world events the player may discover.

```json
{ "id": "case-000:ctr.alert", "description": "...", "initial": 0, "min": 0, "max": 3 }
```

- Declare counters in `manifest.counters`. Any undeclared counter that a condition or effect mentions is an error.
- Raise or lower a counter with action `effects` (unconditional) or with an `adjustCounter` effect in a rule (conditional).
- Test a counter with `counterAtLeast` / `counterBelow`.

---

## 9. World rules and overrides

`rules/world-rules.json` holds campaign-wide defaults, so the same action behaves the same in every case. Its values are **provisional** until milestone 11.

| Section | Meaning |
|---|---|
| `retention` | `{ sourceType: minutes }`: how long each source type keeps records |
| `requestTimes` | `{ requestType: minutes }`: how long records requests take, and how long a court (`subpoena`, `warrant`) or an organization (`organization_consent`) takes to answer |
| `actionTimes` | `{ actionKind: minutes }`: player time for each kind of action (`visit` is time on site; travel comes from the travel table). Standard actions read these through `{ "rule": key }` |
| `legal.justification` | `{ subpoena / warrant / exigent: { minCitations } }`: how many cited records must count (§19.3, §19.4) |
| `search` | search units (§25.6): `units` (how many of each kind), `hours` (how long they can go out for), `chance` (terrain → unit → chance per hour), `weather` (name → unit → what that is multiplied by) and `recentMinutes` (how long a building looks used). The same for every case. **DRAFT values** |
| `travel.defaultMinutes` | travel time when no distance-table entry exists |
| `reliability` | `{ sourceType: 0–1 }` |
| `reliabilityBands` | how the UI words a record's reliability: `[{ "min": 0.95, "label": "high" }, …]`; a record gets the label of the highest band it reaches (milestone 5, **provisional** wording) |
| `interviews` | standard questions, starting stance and what moves it, how people round times, and general lines for anyone (§18). The same for every case: it can't be overridden |
| `assessment` | what findings are written with and graded by: the sentences, the offenses, how much proof each takes, the overall lines and the shared hints (§27). The same for every case: it can't be overridden. **DRAFT texts and values** |
| `noise` | default noise budget (DESIGN §6.0). A case's `manifest.noise` values take precedence; `backgroundVolume` merges per subsystem |
| `background.trafficProfiles` | named hourly rates for traffic generators: `{ weekday: [24 values], weekend?: [24 values] }`, vehicles per hour from 00:00 to 23:00 |
| `cctv` | `defaultQuality` (a camera without `attrs.quality`), `plateFullMin` (quality for a full plate), `platePartialMin` (a partial plate), `makeMinQuality`, `identifyMinQuality` (a clear face), `mergeWithinMinutes` (sightings this close are one record, §14.2) |
| `registration` | `maxResults` (a lookup matching more returns only a `too_many_matches` note), `defaultSince` (when a derived registration dates from) |
| `licenses` | `minAge` (who has a driver's license) and `issuedAt` (when derived licenses date from), §17.2; `maxResults` (a search by name) |
| `background.people` | what background people look like and where they live: `heightCm` bands (`{ from, to, weight }`), relative `builds` and `streets` for addresses (§17.1). **Placeholder catalog** |
| `background.offenses` | old minor offenses of background people: `share` of people with one, `maxYearsAgo`, and a `catalog` of `{ charge, level, disposition, weight }` (§17.3). **Placeholder catalog** |
| `background.dispensing` | ordinary prescriptions (§11.3): `drugs` (`{ drug, quantities, weight }`), `payments` and `pickups` (`{ value, weight }`). **Placeholder catalog** |
| `background.names` | weighted `first` and `last` names for background people (vehicle owners). **Placeholder catalog** |
| `background.vehicles` | the town's background fleet: `bodyTypes` and `colors` (`{ value, weight }`), `platePattern` (`L` = letter, `D` = digit, e.g. `LLL-DDDD`), `fleet` classes (`{ count, weight }`: each vehicle's relative chance of being the one that passes) and `minRepassMinutes`. **Placeholder catalog** until milestone 11 |
| `background.spending` | accounts and ordinary spending (§11.6, §22.1): `minAge`, `creditCards` (share of people with one), `onCredit` (share of their purchases on it), `balances` per account type, `shops` (per kind: `perWeek`, `amount`, `open`, `close`), `online`, `pay`, `pension`, `bills` (`{ payee, amount, share }`), and a `business`'s takings, cash and bills. **Placeholder catalog** |
| `background.police` | what ordinary calls and parking tickets are about (§11.8): `anonymous` (share of nameless calls), `calls` (`{ nature, outcomes, weight, report? }`) and `tickets` (`{ violation, fine, weight }`). **Placeholder catalog** |
| `background.publicRecords` | what the public registers have on everyone (§23.5): `homes` (share of owners, when bought, price), `businesses` (forms, agents, when registered), `licensedRoles` (role on a work schedule → profession) and `court` (old cases of a share of background people). **Placeholder catalog** |
| `publicRecords` | `maxResults`: a search of a register matching more returns none of them (§23) |
| `background.phones` | ordinary phone life (§11.4): `minAge`, `numberPattern` (`D` = digit), `contacts` (texts and calls on an average day with a close, a middling and a distant contact), `business` (`customers`, `calls` from each), `missed` (share of calls nobody answers), `employed`, `outings`, and the `texts` people send. **Placeholder catalog** |
| `phones` | `maxResults` (a number lookup), `maxDump` (phones in one tower dump), `since` (when phone service dates from) |

A case changes these only through `overrides/`, and **every override needs an in-world reason**:

```json
{ "rule": "retention.cctv_budget_recorder", "value": 2880, "reason": "The bakery's camera records to a cheap unit that keeps only two days of footage." }
```

`rule` is a dot path into world rules. Overridable sections: `retention`, `requestTimes`, `actionTimes`, `legal`, `travel`, `reliability`, `noise`, `background`. A retention override for a key that isn't a source type must be named by some source's `attrs.retention` (else it would change nothing). The engine re-validates the rules after applying overrides, so an invalid value (such as a negative retention) is reported.

---

## 10. The Condition language

Every condition is an object with **exactly one operator key**. Conditions appear in prerequisites, availability, justification, disclosure unlocks, rule triggers, schedule guards and outcome triggers.

| Operator | Operand | True when |
|---|---|---|
| `hasEvidenceMatching` | `{ establishesFact?, derivedFromEvent?, category?, subtype?, source?, shows?, eventTime?, legalBasisIn? }` (at least one) | the player holds any item matching **all** given fields (see below) |
| `knowsEntity` | entity id | the player knows the entity exists |
| `visited` | `loc` id | the player has visited the location |
| `timeBefore` | GameTime | now < t |
| `timeAfter` | GameTime | now ≥ t |
| `counterAtLeast` | `[ctr id, n]` | counter ≥ n |
| `counterBelow` | `[ctr id, n]` | counter < n |
| `eventOccurred` | `evt` id, or `{ id, before?, after?, withinLast? }` | the event has happened (baked or appended), optionally within the window. A repeatable rule's template id matches all its instances |
| `ruleFired` | `rule` id, or `{ id, before?, after?, withinLast? }` | the rule has fired, optionally within the window |
| `actionTaken` | `act` id, or `{ id, target?, before?, after?, withinLast?, minCount? }` | the player completed the action (against `target`, within the window, at least `minCount` times; default 1) |
| `personFound` | `char` id, or `{ id, before?, after?, withinLast? }` | the player has found this person, by going in or by a search (§25.2), optionally within the window |
| `inCustody` | `char` id | this person is under arrest (§25.7) |
| `entityAt` | `[entity id, loc id]` | the entity is currently at the location (after relocations) |
| `stance` | `{ character, axis, atLeast?, below? }` | how that character feels about the player (§18.3): `axis` is `cooperation`, `nervousness` or `trust`, 0 to 3 |
| `established` | `fact` id | the filed report states this fact and proves it (§27.5). Only in non-terminal outcomes and in hints |
| `reported` | `{ grade?, reason?, fact?, minCount? }` | findings in the filed report with this grade (`supported`, `unsupported`) or hidden reason (§27.5), or about the same matter as a fact. `{}`: any finding. Only in non-terminal outcomes and in hints |
| `improper` | `{ reason?, minCount? }` | the player holds records obtained improperly (`no_authority`, `unjustified_exigent`, §19) |
| `requestNote` | `{ code, action?, target?, minCount? }` | a request came back `overwritten`, `too_many_matches`, `no_records`, `denied`, `private_account`, `search_empty` or `not_located` |
| `campaignFlag` | `campaign:flag.*` (must be imported) | the flag was set by an earlier case. Always false in a standalone case |
| `all` | Condition[] (≥ 1) | every condition holds |
| `any` | Condition[] (≥ 1) | at least one holds |
| `not` | Condition | the condition does not hold |

**Evidence is matched by what it shows**, never by id: evidence ids exist only once records are pulled (`hasEvidence` was removed at milestone 4 and is a load error). Fields:

- `establishesFact`: it derives from an event that establishes the fact. A statement counts only for the fact it tells, if that is true (§18.5). `derivedFromEvent`: from that event (or an instance of that template).
- `category` (subsystem) and `subtype` (`vehicle`, `person`, `gap`, `read`, `registration`, `statement`).
- `source`: the camera, reader or vehicle record it came from.
- `shows`: it **identifies** that entity: a legible full plate (the vehicle), a recognized face (the person), a registration (the vehicle and its owner). A partial plate or an unnamed figure shows nobody.
- `eventTime: { after?, before? }`: what it records happened in that window (`after` inclusive, `before` exclusive).
- `legalBasisIn`: how it was obtained.

**Windows:** `before` is exclusive and `after` is inclusive, so `{ "before": 720 }` means "strictly before T+12h". `withinLast: n` is relative to now: it happened in [now − n, now]. `withinLast: 0` is true only at the moment it happens, which is how repeatable rules react to each occurrence (§7.1). Don't combine `withinLast` with `before`/`after`.

**Example** (case-000's success outcome):

```json
{
  "all": [
    { "hasEvidenceMatching": { "establishesFact": "case-000:fact.employee_took_van", "legalBasisIn": ["none", "consent"] } },
    { "any": [
      { "all": [{ "visited": "case-000:loc.river_lot" }, { "entityAt": ["case-000:veh.van", "case-000:loc.river_lot"] }] },
      { "all": [{ "visited": "case-000:loc.impound_lot" }, { "entityAt": ["case-000:veh.van", "case-000:loc.impound_lot"] }] }
    ] }
  ]
}
```

**Errors point at the operand.** A typo such as `hasEvidnce` reports `Unknown condition operator "hasEvidnce"`. A bad id deep inside reports a path such as `trigger.all[1].not.counterAtLeast[0]`.

---

## 11. Generators and baking

Background activity is world events too (DESIGN §4), generated from a few lines of config so the volume stays consistent with the simulation. `case:check` and the game **bake** the world: authored events plus everything the generators produce, in one log sorted by time, then id.

- **Seed.** `manifest.seed` (default: the case id). The same case and seed always bake the same world, on every platform. Other seeds are only for checking that any seed would be valid (`--seeds N`).
- **Descriptions.** After the generators, every character, authored or generated, gets any height, weight, build and home address it lacks (§17.1).
- **Generated ids** use the reserved `gen.` prefix: events `case-000:evt.gen.<generator slug>.NNNNNN`, vehicles `case-000:veh.gen.NNNN`, their owners `case-000:char.gen.NNNN`. In a setting, its residents and their vehicles have `campaign:` ids (§5.5). Errors in generated data point at the generator's config.
- Generated events are tagged `background` and establish no facts.
- **Derived events.** Subsystems also derive events from entity data at bake: a `vehicle_registration` for each vehicle with a `registered_to` link (§14.4), a `driver_license_issued` for each person old enough (§17.2), and a `criminal_offense` for some background people (§17.3), and deeds, business registrations, professional licenses and court cases (§23.5). `case:check` counts them as "events (derived)".

### 11.1 `vehicle_traffic`

Background vehicles passing one location (a camera site, a plate-reader spot):

```json
{
  "id": "case-000:gen.main_street_traffic",
  "type": "vehicle_traffic",
  "location": "case-000:loc.main_street",
  "subsystem": "cctv",
  "window": { "from": -1440, "to": 2880 },
  "profile": "town_main_road",
  "scale": 1,
  "directions": ["east", "west"]
}
```

| Field | Type | Notes |
|---|---|---|
| `location` | `loc` id | where the vehicles pass |
| `subsystem` | slug | whose `noise.backgroundVolume` scales this traffic (usually `cctv`); must be in the manifest |
| `window` | `{ from, to }` GameTime | traffic is generated for `from ≤ t < to` |
| `profile` | slug | a world rules `background.trafficProfiles` name |
| `scale` | number ≥ 0, default 1 | multiplies the profile (a quiet street: `0.3`) |
| `directions` | slug[], default `[]` | picked uniformly for each pass; empty = no direction |
| `description` | string, optional | |

- **Volume** per minute = profile rate for that hour (weekday or weekend) × `scale` × background volume ÷ 60. DESIGN's target is about 100 observations per 6-hour camera pull on a main road; `town_main_road` averages about 16/h.
- **One shared fleet.** All traffic generators in a case, and all cases of a setting, draw from one town (§5.5), as large as the fleet in world rules, so the same car turns up at several cameras, and a few regulars pass often. A vehicle only passes a location if it could have got there from its previous pass under the travel table, so traffic is physically consistent by construction.
- **Each generator has its own random stream**, so adding a generator doesn't change another's pass times (though which car makes each pass can change).
- Only generated vehicles are used. Authored vehicles appear only in authored events for now (see the gaps below).
- **Plate states.** Each generated vehicle's plate is from the home state, or, for a `plates.outOfState.share` of them, from one of the listed states by weight (§4, §5.4). States are drawn after everything else about a vehicle, so changing the out-of-state mix never moves a plate, body type, color or pass. A `vehicle_traffic` generator needs `plates` (in the setting or case); without it the case doesn't load.
- **Owners.** With world rules `background.names`, each generated vehicle is registered to a generated background person (`char.gen.NNNN`, caseRole `bystander`, a name from the catalog), drawn from that resident's own random stream, so adding names never moves a pass.

### 11.2 `staff_activity`

A workplace's ordinary weeks: who was scheduled, who badged in and out, who logged in, who opened and closed. Each line of `shifts` is one person's regular shift.

```json
{
  "id": "case-000:gen.bakery_staff",
  "type": "staff_activity",
  "location": "case-000:loc.bakery",
  "window": { "from": "D-14 00:00", "to": "D2 07:00" },
  "shifts": [
    { "who": "case-000:char.owner", "role": "baker", "days": [1, 2, 3, 4, 5, 6], "from": "05:00", "to": "14:00", "opens": true },
    { "who": "case-000:char.employee", "role": "driver", "days": [1, 2, 3, 4, 5, 6], "from": "08:00", "to": "16:00", "closes": true, "absentFrom": "D0 00:00" }
  ]
}
```

| Shift field | Notes |
|---|---|
| `who` | a character. Without it, an employee who is only a name, the same one every week |
| `role` | as the schedule puts it ("cashier") |
| `days`, `from`, `to` | weekdays (0 = Sunday) and clock times. A shift can't run past midnight |
| `since`, `until` | only days from, or before, this time |
| `absentFrom` | from then on they are still scheduled but don't show up |
| `badge`, `login` | badge in and out; a login to that system (a slug) as they start |
| `opens`, `closes` | disarm the alarm before the shift; arm it after |

- **The authored log wins.** A character does nothing here while an authored event has them elsewhere. They badge out only after the last thing the log has them do there that evening. An evening whose last alarm event is authored isn't closed twice.
- **From T0 on, records still name characters, but the events don't place them**, because what they do then depends on the player. Keep scheduled hours clear of anything a reaction may have them do: a record of them at work during it would be a contradiction.
- **Write story events as the same kinds of record.** An authored late badge-out only looks ordinary if every other day has one too. A test checks that authored and generated rows of a kind fill the same columns.

### 11.3 `dispensing`

A pharmacy's ordinary prescriptions.

| Field | Notes |
|---|---|
| `location`, `window` | the pharmacy, and for how long |
| `role` | whose shifts fill prescriptions (default `pharmacist`) |
| `perDay` | prescriptions on an average day |
| `patients`, `prescribers` | how many different ones. They are people of the town, drawn from the background population |

- Each patient keeps the same prescriber, drug, quantity and way of paying, and comes back.
- **The schedule decides** when the pharmacy is open and who fills: the `shift` events with that `role` at that place. So the log and the schedule always agree. Without such shifts there are no prescriptions.
- Use drug names from the `background.dispensing` catalog in authored `dispense` events, or they stand out.

**Names are people.** Everyone a generator names in a record (patients, prescribers, staff) is a person of the background population, the same one that owns the cars in traffic. So "Find a person by name" finds them all, and a failed search never shows who matters.

### 11.4 `phone_life`

What phones do when nothing is happening. A case with the `phone` subsystem needs one, or its phones are silent.

| Field | Notes |
|---|---|
| `window` | for how long. Cover the time players can ask about |
| `contacts` | the case's people who are ordinarily in touch: `{ between: [char, char], texts, calls, since?, until? }`, per average day |

Months of calls for every phone in town would be far too much to bake, so **this generator makes nothing at bake**. Its events are made when the player's request needs them, and then join the log as background. They are a fixed function of the seed, the phones, the day and the story so far, so the order of requests changes nothing, and both phones of a call always show the same call.

- **One per case.** A second `phone_life` is a load error: list every pair of `contacts` in the one.
- **The story wins.** A phone is where story events put it, and takes the travel time to get there and back. One that is off, left lying somewhere, or whose owner is dead (§6.5) sends and answers nothing.
- **From T0 on**, the case's people get and send only texts and unanswered calls, because what they do then depends on the player.
- **No contact without you.** Two of the case's people never have an ordinary call or text unless `contacts` lists them. If a link between two people should be found, author its calls as events and leave the pair out, so those are the only ones.
- **Ordinary days:** home at night, shifts and jobs by day (the `shift` events where there are any, else the employer's place), an errand now and then. Background people live and work in areas drawn by each tower's `homes` and `jobs`.

### 11.5 `record_log` (milestone 8b.5)

The ordinary entries of any kind of business record, the engine's (§20.1) or a declared one (§14.7), or of a declared public filing (§23.4). Without it, a guest register would hold only the suspects.

```json
{
  "id": "case-003:gen.loans",
  "type": "record_log",
  "kind": "library_loan",
  "location": "campaign:loc.library",
  "window": { "from": "D-60 00:00", "to": "D2 00:00" },
  "hours": [{ "days": [1, 2, 3, 4, 5], "from": "09:00", "to": "17:00" }],
  "perDay": 14,
  "doers": 3,
  "fields": {
    "title": { "pick": ["PLACEHOLDER title A", "PLACEHOLDER title B"] },
    "borrower": { "people": 60 },
    "daysAllowed": { "range": [7, 21] },
    "note": { "pick": ["renewed"], "share": 0.1 }
  }
}
```

| Field | Notes |
|---|---|
| `kind` | as a source's `keeps` names it. Its event type must have presence `remote`: an entry is writing, and puts nobody anywhere |
| `location` | where it is kept, covered by a source that keeps this kind. `case:check` warns if none does. For a public filing, leave it out, or give the place it is about |
| `hours`, `perDay` | when entries are made, and how many on an average open day (× `noise.backgroundVolume.business_records`, or `.public_records` for a public filing) |
| `lasts` | `[from, to]` minutes, for records of something with an end (a stay) |
| `doers` | entries are made by one of this many townspeople: the record's `doer` |
| `fields` | the event's payload. `pick` one of these (list one twice to make it likelier), a whole number in `range`, or one of this many `people` of the town, the same ones throughout. `share` is how often an optional field is there |

Write the entries that matter as events, with the same fields filled in as the generated ones.

### 11.6 `spending` (milestone 8c)

What ordinary people and businesses do with money. A case with the `financial` subsystem needs one, or its accounts are empty apart from the story.

| Field | Notes |
|---|---|
| `window` | for how long. Cover the time players can ask about, and 90 days before it ("last used" looks that far back) |
| `unused` | `{ who, from, to? }`: someone who doesn't use their cards in that time. Pay and bills go on |
| `without` | `{ who, payee }`: a person or business that never pays one of the ordinary bills, because your story says so |

Like `phone_life` (§11.4), it makes nothing at bake: events are made when records are requested, and are the same whatever was asked before.

- **Shops** are organizations with `sells` (one of `background.spending.shops`) and a `located_at` place. Give each tower area a few. A kind nobody in the area sells is simply not bought there.
- **Where the phone is.** People buy things only in the area their phone is in, outside their shifts. So a charge never contradicts location data.
- **Never in view of a camera.** A shop covered by one gets no ordinary purchases, because its footage wouldn't show the shopper. Author those as events.
- **The story wins.** Nobody shops while an event has them busy, after they die, or while their phone is off.
- **From T0 on**, the case's people and businesses have only what comes and goes by itself (`automatic`).
- Nothing ever happens on a savings account unless you write it.

### 11.7 `ticket_sales` (milestone 8c)

A station's timetable, and the people who ordinarily travel.

```json
{
  "id": "case-000:gen.buses",
  "type": "ticket_sales",
  "location": "case-000:loc.bus_station",
  "window": { "from": "D-20 00:00", "to": "D2 07:00" },
  "travelers": 12,
  "services": [{ "route": "Capital", "departs": "09:40", "days": [0, 1, 2, 3, 4, 5, 6], "to": "case-000:loc.capital", "price": 18.5, "passengers": 1.5 }]
}
```

| Field | Notes |
|---|---|
| `services` | each leaves on its `days` whether anyone is on it or not. `passengers`: on an average day (× `noise.backgroundVolume.travel`) |
| `travelers` | how many townspeople ever travel this way. They come back |
| `online`, `cash` | share of tickets bought online (default 0.6), and share of counter tickets paid in cash (0.3) |

Every passenger has a ticket, gets on, and stays at the other end with their phone until they return. Write a departure that matters as your own `bus_departure`, with the same route, time and place: the generator then adds none. Others may still get on.

### 11.8 `police_activity` (milestone 8d)

The calls, reports and parking tickets of an ordinary week, so that the ones that matter aren't the only ones.

```json
{
  "id": "case-000:gen.police_calls",
  "type": "police_activity",
  "window": { "from": "D-20 00:00", "to": "D2 07:00" },
  "places": [{ "location": "case-000:loc.river_lot", "calls": 1, "tickets": 5 }],
  "elsewhere": 7,
  "callers": 12
}
```

| Field | Notes |
|---|---|
| `places` | `calls` and `tickets` in an average week (× `noise.backgroundVolume.police_records`). **Not a place a camera covers**: its footage would show none of it, so the bake stops with an error |
| `elsewhere` | calls in an average week to street addresses anywhere else in town |
| `callers` | how many townspeople ever call. They come back |

- A call is made from somebody's own phone, so it is on their call records too. Some calls lead to a report a little later.
- A ticket goes to a background car that a camera or plate reader had in the three hours before, if it could have got there. With no traffic generator there are no tickets.
- The story wins: nobody calls while an event has them busy or has them elsewhere.

### 11.9 `tip_line` and `social_life` (milestone 8e)

Ordinary tips (§24.1) and ordinary posts (§24.4). Both are made when the player gets to them, not at bake. One of each per case.

**Known gaps, planned:** named characters' vehicles in background traffic (routine-driven; otherwise a named car on camera is itself a tell), parking-lot turnover and drive-thru traffic.

---

## 12. What `case:check` checks

### 12.1 Loading (milestones 1 and 2)

- Every file parses against its schema. Strict objects; defaults are filled in.
- Ids are unique across the case and use the case namespace.
- Every reference resolves:
  - event actors, locations and facts
  - links and `initialLocation`
  - `profile.job` and routine locations
  - secret and knowledge facts, `lieWith`
  - consent sources and offers (and that each source keeps records for the subsystem named)
  - rule owners
  - effect counters, entities, locations and schedule targets
  - every id inside every condition
- No references into another case. Campaign references must be imported flags.
- `lieWith` points to a false fact. Events establish only true facts.
- Each character has at most one knowledge entry per fact.
- Subsystems used anywhere are listed in the manifest.
- Outcome priorities are unique.
- Counters satisfy min ≤ initial ≤ max.
- Overrides have reasons, target overridable sections and leave world rules valid.
- Authored ids don't use the reserved `gen.` prefix.
- Registered event types have valid payloads, payload ids resolve, and movement types have a `location` (§6.2). `conveys` names facts.
- Travel entries name two different locations, each pair once.
- Generator configs reference real locations and listed subsystems, name a traffic profile that exists in world rules, and the case has `t0Calendar`.
- `ev` ids in conditions aren't checked yet (evidence ids are created at runtime).
- Milestone 3:
  - Standard actions (`campaign:act.*`) exist in `rules/actions.json` and belong to a listed subsystem. A case doesn't redefine one.
  - `{ "rule": key }` times name keys that exist in the effective world rules, and every `resolve` key is a registered resolver.
  - A source's `attrs.retention` names an existing retention key.
  - `relocateEntity` moves an entity with an `initialLocation`, and its effect list logs an `entity_relocated` event for it.
  - No authored id looks like a repeatable rule's generated ids (`<template>.n<k>`).
  - `startLocation` and `knownAtStart` resolve.
- `rules/actions.json` itself: `campaign` ids, unique; times are `{ "rule": key }`; no counter effects; conditions name no case data.
- Milestone 3b:
  - Time notation strings parse (§3), and the day form has its manifest fields.
  - The setting named in the manifest exists, its `setting.json` matches, it defines only `campaign:` ids and references no case data. Campaign entity references resolve against it.
  - Series: ids and template ids are defined, slot references name existing slots and fields, every template is valid with every slot value, `weekly` has `t0Calendar`, and no authored id looks like a series instance.
  - `knowledge.asserts` is on a false fact with `belief: "false"`; `unseen` names existing characters that aren't the event's actors.
- Milestone 4 (checked vocabulary, §14.1):
  - `manifest.subsystems` names known subsystems.
  - Every event type (in events, series and appended-event templates), attribute, link type and source type is registered. An unknown name is an error with the closest registered name (`Unknown attribute "body" for a vehicle (did you mean "bodyType"?)`).
  - Attribute values match their schema (`quality` 0 to 1, `build` slight/medium/heavy...); attributes are checked per entity kind and source type; links join the kinds they're registered for.
  - **Warning:** the case uses names a built subsystem reads, but the manifest doesn't list it (its records and actions wouldn't exist).
  - Names of subsystems not built yet are accepted, and `case:check` lists them under "awaiting subsystem".
  - A resolver belongs to its action's subsystem; a query key is registered; each listed subsystem's entity checks pass (a camera or reader covers at least one place; a vehicle has at most one `registered_to`).
  - `concealed` names actors of the event.
- Milestone 6.5:
  - `recordsAtStart` names authored events at or before T0 that a listed subsystem keeps a record of.
  - A character's `weightKg` comes with a `heightCm` and fits their `build` (§17.1).
  - A case that lists `driver_licenses` has exactly one `license_registry` source, and one that lists `police_records` exactly one `police_records` source.
- Milestone 7 (interviews, §18):
  - Every topic id resolves: a standard question, or one the case defines. A `subject` is of a kind its topic takes, and a `window` is only on a topic that asks for one.
  - Interview text is written once per character, for knowledge they have or a lie they tell. Every token means something, and no character is named without one.
  - `{time}` and `{day}` aren't used in a lie, an opening or a general line.
  - **Warnings:** a fact no question can reach; facts someone can tell that have no lines yet.
- Milestone 8b.5:
  - Declared names (§14.7): no name that exists already, columns that exist in the event's payload, one kind of record per event type. Data using them is checked like any other.
  - Additions (§5.6) name something the setting defines, once, and change nothing it says. A setting's characters have no part in a case.
  - The case starts on or after its setting's `asOf`, and leaves `plates` to it.
  - A second `phone_life`, and a `record_log` whose fields don't fit its event's payload.
- Milestone 8c (§22):
  - Exactly one `bank_records` source, at least one `ticketing` source, and at least one `institution_records` source, for the subsystems that need them.
  - An account has a `type` and a `held_by`, and nobody has two of one type. An event about money lists exactly one account.
  - `sells` is a kind of shop the world rules have; `without` names a bill they have.
  - Every place has a tower or is `outOfArea` (§22.3).
- Milestone 8d (§17.3, §23):
  - A case that lists `public_records` has exactly one source of that type.
  - A `deed_recorded` says what changed hands, and whoever or whatever it names exists.
  - A `parking_ticket` lists exactly one vehicle among its actors.
  - A kind of record with `keptBy: "public"` isn't in a business's `keeps`.
- Milestone 8e (§24):
  - A case that lists `tips` has exactly one `tip_line` source, and one that lists `social` at least one `social_platform`.
  - A social account is on one platform and belongs to someone, with a handle nobody else has there. A post lists exactly one account, and has `text`, a `photo` or a `repost_of`.
  - A tip names nobody without a token, and has no `{time}` or `{day}`.
  - World rules texts (`background.tips`, `background.canvass`) use only the words that mean something there.
- Milestone 8f (§25):
  - `charges` name true facts. A `needsSearch` thing is somewhere, or `inside` a vehicle.
  - A place's `terrain` and the manifest's `weather` are names the world rules have.
  - A case that lists `arrest` has a `police_records` source.
- Milestone 10 (§27):
  - A `charges` offense is in the shared list. A claim names a sentence that exists, fills every blank with the right kind of answer, and belongs to a true fact. No two facts claim the same thing.
  - An absence names an action that exists, with a target if the action takes one, and a kind of record that action makes.
  - `established` and `reported` are used only in non-terminal outcomes and in hints.
- Milestone 8a (§19, §20):
  - `offers` names only what the character has no authority over; `consents` lines are only for sources they would hand over; `exigency` subjects exist.
  - The answer times an action's `authorization` needs are in world rules.
  - A `business_records` source has `keeps`, and an `access_log` source has `systems`.
  - Characters named in payloads (`patient`, `employee`, `user`, ...) exist.

### 12.2 World consistency (milestone 2, on the baked log)

| Check | Fails when | Example message |
|---|---|---|
| physical | an entity is placed in two places at once, or moves between two places faster than the travel table allows; or its `initialLocation` can't be true at T0 | `case-000:char.employee can't be at case-000:loc.river_lot at T-0d 06:35 (…): it was at case-000:loc.bakery at T-0d 06:40 (…), and getting there takes at least 10 min (only 5 min between)` |
| physical (warning) | a vehicle or object's `initialLocation` differs from where the log last put it (people move around unlogged; things shouldn't) | `…'s initialLocation is …, but the log last puts it at … and nothing logged moves it` |
| knowledge | a knowledge entry has no source (§6.3), or a `conveys` event has nobody who knew the fact yet | `case-000:char.owner knows "…" but has no source: …` |
| travel (warning) | a road edge is longer than a path through other places (§5.3) | `… ↔ … is listed as 30 min, but the road graph has a 12-min path through other places, so this entry is never used` |
| phones (warning) | a story event puts someone somewhere, and nothing says where their phone was (§21.3) | `case-000:char.owner is here at T+0d 00:00, but nothing says where their phone was: …` |
| deaths | someone dies twice, or takes part in something after their death that only the living can (§6.5). Warning: a death with no location | `case-000:char.neighbor takes part in "conversation" …, but is dead from …` |
| accounts | a card is used in person while its holder must be somewhere else, and the event doesn't say who paid (§22.2) | `case-000:char.employee can't have paid at case-000:loc.hill_diner at …: they are at …` |
| noise | more deliberate lies (`lieWith`), witness inaccuracies (`distorted` beliefs), red herrings (characters with caseRole `red_herring`) or false tips (a `tip_call` that conveys a false fact) than the noise budget allows | `2 deliberate lies (knowledge with lieWith) but the budget is 1: …` |
| custody (warning) | a rule or scheduled change mixes what a person with `charges` does with what others do, so an arrest would stop only half of it (§25.7) | `… can be arrested: then … doesn't happen, but … does. Split it, or give it an inCustody condition` |
| social | a post shares, answers or deletes one that isn't there yet, is on another platform, is already deleted, or (for a deletion) is another account's. Warning: tagged at a place while the log has its author elsewhere | `…:evt.a isn't posted until …` |
| debrief | an ending, hint or question names a person, place, plate or number that isn't known at the start or required by its condition (§27.6); a critical fact, or one a condition asks the report about, can't be stated by any claim or charge | `… names "Neighbor", which …` |
| generated | a plate is used twice in one state; generated data outside its generator's window. Warnings: your plate or number is a resident's in the setting's other cases (§5.5); a `record_log` no source keeps (§11.5) | `Plate "TOY-001" (OH) is already used by case-000:veh.van` |

Errors fail the check; warnings are printed but don't. With `--seeds N`, errors from other seeds are prefixed `[seed …]`.

Whether the case can be solved is a check of its own, since it takes minutes: `case:solve` (§12.5).

### 12.3 Runs (milestone 3, `case:run`)

**Baseline run (milestone 3b).** `case:check` also plays the case with no player actions until it ends (the time limit or a terminal outcome), and runs the physical and knowledge validators on that run's log: the baked log plus what the world appends by itself (scheduled changes, time-triggered rules). So knowledge that a scheduled event brings after T0 (Lyle learns of the propane order on Ruth's Day 1 supply run) has its source, and the appended events are checked for physics too. If a run ends before that source happens, or its rule never fires, it isn't an error: the character simply doesn't know yet.

Events that rules and scheduled changes append during a game are checked like baked ones: `case:run` reruns the physical and knowledge validators on the baked log plus everything the run appended.

**Provenance (milestone 4).** `case:run` (and the baseline run) also checks every evidence item the player holds: it derives from at least one event, every such event exists, none happened after the request, the request is in the action log, and the subsystem confirms the event was at a place the source covers, inside the requested window, not yet overwritten, and something that source records. A failure is an engine bug, reported at the derived event's origin. A repeat instance (`….n2`) is reported where its template was authored. `case:check` can't do this alone, because what gets appended depends on what the player does: cover each reactive path with a script. The toy case's scripts are in `tests/fixtures/scripts/`, and `tests/runtime-runs.test.ts` validates them on every test run.

### 12.4 Co-presence report (milestone 3b, `--copresence`)

Lists pairs of characters that the baseline run's log places at the same location at overlapping times, with no event that has both of them as actors around then. Not an error: knowledge comes only from events (§6.3), so two people in one place learn nothing about each other unless an event says so. For each pair, either log the encounter (an event with both, carrying what they learned) or confirm they didn't meet by listing one in the other's event `unseen` (§6.2). The report is printed with the errors and warnings, even when the case fails.

### 12.5 Whether it can be solved (milestone 11a, `case:solve`)

```
npm run case:solve -- cases/case-000
npm run case:solve                                      # every case in cases/
npm run case:solve -- cases/case-000 --write best.json  # save the run that reached the best ending, for case:run
```

It plays the real game, in three steps:

1. **Survey.** At T0 and every 12 hours after, with the world left alone until then, it tries every useful action on everything the player could know by that time, and goes on until nothing new turns up. Time costs don't count here.
2. **Routes.** From what each record took (a person known, a plate, a record to cite, somebody's consent, something shown in an interview) it works out the ways to each fact.
3. **Replay.** It plays each of them from T0 with the clock running, where places close, people react and recordings are overwritten. **Only what works there counts.** So a gap in the survey can cause a false alarm, never a false pass.

| Check | Fails when |
|---|---|
| Two ways | a critical fact can't be proven, or can't without one certain lead. For a supporting fact this is a warning |
| Lawful | a critical fact, or one the best ending asks for, can only be proven with records obtained improperly |
| Best ending | no run reaches it in time, with the counters as they start and with every counter at its `max` from T0 |
| Red herrings | a character with `caseRole` `red_herring` can't be cleared: no fact with a claim that says they had no part in it, or no way to prove it |
| Lies | nothing but the liar's own word shows the fact behind a `lieWith` (or its `refutedBy`) |
| Mistakes | nothing but the witness's own word shows a fact of what they saw and got wrong (`distorted`) |
| False tips | nothing shows what `refutedBy` names, or it names nothing |
| Checks that find nothing | a declared absence (§27.4) never comes back empty |
| Pointers | no record the player can get matches an entry in a fact's `pointers` (a warning) |

- **A lead** is one request, search or interview, whatever the hours, the basis or the questions. Looking up the same thing by part of a name or plate is the same lead. A visit to a place known from the start is a lead too, but hanging on it is only a warning.
- **Proven** is what the report means by it (§27.5): enough proper records for a finding or a charge. A fact no finding can state takes one.

The report names hidden facts, so it is for authors only. It lists two or more routes per fact, with the leads in them and when they were done, what a fact hangs on, and how early the best ending was reached. That is the time of someone who knows where to look, not of a player.

**If it says something can't be done and you know a way,** play the way in a script first. If the script works, the survey has a gap: raise it. `tests/solve-cases.test.ts` runs the checks on every case, and fails if any script in `tests/fixtures/scripts/` found something the survey didn't.

**It doesn't tell you** whether a player would think of a route, whether a text gives something away, or what a tower dump shows beyond a few minutes around the events that matter.

It leaves out background people and things, and what nobody wrote into the case. It tries no second appeal, and no tactics: it can't know that waiting would calm someone down.

**For subsystem authors:** a search field says what can be typed into it with `takes` (`plate`, `phone`, `name`: `QueryField` in `engine/subsystems/types.ts`). Without it, the survey can't use the search. Everything else it reads from the definition of the subsystem and its actions.

---

## 13. Engine boundaries (for engine contributors)

- `engine/` has no DOM, React or Node imports and no `Math.random`. It is checked by `engine/tsconfig.json` (no DOM lib, no Node types) and by ESLint.
- All randomness goes through `engine/rng/rng.ts`. Use `rng.fork("label")` to give each generator, subsystem or action its own independent stream.
- Bake paths (`engine/bake`, `engine/generators`, `engine/model/calendar.ts`, `engine/rng`) use only + − × ÷, comparisons and floor/round: no `Math.log/exp/pow/sqrt/sin…` and no `**` (ESLint-enforced). JS engines may round those differently, and the baked world must be identical in Node and in a webview. `tests/bake.test.ts` pins a golden hash.
- Names declared as data live in the case's `CaseVocabulary` (`engine/subsystems/case-vocabulary.ts`), built at load from the registries and the vocabulary files. Look names up there, never in the registries, or declared ones are missed.
- The town's people come from `engine/bake/town.ts`. A generator that needs someone asks `Townspeople`, and draws what a person *is* from `ctx.town.rngFor(id)`, never from the case's seed, or the same resident differs between cases.
- New generators go in `engine/generators/` and are registered in `registry.ts` (schema, load-time check, world-rule check, generate).
- Subsystems live in `engine/subsystems/` (§14). Each `SubsystemDef` (`types.ts`) declares its vocabulary, resolvers, queries, evidence subtypes (data schema + viewer columns), entity checks, case-wide checks (`checkCase`, e.g. "exactly one registry"), provenance check and derived events. Optional since milestone 6.5: an evidence subtype's `about` (which fields of a person's page it fills), `personChecks` (which fields an action answers, so an empty result shows as "nothing on file") and `recordOf` / `recordTypes` (one event's record, for `recordsAtStart`). It is registered in `registry.ts`. Event types, attributes, links and source types are registered in `*.vocab.ts` files; a name is registered once, by its owner. Subsystems not built yet register only their vocabulary (`planned.vocab.ts`).
- The baked case is hidden world data. Generated ids reveal what's background (`veh.gen.…`), so player-facing evidence (milestone 4) must show attributes such as plates, never raw entity ids.
- `ui/` may import only `engine/public.ts`, which exports no hidden data (ESLint-enforced). Evidence is split into `EvidenceView` (player-facing) and `EvidenceHidden` (`derivedFrom`, `relevance`, `identifies`, `requestSeq`, stored world-side). The engine validates every draft's `data` against its subsystem's schema for the subtype.
- The UI drives a game through `Session` (`engine/session.ts`, exported by `public.ts`): `openCase(files)`, `caseInfo` (with the case's `desks`), `player` (a frozen snapshot, stable between changes, for `useSyncExternalStore`), `subscribe`, `offers` (with `desk` and `queryFields`), `act`, `wait`, `entityCard` (known entities, public attributes only), `evidenceColumns`, `evidenceKinds`, `actionLabel`, `formatTime` / `parseTime`, and the evidence browser's `query`, `involving`, `groupBy`, `nearby`, `columnsOf`, `cellText`, `summary`, `reliabilityLabel`, `saveQuery` / `deleteQuery` (§15), the timeline's `timeline`, `addTimelineEntry` / `editTimelineEntry` / `deleteTimelineEntry`, `draftFromRecord`, `entriesLinking` (§16), the person pages' `people`, `personPage`, `setNote` (§17), the board's `boardCards`, `cardFor`, `addToBoard`, `moveCard`, `rewriteCard`, `removeCard`, `connect`, `editConnection`, `disconnect`, `recordsFor`, the notebook's `notebook`, `addNotebookEntry` / `editNotebookEntry` / `deleteNotebookEntry`, `markRecord` and `tags` (§26), and `save` (§16.3). Its state is in ES private fields. `tests/session.test.ts` walks everything it returns for hidden keys.
- The runtime is `engine/runtime/`. `game.ts` is the API for tests and the compiler: `makeRuntime(baked, extraResolvers?)`, `startGame`, `step` (one command), `availableActions`, `gameHash`, `toSave` / `fromSave`. Functions never mutate the state they get. `sim.ts` is the simulation (§7.6). `GameState` holds the hidden `WorldRuntime`, so it is not exported to `ui/`.
- Resolvers are keyed by `ActionDef.resolve` and belong to subsystems. They read the log through `ResolverWorld` and return evidence drafts; the engine assigns evidence ids (`<case>:ev.r<action seq>_<n>`) and stores provenance world-side. Tests can replace one through `makeRuntime(baked, { cctv_pull: … })`.
- `engine/query/` (milestone 5) is the evidence browser's engine: pure functions over `EvidenceView`s and a `QueryContext` built from known entities only (`engine/runtime/known.ts`, shared by the Session and the runtime's workspace commands). ESLint lets it import only `model/evidence` (not `EvidenceHidden`), `model/query`, `model/ids`, `model/time`, `model/person` and the subsystem type declarations, so it can't read provenance, the event log or truth.
- `engine/player/` (milestone 6) is the player's workspace: the timeline's checks and layout (§16), the person pages (§17), and the board and notebook (§26). Like `engine/query/`, ESLint lets it read only player data: `model/timeline`, `model/board`, `model/notebook`, `model/evidence` (not `EvidenceHidden`), `model/ids`, `model/time`, `model/person`, `query/context` and `query/render`.
- When a result lands, the engine checks that every entity a record names (source, people, places, `entity` columns) is known to the player once the result's reveals and places are added. A resolver that breaks this is an engine bug (`RuntimeError`), so an unknown entity's id never reaches the UI.
- Time breakpoints come from `engine/runtime/analysis.ts`. A new condition operator that depends on time must add its flip points there, or rules using it will fire late.

---

## 14. Subsystems and the records they keep (milestone 4)

A **subsystem** is one kind of record and the actions that reach it: CCTV, vehicles (plate readers and registration), field work, interviews, media. A case lists the ones it uses in `manifest.subsystems`.

### 14.1 Vocabulary

Every name case data uses is registered by the subsystem that reads it, so a typo can't silently hide evidence (§12.1):

| Kind of name | Where it's used | Examples (owner) |
|---|---|---|
| event type | `events[].type`, series and appended-event templates | `meeting`, `trip`, `source_outage` (core); `vehicle_pass`, `vehicle_registration` (vehicles); `call` (phone); `tip_call` (tips) |
| attribute | `attrs` of an entity or character, per kind (and per source type) | `name`, `description`, `note`, `address`, `heightCm`, `weightKg`, `build`, `homeAddress`, `sourceType`, `retention`, `release` (core); `keeps` (business_records); `systems` (access_logs); `quality` for `cctv` sources (cctv); `plate`, `plateState`, `bodyType`, `color`, `make`, `registeredSince` (vehicles) |
| link type | `links[].rel`, between given kinds | `covers`, `owned_by`, `employed_by`, `located_at`, `part_of` (core); `registered_to`, `listed_driver`, `driven_by` (vehicles) |
| source type | a source's `attrs.sourceType` | `cctv` (cctv), `plate_reader`, `vehicle_registry` (vehicles), `license_registry` (driver_licenses), `police_records` (police_records), `business_records`, `access_log`... |

Built subsystems: `financial`, `travel`, `institutional` (§22), `phone`, `location_data` (§21), `cctv`, `vehicles`, `driver_licenses`, `police_records` (§17.3), `public_records` (§23), `business_records`, `access_logs` (§20), `canvass`, `social`, `tips`, `media` (§24), `physical`, `search_ops`, `arrest` (§25), `field`, `interviews`. The registry is `engine/subsystems/*.vocab.ts`: read it for each name's schema and meaning.

**Identifier attributes** (milestone 5). Some public attributes identify an entity in records: a vehicle's `plate` is marked `identifier: "plate"`, a phone's `number` `identifier: "phone"`. The evidence browser matches a known entity's identifier against record columns of the same format, so "everything involving this car" finds its plate reads and the camera records whose partly read plate could be it (§15). An identifier must be public. A character's name identifies them in the same way (format `name`), so a patient in a dispensing log matches once the player knows the person. It is only the same name: the browser says so and nothing more. An account's `ending` is marked `identifier: "account"`: its last four digits, as other records show them. Two accounts can end in the same four, as in life.

An identifier can be **qualified** by another public attribute that scopes it (`qualifiedBy`): a plate is unique only within its state, so `plate` is qualified by `plateState`. A record column names its qualifier column (`qualifier: "state"`). When the record has a value there, a known entity matches only if its qualifier agrees: "everything involving this Ohio car" skips a Pennsylvania plate with the same number. A record with no qualifier value (a partly read camera plate) still matches on the plate alone.

**Character attributes** for cameras: `heightCm` (a number) and `build` (`slight`, `medium`, `heavy`). A camera shows height as a band (short below 165 cm, average to 180, tall above). See §17.1 for the full description.

### 14.2 CCTV (`cctv`)

A camera (`sourceType: "cctv"`, `covers` one or more places, optional `quality` 0–1, default `cctv.defaultQuality`) records every vehicle and person that an event places at a covered place, inside the requested window and its retention, up to the moment of the request. One record per **appearance**: a subject's sightings at one covered place that overlap or follow each other within `cctv.mergeWithinMinutes` (default 5) are one record, spanning them all and deriving from all their events. So a witness's sighting of a car and the car's `vehicle_pass` a minute earlier make one row, not two. Sightings further apart are separate records: if a character's events at a place leave a gap longer than the window, the footage shows them twice.

- **Vehicle** (`subtype: vehicle`): color, body type, make (if quality ≥ `makeMinQuality`), plate, state (only on a full plate read: a plate too blurred to read fully doesn't show its state either), direction (from a `vehicle_pass`), and `until` for a stay. The plate is full at quality ≥ `plateFullMin`, partial (some characters `?`) at ≥ `platePartialMin`, else none. Which characters a partial plate loses is fixed for that camera, the record's first event and the vehicle, so pulling the same footage twice reads the same. A full plate identifies the vehicle (`shows`).
- **Person** (`subtype: person`): height band, build, face (`clear` at quality ≥ `identifyMinQuality`, else `unclear`; `hidden` if `concealed` in **every** event of the record: one clear look is enough, so mark `concealed` on each event that shows the hidden face) and a name **only** if the face is clear and the player already knows that person. Otherwise the record is a description, and the person stays unidentified, even if the player meets them later: the footage doesn't change, the player compares.
- **Gap** (`subtype: gap`): a `source_outage` overlapping the window. Nothing is recorded inside it.
- Not recorded: `unseen` characters, people riding inside a vehicle (`trip`, `vehicle_pass`), events that aren't observable (`cell_ping`).
- Before the retention: an `overwritten` note; an empty window: a `no_records` note.

Records never carry entity ids for what they don't identify: an unnamed figure has no character id, and a vehicle is known only by its plate.

### 14.3 Plate readers (`vehicles`)

A reader (`sourceType: "plate_reader"`, `covers` places) reads the full plate and its issuing state of every `vehicle_pass` at a covered place (`subtype: read`: plate, state, direction). Pull one reader's log for a window, or **search** every reader for a plate pattern: `?` is one character, `*` any run, the whole plate must match, case is ignored, and a pattern needs at least two known characters (`AB?-12*`). A search can also be limited to one state. A search reveals the readers that hit. Readers have retention `retention.plate_reader` and outages like cameras.

### 14.4 Registration (`vehicles`)

**The registry.** Registration records come from the case's vehicle registry: a source with `"sourceType": "vehicle_registry"` (a `name` is what the player sees, e.g. "Motor vehicle registry"). A case, or its setting, with any `registered_to` vehicle needs **exactly one**; `case:check` reports a missing or second one. Bellwether's is `campaign:src.vehicle_registry`. A lookup reveals it.

Registration records derive from `vehicle_registration` events (actors `[vehicle, owner, ...listed drivers]`). The vehicles subsystem derives one at bake for each vehicle with a `registered_to` link (its `listed_driver` links become the listed drivers), dated `attrs.registeredSince` (or `registration.defaultSince`), tagged `background`. **Author the event yourself** when the registration matters to the story: an authored one replaces the derived one and can carry facts and tags. A lookup returns each vehicle's latest registration on record at the time of the lookup (`subtype: registration`, source the registry: plate, state, make, color, body type, owner and listed drivers as entity columns, owner kind, since), identifies the vehicle, the owner and the listed drivers, and reveals them.

**Fleet vehicles.** A company vehicle is `registered_to` the company; give it `listed_driver` links to the people named on the registration. "Vehicles by owner" on a person finds the vehicles they own **and** those listing them, so a name in another record can lead to a company truck. `driven_by` is different: it's a fact about the world (who usually drives), not part of any record. Over `registration.maxResults` matches, the lookup returns only a `too_many_matches` note (the time is still spent). Background vehicles have generated owners (§11.1), so a partial plate can lead to a stranger.

### 14.5 Toy cases

- `cases/case-000` (the borrowed van) is the engine test case.
- `cases/case-002` (a hit-and-run at a rural crossing) is a second toy case built only from these mechanisms. It shows how they combine: a camera that reads a partial plate, a low-quality camera that reads none, a plate reader, a registration lookup on a partial plate, a witness who misremembers, and a driver who lies. `tests/fixtures/scripts/case-002-solve.json` solves it.

### 14.6 Desks (milestone 5.5)

Each `SubsystemDef` names a **desk** (`engine/subsystems/desks.ts`), and the action panel shows one tab per desk, in this order, with the desks a case's actions don't use left out:

| Desk | Label | Subsystems |
|---|---|---|
| `field` | Field | `field` (visit), `canvass`, `physical`, `search_ops` |
| `people` | People | `interviews`, `arrest` |
| `vehicles` | Vehicles / DMV | `vehicles` (registration, plate readers), `driver_licenses` |
| `cameras` | Cameras | `cctv` |
| `phones` | Phones & Digital | `phone`, `location_data`, `social` |
| `records` | Records | `police_records`, `public_records`, `institutional` |
| `business` | Business & Financial | `business_records`, `access_logs`, `financial`, `travel` |
| `public` | Public | `media`, `tips` |

A new subsystem picks its desk in its `SubsystemDef`; the registry rejects an unknown desk. Offers carry `desk`, and `Session.caseInfo().desks` lists the case's desks in order. Waiting is a command, not an action, and sits under the desks.

### 14.7 Declaring names (milestone 8b.5)

A case, a setting (`vocabulary/` folders) or the campaign (`rules/vocabulary.json`) can add simple names without touching the engine. All three use one format, and a declared name is then checked exactly like a built-in one. `npm run case:vocab -- <case-dir>` lists them with the rest.

```json
{
  "eventTypes": [
    {
      "name": "library_loan", "doc": "A book is lent.", "presence": "remote",
      "payload": { "title": { "type": "text" }, "borrower": { "type": "person" }, "daysAllowed": { "type": "number" }, "note": { "type": "text", "optional": true } }
    }
  ],
  "linkTypes": [{ "name": "landlord_of", "from": ["character"], "to": ["character"], "relation": { "forward": "landlord", "back": "tenant" }, "doc": "Rents a home to." }],
  "attributes": [{ "name": "engraving", "kinds": ["object"], "type": "text", "doc": "What is engraved on it." }],
  "recordKinds": [
    {
      "name": "library_loan", "event": "library_loan", "label": "Library loan", "doc": "The library's loan book.",
      "columns": [{ "from": "title", "label": "Title" }, { "from": "borrower", "label": "Borrower" }, { "from": "daysAllowed", "label": "Days" }, { "from": "doer", "label": "Lent by" }]
    }
  ]
}
```

- **Event types.** `presence` is `colocated` (default: everyone in it is at its location) or `remote` (it places nobody). `requiresLocation`, `observable` (default true: cameras there see it) and `living` (only the living can take part, §6.5) are the same switches built-in types have. Payload fields are `text`, `number`, `enum` (with `options`), `person` (a character's id, or plain text for someone not in the case) and `entity` (with `kinds`), each required unless `optional`.
- **Links.** `relation` is what a report calls each of the two to the other (§17.3). `single`: a thing has at most one. `connects`: whoever it leads to is who the linked thing concerns, for legal process (§19).
- **Attributes** are hidden from the player unless `public`.
- **Kinds of record** are business records (§20.1), or with `"keptBy": "public"` public filings (§23.4). `"reference": true` makes a kind a plain lookup, which no court takes as grounds (§19.3). For a business's: a source with the kind in its `keeps` has one for every such event at the places it covers. A column shows a payload field, `doer` (the first person among the actors) or `end`. Records can't show an `entity` field. The player is offered a kind only once they know of a source that keeps it, so its existence gives nothing away.
- **Put a name where it belongs.** One case: the case. Everywhere in town: the setting. Any case anywhere: `rules/vocabulary.json`, which has `break_in`, `theft`, `arson`, `vandalism`, `threat`, the relationships `spouse_of`, `partner_of`, `relative_of`, `neighbor_of`, `coworker_of` and `business_partner_of`, an object's `serialNumber` and `value`, and the public filings `lien`, `building_permit` and `council_minutes`.
- **What can't be declared:** events that move things, source types, and records with a request of their own.

---

## 15. The evidence browser and cross-reference (milestone 5)

The player browses every record they hold in one place (DESIGN §6.5): search, filter, sort, group, pivot, and look at what else was nearby. Case authors write nothing for it. Subsystem authors make their records work with it by declaring columns well.

**What a query can do** (`engine/model/query.ts`, all filters ANDed):

| Filter | Matches a record when |
|---|---|
| `text` | every word appears in the record as shown (labels, formatted times, values), never in ids |
| `kinds` | its `category/subtype` is listed |
| `sources` | its source is listed |
| `places` | one of its places is listed, or inside a listed place (`part_of`, among places the player knows) |
| `involving` | it involves the entity (the **pivot**, below) |
| `window` | its event time is inside (records without one don't match) |
| `fields` | a column, by key, across every kind that has it: `eq`, `contains`, or `plate` (the plate as read *could be* the pattern; an unread `?` fits anything) |
| `flagged` | the player flagged it (§26.1) |
| `tags` | it has any of these tags of the player's, whatever the case |
| `ids` | it is one of these (an inbox delivery, a group) |

Sorting is by any column; records without a value go last; ties keep a fixed order (time, then id).

**The pivot** finds a record when the entity is its source, one of its people, one of its places (or a place inside it), named in one of its `entity` columns, or when the entity's identifier attribute fits one of its columns of that format (a known car's plate against a plate read). Each match says how (`source`, `person`, `place`, `named`, `plate`), and a match against a partly read plate says `partial`: the record fits, it doesn't establish identity. Matches never say whether a record matters.

**Group by** counts records per shown value of a column (or source, place, person, day, kind), with the sources each value came from and its first and last times. Groups are sorted by value (times and days in time order). **Nearby** lists the player's other records within ±N minutes at the same place (counting nested places) or from the same source, in time order.

**For subsystem authors.** Declare every column the player should see in `EvidenceSpec.columns`, with the right `format`:

- `time`, `number`: sortable as numbers; `time` shows in day notation.
- `enum`: slug values, shown with spaces.
- `plate` (an identifier format): compared with known entities' identifier attributes of the same format; give the entity attribute `identifier: "plate"` (§14.1).
- `entity`: the value is an entity id (or an array of ids) the record names, such as a registration's owner. The UI shows its label and the pivot finds it. Only name entities the result reveals or the player already knows (the engine checks).
- `text`: everything else.

Every record also has fixed columns: `@time`, `@kind`, `@source`, `@place`, `@person`, `@acquired`.

**Saved filters** are stored in player state (`savedQueries`) by the `save_query` command (§7.6): ids `q1`, `q2`…, no game time.

**Reliability** shows in words, from world rules `reliabilityBands` (§9).

---

## 16. The timeline workspace and saves (milestone 6)

The player keeps a timeline of what they think happened (DESIGN §6.6). Like the evidence browser it is player state only: **case authors write nothing for it**, and nothing in it is checked against the truth. It reads the player's own entries, the entities they know and the records they hold, never the event log or provenance (`engine/player/timeline.ts`, ESLint-fenced).

### 16.1 Entries

| Field | |
|---|---|
| `id` | `t1`, `t2`… assigned by the engine |
| `lane` | `confirmed`, `reported`, `unverified` or `hypothesis`: the player's own judgment |
| `from`, `to` | when (game time). Without `to` (or with `to` = `from`) the entry is a moment |
| `text` | what happened, in the player's words |
| `place` | optional: a known location |
| `entities` | known people and things involved (not places: those go in `place`) |
| `evidence` | held records the entry rests on. **At least one, except for a hypothesis** |
| `sameAs` | optional: another entry this one is an account of (the same event, maybe at another time) |

The engine refuses an entry that names an entity the player doesn't know, a record they don't hold, a place that isn't a location, a `sameAs` that doesn't exist or would make a loop, or an end before its start. Deleting an entry re-points entries that were accounts of it to whatever it pointed to, so groups hold together. If it is on the board, its card stays, in the player's own words (§26.2).

`Session.draftFromRecord(id)` fills a new entry from a record: its event time, its known people and named things (not sources or places), its first place, the record itself, lane `unverified`, and text from the record's kind and summary.

### 16.2 Layout: rows, conflicts, gaps

`analyzeTimeline` (and `Session.timeline({ focus?, lanes?, gapMinutes? })`) returns rows in time order:

- **Rows.** One row per start time: entries that start at the same minute share it. Accounts of the same event (`sameAs` chains) sit in the row of the earliest, and each carries its `group` (the chain's root) and `offset`: minutes after the group's earliest account. This is how a reported "around ten" sits next to a confirmed 21:15.
- **Overlap.** Each row lists as `ongoing` the shown entries from earlier rows still going on at its time (a moment is `[from, from]`). A long entry ("held at the cabin for two days") therefore shows alongside every row it spans instead of swallowing them into one, and two overlapping entries always appear together in the later one's row.
- **Conflicts.** Two entries conflict when they name the same entity, their times overlap, both have places, and neither place is the other or inside it (`part_of` among known places). Every entry lists its partners, shown or not. A conflict only means two of the player's entries disagree.
- **Gaps.** A stretch longer than `gapMinutes` (default 60) that no shown entry covers (long entries cover their whole span) is a gap row.
- **Focus** narrows to entries involving one entity, or for a place, entries at it or inside it. **Lanes** narrows to some lanes. Gaps follow what is shown.

### 16.3 Saves

`Session.save()` returns an opaque string; `openCase(files, { save })` continues the game. The UI stores it (in the browser's IndexedDB, one per case, because a long case is too big for localStorage; saves found there are moved over) and never reads it: it holds the hidden world runtime.

- A save is a `CaseSave` (`engine/model/state.ts`), **schema version 7**: case id, seed, RNG state, world runtime, player state, campaign context and `caseHash`.
- `caseHash` is `caseFingerprint(baked)` (`engine/runtime/game.ts`): a hash of the manifest, world rules, entities, facts, event log, behavior rules, schedule, actions, outcomes and travel. A save whose case data (interview questions and lines included) has changed since is refused ("This case's data has changed since the save was made") rather than continued in a different world. Editing a case therefore invalidates its saves.
- Older versions are upgraded by `migrateSave` before parsing, one step at a time. v1 → v2 sets `caseHash: null` (unknown, not checked); the timeline defaults to empty. v2 → v3 marks requests under way as already allowed. v3 → v4 marks everything in the inbox as an answer to a request, since tips arrive there too. v4 → v5 starts with nothing found, held, granted or in custody. v5 → v6 drops each record's unused `stage` and starts with no flags and an empty board and notebook. v6 → v7 starts with no findings, dates anyone already found to the save's clock, and records how a closed case closed. A new version adds a step to `MIGRATIONS`.
- Errors come back from `openCase` as load errors for the file `save`: damaged, another case, or changed data.

---

## 17. People: descriptions, licenses, police records and pages (milestone 6.5)

Every person the player knows has a page in the People tab. It shows what the player's own records say about them, and nothing else. You don't author pages: you author people and events, and the records fill the page.

### 17.1 Descriptions

Four character attributes describe a person. None is public: the player learns them only from records.

| Attribute | Value | Notes |
|---|---|---|
| `heightCm` | whole cm | cameras show the band (short, average, tall) |
| `weightKg` | whole kg | needs a `heightCm` |
| `build` | `slight` `medium` `heavy` | what cameras and witnesses say. Must fit the height and weight: body mass index (kg / m²) under 21.5 is slight, 27.5 and up is heavy |
| `homeAddress` | text | as official records give it. Text only: learning it doesn't let the player go there, and it isn't checked against the person's home location, so keep the two in step |

Author these for anyone whose look matters, such as a person on camera or a lookalike. Leave out the rest: the bake fills in **everything missing for every character** from `background.people`, the same way for a suspect and a stranger, so a description never shows who matters. Each person's values depend only on the seed and their id.

### 17.2 Driver's licenses (`driver_licenses`)

"Look up driver's license" on a known person returns their age, height, weight, build and home address (`subtype: license`). Needs exactly one source with `"sourceType": "license_registry"` in the case or its setting. The record has no date: it says how things stand.

Licenses derive from `driver_license_issued` events, one made at bake for everyone aged `licenses.minAge` or over. Author the event yourself only when the license matters to the story. Licenses and cameras read the same attributes, so they always agree.

### 17.3 Police records (`police_records`)

Needs exactly one source with `"sourceType": "police_records"`. The department's own files, so asking takes no legal basis. Three actions:

| Action | Returns |
|---|---|
| Check police records for a person | their offenses, field contacts and warrants, the reports that name them, the calls they made |
| Check police records for a vehicle | its parking tickets, the tows the police ordered, reports about it. The last ticket or tow also says where it was, unless the player has been to either place since |
| Search the police log by place | calls, reports, tickets and tows at a known place and its parts, in a time window. Private places inside it aren't mentioned |

| Event type | Actors | Payload | Record |
|---|---|---|---|
| `criminal_offense` | the offender | `{ charge, level, disposition }`. `level`: `infraction` `misdemeanor` `felony`. `disposition`: `convicted` `fined` `dismissed` `acquitted` `pending` | `offense` |
| `police_field_contact` | everyone present | `{ reason?, outcome? }` | `field_contact`: names everyone present and **reveals** them, so one person's check can lead to another |
| `missing_person_report` | the reporter | `{ subject }`, the missing person | `missing_person`: the subject's description and employer, who reported them, and what the two are to each other (from the links between them that have `relation` words: `sibling_of`, `parent_of`, `spouse_of`, `friend_of`, any you declare...). It comes from `recordsAtStart`, not from a records check |

| `report_filed` | nobody, or whoever is at the place | `{ offense, reportedBy?, victims?, vehicle?, occurred?, address?, summary?, status? }`. `occurred` is a time (notation allowed). `status`: `open` (default) `closed` `unfounded` | `incident` |
| `service_call` | the caller and their phone, if it matters | `{ nature, caller?, outcome?, address? }`. Places nobody; its `location` is where help was sent. With a phone among the actors, that phone's records show a call to 911 | `service_call` |
| `parking_ticket` | the vehicle | `{ violation, fine? }`. Needs a `location` | `parking_ticket` |
| `arrest_warrant` | whoever it is for | `{ charge }`. `tEnd`: when it was cleared | `arrest_warrant`: outstanding or cleared |
| `entity_relocated` | as always (§6.2) | `"orderedBy": "police"` puts a tow on file | `tow`: from and to |

**Who is who.** Offenses, contacts and warrants are about someone the police identified, and reveal them. Reports and calls only hold names, as written down: a character's id, or plain text for someone who isn't in the case. Nobody becomes known from one.

**Open with a report.** `recordsAtStart` (§4) takes `report_filed` and `service_call` as well as `missing_person_report`, so a case can start from a burglary, a body or a crash. `case-002` opens with a hit-and-run report and the 911 call before it.

Date old events with the day notation (`"D-2204 23:40"`). Tag an offense that has nothing to do with the case `background`. About one background person in twelve has an old minor offense (`background.offenses`), so having a record says little by itself. Authored characters have only the offenses the case gives them.

Give the case a `police_activity` generator (§11.8), or your reports and tickets are the only ones in the log.

### 17.4 The page

- Fields: age, height, weight, build, home address; job, relationships; vehicles, criminal record, warrants, police contacts, reports and calls; property, businesses, professional licenses, court filings; bank accounts, tickets, institutions; the player's notes.
- **Everyone has the same fields.** A field appears if one of the case's subsystems can fill it for anyone. A blank field stays blank, with no prompt.
- Each value links to its records. Records that agree share one value; records that differ each show theirs.
- A check that found nothing shows as "Nothing on file (checked D1 09:10)" while the field is empty. A search of a public register counts too, if the player typed exactly their name and nothing else.
- Notes are the player's own, take no game time and are kept in the save. In a script: `{ "type": "set_note", "entity": "case-000:char.owner", "text": "…" }`.

---

## 18. Interviews (milestone 7)

The player starts an interview from the People desk, asks questions, presses, shows records, and ends it. What a person says comes from their **knowledge** (§6.3), the **question**, their **stance**, and the lines written in `text/`. Nothing in an interview is chosen at random.

| Step | Time (`actionTimes`) |
|---|---|
| Opening: the greeting, and what they volunteer | `interview` (15 min) |
| Each question, pressed or not, and each record shown | `interview_question` (5 min) |
| An attempt that fails (not reached, or refused) | `interview_attempt` (10 min) |

Interviews need no travel. Any other action, or waiting, ends an open interview first. The action log gets its entry when the interview **ends**, so a rule on `actionTaken` with `campaign:act.interview` reacts then, not at the start.

### 18.1 Questions

Standard questions are in world rules (`interviews.topics`) and are the same in every case:

| Topic | Asks about |
|---|---|
| `campaign:topic.about` | anything known: a person, place, vehicle, phone, object or organization. **Open**: it reaches every fact that is `about` the subject |
| `campaign:topic.relationship`, `last_contact`, `state_of_mind`, `left_anything` | a person |
| `campaign:topic.whereabouts` | a time window |

A case adds its own in a `knowledge/` file:

```json
{ "topics": [{ "id": "case-000:topic.van_direction", "label": "Which way the van went", "ask": "Which way did the van go?",
  "availableWhen": [{ "knowsEntity": "case-000:loc.main_street" }] }] }
```

| Field | Notes |
|---|---|
| `label` | in the question list |
| `ask` | the question as asked. `{subject}` if it has a `subject`; `{from}` and `{to}` if it has a `window` |
| `subject` | the kinds of thing the player can pick, from what they know |
| `window` | `true` if the player gives a time window |
| `open` | `true` to reach every fact `about` the subject |
| `availableWhen` | conditions, all required. Once they hold, the question is offered for **everyone** |
| `nothing` | optional lines for whoever has no answer to this question, where "I have no idea" would sound wrong ("Where were you?"). They are used before the person's own `unknown` lines. They also cover what somebody keeps secret, so word them to claim nothing ("I'd have to think. Nothing stands out."). No tokens, and not on a request for consent |

The list depends only on what the player knows, never on who is being interviewed. Word a label so that it gives nothing away, because the player sees it before anyone answers.

**What reaches a fact.** With `disclosure.topics`, only those questions: a topic id, or `{ topic, subject?, window? }`, where the asked window must overlap the given one. Without `topics`, open questions about anything in the fact's `about` (or in its lie's `about`). `case:check` warns about a fact no question can reach.

### 18.2 What they say

| `disclosure.default` | Told when |
|---|---|
| `volunteer` | at the start, or when asked |
| `if_asked` | a question reaches it |
| `if_pressed` | a question reaches it and the player presses, or trust is at least `stance.openFrom` |
| `if_confronted` | a record that satisfies `unlockedBy` is **shown**: they tell it at once |
| `never` | a question reaches it after `unlockedBy` holds. Without `unlockedBy`, never |

- **`unlockedBy` inside an interview looks at what this person was shown.** `hasEvidenceMatching` there means a record the player showed *them*, not one the player holds. Other conditions work as usual.
- **Be careful with `establishesFact` in an unlock.** It accepts any record of any event behind the fact. If a suspect should break only on a record of *their* car, name the events (`derivedFromEvent`) or what the record identifies (`shows`).
- While it is locked, an entry with `lieWith` gives the lie. A locked `if_pressed` or `if_confronted` entry without one gives a dodge ("I'd rather not get into that."). A locked `never` entry sounds exactly like not knowing.
- **Somebody who never talks about a subject:** `if_confronted` with neither `unlockedBy` nor `lieWith`. They dodge every question that reaches the fact, and nothing opens them up. It needs no lines. Use it when the player should notice that there is something, and `never` when they shouldn't.
- Nobody tells what they haven't learned yet: the fact needs its source in the log by then.
- Asked again about something they told, they repeat it. That brings no new record.
- **No lines, no statement.** A fact without text is never told: the person answers as if they didn't know. `case:check` lists who still needs lines.

### 18.3 Stance

Each person has **cooperation**, **nervousness** and **trust**, 0 to 3. The player never sees numbers, only wording. World rules (`interviews.stance`) set the start, the limits and what changes them:

| What happens | Effect (provisional) |
|---|---|
| The player presses | cooperation −1, nervousness +1, trust −1 |
| A question is repeated and brings nothing new | cooperation −1 |
| A record breaks a lie they told | nervousness +1 |
| The player ends an interview without having pressed | trust +1 |

Below `guardedBelow` cooperation they volunteer nothing, and tell `volunteer` and `if_asked` facts only when pressed. At 0 they end the interview. The next one starts with a little cooperation back, never at 0, so nobody is locked out for good.

A character can differ, under `interview` in `world/`:

| Field | Notes |
|---|---|
| `stance` | any of the three starting values |
| `refuses` | `true`, or conditions (any one). They won't talk. This counts as `actionTaken` |
| `unreachable` | `true`, or conditions (any one): missing, held somewhere. This does **not** count as `actionTaken` |

**Being elsewhere is automatic.** If the log, or a scheduled change or reaction about to happen, has the person at a place during the next stretch of talk, the player can't reach them, or they have to leave midway. The player isn't told why or where. So mind long events after T0: a work shift logged as one event makes that person unreachable for all of it.

### 18.4 Lines

`text/` files hold `{ "interviews": [...] }`, one entry per character:

```json
{
  "character": "case-000:char.neighbor",
  "note": "for authors; never shown",
  "opening": "Evening. What's going on?",
  "evasive": ["I'd rather not say."],
  "unknown": ["Couldn't tell you."],
  "statements": [
    { "factId": "case-000:fact.neighbor_saw_van", "text": "I saw {case-000:veh.van|the bakery's van} go by, around {time}." }
  ]
}
```

Write a statement for each fact they can tell and for each lie. `opening` greets the player; `evasive` and `unknown` replace the general lines from world rules.

A `text` can be a list of variants: the first whose `when` holds is used, and the last has none.

```json
"text": [
  { "when": { "stance": { "character": "case-000:char.employee", "axis": "nervousness", "atLeast": 2 } }, "text": "Oh no. All right. I took it." },
  { "text": "All right. I took it." }
]
```

| Token | Prints | Also |
|---|---|---|
| `{<entity id>}` | its name | the player learns that it exists, and the statement mentions it |
| `{<entity id>\|words}` | these words | same |
| `{time}` | when the speaker remembers it, rounded to `interviews.timeRounding` | becomes the statement's time |
| `{day}` | the weekday they remember (needs `t0Calendar`) | |

- `{time}` and `{day}` come from the event the speaker has the fact from, moved by `distortion.timeOffsetMinutes` and `distortion.dayOffset`. That is usually the **earliest** event that gave them the fact, which may be an hour before the moment you have in mind: leave the time out if it would mislead. Lies can't use them.
- Other distortions (a wrong color, a wrong count) have to be written into the line.
- **A character's name must be a token**, or `case:check` fails. Their own name is fine.
- **An entity token gives away everything public about it.** Naming a vehicle hands the player its plate. Use plain words when the speaker can't identify it, such as a witness who saw "a green pickup".

### 18.5 Statements as records

Each fact told becomes a record: category `interviews`, subtype `statement`, with the speaker, the question, the words, and the people and things mentioned. It can be filtered, put on the timeline, and shown to someone else. The speaker's page lists it under "What they told you".

- A true statement supports **its own fact only**, not everything behind the event the speaker saw. So several minor statements don't add up to a critical fact by themselves.
- A lie supports nothing. Truths, mistakes and lies look alike and carry the same reliability (`reliability.witness`).
- It derives from an `interview` event the engine adds to the log, plus the event the speaker learned the fact from.

### 18.6 In scripts

```json
{ "type": "act", "action": "campaign:act.interview", "target": "case-000:char.employee" }
{ "type": "interview_ask", "topic": "campaign:topic.whereabouts", "window": { "from": -480, "to": -360 }, "press": true }
{ "type": "interview_ask", "topic": "campaign:topic.about", "subject": "case-000:veh.van" }
{ "type": "interview_present", "evidence": "case-000:ev.r2_1" }
{ "type": "interview_end" }
```

`case:run` prints the dialogue. With `--god` it also prints stance.

---

## 19. The legal process (milestone 8a)

An action with `authorization` needs a legal basis. The player picks one of those open to them for the chosen target. Nothing here is written per case except who may, or would, hand over what.

### 19.1 Which sources need it

`attrs.release` on a source: `"consent"` (the default) or `"open"`, for a keeper who gives records to the police freely. An open source needs no basis, and its records say `none`.

### 19.2 Consent

| Asked | How | Answer |
|---|---|---|
| a person | in an interview, with the standard question `campaign:topic.consent` about a source the player knows | at once |
| an organization | by request: "ask the organization" on the action itself. Offered for known organizations that own the source (`owned_by`), and those they are `part_of` | after `requestTimes.organization_consent` |

- **A person agrees** to what is in their `consentAuthority` or their `offers`, unless their cooperation is too low or a `when` doesn't hold yet. In a `when`, evidence means records the player **showed them**. For anything else they say it isn't theirs to give.
- **An organization agrees** to what is in its `consentAuthority`, and otherwise wants a court order.
- **`offers` is the trap.** The records arrive as usual and show who consented. Nothing says that the person had no authority. Conditions see those records as `improper`, so a finding that lists the bases it accepts (`legalBasisIn`) won't count them.
- **Lines:** `"consents": [{ "source": "…", "text": "…" }]` in their interview text (§18.4), else the general lines `agrees`, `declines` and `not_theirs`.

### 19.3 Subpoenas and warrants

The player cites records they hold. The court answers after `requestTimes.subpoena` or `.warrant`, and only then does the records' own `processingTime` start. Two checks, in this order:

1. **Grounds.** At least `legal.justification.<kind>.minCitations` of the cited records must count. Plain lookups (registrations, licenses) don't. An action's `justification` conditions must hold for the cited records too. Otherwise: `insufficient`.
2. **Connection.** That many must also be about the target, or about something tied to it through links marked `connects` in the vocabulary (its owner, the place it covers, the whole that place is part of, what belongs to them). Employment doesn't connect, and neither does a mention in passing. Otherwise: `unconnected`.

Only ties the player knows about count, so a refusal never hints at a hidden one. A refusal gives the reason above and costs the time. Until the answer is due, the player sees only when it is due.

### 19.4 Emergencies

`exigent` works at once. It is justified if the target is tied to someone in `manifest.exigency` while that entry's `when` holds:

```json
"exigency": [{ "subject": "case-000:char.owner", "when": [{ "timeBefore": 2880 }] }]
```

A place is tied to whoever lives there, and also counts while someone in danger **is** there.

An unjustified claim works too, but its records are `improper`, like consent without authority. The player is never told.

**Going in takes a reason** (milestone 8f). To enter a place or search a vehicle in an emergency, the player cites at least `legal.justification.exigent.minCitations` record that is about it, by the same rule as a warrant's connection. A plain lookup such as a deed is not enough. Without one the action is refused before any time passes. No citation is needed where the player can see the tie: the missing person's own home or car. Pinging a phone takes none.

**The way there.** `reached_by` links a place to the one point everyone passes on the way. A record of someone passing there then counts as a record about the place. Any car that passed counts, so use it only where the road leads nowhere else.

### 19.5 Leave first, then go (milestone 8f)

Asking a court or an organization for something done on site (going in, searching, taking a thing) only files the request. The answer arrives in the inbox, and the leave then stands: the player does the action when they like, as often as they like. Leave for a place covers searching it and taking what is in it. A person's consent is given in an interview and works at once.

Open ground needs no leave: a place that isn't `"private": true` and isn't the premises of an organization (`located_at` it, or at what it is `part_of`).

### 19.6 For subsystem authors

- `reference: true` on an evidence spec: a plain lookup, never grounds.
- `aside: true` on a column: it names something the record isn't about (who reported it, an employer).
- `connects: true` on a link type: what belongs together for a court.

---

## 20. Business records and access logs (milestone 8a)

### 20.1 Business records (`business_records`)

A source lists the kinds it keeps in `attrs.keeps`. It has them for events **at the places it `covers`** and for events **its owner is an actor of** (a phone order, an email).

| Kind | Event | Payload |
|---|---|---|
| `dispensing` | `dispense` | `patient`, `prescriber`, `drug`, `quantity`, `payment` (`insurance` `cash` `card`), `pickup` (`counter` `drive_thru` `delivery`), `pharmacist?` |
| `shift` | `shift` | `employee`, `role`. As scheduled, from `t` to `tEnd`: it places nobody |
| `inventory_report`, `shrink_adjustment` | same name | `departments[]` |
| `maintenance_ticket` | same name | `item`, `status` (`open` `in_progress` `closed`) |
| `order` | `order` | `item`, `customer`, `deliverTo?`, `takenBy?`. `deliverTo` is plain text, or a place of the case, which the player then learns of |
| `email` | `email` | `to`, `subject`, `body?`. Sent by the first character actor. The business keeps it if its organization is an actor |

**Other kinds are data:** declare them (§14.7), and fill in the ordinary entries with `record_log` (§11.5).

**People are names here.** In these payloads a person is a character id, or plain text for someone who isn't in the case. The record shows the name either way, and nobody becomes known from it: otherwise one log would add hundreds of strangers to the player's lists. The player finds someone with "Find a person by name". After that, the record matches them.

Give a source its own retention with `attrs.retention` where the business keeps that kind for a different time (`staff_schedule`).

### 20.2 Access logs (`access_logs`)

One event type, `access`, with `{ system, action, user? }`: an alarm disarmed, a badge swiped, a login. An `access_log` source lists its `attrs.systems` and has every `access` event of those systems at the places it covers. The log shows `user`, or else the first character among the actors. A `source_outage` shows as a gap, as it does for cameras.

A log says whose **code** was used. If someone used another person's code, make the doer the actor and name the other in `user`.

---

## 21. Phones and location data (milestone 8b)

Two subsystems, because they answer different questions: `phone` says who was in touch, `location_data` says where a phone was. Both records come from the case's phone company: one source with `sourceType: "phone_carrier"`.

### 21.1 Phones and numbers

```json
{ "id": "case-000:phone.owner", "kind": "phone", "attrs": { "number": "555-0101" }, "links": [{ "rel": "owned_by", "to": "case-000:char.owner" }] }
```

- `owned_by` is whose name the number is in (the subscriber); `used_by` is who uses it, when that is someone else. `line: "business"` marks a business line. A phone in an organization's name never moves.
- **Leave the number out** unless it matters: one is drawn at bake. Every adult and organization without a phone gets one too, so a missing phone never shows who matters. Author a phone for anyone whose phone your data refers to.
- Records show numbers, never names. A number turns into "555-0101 (Toy Owner)" once the player has looked it up.

### 21.2 Calls and texts

| Event | Actors | Payload |
|---|---|---|
| `call` | the caller's phone, the other phone, and whoever spoke | `answered?` (`false` = a missed call), `instruction?` (your note; no record shows it) |
| `text` | the sender's phone, the other phone, and whoever wrote or read it | `content`: the wording |
| `messages_deleted` | the phone, and whoever did it | `thread_with`: the other phone |

- The order of the two phones matters: the first one called or wrote.
- **Call records** list calls and texts with time, numbers, minutes and result. A text's row doesn't support the event's facts: that it was sent isn't what it said.
- **Text wording** takes a warrant or consent and is kept for a much shorter time (`retention.text_wording`). After a deletion, that phone's earlier texts come back marked `deleted`, without wording. The other phone still has them.

### 21.3 Where phones are

Every place needs a cell tower: a `served_by` link to a source with `sourceType: "cell_tower"`, on the place itself or on what it is `part_of`. The tower's `name` is the area the player reads ("Bus depot area"). `homes` and `jobs` weigh how much of the town lives and works there.

**An area is all any record gives.** The player learns of the area's public places and has to find the right one. Mark homes and hideouts `"private": true`: an area never mentions those. Check each place in an area for a name that says too much.

- **Put the phone among the actors** of every event where its owner is somewhere, or the phone has an ordinary day instead. `case:check` warns about events that leave this open.
- **Left behind:** `phone_stationary` over `[t, tEnd]`, at the place it lies. A phone at home while its owner's car is elsewhere is a clue.
- **After a death** the phone stays where it was (§6.5).
- **Off:** `phone_off`, and `phone_on` if it comes back. A ping then gives the last area, and when.
- `cell_ping` puts a phone somewhere at a moment, and carries facts. Location records support only facts on these network events, not those of whatever else happened there.
- `lives_at` (character → place or tower) says where someone lives. Left out, an area is drawn, which can land on a telling one: set it for anyone whose records the player will read. `outOfArea: true` is for someone beyond every tower of the case.

**A tower dump** has every phone in the area, so a quiet area gives the answer away. Give such a tower a small `homes` weight rather than 0.

### 21.4 Consent

Someone who may consent has `{ "subsystem": "phone", "sourceIds": ["<their phone>"] }` in their `consentAuthority`. That covers calls, texts and locations. Asked about their own phone without it, they decline.

### 21.5 Saves

A save made before a case's data changed can't be continued. The player is told and can discard it.

---

## 22. Money, tickets and institutions (milestone 8c)

### 22.1 Accounts (`financial`)

```json
{ "id": "case-000:acct.bakery", "kind": "account", "attrs": { "type": "business", "balance": 412.5 }, "links": [{ "rel": "held_by", "to": "case-000:org.bakery" }] }
```

- `type`: `checking` (with its debit card), `savings`, `credit_card` or `business`.
- `balance` is what is on it **at T0**; what is owed on a credit card is below zero. `ending` is the last four digits.
- **Leave out what doesn't matter.** Every adult gets checking, savings and perhaps a credit card, and every organization a business account, so a missing account never shows who matters. Write an account only if your data refers to it or its balance counts.
- All of them are with one source of type `bank_records`.

### 22.2 Money events

| Event | Payload |
|---|---|
| `card_transaction` | `merchant`, `amount`, `channel?` (`in_person` by default, `phone`, `online`), `memo?` |
| `cash_deposit` | `amount`, `method` (`counter`, `atm`) |
| `account_transfer` | `direction` (`in`, `out`), `other`, `amount`, `automatic?`, `memo?` |

- Each lists **exactly one account** among its actors. Amounts are dollars, always above zero.
- A payment in person has a location, and lists whoever paid, with their phone. If someone else used the card, list them: a record says which account paid, never who held the card.
- `merchant` and `other` are an organization, a person, or plain text.
- A bank's counter is closed at night and on Sundays: use `atm` then.

**Records.** One request names a person or organization, takes a **subpoena**, and returns all their accounts: a `bank account` record for each (balance, when it was last used in the past 90 days) and a `bank transaction` for everything in the window. The shops on it, and where they are, become known. That an account was used supports no facts; the transaction does.

To react when the player has someone's bank records, match the records, not the request, which may be refused:

```json
{ "hasEvidenceMatching": { "category": "financial", "subtype": "account", "shows": "case-000:org.bakery" } }
```

`subtype` matters: a transaction on someone else's account also `shows` whoever it paid.

### 22.3 Tickets (`travel`)

| Event | Payload |
|---|---|
| `ticket_purchase` | `passenger`, `route`, `departs` (a time, notation allowed), `price`, `payment` (`card`, `cash`), `account?` |
| `bus_departure`, `bus_arrival` | `route` |

- **Every ticket has a name**, so that "no ticket in their name" means something.
- Location: the station. Actors: whoever stands at the counter, or nobody for a ticket bought online. `account` is the card that paid: the sale is then on that account's records too, so don't also write a `card_transaction`.
- Someone who travels needs a `bus_departure` and a `bus_arrival` (with a `tEnd`), with their phone, or it stays in town without them.
- A source of type `ticketing` keeps the sales and departures of the stations it `covers`, for `retention.ticketing`.
- The destination is a place like any other. If it is far from every tower, mark it `"outOfArea": true` and give it entries in the travel table.

Two actions, both without a legal basis: `check_tickets` (one person, every ticket in their name) and `pull_ticket_sales` (one source and a window: all tickets and departures). Passengers appear as names only, as in other business records (§20.1).

### 22.4 Institutions (`institutional`)

A source of type `institution_records` with `institution`: `hospital`, `jail`, `shelter` or `morgue`. `check_institutions` asks all of them about one person, at once and for free. `institution_stay` (actor: the person; payload `institution`, `status?`; `tEnd` if they left) is what they find. `status` is what the police would be told, never anything medical. It places nobody, so log how they got there.

Most answers are no. In `case-002`, the cyclist is found this way.

### 22.5 When nothing is found

Records come from events, so a check that finds nothing makes **no record**. The person's page says "Nothing on file (checked …)", and the player can't put it on the timeline or show it to a court. **A finding can cite the check itself** (§27.4): that is how "no ticket, so they didn't leave town" is proven. Declare it on the fact as an absence. A condition can't ask for one before the report is filed; after that, `established` covers it.

## 23. Public records (milestone 8d)

The registers anyone may look in: deeds, businesses, professional licenses, courts, and any other public filing. No legal basis is needed, only time: 15 to 30 minutes a search (`actionTimes`).

A case that lists `public_records` needs exactly one source with `"sourceType": "public_records"`, in the case or its setting. Its `county` and `state` are those of places and addresses that have none of their own. One set of registers covers every county.

| Action | Searches by | Record |
|---|---|---|
| Search property records | owner (now or before) or address; county | `deed` |
| Search business registrations | business or owner | `business_registration` |
| Check professional licenses | name | `professional_license` |
| Search court filings | name | `court_filing` |
| Search other public filings | kind, words, time window | the declared kinds (§23.4) |

Searches go by whole words in any order, and `*` is any run of letters. More than `publicRecords.maxResults` matches return none of them.

**Names are names.** Records show people as text, and a search makes nobody known: people share names, and the player finds someone with "Find a person by name". A business is revealed with its place.

**What counts in court.** A deed, a registration and a license are plain lookups: they can't be cited. A court filing can.

### 23.1 Deeds

`deed_recorded`, no actors:

| Payload | Notes |
|---|---|
| `from?`, `to` | a character, an organization, or text as the deed has it (`"Estate of ..."`) |
| `how` | `sale` `inheritance` `gift` `transfer` |
| `price?` | dollars |
| what changed hands | a `property` (its `address`, `county`, `state`), a `place`, or an `address`. At least one |

- **A deed leads to the place.** With `place`, or a `property` with a `parcel_of` link to one, the player learns of the place and can go there. That can end a case early, so check what it skips.
- The latest deed is the owner's. Write the older ones too if the history matters.
- **Write the deeds of the people your story is about.** Otherwise they are drawn (§23.5), and a house bought by chance a few months before the crime looks like a clue.

### 23.2 Businesses and professions

- `business_filing`: actor, the organization, or a `name` for one that exists only on paper. `form` (`sole_proprietorship` `partnership` `llc` `corporation` `nonprofit`), `owners`, `agent` (who takes its legal mail), `status` (`active` `dissolved`). A later filing changes only what it says.
- An `owns` link from a character to an organization puts them on its registration. `registeredAs` sets the form: give it when the business's name already says it ("... LLC"), and `none` for an office that isn't registered.
- **Recurring owners belong in the setting.** If one case writes the owner of a shared shop and another doesn't, the two name different people.
- `license_status_change`: actor, the holder. `{ status, reason?, profession? }`, `status` one of `active` `inactive` `expired` `suspended` `revoked`. Give the character a `profession` attribute, and an active license from long before is added by itself.

### 23.3 Courts

`court_filing`, no actors: `{ kind, filedBy, against?, about?, outcome? }`, `kind` one of `small_claims` `civil` `eviction` `divorce` `protective_order` `probate` `bankruptcy`. It is open until its `tEnd`, and only then shows its outcome. Criminal cases come from `criminal_offense` events (§17.3) by themselves.

### 23.4 Other filings

Declare the kind (§14.7) with `"keptBy": "public"`, and fill in the ordinary ones with `record_log` (§11.5). Every case already has `lien`, `building_permit` and `council_minutes`. Those three are `reference` kinds.

### 23.5 What is there by itself

Made at bake from each person's own stream, so residents of a setting have the same in every case:

- **Homes.** A share of adults own theirs and have a deed. `housing` (`owns`, `rents`) decides it for a character; a deed you write to them replaces it.
- **Businesses.** Every organization that isn't `part_of` another is registered. Where nobody `owns` it, someone from town is made to.
- **Professions.** Whoever has a `profession`, or a role in `licensedRoles` on a work schedule. The `dispensing` generator's prescribers have one.
- **Courts.** Old cases for a share of background people. The case's own people have only what you write.

## 24. Social media, tips and the canvass (milestone 8e)

### 24.1 The tip line (`tips`)

A case that lists `tips` needs exactly one source with `"sourceType": "tip_line"` and a `number`, in the case or its setting.

```json
{ "id": "case-000:evt.neighbor_tip", "t": "D1 18:30", "duration": "3m", "type": "tip_call",
  "actors": ["case-000:char.neighbor", "case-000:phone.neighbor"],
  "payload": { "claim": "{case-000:org.bakery|The bakery}'s van went down Main Street in the middle of the night." },
  "conveys": ["case-000:fact.neighbor_saw_van"], "tags": ["coincidental"] }
```

- The tip is in the player's inbox when the call ends, without being asked for: the caller's number, the `name` they give (if any) and their words.
- **Write tips as scheduled changes or behavior rules**, so that they can depend on what happened (an appeal, a threat).
- `claim` uses the `{id|words}` tokens of interview text (§18.4). Anyone named in it becomes known to the player, so leave out a name that would skip a step. `{time}` and `{day}` mean nothing here.
- `conveys` lists the facts they claim. The caller must know each by then. Someone who **lies** has the false fact with `"belief": "false", "asserts": true`, and it counts against `noise.maliciousTips`.
- A tip can't be cited to a court, and nothing on it says whether it is true. What the caller says in an interview can be cited, so give them lines.
- The call is on the caller's phone records, to the line's number.
- "Until results arrive" waits for requests only, never for tips.

**Ordinary tips** come from a `tip_line` generator:

```json
{ "id": "case-000:gen.tips", "type": "tip_line", "window": { "from": "D1 08:00", "to": "D3 08:00" },
  "about": ["case-000:veh.van"], "perDay": 2, "places": ["case-000:loc.main_street"] }
```

| Field | Notes |
|---|---|
| `about` | whom or what the public already knows is being looked for |
| `perDay` | calls on an average day without an appeal |
| `places` | where callers may have seen a car. Only places with background traffic give any |

They are vague, or describe a background car that really went by, so no camera contradicts them. They never claim to have seen whoever is missing. The words are in world rules `background.tips`.

### 24.2 Appeals (`media`)

The player asks the public about a known person or vehicle. For `tips.appealMinutes`, `tips.appealTimes` as many ordinary calls come in, and about that. A second appeal starts the time again and doesn't add up. It logs a `public_appeal` (payload `about`); a case can log one of its own.

Somebody the story has come forward after an appeal is a behavior rule on `{ "actionTaken": { "id": "campaign:act.media_appeal" } }`, with a `tip_call`.

### 24.3 The canvass (`canvass`)

The player goes from door to door at a known place. Everyone who lives or works there and is in answers; there is no luck in it.

| Name | On | Meaning |
|---|---|---|
| `doors` | a location | how many households are tried. The case's own people there count, and ordinary people are made for the rest at bake |
| `lives_at` | a character | lives there, or in a part of it |
| `lives_near` | a character | lives next to this private home |
| `outOfSight` | a source | a visit doesn't show it, a canvass does (a doorbell camera) |
| `spokenAs` | a location | how people say the place in a sentence ("the road by the mill"), for ordinary tips and neighbors |

- At an area (a street, an apartment complex) `doors` are the homes there. At somebody's home marked `"private": true` they are the neighbors', and the household isn't asked.
- Each is asked what they know about the place, as in an interview: stance, lies and lines work the same, and an interview later carries on from there. What they `volunteer` about it, or say `if_asked` about the place, comes out. The rest needs an interview.
- People who are out, dead, away (`unreachable`) or unwilling (`refuses`) don't answer. The player learns how many didn't, never who or why.
- A few ordinary neighbors saw a background car go by (world rules `background.canvass`).
- Answers are `statement` records, like an interview's.

### 24.4 Social media (`social`)

A platform is a source with `"sourceType": "social_platform"` and a `popularity` (share of people with an account). There can be several. Everyone gets accounts at bake; write the ones your story uses:

```json
{ "id": "case-000:social.employee", "kind": "social_account",
  "attrs": { "handle": "rolls_and_wheels", "shownName": "T. Employee", "privacy": "public" },
  "links": [{ "rel": "owned_by", "to": "case-000:char.employee" }, { "rel": "on_platform", "to": "case-000:src.chatter" },
            { "rel": "connected_to", "to": "case-000:social.neighbor" }] }
```

`handle` and `shownName` are drawn if left out. A shown name is only text: nothing public says whose an account is.

| Event | Actors | Payload |
|---|---|---|
| `social_post` | the account, and whoever posts | `text`, `photo` (what it shows, in words), `repost_of` or `reply_to` (an earlier post), `place` (where it is tagged), `audience: "connections"` |
| `posts_deleted` | the account, and whoever does it | `posts`: the events |

| Action | Basis | Record |
|---|---|---|
| Find accounts | none | `profile`: handle, name shown, connections |
| View an account's posts | none | `post`. None if the account is private |
| Search public posts | none | `post`. More than `social.maxPosts` matches list none |
| Request account records | consent or warrant | `holder`, and every `post` with its state: public, connections, deleted |

- **A deleted post** is gone from public view. Whoever shared it still shows its wording, and the platform still has it.
- Consent is the account's own: list it in `consentAuthority` with `"subsystem": "social"` for someone who may be asked.
- A post is also a record of when it was posted, with its event's facts.

**Ordinary posts** (wording: anyone may post any of them, also the people in a case, so nothing about the writer's family, job or pets, the season or the crime) come from one `social_life` generator with only a `window`. Like `phone_life` it is made on request. After T0 the case's own people post only what the story says. The words are in world rules `background.social`.

---

## 25. Physical evidence, searches and arrests (milestone 8f)

### 25.1 What a look shows, and what takes more

| The player | Sees |
|---|---|
| visits a place | what lies in plain view. Of a private place, only the outside: cars and cameras |
| enters a private place | the people there, things in plain view, and the signs events left |
| searches a place | all that, and what takes a search. Takes every object and phone found |
| searches a vehicle | what is `inside` it, and takes it |
| collects an item | takes that one thing |

| Name | On | Meaning |
|---|---|---|
| `needsSearch` | an object or phone | nobody notices it without a search (blood on a dark stair) |
| `inside` | object or phone → vehicle | in its glovebox or trunk. It is wherever the car is, so it needs no `initialLocation`; give a phone one for the log |
| `came_from` | object → person, vehicle, phone or object | what a trace comes from. **Hidden**, and only the lab finds out |
| `part_of`, `private` | a location | as before (§5.1). Visiting a private place or an area doesn't show its parts |

Never put in a thing's `name` or `description` what only the lab, or opening it, would tell. "Blood traces", not "Daniel's blood".

### 25.2 What events leave behind

```json
{ "id": "case-000:evt.employee_hides_key", "t": -365, "type": "taken",
  "actors": ["case-000:char.employee", "case-000:obj.spare_key", "case-000:phone.employee"], "location": "case-000:loc.employee_home",
  "payload": { "scene": "Muddy shoes by the door, and a drawer left half open.", "condition": "Under the socks in the top drawer" },
  "tags": ["core"], "facts": ["case-000:fact.employee_took_van"] }
```

| Payload | On | Shown |
|---|---|---|
| `scene` | an event at a place | to whoever enters or searches it, as a `scene` record. It supports the event's facts |
| `condition` | an event with the thing among its actors | on the `item` record, once the police have it: how it was found |
| `contents` | the same | what a document says |

An event's `condition` and `contents` are about its objects, or about its phone if it names no object. The last one written before the thing is found counts.

**Finding a person.** Whoever is at a place when the player goes in is found, and becomes a `person` record: people the log or a relocation keeps there, and people at home at that hour, as for a canvass. `personFound` then holds. Use it for a rescue rather than `visited`.

### 25.3 The lab

- **A reference sample** comes from a person or a vehicle, by consent or warrant. A person always has authority over a sample of themselves.
- **Comparing** takes an object with `came_from`, and something of the same kind as what it came from: blood with people, a paint chip with cars. The result is `match`, `close_relative` (a parent, child or sibling of whoever it came from) or `no_match`. The lab is never wrong.
- A match supports the facts of the events the trace is an actor in. So make the trace an actor of the event that left it.
- What the police took without the right to is still theirs to compare, but the result is `improper` too, until they get it properly.

### 25.4 Consent

`consentAuthority` with `"subsystem": "physical"` lists places, things and vehicles someone may let the police into. Consent to a place covers what is in it. Two standard questions ask for it: a search or a thing, and a sample. Whoever agrees to a thing also says where it is. An organization is asked in writing, as for its records (§19.2).

### 25.5 Reading a phone

A phone the police hold gives its calls and texts, however old, under consent or a warrant. A thread deleted on that phone shows as deleted, as it does from the phone company (§21.2). Photos and app data aren't built.

### 25.6 Search units (`search_ops`)

`"terrain": "woods"` makes a location an area that units can be sent over: a name in world rules `search.chance`. Buildings in it are `part_of` it. Give it `reached_by`, so a visit to that point shows the player that the area is there.

- The player picks a kind of unit and the hours. The result comes to the inbox when they are over. World rules say how many of each kind can be out at once.
- **The chance is fixed at bake.** Each hour of one kind of unit in an area has its own draw, so reloading or doing something else first changes nothing. Hours add up, and another kind of unit has draws of its own.
- They find only what is there: buildings, things, vehicles, people in the open. A building is found without its contents, with a record saying whether anyone was there within `search.recentMinutes`. That record is about the building, so it can be cited to go in.
- Finding nothing is a record too, and says that it doesn't rule the area out.
- A building gets found before anyone knows whose it is, so its `name` must not say.

### 25.7 Arrests (`arrest`)

```json
"charges": [{ "charge": "Vehicle theft", "facts": ["case-000:fact.employee_took_van"] }]
```

- **The court** wants as many records about the person as for any warrant, and at least one that supports a fact in their `charges` and was properly obtained. A statement, a lookup and a mention in passing don't show what they did unless they support such a fact. For someone who runs a business, records about the business count. Otherwise the answer is `insufficient`, which is also the answer for someone with no `charges` at all.
- **Then they have to be found.** Someone `unreachable` can't be arrested: the note says so, and the player can try again later.
- **In custody**, what they would have done stops. Their later events are dropped, including those of their phone, car and accounts. Rules they `owner` neither fire nor land. They can always be interviewed, with the usual stance and refusals, and no longer answer a canvass.
- **What others do goes on.** If it depends on them, say so: make them the rule's `owner`, or give it `"unless": { "inCustody": "…" }`. `case:check` warns where one rule mixes both.
- A refused or pending request changes nothing in the world, and nobody hears of it.
- The player's arrest is an `actionTaken`, and `inCustody` is a condition, so others can react to it.

### 25.8 Records

| Subsystem | Records |
|---|---|
| `physical` | `scene`, `person`, `item`, `sample` (a plain lookup), `comparison` |
| `search_ops` | `area`, `building` |
| `arrest` | `arrest` (a plain lookup: it can't be grounds for anything) |

Each derives from a logged piece of police work (`police_entry`, `police_search`, `item_collected`, `sample_taken`, `lab_comparison`, `area_search`, `arrested`) and from the events it shows. The engine logs those. Never author them.

---

## 26. The board, the notebook and marks on records (milestone 9)

Three more places for the player to think (DESIGN §6.6). Like the timeline (§16) they are player state only: **case authors write nothing for them**, and nothing in them is checked against the truth or graded. The engine checks only that what the player names is known to them, or is a record they hold.

### 26.1 Marks on a record

Each held record can be flagged, given a note and given the player's own tags. `mark_record` replaces all three together.

- A tag is at most 40 characters. Spaces are tidied, and case doesn't tell two tags apart: the spelling first used is the one kept.
- `flagged` and `tags` filter the evidence browser (§15), and saved filters keep them.

### 26.2 The board

**Cards** (`b1`, `b2`…) have a place on the board in whole numbers and stand for one of:

| `ref.kind` | Names | |
|---|---|---|
| `entity` | `entity` | any person, place or thing the player knows |
| `record` | `evidence` | a held record |
| `event` | `entry` | a timeline entry |
| `text` | `text` | the player's own words, for someone or something with no page of its own |

Each thing is on the board once. Cards in the player's own words may repeat. A card added without `at` goes to the first free spot, row by row.

**Connections** (`l1`, `l2`…) are only ever drawn by the player:

| Field | |
|---|---|
| `from`, `to` | two different cards. They can have several connections |
| `label` | what connects them, in the player's words. May be empty |
| `arrow` | whether it points from `from` to `to` |
| `basis` | `evidence` (solid line) or `theory` (dashed line): the player's own judgment |
| `evidence` | the records cited. **At least one when the basis is `evidence`** |

- Removing a card removes its connections.
- Deleting a timeline entry that is on the board turns its card into one in the player's own words with the same text, so its connections stay.

**Records offered when connecting.** Once the player has picked two cards, `Session.recordsFor(a, b)` lists held records to cite, in time order and unranked:

- Two known things: the records that involve both, with how each one matched (the pivot, §15).
- A record's card: that record. A timeline entry's card: the records it cites.
- A card in the player's own words: nothing. The player searches.

This says only that a record names both. It never proposes a connection, and it offers nothing before the player picks two cards.

### 26.3 The notebook

Entries (`n1`, `n2`…) are a `question` or a `note`, with `text`, the known `entities` and held `evidence` they are about, and the game time they were written. A question with an `answer` is answered, and one without is open. Editing replaces the entry but keeps its time.

The tab also gathers every marked record, and the player's notes on people and things (§17.4), under one search box.

### 26.4 In a script

```json
{ "type": "mark_record", "evidence": "case-000:ev.r1_3", "marks": { "flagged": true, "notes": "…", "tags": ["van"] } }
{ "type": "board_add", "ref": { "kind": "entity", "entity": "case-000:veh.van" } }
{ "type": "board_add", "ref": { "kind": "text", "text": "…" }, "at": { "x": 240, "y": 40 } }
{ "type": "board_edit", "id": "b2", "at": { "x": 480, "y": 40 } }
{ "type": "board_connect", "edge": { "from": "b1", "to": "b2", "label": "…", "arrow": true, "basis": "theory" } }
{ "type": "board_edit_connection", "id": "l1", "edge": { "from": "b1", "to": "b2", "basis": "evidence", "evidence": ["case-000:ev.r1_3"] } }
{ "type": "board_disconnect", "id": "l1" }
{ "type": "board_remove", "id": "b2" }
{ "type": "notebook_add", "entry": { "kind": "question", "text": "…", "entities": ["case-000:veh.van"] } }
{ "type": "notebook_edit", "id": "n1", "entry": { "kind": "question", "text": "…", "answer": "…" } }
{ "type": "notebook_delete", "id": "n1" }
```

Edits to a connection or an entry replace the whole of it, so anything left out is gone.

### 26.5 For engine contributors

- Models are in `engine/model/board.ts` and `engine/model/notebook.ts`, the logic in `engine/player/board.ts` and `engine/player/notebook.ts` (fenced like the timeline), and the commands in `engine/runtime/workspace.ts`.
- **Workspace commands share, they don't copy.** The new state reuses the old one's `world` and its unchanged records, and the Session reuses its frozen copies of them. A full case holds thousands of records, and copying them made each drag of a card slow. Never change a state in place: the copy someone else holds would change with it.

---

## 27. Findings, the report and the debrief (milestone 10)

The player states what they concluded, cites what shows it, and files a report (DESIGN §6.7). The engine grades each finding, picks the ending and gives a debrief that hints without spoiling.

**What a case writes:**

| What | Where | Section |
|---|---|---|
| How each critical fact can be stated | `charges` on a character, or `claims` on the fact | §27.2, §27.3 |
| What a check that finds nothing shows | `absences` on the fact | §27.4 |
| The case's own questions, and what the player reads at the end | `report.questions` and `outcomes[].text` in the manifest | §27.5 |
| What the debrief may hint | `hints` in `text/` | §27.6 |

### 27.1 Sentences

A finding is one of the shared sentences with its blanks filled. The list is in world rules (`assessment.sentences`) and is **the same in every case**, so it tells the player nothing about this one. Blanks are filled only from what the player knows.

| `id` | Sentence | Its matter |
|---|---|---|
| `accused` | {who} committed this crime: {offense}. | `offense` |
| `went_missing` | {who} went missing {how: `by_choice`, `not_by_choice`}. | `who` |
| `kept_at` | After going missing, {what} was kept at {where}. | `what` |
| `was_at` | {who} was at {where}, around {when}. | `who` |
| `took` | {who} took {what} from {from}, around {when}. | `what` |
| `moved` | {who} moved {what} to {to}, around {when}. | `what` |
| `searched` | {who} searched {where}, around {when}. | `where` |
| `demanded_money` | {who} demanded money from {whom}. | none |
| `forced` | {who} forced {whom} to take part in a crime. | `whom` |
| `meant_harm` | {who} meant to kill or badly hurt {whom}. | `whom` |
| `killed` | {who} killed {whom}. | `whom` |
| `hit_with_vehicle` | {whom} was hit by {vehicle}, driven by {who}. | `whom` |
| `no_part` | {who} had no part in the crime. | `who` |

The **matter** is what a finding is about, whether or not it is right. "Ann took the van" and "Ben took the van" are about one matter, so a report that has either has touched it. It decides the count of what is missing (§27.5).

If no sentence can say something your case turns on, add one to world rules. It has to make sense in other cases too.

| Field of a sentence | Notes |
|---|---|
| `label`, `text` | what the player picks it by, and the sentence with each blank as `{key}` |
| `blanks` | `entity` (with `kinds`, and `many` if several can be named), `time`, `choice` (with `options`) or `offense` |
| `matter` | the blank that says what it is about. Without one, the sentence alone decides |
| `records` | how many records have to show it. 1, or 2 for an accusation |
| `pointerKinds` | how many kinds of record that only point to a fact show it together: 2, or 3 for an accusation. A kind is a category (`cctv`, `vehicles`, `phone`…) |
| `testimonyAlone` | whether what people say is enough. `false` for an accusation, otherwise `true` |
| `clears` | it clears someone. One about a person the case says nothing about is left out of the overall line |

### 27.2 Accusations

`charges` (§25.7) already say who did what, so an accusation needs nothing more. The finding is right if the person has that charge, and proven if **every** fact of the charge is shown.

- The offense must be on the shared list (`assessment.offenses`). Each has a line that says what it covers, which the player sees.
- Someone with no such charge is wrongly accused, however close it is. If two offenses fit what a person did, give them both charges, or add a claim.

### 27.3 Claims

```json
{
  "id": "case-000:fact.employee_took_van", "statement": "…", "truth": true, "importance": "critical",
  "claims": [{
    "sentence": "took",
    "answers": {
      "who": ["case-000:char.employee"],
      "what": ["case-000:veh.van"],
      "from": ["case-000:loc.bakery"],
      "when": { "at": "D0 00:05" }
    }
  }]
}
```

- Every blank needs an answer. Lists hold **all accepted answers**, and everything the player names must be among them: for a `many` blank, naming one of two culprits is right, and adding an innocent person makes it wrong.
- A place takes only what you list. Add the places around it if they should count too.
- A time is `{ "at" }` or `{ "from", "to" }`. The player is right within `timeTolerance` (2 hours) of it.
- A fact can have several claims. Two facts can't claim the same thing.
- **Every critical fact needs a way to be stated**: a claim, or a place in somebody's charges. `case:check` refuses the case otherwise.

### 27.4 Absences

Some facts are shown by what isn't there. Nothing makes a record of it, so the player cites the check.

```json
"absences": [{
  "action": "campaign:act.check_tickets",
  "target": "case-000:char.neighbor",
  "during": { "from": "D-1 20:00", "to": "D0 07:00" }
}]
```

| Field | Notes |
|---|---|
| `action`, `target` | the check, and what it was aimed at |
| `during` | optional: only this stretch has to be empty, and the check has to cover it. Without it, the check must bring in nothing at all |
| `of` | optional `{ subtype?, data? }`: only records like this count as something found |
| `pointsOnly` | `true` if finding nothing only points to the fact (§6.1). It counts as the kind its action belongs to |

A check with something overwritten in the stretch that matters shows nothing, since what was lost could have been it. One that was obtained improperly doesn't count.

If your own log has a ticket in that stretch, no player can ever show the fact this way. `case:solve` makes the check and tells you (§12.5).

The player can cite any answered check, with how many records it brought in. The form never says which ones mean something.

### 27.5 Filing, grading and endings

**Filing** is final. An open case then runs on to the time limit without the player: nothing reaches them any more, and whatever was going to happen does. The player is told so before they confirm. If the case closed by itself first, the report can still be filed from what they hold (§7.5).

**Each finding** is *supported* or *unsupported*. A record shows a fact if it derives from an event that establishes it, as in `establishesFact` (§10). A record among the fact's `pointers` only points to it (§6.1).

**Enough proof** means all of this:

- For each fact the finding states: one record that shows it, or pointers of `pointerKinds` different kinds. Three pictures of the same truck are one kind.
- At least `records` records in all, whether they show it or point to it.
- For an accusation, not only what people say.

Two records of the very same thing count once, and improperly obtained ones not at all. Two statements one person made about the same event count as one record, for everything they said. The player is never told why one is unsupported. Hint and ending conditions can ask (`reported.reason`):

| Reason | The finding is |
|---|---|
| `wrong` | not what happened |
| `untracked` | about someone's innocence, and the case says nothing about them |
| `uncited` | right, with nothing cited |
| `unrelated` | right, but nothing cited shows it |
| `improper` | right, and the records would do if they had been obtained properly |
| `too_few` | right, with less proof than the sentence takes |
| `only_points` | right, but what was cited only points to it, and too few kinds do |
| `testimony_only` | right, with only people's word for something that takes more |

**Missing** counts the critical facts whose matter the report doesn't touch. A wrong finding about a matter touches it, so the count can't tell a wrong finding from an unproven one.

**The overall line** is a text from world rules:

| Grade | When |
|---|---|
| `well_supported` | everything is supported and nothing is missing |
| `unproven` | nothing is wrong, and some of it is supported |
| `luck` | nothing is wrong, and none of it is supported |
| `partly` | some of it is wrong, or it is all supported but something is missing |
| `not_borne_out` | all of it is wrong |
| `nothing` | there is nothing in it to grade |

**Endings** ask what the report proved with `established`:

```json
{ "id": "case-002:outcome.driver_identified", "label": "Driver identified", "text": "…", "priority": 10, "terminal": false,
  "trigger": { "established": "case-002:fact.driver_was_driving" } }
```

- `text` says how the case ended and no more. It doesn't explain what happened, name a culprit the player may not have found, or say what would have been better.
- `label` is yours. The player never sees it.
- `report.questions` are shown above the report from the start ("Who hit the cyclist?"). They may name only what is known at T0, and shouldn't assume something the player has yet to find out.

### 27.6 Hints

```json
{ "hints": [{
  "text": "A camera near the bakery keeps footage for two days only. Nobody asked for it in time.",
  "when": { "requestNote": { "code": "overwritten" } },
  "priority": 70,
  "note": "never shown to the player"
}] }
```

The debrief shows the texts of all hints whose `when` holds, highest priority first, at most `maxHints` (6). World rules have shared ones about procedure (improper records, overwritten footage, refused requests, testimony alone), with priorities from 40 to 95. Write yours for what only this case can say, between about 60 and 85.

**A hint names the kind of step, never what it would have revealed:**

| Write | Don't write |
|---|---|
| "Someone close to the victim had more to tell you." | "Their sister had an envelope." |
| "Nobody's bank records were ever asked for." | "The payments lead to the owner." |

**`case:check` refuses** a hint, ending or question that names a person, place, plate, number or handle the player may not know: one that isn't `knownAtStart`, and that its own condition doesn't require them to know (`knowsEntity`, `personFound`, `visited`, an action's `target`…). It only finds names. Whether a text gives something away in other words is for you to judge.

### 27.7 In a script

```json
{ "type": "finding_add", "finding": {
  "sentence": "took",
  "answers": { "who": ["case-000:char.employee"], "what": ["case-000:veh.van"], "from": ["case-000:loc.bakery"], "when": -415 },
  "evidence": ["case-000:ev.r1_3"], "checks": [2], "reasoning": "…", "inReport": true } }
{ "type": "finding_edit", "id": "f1", "finding": { … } }
{ "type": "finding_delete", "id": "f1" }
{ "type": "file_report" }
```

`checks` are numbers in the action log, counted from 0. `against` lists records that speak against the finding: the player's own warning, not graded. Without `inReport` a finding is a theory. `case:run` prints the ending, the grades and the hints, and with `--god` the reasons and the established facts.

### 27.8 For engine contributors

- Models: `engine/model/finding.ts` and `grade.ts`. What the player writes: `engine/player/report.ts` (fenced like the timeline). Grading: `engine/assessment/grade.ts` and `debrief.ts`, pure functions of the case and the state.
- `assessmentOf` is hidden: reasons, matters and established facts never leave the engine. The UI gets `Session.debrief()`, and the snapshot's `ended` without the outcome's id.
- An evidence kind that is somebody's word says so on its spec (`testimony: true`).
- `established` is what later cases will build on (DESIGN §11.4).
- **When someone is found, the events already on their way that involve them are dropped** (`Sim.find`), as for an arrest. Rules and scheduled changes are not: give them `unless` or `when` with `personFound`.
