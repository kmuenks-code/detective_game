# THE MISSING — Technical Design Brief

> Audience: Claude Code (and future collaborators). This document translates the game design brief into an implementable architecture. When in doubt, the **Non-negotiable rules** section wins.
>
> Companion documents:
> - `CLAUDE.md`: short standing rules for every session.
> - `docs/cases/case-001-bible.md`: the full design of Case 001. It is a **requirements reference** for the engine. Its content is not built into the engine (see §8).

---

## 1. What we are building

A **text-first detective investigation game** with a polished, desk-style UI. The player is a detective working a case in a small, densely simulated fictional town under a limited in-game clock. The first case is a missing-person investigation, fully designed in `docs/cases/case-001-bible.md`.

The game is an **investigation simulator**, not a scripted story:

- Every case has a fixed **ground truth**: what happened, when, who was involved, who knows what, and why.
- The player obtains **evidence** through **investigative actions** that cost in-game time.
- Evidence is noisy: relevant, indirectly relevant, misleading, coincidental, and background data are mixed together.
- The game never tells the player what matters. The player filters, cross-references, builds a timeline, forms theories, and submits findings.
- An **assessment** compares the player's findings against the truth *and* against the evidence they actually cited.

The first deliverable is **one compelling, replayable case** (45–90 min) built on an engine that can load a second case **as data only**. Case 001 doubles as a tutorial: standalone, forgiving, and built to teach every core subsystem.

The long-term product is a **campaign of 5–7 cases**, some of them linked (for example, a serial offender). How thoroughly the player investigated earlier cases changes what later cases look like. The player's progression is **intrinsic**: they get better at investigating because the tools and rules stay consistent from case to case.

---

## 2. Non-negotiable rules

1. **Single source of truth.** All evidence, testimony, and records are *derived from* the case's world event log. Nothing is authored as a standalone "clue" with no underlying event.
2. **Engine is case-agnostic.** No character names, location names, or case-specific logic in `engine/`. If you need a special case, add a generic mechanism plus case data.
3. **Deterministic.** All randomness uses a seeded RNG. The same seed and the same player actions give the same game. This makes saves, replays, and tests reliable.
4. **Evidence never declares its own significance.** Relevance is stored as hidden data used only for assessment and validation. It is never shown in the UI.
5. **Player knowledge ≠ truth.** The player's notebook, timeline, board, and theories live in a separate store from the world state.
6. **No clue relocation.** The world never adapts to the player's theory. (Scheduled and reactive world changes in §6.1 are fine: they are authored in advance and fire the same way for every player who triggers them.)
7. **A new case is new data, not new code.** If authoring a case requires touching `engine/` or `ui/`, treat it as an engine gap: add a generic mechanism, then express the case in data.
8. **Build the smallest thing that proves the loop is fun.** Build the campaign *seams* described in §11 (namespacing, a campaign context, exported findings) from the start. Don't build campaign *features* until a single case plays well.
9. **Difficulty comes from volume, not contradiction.** The challenge is sifting and prioritizing a lot of accurate information. Records don't contradict each other. Contradictions are rare, deliberate, and always explainable and resolvable (§6.0).
10. **The debrief never spoils the case.** End-of-case feedback hints at what could have been done better without revealing facts the player didn't establish (§6.7). Players should be able to replay a case and still have something to discover.

---

## 3. Recommended stack

| Concern | Choice | Why |
|---|---|---|
| Language | **TypeScript** (strict) | One language for engine, data validation, and UI |
| UI | **React + Vite** | Fast iteration on a rich, panel-based text UI |
| State | **Zustand** (or a reducer) on top of a pure engine | Engine stays framework-free and testable |
| Case data | **JSON or YAML**, validated with **Zod** | Data-driven cases with schema errors caught at load |
| Testing | **Vitest** | Unit + consistency + solvability tests |
| Styling | CSS modules or Tailwind | Your choice. The aesthetic is a detective's desk / case-file look |
| Packaging later | **Tauri** for desktop | Wraps the web build as a native app |
| Visuals later | **PixiJS** (2D) or **Three.js** (3D) panels inside the same app | Can add location scenes and maps without a rewrite |

**Portability note:** Keep `engine/` free of DOM and React imports. If the project later moves to Godot or Unity for richer visuals, the case data (JSON) and the engine design carry over even if the code does not.

---

## 4. Architecture: three layers + a case compiler

```
/engine          Layer 1: reusable investigative simulation (pure TS, no UI)
  /model         entity, event, fact, evidence, knowledge types (Zod schemas)
  /clock         game clock, scheduled world changes, async request queue
  /counters      named case counters (e.g. a suspicion meter) and threshold triggers
  /actions       action definitions, prerequisites, costs, resolution
  /subsystems    cctv, phone, location, vehicle, police, public_records, tips,
                 search_ops, social, financial, business_records, access_logs,
                 travel, institutional, media, interviews, physical
  /query         search / filter / cross-reference across evidence
  /player        notebook, timeline, board, hypotheses (player-owned state)
  /assessment    grading submitted findings vs truth and cited evidence; debrief hints
  /rng           seeded RNG
/cases
  /case-000      tiny toy case used by engine tests
  /case-001      Layer 2: case configuration (data only; authored at milestone 11,
                 truth stress-tested earlier, see §9)
/compiler        builds a case: truth + generators → baked, validated dataset
/ui              Layer 3: React app (renders engine state, sends player commands)
/tests           consistency, solvability, determinism tests
/docs            CASE_AUTHORING.md, cases/case-001-bible.md
```

### The key idea: bake the world, then investigate it

Don't generate evidence on the fly at runtime. Instead:

1. **Author** the ground truth: characters, relationships, the hidden event sequence, and who knows what.
2. **Generate** background activity from routines and seeded generators: town traffic, ordinary calls, everyday posts, routine purchases. This is stored as **world events too**, so background data is consistent with the simulation, not random filler.
3. **Compile** everything into a single timestamped **World Event Log**.
4. **Project** evidence from the log. A CCTV camera "sees" every logged vehicle movement that passes through its coverage area during its retention window. Phone records are every logged call involving that number. And so on.
5. **Validate** with automated checks (§10) before the case ships.

This is how the hardest requirement gets solved: every record stays logically consistent with the truth **by construction**.

