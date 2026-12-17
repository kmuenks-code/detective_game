# Case 001: milestone 11a report (can it be solved?)

As of 2026-12-17. `npm run case:solve -- cases/case-001` plays the real game to find out whether the case can be solved (how: `docs/CASE_AUTHORING.md` §12.5). It takes 3 to 4 minutes.

## Result

**Case 001 passes every check, with three warnings.** It tried 3,964 things and replayed 44 runs.

| Check | Result |
| --- | --- |
| Each critical fact in two ways | Yes, all 6 |
| Lawfully | Yes |
| Best ending in time | Yes, from Day 1, 13:48, with 15 leads. The same with suspicion and every other counter at its highest from the start |
| Red herrings can be cleared | Yes |
| Lies, mistakes and false tips can be seen through | Yes |
| Declared absences come back empty | Yes, both |

The time is that of someone who knows exactly where to look. A player will need far longer.

**The generated run** ends in Full resolution when played with `case:run`, and its log passes every check. Everything the hand-written scripts ever found, the checker found too.

## Two routes per critical fact

Shortened to what matters. Each time is the earliest the route was done; the command prints every step.

| Fact | Route 1 | Route 2 |
| --- | --- | --- |
| Not by choice | No ticket in Daniel's name (08:10) | Ping of his phone (08:30) |
| The scheme | Envelope and pharmacy camera (11:58) | Dispensing log (15:33) |
| Wade's ring | Plate search for Ruth's car (10:05) | Cody's interview and the Route 9 reader (11:03) |
| Blackmail | Envelope (09:27) | Ping and alarm log (13:53) |
| The abduction | Alarm log (10:28) | Cody's interview (11:45) |
| The cabin | Deed and plate search (10:25) | CR-14 reader and Cody's interview (11:03) |

## Warnings

| Fact | Can't be proven without | My view |
| --- | --- | --- |
| Voss is innocent | the dispensing log, and looking Voss up | Fine: without the log, the checker finds no way to him |
| Gary is unrelated | the store's records | Fine: the bible has only this and his admission, which takes the records |

Both are supporting facts.

## Decisions for you

| # | Question | Recommendation |
| --- | --- | --- |
| D1 | **The report accepts very thin proof.** It counts records that have to do with a fact, not what they prove. The fastest run charges Wade with drug conspiracy on two sightings of Ruth's own car on Route 9, and Ruth with drug diversion on two camera pictures of a short person with an unclear face. Both count as proven, so this earns Full resolution | Let a case say which records **prove** a fact and which only **point to** it. Pointers would still be good for a warrant, but not for a finding. It is a general change to grading, so I'd build it at the start of 11b |
| D2 | **Ruth's Route 9 trips count for Wade's ring.** The bible lists them only for Wade's threat | Take the ring off them, whatever you decide on D1. On its own it doesn't solve D1: I tried it on a copy, and the fastest run then cites two sightings of Travis's truck. The case still passes |

## What I changed in the data

| Where | Change | Why |
| --- | --- | --- |
| `manifest.json` | Full resolution marked as the `goal` | The checker has to know the best ending |
| `truth/facts.json` | The Columbus sighting is refuted by the cabin and the abduction (`refutedBy`) | Says what exposes a false tip |

The story is as it was.

## Not checked

- Whether a player would think of a route (11c).
- Whether a text gives something away.
- Tower dumps beyond a few minutes around the events that matter.
