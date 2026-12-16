# Case 001: milestone 8e report (social media, tips, canvass, appeals)

As of 2026-12-16. Slice 8e built the tip line, public appeals, the canvass and social media. This report says which rows of the bible's evidence map it opens, which texts and values I wrote, and what needs your decision.

- **Plays**: a player can do it now, and a test or script covers it.

## Evidence map

| Row | Now |
| --- | --- |
| `fact.apartment_search`, B (the neighbor) | **Plays.** Canvassing Linden Court finds Denise Novak: a man in a tow-company jacket, and a tow truck she remembers as red |
| Kendra's angry posts | **Plays.** Two posts, gone an hour after her interview. Brooke's share keeps the first one's wording, and a warrant to the platform returns both |
| The Columbus tip | **Plays.** The caller's number belongs to Ron Tillis, a Pruitt Towing driver. Ruth's call records lead to Wade, and his show a call to Tillis 20 minutes before the tip |
| Lyle's tip | **Plays.** After an appeal. He gives his name but not whose cabin it is; his interview does, and the player can go there |
| The depot traveler's mistake | **Plays.** He calls on Day 1 at 18:30 without an appeal. The ticket for the 5:40 bus (Owen Strand) and the depot camera settle it |
| Orchard Rd doorbell camera | **Plays.** Found by a canvass there, no longer by a visit |

Scripts: `case-001-canvass.json`, `case-001-posts.json`, `case-001-false-tip.json`, `case-001-lyle.json`. The idle, quiet and loud runs end exactly as before.

## Decisions for you

| # | Question | Recommendation |
| --- | --- | --- |
| D1 | **An account's own posts are enough for a warrant.** Two posts about firewood would do, because they are records about that account. Phones and bank accounts follow the same rule | Keep it for now and tighten it for all of them at once when findings are built (milestone 10) |
| D2 | **Ron Tillis says nothing when interviewed.** He won't repeat his lie about Columbus, so only Wade's call records expose him | Give him lines if he should be confrontable |
| D3 | **Kendra can't be asked for consent** to her account records, because nothing in the bible says she would | Fine: the warrant is the way |
| D4 | **An appeal doesn't jog anyone's memory.** DESIGN §6.2 mentioned better witness recall. Nothing does that now: people come forward only through a behavior rule, as Lyle does | Leave it out |

## Texts I wrote (all DRAFT)

| Who | Text |
| --- | --- |
| Kendra, Day -20 | "Guess who didn't get it. Guess who did. Unbelievable." |
| Kendra, Day -19 | "If you ever wonder whether hard work pays off: it doesn't." |
| Brooke, sharing the first | "She earned that job." |
| Daniel, Day -4 | "Thinking about quitting and starting over somewhere new." |
| Traveler's tip | "I was at the bus depot early Sunday. A young guy with a duffel got on the 5:40. I think it was him, the one who's missing." |
| Columbus tip | "That missing guy, Daniel Mercer? I saw him at the Columbus bus station Monday morning." |
| Lyle's tip | "I deliver propane in Harlan County. We got a rush order for a cabin nobody uses in winter. Seemed odd." |
| Neighbor | "There was a man here Sunday afternoon in one of those tow-company jackets." / "A tow truck, parked out front. Red, I think." |
| Lyle, interviewed | "You're calling about the cabin? I wondered if anybody would." / "Ruth Kessler wanted a rush fill at the Kessler cabin, off County Road 14. I've never filled that tank in winter. Nobody goes up there." |
| Traveler, interviewed | "A young guy with a duffel got on the 5:40 at the depot. [...] I saw the picture of the one who's missing, and I thought: that's him." |

## Values I chose (all DRAFT)

| What | Value |
| --- | --- |
| Platforms in Bellwether | Pikto (photos), Circles (friends), Shortwave (public posts), Town Board (community) |
| Tip line | 555-0100 |
| Households | Linden Court 24, around Ruth's house 8 |
| Ordinary tips | about 4 a day, three times that for two days after an appeal |
| Time | canvass 60 min, a search of social media 15, the platform's answer 6 hours after the court's |

What ordinary callers, neighbors and people online say are placeholder texts in `rules/world-rules.json`. There are few of them, so they repeat.

## Known limits

- **No direct messages** on platforms. Texts cover private messages.
- **Photos are words** ("A dog asleep on a couch"), with no location data of their own.
- **Old saves of this case can't be continued**, because its data changed. The game says so.

## Reusability

Nothing in the engine or the interface is specific to this case. case-000 covers every action, a deleted post with a share, a tip and a canvass. case-002 has a farmer who is found by a canvass, with data only.
