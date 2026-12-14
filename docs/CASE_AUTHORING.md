# Case authoring guide

How to write a case for The Missing as data. This guide grows with the engine. Each section says which milestone added it, and which parts the engine only validates so far rather than runs.

The worked example throughout is the toy case in `cases/case-000/` ("The Borrowed Van"). It is a test fixture with placeholder content, not a playable case.

Check a case at any time:

```
npm run case:check -- cases/case-000
```

This loads every file, validates it against the schemas and runs the cross-reference checks, then **bakes** the world (authored events plus background generators, §11) and runs the world-consistency validators (§12). It reports each problem as `file: path: message`, for example `truth/events.json: events[3].actors[0]: Unknown entity "case-000:char.ghost"`.

```
npm run case:check -- cases/case-000 --seeds 20     # also bake and validate 20 other seeds
npm run case:check -- cases/case-000 --out build/   # write build/case-000/baked.json to read the baked log
```

The summary shows how many events each generator made (and the average per hour, for tuning volume), how many generated vehicles recur, the bake hash, and any event types the engine doesn't know (§6.2), so typos stand out.

> Status (milestone 2): schemas, the Condition language, ids, time, the case loader and its integrity checks, the travel table, the vehicle traffic generator, baking, and the physical, knowledge and noise-budget validators. Runtime behavior (clock, actions, rule firing) starts at milestone 3, and evidence projection at milestone 4.

---

## 1. Package layout

```
cases/<case-id>/
  manifest.json          id, title, briefing, time limit, subsystems, counters, noise, outcomes, campaign links
  world/                 { "entities": [...], "characters": [...], "travel": [...] }
  truth/                 { "events": [...], "facts": [...] }
  knowledge/             { "knowledge": [ { "character": ..., "entries": [...] } ] }
  behaviors/             { "rules": [...], "schedule": [...] }
  actions/               { "actions": [...] }
  overrides/             { "overrides": [...] }
  generators/            { "generators": [...] }
  text/                  (loaded from milestone 7; files here are listed as "not loaded yet")
```

- Every data file is a JSON object. Its keys are the collections its folder may hold, and each value is an array. Split collections across as many files as you like: all `.json` files in a folder, subfolders included, are merged in path order.
- Any other key, or any file outside these folders, is an error.
- Every object is **strict**: an unknown or misspelled field is an error, not something silently ignored.
- Campaign-level defaults live in `rules/world-rules.json` (see §9).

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
| `src` | record source (camera, plate reader, records system) | `topic` | interview topic (milestone 7) |
| | | `gen` | background generator (§11) |

Rules the loader enforces:

- Everything a case **defines** uses the case's own namespace (`case-000:...`).
- A case may **reference** its own ids and campaign ids, never another case's ids.
- The only campaign ids a case can reference today are flags it declares in `manifest.campaign.imports`. Other campaign data arrives with the campaign layer (milestone 13).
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

Debug output writes times as offsets from T0: `T-0d 06:55` is 6 h 55 min before T0, not a clock time.

A readable calendar notation for authoring (e.g. `"D-1 23:30"`) is planned for milestone 3b, when the Case 001 timeline is translated. Until then, use minutes.

---

## 4. manifest.json

| Field | Type | Notes |
|---|---|---|
| `schemaVersion` | `1` | |
| `id` | case namespace | `"case-000"`. All ids the case defines must use it |
| `title`, `briefing` | string | |
| `timeLimit` | Duration > 0 | minutes from T0 until the clock runs out |
| `t0Calendar` | ISO local datetime | when T0 is on the calendar, e.g. `"2026-03-10T07:00"`. **Required if the case has generators**: they follow the time of day and the day of the week. Otherwise optional, display only |
| `seed` | string, optional | the bake seed (§11). Defaults to the case id. Fixed per case: every player gets the same world |
| `subsystems` | slug[] (≥ 1) | evidence subsystems this case uses. Every action, consent authority and `hasEvidenceMatching.category` must name one of these |
| `counters` | CounterDef[] | see §8 |
| `noise` | NoiseSettings | overrides world-rules noise defaults (§9) |
| `outcomes` | OutcomeDef[] (≥ 1) | see §7.4 |
| `campaign.imports` | `campaign:flag.*`[] | flags this case may read with `campaignFlag` |
| `campaign.exports` | `campaign:flag.*`[] | flags this case may set at the end (milestone 13) |