Reactive world changes (§6.1) are the one runtime addition: they append new, pre-authored events to the log when their trigger fires. They are validated the same way as baked events.

---

## 5. Core data model (sketch; refine with Zod)

```ts
// ---------- World (ground truth) ----------
type ID = string;           // e.g. "char.victim", "loc.workplace", "veh.pickup_01"
type GameTime = number;     // minutes since case epoch

interface Entity {
  id: ID;
  kind: "character" | "location" | "vehicle" | "phone" | "account"
      | "organization" | "object" | "social_account" | "property";
  attrs: Record<string, unknown>;   // make/model/color/plate, address, etc.
  links: { rel: string; to: ID }[]; // owns, employs, sibling_of, dated, ...
  // Where a movable entity (vehicle, object) is. Changes only through world events
  // (e.g. a scheduled "entity_relocated" event when a car is towed). Actions can
  // test it through Conditions.
  initialLocation?: ID;
}

interface WorldEvent {
  id: ID;
  t: GameTime;                  // start
  tEnd?: GameTime;
  type: string;                 // "vehicle_pass", "call", "text", "post",
                                // "transaction", "meeting", "confrontation",
                                // "dispense", "shift", "inventory_adjust",
                                // "access" (alarm/login/badge), "ticket_purchase",
                                // "entity_relocated", ...
  actors: ID[];
  location?: ID;
  payload: Record<string, unknown>;
  tags: ("core" | "conspiracy" | "coincidental" | "background" | "red_herring")[];
  facts: ID[];                  // propositions this event establishes
}

interface Fact {
  id: ID;                       // "fact.victim_left_work"
  statement: string;            // human-readable, used for assessment and debugging
  truth: boolean;               // false facts exist, e.g. a lie a character tells
  importance: "critical" | "supporting" | "minor" | "none";
}

// ---------- Characters ----------
interface Character {
  id: ID;
  name: string;
  profile: { age: number; job?: ID; personality: string[]; routine: RoutineBlock[] };
  motivations: string[];
  secrets: { factId: ID; relatedToCase: boolean; protectiveness: number }[];
  caseRole: "victim" | "perpetrator" | "conspirator" | "witness"
          | "beneficiary" | "bystander" | "red_herring";
  knowledge: KnowledgeEntry[];
  behaviorRules: BehaviorRule[]; // reactions over time (delete post, call someone, leave town,
                                 // phone in a false tip). Triggers can be player actions,
                                 // clock times, or counter thresholds.
  // Records this character may lawfully consent to release (see §6.3).
  consentAuthority?: { subsystem: string; sourceIds: ID[] }[];
}

interface KnowledgeEntry {
  factId: ID;
  belief: "true" | "false" | "distorted" | "uncertain";
  distortion?: Record<string, unknown>; // e.g. remembers 5:15 instead of 4:52
  disclosure: {
    default: "volunteer" | "if_asked" | "if_pressed" | "if_confronted" | "never";
    unlockedBy?: Condition[];   // evidence presented, trust level, time elapsed
    lieWith?: ID;               // id of a false fact they'll assert instead
  };
}

// ---------- Evidence (player-facing) ----------
interface EvidenceItem {
  id: ID;
  category: string;             // a registered subsystem id (see §6.2)
  subtype: string;
  source: ID;                   // camera, carrier, platform, witness, business...
  eventTime?: GameTime;
  acquiredAt: GameTime;
  characters: ID[];             // only what's *identifiable* in this record
  locations: ID[];
  data: Record<string, unknown>;// plate (maybe partial), confidence, image quality...
  reliability: number;          // 0–1, provenance-based. Shown to the player in qualitative form
  legalBasis?: "none" | "consent" | "subpoena" | "warrant" | "exigent"; // as claimed; whether it holds is HIDDEN (§6.3)
  consentBy?: ID;               // who consented, when the basis is consent
  derivedFrom: ID[];            // WorldEvent ids — HIDDEN from UI
  relevance: "direct" | "indirect" | "background" | "misleading"; // HIDDEN
}

// ---------- Actions ----------
// Standard actions are defined once by a subsystem or the campaign, not per case.
// timeCost and processingTime default from world-rules.json (§11.2).
interface ActionDef {
  id: ID;
  label: string;
  subsystem: string;
  timeCost: number;             // player time consumed
  processingTime?: number;      // async: result arrives later
  prerequisites: Condition[];   // known entity, evidence in hand, location visited
  authorization?: { kinds: ("none" | "consent" | "subpoena" | "warrant" | "exigent")[];
                    justification: Condition[] }; // see §6.3 Legal process
  availability: Condition[];    // e.g. footage retention window not expired,
                                // entity currently at a reachable location
  effects?: { counter: string; delta: number }[]; // e.g. raises a suspicion counter
  resolve: string;              // subsystem resolver key, generic
}

// ---------- Outcomes ----------
interface OutcomeDef {
  id: ID;                       // "outcome.full_resolution", "outcome.fail_strike", ...
  label: string;
  trigger: Condition;           // can test clock, counters, world events, player findings
  priority: number;             // first matching trigger by priority wins
  terminal: boolean;            // fail states end the case immediately
}

// ---------- Player state (separate store) ----------
interface PlayerState {
  clock: GameTime;
  evidence: Record<ID, { item: EvidenceItem; flagged: boolean;
                         notes: string; tags: string[] }>;
  timeline: TimelineEntry[];    // category: confirmed | reported | unverified | hypothesis
  board: { nodes: BoardNode[]; edges: BoardEdge[] }; // every edge is player-authored
  notebook: NotebookEntry[];    // open and answered questions, notes
  findings: Finding[];          // theories, and what goes in the report
  pendingRequests: { actionId: ID; readyAt: GameTime }[];
  log: ActionLogEntry[];        // full history, used by assessment
}

// ---------- World runtime state (engine-owned, hidden) ----------
interface WorldRuntime {
  counters: Record<string, number>; // e.g. { suspicion: 1 }
  firedRules: ID[];                 // behavior rules already triggered
  appendedEvents: ID[];             // reactive events added to the log
}
```

`Condition` is a small, generic predicate language. Keep it data-driven so cases never need custom code. Required forms:

- `{ hasEvidence: "ev.x" }`, `{ knowsEntity: "veh.blue_pickup" }`, `{ visited: "loc.x" }`
- `{ timeBefore: 1440 }`, `{ timeAfter: 2880 }`
- `{ counterAtLeast: ["suspicion", 2] }`, `{ counterBelow: ["suspicion", 2] }`
- `{ eventOccurred: "evt.x" }`, `{ ruleFired: "rule.x" }`
- `{ entityAt: ["veh.x", "loc.y"] }` (current location after relocations)
- `{ actionTaken: "act.x" }`
- `{ all: [...] }`, `{ any: [...] }`, `{ not: ... }`

---

## 6. Engine systems

### 6.0 Evidence design philosophy: a puzzle, not a fog

The fun is assembling the puzzle. Players should struggle with *what matters*, not *what's true*.

- **Lots of accurate data.** Every dataset is large (camera pulls, call logs, tower dumps, social feeds, records searches) and mostly irrelevant, but the records themselves are accurate. A plate reader hit, a transaction or a timestamp is a dependable puzzle piece.
- **Uncertainty comes from incompleteness.** Records have gaps, partial plates, blurry footage, missing coverage, deleted content, and data that shows *that* something happened but not *why*. These make the player infer. They don't make the player doubt.
- **A missing signal can be evidence.** A phone that sits at home all night while its owner's car shows up on a plate reader is a clue. Gaps are authored deliberately, not just left over.
- **People are the main source of inaccuracy, used sparingly:**
  - Honest mistakes are small and plausible (a time off by 15–30 minutes, the wrong shade of a car).
  - Deliberate lies come from characters with a real motive, are few, and can always be exposed by evidence somewhere in the world.
  - Each case has a small number of these on purpose. They're not scattered randomly.
- **Less important details are plentiful.** Characters have unrelated secrets, coincidental overlaps and everyday lives. These are true but not part of the case, and they're the main texture of the world.
- **Red herrings are few and fair.** One or two per case. Each is a coherent alternative explanation built from true facts (e.g. someone with a motive who has an unrelated secret), and each can be ruled out through evidence.
- **Malicious or false tips are rare** and, like lies, traceable to a character with a reason.

**Per-case noise settings** (in the manifest, defaults in world rules): background volume per subsystem, number of witness inaccuracies, number of deliberate lies, number of red herrings, number of malicious tips. Defaults lean toward *high volume, low contradiction*.

### 6.1 Clock, counters and world reactions

- Every action advances the clock by `timeCost`. Travel cost comes from a small location distance table.
- A **scheduler** fires timed world changes as the clock passes them: footage overwritten, a post deleted, a witness leaves town, the victim's condition drops a tier, an entity is relocated (e.g. a car towed from one lot to another, which changes where the player can examine it).
- **Case counters** are named integers owned by the world runtime (e.g. a `suspicion` counter that tracks how alarmed an antagonist is). Actions raise or lower them through `effects`. Behavior rules can fire when a counter crosses a threshold. Counters are never shown to the player. Their effects show up only as world events the player may discover (more phone calls, someone tailing a suspect).
- **Reactive behaviors** fire on triggers: a player action ("after the player interviews X, X calls Y within 2h"), a clock time, or a counter threshold ("when suspicion reaches 2, Z starts tailing W"). These generate *new world events*, which can then show up in evidence such as phone records, plate readers or the tip line.
- **Escalation chains.** A case can define a staged threat (calm → suspicious → tailing → strike) as a sequence of behavior rules gated by counters and times. This is how a "second clock" works without case code.
- Async requests (phone or financial records) go into an **inbox** and arrive at `readyAt`.

### 6.2 Evidence subsystems (each is a projector over the event log)

Every subsystem follows the same pattern: **entities + world events → a resolver that returns a dataset → a generic viewer with search, filter and sort**. Each registers its schema, actions, resolver, viewer and consent rules in the subsystem registry (§11.1). Subsystems are grouped into tiers by build priority.

**Tier 1: core engine (build for Case 001)**

- **CCTV:** camera entity (coverage zones, field of view, retention hours, quality). The resolver returns observations of matching `vehicle_pass` and `pedestrian_pass` events within the requested window. Identification degrades with quality, so plates may be partial, faces unidentifiable, and build or height only approximate.
- **Phone records:** call and SMS logs for a number over a range; content only with authorization; deleted messages flagged as missing.
- **Location data:** kept separate from phone records because it answers *where*, not *who*.
  - *Phone pings:* the location of a specific phone, often granted under the exigent exception in missing-person cases. A phone that is off returns its last known location.
  - *Historical cell-site data:* the approximate area for a number over time, at tower precision. Decided 2026-12-15 (8b): a ping gives the same area and no more, so the player finds the place by visiting it or by its cameras.
  - *Tower dumps:* every device on a tower in a time window. Huge and noisy by design, it's a filtering challenge.
  - *App and fitness location history:* precise but needs provider process. Gaps happen when phones die or location is turned off.
- **Vehicle registration and license plate readers:**
  - *Registration lookup:* plate → owner and vehicle; owner (person or organization) → vehicles; partial plate + make/model/color → candidate list.
  - *Plate readers:* fixed readers at chokepoints log every passing plate with a timestamp. Searchable by plate, partial plate, or time window. Retention per world rules.
  - The same `vehicle_pass` events feed plate readers, cameras and witness sightings, so they cross-check automatically.
- **Driver's licenses (built in milestone 6.5):** person → age, height, weight, build and home address as the registry has them. Everyone old enough has one, so a lookup works the same for a suspect and a stranger.
- **Police records and dispatch** (the records about people, i.e. criminal history, field contacts and missing-person reports, were built in milestone 6.5; the rest is milestone 8)**:**
  - Prior incident reports, field contacts (including who else was present), parking tickets, calls for service and 911 or dispatch logs by address, person or time.
  - Criminal history and active warrants.
  - Good for background detail. In a campaign, earlier cases' reports appear here.
- **Public and court records:**
  - Property deeds and transfers (including estates), business and LLC registrations (officers, registered agents), professional licenses (status, active/inactive), building and zoning permits, liens.
  - Civil and criminal court filings: lawsuits, evictions, divorces, protective orders.
  - Town council and planning-board minutes.
  - These are slow to search and full of entries that turn out not to matter. They're the backbone for following money, ownership and influence.