---

## 5. world/: entities and characters

### 5.1 Entities

```json
{
  "id": "case-000:veh.van",
  "kind": "vehicle",
  "attrs": { "type": "van", "color": "white", "plate": "TOY-001" },
  "links": [{ "rel": "registered_to", "to": "case-000:org.bakery" }],
  "initialLocation": "case-000:loc.river_lot"
}
```

| Field | Type | Notes |
|---|---|---|
| `id` | entity id | kind prefix must match `kind` |
| `kind` | `location` `vehicle` `phone` `account` `organization` `object` `social_account` `property` `source` | characters go in `characters` |
| `attrs` | JSON object, default `{}` | free-form: plate, color, address, camera quality... |
| `links` | `{ rel, to }[]`, default `[]` | `rel` is a slug (`owns`, `employs`, `covers`...); `to` must exist |
| `initialLocation` | `loc` id, optional | where a movable entity is **at T0**. Afterwards it changes only through relocation effects (§7.3); conditions test it with `entityAt` |

**Vehicle attributes.** Use `plate`, `color` and `bodyType` (`sedan`, `pickup`, `van`...), the same keys generated vehicles get, so cameras and plate readers (milestone 4) treat authored and background vehicles alike. Plates must be unique across all vehicles, generated ones included.

**Sources** (`kind: "source"`, `src.` ids) are anything evidence comes from: cameras, plate readers, a pharmacy's dispensing system, a phone carrier. Characters can hold consent authority over them (§5.2).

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
| `consentAuthority` | `{ subsystem, sourceIds[] }[]` | records this character may lawfully consent to release (DESIGN §6.3). Consent from anyone else yields `improper` evidence (milestone 8) |

Behavior rules are not part of the character. They live in `behaviors/` and name the character as `owner`.

### 5.3 Travel table

```json
{ "travel": [{ "between": ["case-000:loc.main_street", "case-000:loc.river_lot"], "minutes": 6 }] }
```

- Symmetric: one entry covers both directions. Each pair at most once.
- `minutes` is the **fastest** way between the two places (usually driving). It's a lower bound: a slower trip (walking) is fine, a faster one is physically impossible and fails the physical-consistency check (§12).
- Pairs not listed take world rules `travel.defaultMinutes`. A place to itself is 0.
- Milestone 3 uses the same table for the player's travel.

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

### 6.2 World events

Everything the player can ever find derives from these. There are no standalone clues.

| Field | Type | Notes |
|---|---|---|
| `id` | `evt` id | |
| `t` | GameTime | start |
| `tEnd` | GameTime, optional | must be ≥ `t` |
| `type` | slug | generic: `vehicle_pass`, `call`, `transaction`, `access`, `entity_relocated`... |
| `actors` | entity ids, default `[]` | |
| `location` | `loc` id, optional | |
| `payload` | JSON object, default `{}` | type-specific details |
| `tags` | ≥ 1 of `core` `conspiracy` `coincidental` `background` `red_herring` | |
| `facts` | `fact` ids, default `[]` | facts this event **establishes**. Must all be `truth: true`; false facts enter the world only through what characters say. Every character among the `actors` learns them (§6.3) |
| `conveys` | `fact` ids, default `[]` | facts **passed on** in this event (a call, a text, a conversation). At least one character actor must already know each fact, or be lying with it (`lieWith`); the other character actors learn it. Conveyed facts may be false: this is how a lie or a rumor spreads |

The loader sorts events by `t`, then by `id`.

**Event types.** `type` is free, but some generic types are registered with the engine. A registered type checks its `payload` and says which actors the event physically **places** where, which the physical-consistency check uses:

| Presence | Means | Registered types |
|---|---|---|
| colocated | every actor is at `location` during `[t, tEnd]` | `vehicle_pass` (payload `{ vehicle, direction? }`; `vehicle` must also be an actor), `vehicle_parked`, `sighting` |
| movement | actors are at `payload.from` at `t` and at `location` at `tEnd` | `trip` (`{ from, mode? }`), `entity_relocated` (`{ entity, from? }`; `entity` must also be an actor) |
| remote | actors aren't placed (they may be anywhere) | `call`, `text` |

- Unregistered types are allowed and treated as **colocated**. `case:check` lists them.
- Only characters, vehicles, phones and objects are placed. Organizations, accounts and sources have no position.
- Presence is never inferred from links. A phone is placed only by events it's an actor in, so a phone can sit at home while its owner's car is on a plate reader.
- `vehicle_pass` payloads hold the vehicle id only. Plate, color and body type come from the vehicle entity, so every record of the pass agrees.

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
| `distortion` | JSON object, optional | how the memory is off, e.g. `{ "timeOffsetMinutes": 20 }` (an honest mistake) |
| `disclosure.default` | `volunteer` `if_asked` `if_pressed` `if_confronted` `never` | |
| `disclosure.unlockedBy` | Condition[], optional | any one of these unlocks the truth |
| `disclosure.lieWith` | `fact` id, optional | a **false** fact asserted instead until unlocked (a deliberate lie) |
| `disclosure.topics` | `topic` ids, optional | only disclosed when asked about one of these topics. Interview semantics: milestone 7 |

**Every knowledge entry needs a source in the event log** (knowledge consistency, §12). A character has a fact from the earliest of:

- an event that establishes it (`facts`) with the character among its `actors` (they took part or saw it), or
- an event that `conveys` it with the character among its actors, where another actor already had it or is lying with it.

A false fact can only arrive through `conveys`. A `lieWith` fact needs no source: the liar asserts it without believing it. The bake records each entry's earliest time (`knownFrom`); interviews (milestone 7) use it so a character never discloses something before it happened.

In case-000, the owner's secret `owner_behind_on_rent` is sourced by a `letter_received` event a week before T0.

---

## 7. behaviors/, actions/, outcomes

The engine validates all of these now. They start running at milestone 3.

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
| `once` | boolean, default `true` | |
| `delay` | Duration, default `0` | effects happen this long after the trigger becomes true |
| `effects` | Effect[] (≥ 1) | §7.3 |

**Escalation chains** are rules gated on earlier rules: `{ "ruleFired": { "id": "...", "before": 1440 } }`. In case-000, `rule.van_sold` only fires if `rule.employee_moves_van` fired before T+24h.

**Conditional counter changes** are rules too: trigger on the action plus whatever condition applies, then use an `adjustCounter` effect. For example, "+1 suspicion if the player interviews X without holding a contradicting record" is a rule whose trigger combines `actionTaken` with `not` + `hasEvidenceMatching`.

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
| `relocateEntity` | `entity`, `to` (`loc`) | moves an entity. Pair it with an `appendEvents` `entity_relocated` event (`location` = where it ends up, `payload.from` = where it was) so the move can show up in evidence |
| `shiftScheduled` | `target` (`sched` id), `by` (minutes, ≠ 0; negative = earlier) | reschedules a scheduled change |

An **EventTemplate** is a world event without `t`/`tEnd`. Instead it has `offset` (default 0) and an optional `duration`, both measured from when the effect fires. Template ids are real event ids: they count toward uniqueness, and conditions can reference them (`eventOccurred`).

### 7.4 Actions

```json
{
  "id": "case-000:act.request_footage",
  "label": "Request camera footage",
  "subsystem": "cctv",
  "timeCost": 15,
  "processingTime": 120,
  "target": { "kinds": ["source"] },
  "authorization": { "kinds": ["consent", "subpoena"], "justification": [{ "actionTaken": "case-000:act.interview" }] },
  "availability": [{ "timeBefore": 2880 }],
  "resolve": "cctv_pull"
}
```

| Field | Type | Notes |
|---|---|---|
| `label` | string | |
| `subsystem` | slug | must be in `manifest.subsystems` |
| `timeCost` | Duration | player time consumed |
| `processingTime` | Duration, optional | async: results arrive in the inbox later |
| `target` | `{ kinds: EntityKind[] }`, optional | actions are generic; the target (who, where) is chosen when the player acts. Conditions match it with `actionTaken.target` |
| `prerequisites` | Condition[] | all must hold for the action to be offered |
| `authorization` | `{ kinds, justification }`, optional | legal bases (`none` `consent` `subpoena` `warrant` `exigent`) and what cited evidence must satisfy (milestone 8) |
| `availability` | Condition[] | e.g. retention window not expired |
| `effects` | `{ counter, delta }[]` | unconditional counter changes. Use a behavior rule for conditional ones |
| `resolve` | slug | subsystem resolver key |