- **Business records:** an employer's or business's internal records, obtained with consent from someone with authority over them, or by subpoena.
  - Examples: pharmacy dispensing logs, employee schedules, inventory and shrink reports, maintenance tickets, payroll, customer orders and deliveries.
  - Projects `dispense`, `shift`, `inventory_adjust`, `ticket` and similar events.
  - Each record source declares who can consent to its release (§6.3). Getting it from someone without that authority makes it improperly obtained.
- **Access logs:** alarm arm and disarm events by user code, register and system logins, badge swipes, smart locks. Projects `access` events. Consent from the business or subpoena.
- **Travel and transit:** bus and train ticket sales, rideshare trips, tolls, flights, hotels. Case 001 needs only bus ticket sales. Essential for testing whether someone left voluntarily.
- **Institutional checks:** hospitals, jails, shelters and the morgue. Quick, usually negative, realistic first steps.
- **Tip line and canvass:**
  - *Canvass:* visit an area and knock on doors. It costs time, reaches residents with their own knowledge and reliability, and can uncover new witnesses and private cameras.
  - *Tip line:* an incoming stream of tips over time, mostly irrelevant or honestly mistaken, rarely malicious, a few crucial. Tips come from two sources: the background tip generator (rumors, mistaken sightings) and behavior rules (a character phoning in a tip, true or false, when triggered). Each tip traces to a world event or a character's belief, and each logged tip has a caller number that can be looked up.
- **Media appeals:** a press release or public plea. It boosts tip volume, and it can trigger behavior rules for characters who learn that police are looking (§6.1), typically through counter effects.
- **Search operations (time-critical cases):**
  - The player assigns limited resources (search teams, a K9 unit, a drone) to map areas.
  - Each search costs time and has a chance of finding what's there, based on terrain, weather, resource type and how much effort is spent. Searches never turn up something that isn't there, but a search that finds nothing never proves the area is empty.
  - Searching an area again with a different resource can find what an earlier search missed.
  - Without this, finding the person would come down to a single guess.
  - *How it was built (8f):* units, hours and an area, with no map screen. Chances depend on terrain, unit and weather, and are fixed at bake, so reloading changes nothing. A building found this way can be cited to go in.
- **Social media:** fictional platforms (photo, network, public-post, community-group). Posts, comments, tags, follower graphs, EXIF-like metadata, edit and delete history. Screenshots and reposts by others can preserve deleted content.
- **Financial:** transactions for an account (time, merchant, amount, location). Business payments and deposits for organizations. Account records need a subpoena.
- **Interviews:** see §6.4. Includes phone interviews with people out of town.
- **Physical/forensic:** objects at locations; scene examination; lab analysis is async; results carry chain-of-custody reliability. Lab comparison is a generic action: compare item A against reference B (e.g. a trace sample against a relative's reference sample).
  - *How it was built (8f):* a visit shows only what is in plain view, and only the outside of a private place. Going in, searching, and taking things are actions of their own, with their own legal basis. The lab is never wrong. Chain-of-custody reliability isn't built: every record of a kind has the same reliability, and how a thing was obtained is tracked as proper or improper.

**Tier 2: extensions (add when a case needs them; mostly new sources for existing subsystems)**

- **Doorbell and private cameras:** found through canvass. A new source type for CCTV: owners may consent, refuse, or need a warrant, and retention is often short.
- **Device forensics:** extraction from a recovered phone or laptop: deleted messages, search history, photos with metadata, app data. Slow, high value, needs consent or a warrant.
- **Vehicle telematics:** connected-car location and ignition data.
- **Pawn and secondhand sale records:** item descriptions and serial numbers matched to sellers. Important for theft cases.
- **Employment and HR records** beyond what business records cover.

### 6.3 Legal process (works across all subsystems)

Many actions need a legal basis, and how evidence was obtained affects what it's worth at the end.

- **Levels:** none (public or voluntary) → consent → subpoena → search warrant → exigent circumstances. Each action declares which levels allow it.
- **Requesting:** subpoenas and warrants take time to get and require the player to **cite evidence** as justification. The engine checks the citations against the action's justification conditions, which are data-defined per action type in world rules. Weak justification is denied, and the time spent is lost.
- **Consent:** asking a character for consent goes through the interview and stance system. People who are hiding something tend to refuse, which is a signal in itself but not proof.
- **Consent authority:** consent only counts from someone with authority over that record (`Character.consentAuthority`). A character may *offer* records they have no authority to release (e.g. a store manager offering pharmacy records that only the pharmacist-in-charge or corporate can release). Accepting produces evidence that is improperly obtained. It's still true and still useful for guiding the investigation, but it can't support a finding.
- **Exigent circumstances:** available in specific situations (e.g. an imminent threat to a missing person's life) for specific actions like phone pings, vehicle searches and emergency entry. Overusing it, or using it when the situation doesn't justify it, is flagged in the assessment.
- **Admissibility:** every evidence item records its `legalBasis`. Improperly obtained evidence is still true, and the player can use it to guide the investigation, but the assessment won't count it as support for a finding. This produces the "right but can't prove it" outcome naturally.
- All thresholds live in `world-rules.json` so players learn them across cases.
- **How it was built (milestone 8a).** Four rules, decided 2026-12-15:
  - *Court requests are judged by their connection to the target.* The cited records must visibly concern it, or something the player knows is tied to it. Plain lookups don't count. A refusal gives only a procedural reason.
  - *Consent without authority carries no verdict.* The record shows who consented. That it was improper stays hidden until the debrief.
  - *Consent has to be asked for*, of a person in an interview or of the organization, unless the source is marked open.
  - *An unjustified emergency claim works*, but is secretly flagged and can't support a finding.
  - *Going into a place in an emergency takes one real record connected to it* (8f, decided 2026-12-16). A plain lookup such as a deed is refused. No record is needed where the player can see the tie, such as the missing person's own home.
  - *An arrest takes two records about the person, at least one properly obtained and showing something they really did* (8f, decided 2026-12-16). Otherwise the court says only that it isn't enough.
  - *An arrest has natural consequences and no others* (8f, decided 2026-12-16): the person can be interviewed in custody, and what they would have done later doesn't happen.
  - Details: `docs/CASE_AUTHORING.md` §19.

### 6.4 Interviews (text-first, deterministic)

- The player chooses **topics**: a person, place, time, or event they know about, or **presents evidence** to confront.
- The response comes from the character's `KnowledgeEntry` × disclosure rules × current **stance** (cooperation, nervousness, trust). Contradicting a lie with evidence can unlock the truth or a new lie.
- Some disclosures depend on asking the right kind of question (e.g. a relative only mentions an item they were given if asked whether the missing person left anything with anyone). Express these as topic-specific disclosure conditions, not special code.
- Responses are **authored text snippets keyed by fact + stance**, with templated fallbacks ("I don't know anything about that.").
- **How it was built (milestone 7).** An interview takes a base time plus a few minutes per question or record shown, and needs no travel. Someone the event log has elsewhere can't be reached, and the player isn't told why. The questions offered are the same for everyone and depend only on what the player knows. Each fact told is filed as a statement that supports only that fact, and nothing marks a statement as true or false. A second lie after the first is exposed isn't built: no case needs it yet. Details: `docs/CASE_AUTHORING.md` §18.
- **Optional later:** use an LLM to vary phrasing *only*, constrained to the facts selected by the engine. The LLM must never introduce new facts. Treat this as polish, not foundation.

### 6.5 Query and cross-reference

- One **evidence browser** across all categories: full-text search, filter by time window, location, person, vehicle attributes, phone number, account, organization, category, source; sort; save filters.
- A **pivot** feature: "show everything involving `veh.blue_pickup`" or "everything at the river site between 18:00 and 22:00".
- Cross-referencing **surfaces co-occurrences** but never labels them significant.

### 6.6 Player workspace

- **Timeline:** entries linked to evidence ids, in four lanes (confirmed / reported / unverified / hypothesis), with overlap and gap highlighting and conflicting entries shown side by side.
- **People:** one page per known person, built only from the records the player holds: description, work and relationships, vehicles and police records, and the player's own notes.
  - Everyone has the same fields. A field nothing has filled is **blank**: no prompt and no suggested action. (Revisit after playtests if players need more.)
  - Every value links to its records. Records that disagree both show; the page never picks one.
  - A check that found nothing shows as "Nothing on file", with the time it was made.
  - Heights use the same words as footage (short, average, tall), so a page can be compared with a figure on camera. The comparison is the player's to make.
  - A new subsystem adds fields for its records (phones, finances, property) when it is built, not before.
- **Board:** a node graph of people, places, evidence, and events. Edges are player-made, and theory edges are styled differently from evidence-backed edges.
  - *Connecting two cards lists the held records that name both* (decided 2026-12-17), in time order and unranked. Nothing is suggested before the player picks the two.
  - *How it was built (9):* any known thing can be a card, and so can the player's own words, for someone with no page yet. A connection backed by evidence must cite at least one record.
- **Notebook:** open questions, flags, and free notes.
  - *Each record can be flagged, given a note and given the player's own tags* (decided 2026-12-17). Evidence filters by flag and tag. This replaces the raw / lead / finding stage, which nothing used.
  - *Written theories are findings that aren't in the report* (built in milestone 10, §6.7).

### 6.7 Assessment and debrief

The player submits structured findings: the case's central question (e.g. the missing person's location and status), a sequence of events, the responsible parties, and any wider claims. **Each claim must cite evidence.** Grading looks at:

- **Correctness** vs ground-truth facts.
- **Support:** do the cited items actually derive from events establishing that fact, is their reliability enough, and were they legally obtained (§6.3)?
- **Thoroughness:** were alternative suspects examined? Was contradicting evidence the player had in hand ignored?
- **Restraint:** how much did the player's actions raise antagonist counters, and did that put the victim at risk?
- **Outcome:** which `OutcomeDef` was reached, and in what state (from the clock and the condition curve).

**The debrief hints; it never spoils.** The case should stay worth replaying, so feedback names the *kind* of thing the player missed, never the fact it would have revealed.

- Name the procedure, not the payoff: which subsystem, person, or timing was neglected, not what it held.
- Reference only things the player already encountered, or the general category of a source they never touched.
- Never name an unconfirmed culprit, location or motive.
- Grade each submitted finding as supported, unsupported or missing, without stating the correct finding.
- There is no post-case reveal or epilogue that tells the full story.

Examples of good hints:

- "A camera near a key location was overwritten before you requested it. Some recorders keep footage for only a day or two."
- "Someone close to the victim had more to tell you. You never asked whether they'd been given anything."
- "One of your public actions reached people you hadn't identified yet, and it cost you time."
- "Key records were obtained from someone without authority to release them. They couldn't support your findings."

Hints are authored per case as data (`text/debrief/`), each keyed to a condition over the action log and findings (e.g. "evidence X never acquired" or "acquired after its retention expired"). The engine selects them; it never generates explanations from truth data. Stretch goal: let the player opt in to more specific hints on a replay.

The report distinguishes "right by luck," "excellent but unproven," and "well supported," so these produce distinct results.

**How it was built (10), decided 2026-12-17:**

- *Findings are sentences with blanks.* The list is shared by every case, so it gives nothing away. The player fills the blanks from what they know and cites records. A finding is a theory until it is put in the report.
- *A check that found nothing can be cited.* The case says which checks show which fact.
- *Finding a missing person doesn't end a case.* Play goes on until the report is filed or the time runs out. Filing early lets the world run on to the time limit without the player.
- *Grades are supported or unsupported.* No finding's grade says whether it was wrong or only unproven, and the count of what is missing can't tell either. Only the overall line does, for the report as a whole.
- *Pointing isn't showing* (11b). A record either shows a fact or only points to it, as a car going by does. Pointers of two different kinds prove a finding, and of three an accusation. The case says which records are which, and the player is told the rule but never which is which.
- *Reliability* counts in one way so far: an accusation can't rest on what people say alone. *Restraint and thoroughness* are in the ending and the hints, not in the grades.
- Still open: more specific hints on a replay.

---

## 7. UI direction (text-first)

A single-screen **detective's desk** with dockable panels:

- **Header:** in-game clock, time remaining, and a subtle indicator of the victim's condition (diegetic, e.g. weather or temperature, not a health bar).
- **Case file / Inbox:** briefing, arrived records, new developments, tips.
- **Actions:** locations to visit, people to interview, records to request (with time cost shown before committing).
- **Evidence browser:** dense tables (CCTV logs, call logs, plate reads, dispensing logs) plus a social media viewer that looks like real feeds.
- **Interview room:** transcript view with topic and evidence picker.
- **Timeline** and **Board** workspaces.
- **Debrief screen:** outcome, graded findings, and hints (§6.7).

Aesthetic: restrained and atmospheric. Typewriter or monospace for records, clean sans for UI, muted palette. Leave visual slots (location photos, maps) that 2D or 3D assets can fill later.

---

## 8. Case 001

Case 001 is fully designed in `docs/cases/case-001-bible.md`. Summary: a standalone, tutorial-weight missing-person case with a 72-hour clock, 12 named characters, 7 primary locations, two red herrings, four deliberate lies, one malicious tip, and two clocks (the victim's condition and an antagonist's escalating threat).

**How to use the bible during engine work (milestones 1–10):**

- Treat it as a **requirements reference**: every mechanism it relies on must exist as a generic engine feature.
- Don't put its characters, locations, events or text in `engine/`, `ui/` or engine test fixtures. Engine tests use the toy case in `cases/case-000/`.
- When designing a schema or mechanism, check that the bible's evidence map can be expressed with it. If it can't, that's an engine gap: fix it generically.
- Exception: the **truth stress test** (§9, milestone 3b) translates the bible's ground-truth timeline into `cases/case-001/truth/` as data, to run the validators against a real case early.

Engine requirements the bible introduces (all reflected elsewhere in this document):

- Business records and access logs subsystems (§6.2).
- Travel, institutional checks and media appeals in Tier 1 (§6.2).
- Consent authority (§6.3).
- Case counters, counter-triggered behavior rules and escalation chains (§6.1).
- Scheduled entity relocation (§6.1).
- Multiple named outcomes, including fail states triggered by world events (`OutcomeDef`, §5).
- Behavior-rule tips with traceable caller numbers (§6.2).
- Hint-style debrief (§6.7).

Volume targets: about **100 CCTV vehicle observations** per 6-hour camera pull, meaningful social media volume across 3–4 fictional platforms, and business records large enough that the key entries take filtering to find (e.g. 14 months of dispensing records).

---

## 9. Build order (milestones)

Each milestone should end with something runnable and with tests.

1. **Schemas and seed RNG.** Zod schemas for entities, events, facts, characters, evidence, actions, outcomes, and the `Condition` language (including counters and entity location). Load a tiny toy case (`case-000`).
2. **Case compiler v0.** Authored events + one background generator (vehicle traffic past cameras) → baked event log. Validation script.
3. **Clock, actions and world reactions.** Time costs, travel, async inbox, scheduled world changes (including entity relocation), case counters, and behavior rules triggered by actions, times and counter thresholds.
   - **Standard actions are defined once, not per case.** Interview, visit, travel and records requests live at campaign or subsystem level. Their time costs and processing times come from `world-rules.json`, and whether a source still exists comes from its attributes plus world rules (e.g. footage availability from the camera's retention), not a hand-written deadline. A case authors only actions that are truly unique to it, and overrides a cost only with an in-world reason.
   - **Repeatable rules get unique event ids.** Events appended by a rule that can fire more than once get ids from a template (rule id + firing count), so a second firing never collides with the first.
   - **3b. Case 001 truth stress test.** Translate the bible's characters, locations and ground-truth timeline into `cases/case-001/truth/` and `world/` as data. It only needs to compile and pass the validators (physical consistency, knowledge consistency, provenance). Report any plot holes the validators find so the bible can be fixed. No interview text, generators or UI yet.
     - **Decide first: shared setting package.** Before Case 001's locations are written into the case, decide whether the town (locations, travel table, background fleet, recurring characters) lives in a shared `campaign:` package with the same folder layout as a case, loaded before it (§11.3, §11.4). A later case in the same town would then extend it instead of copying it.
4. **Two subsystems end to end:** CCTV and vehicle registration/plate readers (they share `vehicle_pass` events), with a minimal UI to request, browse, filter, and sort. This proves the subsystem-registry pattern.
   - **Subsystem contract.** Define one `SubsystemDef` interface, shaped like the generator registry: the event types it projects, the entity attributes and link types it reads, its standard actions, its resolver, its consent rules, its evidence fields and viewer columns, and its own load-time checks. Load checks move out of the single integrity file into the subsystem that owns them.
   - **Checked vocabulary.** Event types, entity attributes (per kind and source type) and link types (`covers`, `registered_to`, …) are registered by the subsystems that use them. An unknown name is an error, or a warning when no subsystem reads it, so a typo can't silently hide evidence. Attribute names now hard-coded in generators and validators (`plate`, `bodyType`, `payload.from`) move into the registry. Overrides must be tied to the entity they apply to (e.g. a camera names its retention override).
   - **Typed evidence.** Each subsystem defines the fields of its evidence and how the viewer shows them, so the same kind of evidence looks the same in every case with no case-specific UI code.
   - **Authored data matches evidence by content, never by id.** Evidence ids exist only at runtime, so conditions in case data (`hasEvidence`) refer to what evidence shows (subsystem, subject, time), and a literal evidence id is a load error.
   - **Second toy case.** Add `cases/case-002/`: small, in different data, using only existing mechanisms. From here on it loads, bakes and validates in the test suite at every milestone, so case-specific code is caught as soon as it appears.
5. **Evidence browser and cross-reference** across categories.
6. **Timeline workspace** with four lanes and evidence links.
   - **6.5. People pages.** One page per known person (§6.6), and the records that fill it: the missing-person report held at the start, driver's licenses, and the police records about people. Every character, background people included, gets a full description at bake, so a blank never shows who matters.
7. **Interviews:** topic-based, with stance, confrontation and topic-specific disclosures.
8. **Remaining Tier 1 subsystems**, each implementing the `SubsystemDef` contract from milestone 4: phone records, location data, the rest of police records (incident reports, parking tickets, dispatch), public and court records, business records, access logs, travel, institutional checks, social, financial, tip line and canvass, media appeals, search operations, physical/forensic. Add the legal-process layer (§6.3), including consent authority, alongside the first subsystem that needs authorization. Built in six slices, each runnable, tested and planned on its own:
   - **8a (built).** Legal process, business records, access logs, finding a person by name, workplace and pharmacy generators.
   - **8b (built).** Phone records, location data, ordinary phone life made on request, one town population behind every name in a record.
   - **8b.5 (built).** Ready for more cases, after a review of how well the engine serves cases unlike Case 001:
     - Simple event types, relationships, attributes and kinds of business record can be declared as data, by a case, its setting or the campaign, and are checked like built-in ones. A `record_log` generator makes the ordinary entries of any of them.
     - Cases in one setting share one town: the same residents, cars, plates and phone numbers (§11.4). Settings can hold recurring people, and a case can add to what its setting defines without changing it.
     - Death, with what follows for interviews, phones, work and knowledge.
     - A process for new cases: `case:new`, `case:vocab`, a walkthrough in the authoring guide, and tests and CI that find every case by its folder.
   - **8c (built).** Bank records, bus tickets and institutional checks, with accounts for everyone, ordinary spending made on request, and ordinary passengers. Decided 2026-12-16: one subpoena covers all of a person's or business's accounts; ticket and institutional checks need no legal basis; every ticket has a name.
     - How a finding counts something that isn't there was settled in milestone 10: the player cites the check.
   - **8d (built).** Deeds, business registrations, professional licenses, court filings, and public filings declared as data; police reports, calls, tickets, tows and warrants, searched by person, vehicle or place. Decided 2026-12-16: public registers need no legal basis but cost time; deeds, registrations and licenses can't be cited to a court; everyone in town has ordinary ones.
   - **8e (built).** Social media, the tip line, the canvass and media appeals, with ordinary posts and tips made on request. Decided 2026-12-16: whoever lives or works at a place and is in answers a canvass; a tip can't be cited to a court, the caller's statement can; a deleted post survives in shares of it and with the platform, which gives it up under a warrant.
   - **8f (built).** Going in, searching and collecting, the lab, reading a phone, search units, emergency entry and arrests. Every row of Case 001's evidence map plays except Ruth's own words (milestone 11), and a scripted run goes from T0 to Full resolution (`docs/cases/case-001-m8f-report.md`).
     - Arrests after the rescue have been possible since milestone 10.
9. **Board and notebook (built).** A board of cards and player-drawn connections, a notebook of questions and notes, and flags, notes and tags on records. Nothing in it is graded, and case authors write nothing for it.
10. **Assessment, outcomes and debrief (built):** findings and theories, the report, graded endings and the hint system (§6.7, `docs/cases/case-001-m10-report.md`).
11. **Case 001 authoring**, in three slices, each planned on its own:
    - **11a (built).** The solvability checker, `case:solve`: it plays the real game to prove that each critical fact can be reached in two ways, lawfully, that the best ending fits in the time limit, and that every lie, mistake, false tip and red herring can be seen through (§10, `docs/cases/case-001-m11a-report.md`).
    - **11b (built).** All missing text (briefing, interview lines, ordinary posts and tips), the decisions still open in the case reports, and proof that means something: a record shows a fact or only points to it (§6.7, `docs/cases/case-001-m11b-report.md`).
    - **11c.** Playtests and tuning.
12. **Proof of reusability:** expand the toy cases (`case-000`, `case-002`) into a small playable case in different data that runs with zero engine changes.
13. **Campaign layer** (after Case 001 is fun): campaign save, case sequencing, carryover imports/exports, cross-case archive. See §11.
14. **Blind case (final test).** An LLM invents a full case, builds it as data and proves it can be solved, without telling Kevin the story. Kevin then plays it as a real player. This is the long-term goal of the engine: new cases that its owner can play without knowing how they end. (Added 2026-12-16.)
    - **The case.** Full size and standalone (decided 2026-12-16: no link to Case 001), with people, records and events that connect to each other to form a solvable case, and zero engine or UI changes. If it needs an engine change, that is raised as an engine gap in generic terms that give nothing away. Inventing the story is the task here, so the rule against inventing game content doesn't apply to it.
    - **Agree first, without spoilers.** The plan Kevin approves covers the kind of case, its tone, length, difficulty and any content to avoid, and how it will be checked. It never covers the plot.
    - **Nothing leaks.** The story stays out of chat, commit messages, PR descriptions, reports and test names. Today `case:check` prints names and facts in its warnings, so it needs a spoiler-safe mode that gives only pass or fail and counts. The case's bible goes in a file marked as a spoiler.
    - **Checks stand in for Kevin's review.** Nobody who knows the story reviews it with the author, so every check in §10 has to exist and pass, including solvability, red herring fairness, the admissible path and debrief safety.
    - **A blind playtest before Kevin's.** A separate LLM session plays the case through the player's view only, with no access to the case files. The checks show that a path to the answer exists; this shows whether a player could reason their way along it.
    - **Done when** Kevin has played it to an ending and written down what was fun, unfair, confusing or slow. Those notes decide what is built next.

Don't build progression, physical forensics depth, or visuals until milestone 11 plays well.

**Reusability check at every milestone.** A new case should need new data, not new code. A new *subsystem* or *generator* may need code, written once and generic. Each milestone's summary says whether anything it added is case-specific, and the second toy case must keep passing.

---

## 10. Validation and tests (important)

Automated checks, run by the compiler and in CI:

- **Provenance:** every `EvidenceItem.derivedFrom` points to real world events, and every event a camera "sees" is actually inside its coverage and time window.
- **Physical consistency:** no character or vehicle is in two places at once, and travel times are respected. Entity relocations are respected.
- **Knowledge consistency:** a character can only "know" facts from events they took part in, witnessed, or were told about (by a logged communication).
- **Determinism:** same seed + same action script → identical state hash, including counters and reactive events.
- **Contradiction budget:** every conflict between two evidence items must trace to a specific authored lie or mistaken belief, and at least one evidence path must resolve it. The number of lies, witness inaccuracies, malicious tips and red herrings must stay within the case's noise settings. Records-to-records contradictions fail the build.
- **Red herring fairness** (`case:solve`): each red herring must be ruled out by at least one reachable evidence path.
- **Solvability** (`case:solve`): build a graph of action → evidence → newly unlocked actions. Assert that each critical fact is reachable by **at least 2 independent evidence paths** (whichever one request, search or interview the player misses, it can still be proven), and that a generated run can reach the best outcome within the time limit. Run it with antagonist counters at their default and at their maximum. Every path counts only once it has been played in the real game.
- **Admissible path** (`case:solve`): each critical fact and each charge in the best outcome must be supportable by properly obtained evidence on at least one path.
- **No leaks:** the UI layer never reads `relevance`, `derivedFrom`, truth tables, counters or behavior rules (enforce with types or lint).
- **Debrief safety:** debrief hint text must not mention characters, locations or facts by id or name unless the player already holds evidence identifying them (lint the hint conditions).

Also provide a **debug "god mode"** (dev builds only): view the true event log, counters and fired rules, overlay what the player has found, and jump the clock.

---

## 11. Reusability and campaign structure

### 11.1 The case package contract

A case is a self-contained data folder that the engine loads with no code changes:

```
/cases/<case-id>/
  manifest.json     id, title, briefing, time limit, start time, subsystems used,
                    counters (names, starting values), noise settings,
                    outcome definitions, campaign imports/exports
  world/            entities, characters, relationships, routines, consent authority
  truth/            authored world events and facts (the hidden story)
  knowledge/        per-character knowledge and disclosure rules
  behaviors/        behavior rules and escalation chains
  generators/       background-population settings for each subsystem
  overrides/        case-specific deviations from the campaign world rules (rare, with an in-world reason)
  text/             interview snippets, document text, post text, debrief hints
  vocabulary/       names of its own: simple event types, relationships, attributes, kinds of record
```

- **Subsystems are plugins.** Each evidence category registers itself (event types, entity attributes and link types it reads, evidence fields, resolver, standard actions, UI viewer, consent rules, load checks) in a registry. A manifest lists which subsystems the case uses. A future subsystem is added once and is then available to every case.
- **Case data uses checked names.** Event types, attributes and link types come from the registries, or are declared as data in a `vocabulary/` folder or `rules/vocabulary.json` with what they mean and hold, and standard actions and their costs come from subsystems and world rules. A case adds data in those formats. It doesn't redefine shared actions or use names the engine can't check. What moves people or things, a new type of source, and a record with its own kind of request stay code, written once for every case.
- **Authoring tools are part of the engine.** The compiler, the consistency validator, the solvability checker and the god-mode debugger are what make authoring case 2–7 fast. Treat them as product features for the author, not throwaway scripts.
- Keep a **case-authoring guide** (`docs/CASE_AUTHORING.md`) that grows as the engine grows. It describes every field, condition type, counter, behavior rule and generator, with a worked toy example.

### 11.2 Intrinsic progression: consistent world rules

The player only gets better as a detective if lessons carry over from case to case. So the "rules of the world" live at **campaign level**, not per case:

- `world-rules.json`: default CCTV retention, how long each records request usually takes, warrant and justification thresholds, travel times, typical reliability of each source type, how common background noise is in each subsystem.
- Cases use these defaults and override them only with a visible in-world reason (e.g. "this landlord's DVR keeps only 48 hours").
- The same action always costs roughly the same and behaves the same, so players can learn heuristics such as "pull camera footage early, before it's overwritten," "phone records are slow but rarely misleading," "a witness's times are often off by 15–30 minutes," or "public moves alert the people you're investigating."
- **The debrief is the teacher, without spoiling.** The end-of-case assessment points to the kind of step the player skipped or mistimed (§6.7), for example: "A camera near a key location was overwritten before you requested it." It never reveals what the evidence would have shown. No tutorials or skill trees: the player learns from seeing where their procedure fell short, and can replay to find out what they missed.
- Optional new tools across the campaign (e.g. plate-recognition search, a second investigator to run requests in parallel) are just new actions or subsystems unlocked by the campaign. They're never statistics that change outcomes.

### 11.3 Linked cases and carryover

Case 001 is standalone. Linked cases come later (likely a serial-offender storyline). For connected cases, the hidden truth exists at **two levels**:

- **Campaign truth:** the overarching story, recurring characters, and shared locations. It's authored once.
- **Case truth:** the slice of that story in each case. Each case's event log must stay consistent with the campaign truth (the validator checks this).

**Exports:** when a case ends, the engine records a small set of **campaign flags** derived from the assessment. They're based only on what the player *established with sufficient evidence*, not what they guessed. Examples:

- `suspect_identified_with_evidence`, `accomplice_charged`, `witness_trust_kept`, `evidence_preserved:<item>`, `missed:<lead>`.

**Imports:** later cases read those flags through the normal `Condition` language to change their *starting conditions*, not to branch into different stories:

- A suspect who was never properly charged is free, so they flee, destroy evidence, or commit the next crime.
- A witness treated well earlier cooperates now. One who was pressured refuses.
- Evidence preserved in an earlier case is in the archive at the start of a later one. Evidence that wasn't preserved is gone.
- A lead the player missed earlier shows up as a cold-case detail that only makes sense in hindsight.

**Guardrails against combinatorial explosion:**

- Each case exports at most **~3–6 flags** and imports at most a handful.
- Every later case must be **solvable in every import combination**. The import combinations only change how hard it is and which paths are open. The solvability checker runs across all of them.
- Carryover changes availability, character stance and knowledge, starting evidence, and timing. It never changes the underlying campaign truth.

**Cross-case archive:** the player keeps a searchable archive of past cases (their evidence, timelines, people and findings). The archive works in the evidence browser and cross-reference tools, so the player can notice that a phone number from one case appears in another. The game never points it out.

### 11.4 Engine seams to build now (cheap and necessary)

- **Namespaced IDs:** every id is scoped (`case-001:char.x`, `campaign:char.y`) so cases and recurring characters never collide.
- **One town per setting:** its residents, their cars, plates, numbers and homes are a fixed function of the setting's seed, not the case's, so someone met in one case is the same person in the next. The case's seed decides only what happens: who drives past, who calls whom.
- **Campaign context object:** passed into case loading from day one. It's empty for a standalone case.
- **Structured findings export:** the assessment produces machine-readable established findings, not just a report.
- **Save format:** campaign save = campaign flags + archive + per-case player state + world runtime state (counters, fired rules). Use versioned schemas so old saves can be migrated.
- **Shared world rules file:** the engine reads defaults from it even while there's only one case.

---

## 12. Future extensions (don't build yet)

Tier 2 subsystems from §6.2 as cases need them; a map view; 2D location scenes; an LLM phrasing layer for interviews; campaign-unlocked tools; opt-in detailed hints on replay; additional cases with different subsystem emphasis.