For milestone 1, actions live in the case. From milestone 4, generic actions will move to campaign-level `rules/actions/`, and cases will keep only bespoke ones.

### 7.5 Outcomes (in manifest.json)

| Field | Type | Notes |
|---|---|---|
| `id` | `outcome` id | |
| `label` | string | |
| `trigger` | Condition | can test the clock, counters, world events, player state |
| `priority` | int, unique | checked from highest to lowest; the first match wins |
| `terminal` | boolean | ends the case immediately (fail states) |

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
| `requestTimes` | `{ requestType: minutes }`: how long records requests take |
| `legal.justification` | `{ subpoena / warrant / ...: { minCitations } }` |
| `travel.defaultMinutes` | travel time when no distance-table entry exists |
| `reliability` | `{ sourceType: 0–1 }` |
| `noise` | default noise budget (DESIGN §6.0). A case's `manifest.noise` values take precedence; `backgroundVolume` merges per subsystem |
| `background.trafficProfiles` | named hourly rates for traffic generators: `{ weekday: [24 values], weekend?: [24 values] }`, vehicles per hour from 00:00 to 23:00 |
| `background.vehicles` | the town's background fleet: `bodyTypes` and `colors` (`{ value, weight }`), `platePattern` (`L` = letter, `D` = digit, e.g. `LLL-DDDD`), `fleet` classes (`{ count, weight }`: each vehicle's relative chance of being the one that passes) and `minRepassMinutes`. **Placeholder catalog** until milestone 11 |

A case changes these only through `overrides/`, and **every override needs an in-world reason**:

```json
{ "rule": "retention.cctv_budget_recorder", "value": 2880, "reason": "The bakery's camera records to a cheap unit that keeps only two days of footage." }
```

`rule` is a dot path into world rules. Overridable sections: `retention`, `requestTimes`, `legal`, `travel`, `reliability`, `noise`, `background`. The engine re-validates the rules after applying overrides, so an invalid value (such as a negative retention) is reported.

---

## 10. The Condition language

Every condition is an object with **exactly one operator key**. Conditions appear in prerequisites, availability, justification, disclosure unlocks, rule triggers, schedule guards and outcome triggers.

| Operator | Operand | True when |
|---|---|---|
| `hasEvidence` | `ev` id | the player holds that evidence item |
| `hasEvidenceMatching` | `{ establishesFact?, derivedFromEvent?, category?, legalBasisIn? }` (at least one) | the player holds any item matching all given fields. Use this instead of `hasEvidence` in authored data, since evidence ids are created when records are pulled |
| `knowsEntity` | entity id | the player knows the entity exists |
| `visited` | `loc` id | the player has visited the location |
| `timeBefore` | GameTime | now < t |
| `timeAfter` | GameTime | now ≥ t |
| `counterAtLeast` | `[ctr id, n]` | counter ≥ n |
| `counterBelow` | `[ctr id, n]` | counter < n |
| `eventOccurred` | `evt` id, or `{ id, before?, after? }` | the event has happened (baked or appended), optionally within the window |
| `ruleFired` | `rule` id, or `{ id, before?, after? }` | the rule has fired, optionally within the window |
| `actionTaken` | `act` id, or `{ id, target?, before?, after?, minCount? }` | the player took the action (against `target`, within the window, at least `minCount` times; default 1) |
| `entityAt` | `[entity id, loc id]` | the entity is currently at the location (after relocations) |
| `campaignFlag` | `campaign:flag.*` (must be imported) | the flag was set by an earlier case. Always false in a standalone case |
| `all` | Condition[] (≥ 1) | every condition holds |
| `any` | Condition[] (≥ 1) | at least one holds |
| `not` | Condition | the condition does not hold |

**Windows:** `before` is exclusive and `after` is inclusive, so `{ "before": 720 }` means "strictly before T+12h".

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

Not yet expressible (planned):

- interview-stance thresholds (milestone 7, likely per-character stance counters)
- conditions on submitted findings (milestone 10)

---

## 11. Generators and baking

Background activity is world events too (DESIGN §4), generated from a few lines of config so the volume stays consistent with the simulation. `case:check` and the game **bake** the world: authored events plus everything the generators produce, in one log sorted by time, then id.

- **Seed.** `manifest.seed` (default: the case id). The same case and seed always bake the same world, on every platform. Other seeds are only for checking that any seed would be valid (`--seeds N`).
- **Generated ids** use the reserved `gen.` prefix: events `case-000:evt.gen.<generator slug>.NNNNNN`, vehicles `case-000:veh.gen.NNNN`. Errors in generated data point at the generator's config.
- Generated events are tagged `background` and establish no facts.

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
- **One shared fleet.** All traffic generators in a case draw from the town fleet in world rules, so the same car turns up at several cameras, and a few regulars pass often. A vehicle only passes a location if it could have got there from its previous pass under the travel table, so traffic is physically consistent by construction.
- **Each generator has its own random stream**, so adding a generator doesn't change another's pass times (though which car makes each pass can change).
- Only generated vehicles are used. Authored vehicles appear only in authored events for now (see the gaps below).

**Known gaps, planned:** named characters' vehicles in background traffic (routine-driven; otherwise a named car on camera is itself a tell), owners for background vehicles (registration lookup, milestone 4), parking-lot turnover and drive-thru traffic.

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
  - consent sources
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
- `ev` ids in conditions aren't checked yet (evidence ids are created at runtime), and neither are `topic` ids (interviews, milestone 7).

### 12.2 World consistency (milestone 2, on the baked log)

| Check | Fails when | Example message |
|---|---|---|
| physical | an entity is placed in two places at once, or moves between two places faster than the travel table allows; or its `initialLocation` can't be true at T0 | `case-000:char.employee can't be at case-000:loc.river_lot at T-0d 06:35 (…): it was at case-000:loc.bakery at T-0d 06:40 (…), and getting there takes at least 10 min (only 5 min between)` |
| physical (warning) | a vehicle or object's `initialLocation` differs from where the log last put it (people move around unlogged; things shouldn't) | `…'s initialLocation is …, but the log last puts it at … and nothing logged moves it` |
| knowledge | a knowledge entry has no source (§6.3), or a `conveys` event has nobody who knew the fact yet | `case-000:char.owner knows "…" but has no source: …` |
| noise | more deliberate lies (`lieWith`), witness inaccuracies (`distorted` beliefs) or red herrings (characters with caseRole `red_herring`) than the noise budget allows | `2 deliberate lies (knowledge with lieWith) but the budget is 1: …` |
| generated | a plate is used twice; generated data outside its generator's window | `Plate "TOY-001" is already used by case-000:veh.van` |

Errors fail the check; warnings are printed but don't. With `--seeds N`, errors from other seeds are prefixed `[seed …]`.

Still to come: provenance (evidence, milestone 4), evidence-level contradictions, red-herring fairness, solvability and the admissible path (DESIGN §10).

---

## 13. Engine boundaries (for engine contributors)

- `engine/` has no DOM, React or Node imports and no `Math.random`. It is checked by `engine/tsconfig.json` (no DOM lib, no Node types) and by ESLint.
- All randomness goes through `engine/rng/rng.ts`. Use `rng.fork("label")` to give each generator, subsystem or action its own independent stream.
- Bake paths (`engine/bake`, `engine/generators`, `engine/model/calendar.ts`, `engine/rng`) use only + − × ÷, comparisons and floor/round: no `Math.log/exp/pow/sqrt/sin…` and no `**` (ESLint-enforced). JS engines may round those differently, and the baked world must be identical in Node and in a webview. `tests/bake.test.ts` pins a golden hash.
- New generators go in `engine/generators/` and are registered in `registry.ts` (schema, load-time check, world-rule check, generate). New event types go in `engine/model/event-types.ts`.
- The baked case is hidden world data. Generated ids reveal what's background (`veh.gen.…`), so player-facing evidence (milestone 4) must show attributes such as plates, never raw entity ids.
- `ui/` (from milestone 4) may import only `engine/public.ts`, which exports no hidden data (ESLint-enforced). Evidence is split into `EvidenceView` (player-facing) and `EvidenceHidden` (`derivedFrom`, `relevance`, stored world-side).
