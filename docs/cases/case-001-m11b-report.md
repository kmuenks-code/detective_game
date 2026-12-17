# Case 001: milestone 11b report (missing text, and what counts as proof)

As of 2026-12-17. Case 001 now has all its text, and the report no longer accepts thin proof. **All new texts are drafts.** They are collected at the end, so you can correct them in one place.

## Where it stands

| Check | Result |
| --- | --- |
| `case:check`, 5 other seeds, co-presence | No errors, no warnings |
| `case:solve` | Passes. Every critical fact has two ways. One warning: clearing Gary hangs on the store's own records |
| Best ending | Reachable by Day 1, 14:49 with 15 leads, for someone who knows where to look |
| Tests | All pass |
| In the browser | Played: the briefing, interviews with Ruth, Wade, Maya and Kendra, a finding that rests on pointers only, filing, the debrief |

## Your decisions, as built

| Decision | Now |
| --- | --- |
| Pointers can add up | A record shows a fact or only points to it. Pointers of 2 different kinds prove a finding, and of 3 an accusation. The form tells the player the rule, never which record is which |
| Ruth only says where the cabin is | Once broken, she tells the whole story and names the cabin. She doesn't go there |
| Daniel's wallet and keys | Under the driver's seat of Cody's pickup, which is parked at the tire shop. They take a warrant |
| Ron Tillis | Repeats the Columbus story when shown the tip, dodges about Wade, never admits it was a lie |

The decisions still open in older reports are built as recommended in the plan. Two changed something: Ruth's trips on Route 9 no longer count for Wade's ring, and "Drug conspiracy" is accepted for Ruth too.

## What you should know

| # | What | For you |
| --- | --- | --- |
| 1 | **Ruth can break very early.** A canvass at Linden Court brings the neighbor's statement about a man in a tow-company jacket. Shown to Ruth, it makes her name the cabin by Day 1, 10:33. Daniel can be rescued about two hours later | Decide in the playtests (11c). One way to slow it: she needs to see two things |
| 2 | **A ransacked apartment alone no longer breaks Ruth.** The bible says she breaks when shown that *Wade's people* are hunting Daniel, and the apartment doesn't say who did it | Tell me if it should |
| 3 | **Gary said Daniel was promoted "on Monday".** On Day 1, a Monday, that sounded like today. He now says "three weeks ago", like the briefing | – |
| 4 | **The briefing was folded away when a new game started.** It now starts open | – |
| 5 | **Two statements by one person about the same event** used to hide each other in the report. They now count as one record for everything they said | – |

### Where the pointers differ from the plan

| Fact | Difference | Why |
| --- | --- | --- |
| Wade's ring | Dispensing entries only point to it. Nothing but Ruth's word shows it outright | An entry names a driver, not Wade |
| Wade's ring | Trucks passing on Route 9 and truck registrations don't count | Anyone's truck uses Route 9, and a registration says nothing about pills |
| The cabin | Lyle's word points to it. The propane order shows it | Lyle knows about a delivery, not about Daniel |
| The apartment search | The apartment itself and the phone records only point to it | Neither says who was there |

### New in the engine

All of it is generic: `pointers` on a fact, `pointsOnly` on a check that finds nothing, `pointerKinds` on a sentence, a question's own lines for not answering, and people who dodge a subject for good. No names from the case are in `engine/` or `ui/`. The authoring guide covers them in §6.1, §18 and §27.

## Left for 11c

- How early Ruth breaks, and how early a rescue is possible.
- Whether the stricter proof feels fair. The checker only shows that it can be met.
- How much ordinary traffic, dispensing and tips there should be.

## All new texts

### Title and briefing

> **Sunday Dinner**
>
> Monday, December 14, 8:00. Erin Mercer is at the front desk. Her brother Daniel, 29, didn't come to Sunday dinner, and he isn't answering his phone. Three weeks ago he was made assistant manager at Hollis Drug on Main Street. He lives at Linden Court. Nobody has heard from him since the weekend. You have 72 hours.

### Ending and hints

| Where | Text |
| --- | --- |
| Full resolution | Daniel Mercer is alive, and the doctors expect him to recover fully. The case reaches past the people who took him, to the man behind it. |
| Hint, Wade's part not proven | Look one step beyond the people you could prove had a hand in this. Who did they call, and who paid whom? |
| Hint, every case: only pointers cited | A conclusion in your report rests on records that only point to it. Records of other kinds could have settled it. |

### Interviews

The first column says when a line is used. Dale Burkett has no statements: he only dodges. `{day}` becomes the weekday the person remembers. Maya is a day off about the last call, as the bible says.

#### Gary Holcomb

| What | Line |
| --- | --- |
| `daniel_promoted` | I made Daniel assistant manager three weeks ago. He closes most nights now. |

#### Dr. Alan Voss

| What | Line |
| --- | --- |
| Opening | This is Alan Voss. You said this is about some prescriptions? |

#### Denise Novak

| What | Line |
| --- | --- |
| Opening | Daniel? I only know him to say hello. |

#### Neil Garrison

| What | Line |
| --- | --- |
| Opening | Thanks for calling me back. I wasn't sure it was worth mentioning. |

#### Ruth Kessler

| What | Line |
| --- | --- |
| Opening | You're here about Daniel. I don't know how much help I can be. |
| Dodging | I'm sorry. I'd rather not talk about that. |
| Dodging | Please. I really can't help you. |
| Dodging | Is there anything else? |
| `lie_daniel_quit_and_left` | Daniel told me on Saturday he was quitting. He said he was leaving town. |
| `abduction` | I took him. Saturday night, from the back door. It was my idea. My son only helped because I asked him to. Daniel got scared, and he fell down the stairs. |
| `not_voluntary` | Daniel didn't leave town. We made it look like he did. |
| `location` | Daniel is at my husband's old cabin, up in Harlan County, off County Road 14. He's hurt. Please go and get him. |
| `hiding_plan` | I had to get to him before Wade did. I thought I could hide him until I came up with something better. |
| `wade_threat` | Wade Pruitt wants Daniel dead. He's still looking for him. |
| `scheme` | I filled prescriptions in Dr. Voss's name. He never wrote them. He doesn't know anything about it. It's been more than a year. |
| `wade_ring` | The pills were for Wade Pruitt. His drivers picked them up at the drive-thru. |
| `coercion` | My son owed Wade money. He said I could fill a few prescriptions for him, or my son would pay some other way. It was never just a few. |
| `blackmail` | Daniel found out what I was doing. He wanted $25,000 to keep quiet. |

#### Wade Pruitt

| What | Line |
| --- | --- |
| Opening | I've got trucks out. Make it quick. |
| Dodging | I don't see how that's my business. |
| Dodging | I run a towing company. Ask me about that. |
| Dodging | Next question. |
| Not knowing | Couldn't tell you. |
| Not knowing | Means nothing to me. |
| Not knowing | You'd have to ask somebody else. |
| `lie_wade_barely_knows_ruth` | Ruth Kessler? Towed her car once. That's all I know about her. |
| `lie_travis_at_tow_lot` | Travis was here at the lot on Sunday. All afternoon. |

#### Maya Torres

| What | Line |
| --- | --- |
| Opening | It's about Daniel, isn't it? I keep thinking he'll text me. |
| `daniel_wants_to_leave` | Daniel was always talking about leaving. Quit, get out of Bellwether, start over somewhere new. |
| `daniel_maya_breakup` | We'd just broken up, about a week before all this. It was a {day}. |
| `maya_last_call` | The last time we talked was on {day}. He called me in the evening. |

#### Kendra Shaw

| What | Line |
| --- | --- |
| Opening | If this is about Daniel, I didn't do anything. |
| Dodging | Why are you asking me that? |
| Dodging | I'd rather not get into it. |
| `daniel_promoted` | Daniel got assistant manager three weeks ago. I wanted it too. They picked him. |
| `daniel_stayed_late` | Daniel stayed late. I saw it three or four times. We'd be closed, and he'd still be hanging around the pharmacy. |
| `kendra_angry_posts` | Okay, I posted some things. I was mad about the promotion. That's all it was. |

#### Ron Tillis

| What | Line |
| --- | --- |
| Opening | I'm working. What do you want? |
| Dodging | I just drive a truck. |
| Dodging | You'd have to ask Wade about that. |
| Dodging | I've got nothing to say about that. |
| `columbus_sighting` | Yeah, that was me. I saw him at the bus station in Columbus, Monday morning. I told you people already. |

#### Dale Burkett

| What | Line |
| --- | --- |
| Opening | Did I do something? |
| Dodging | I go where they send me. |
| Dodging | I'm not talking about my job. |
| Dodging | Ask Wade. He runs it. |

### Ordinary people (shared by every case)

Anyone in town can say or post these, so they say nothing about who the person is.

#### Asked where they were, with no answer

New ones, of 3 in all:

- I'd have to think. Nothing stands out.
- I'm not sure. I don't keep track.
- I couldn't say, not offhand.

#### Tips about a person, saying nothing

New ones, of 10 in all:

- I wanted to ask about {about}. I keep thinking about it, that's all.
- This is about {about}. I don't have anything to tell you. I only want to know whether it's safe around here.
- I went to school with somebody by that name, or close to it. About {about}. It may not be the same person.
- I had a dream about {about}. I know how that sounds.

#### Tips about a person, with a sighting

New ones, of 4 in all:

- You're asking about {about}. I was walking past {place} on {day}. I saw {vehicle} around {time}. I didn't think anything of it then.

#### Tips about a vehicle, saying nothing

New ones, of 5 in all:

- I'm calling about {about}. Is there a reward?
- It's about {about}. I couldn't tell one from another, to be honest.

#### Tips about a vehicle, with a sighting

New ones, of 4 in all:

- I don't know much about cars. But you want {about}, and there was {vehicle} going past {place}, {day}, about {time}.
- I'm calling about {about}. {day}, around {time}, {place}. I saw {vehicle}. That's all I can tell you.

#### Canvass

New ones, of 10 in all:

- I was taking the trash out {day}, around {time}. There was {vehicle} going by. I didn't know the driver.
- Only {vehicle}, {day}, about {time}. People come through here all the time.
- I heard an engine {day}, around {time}, and looked out. It was {vehicle}. It didn't stop.
- I was out front {day}, about {time}, and I saw {vehicle} go by. That's the only thing I remember.
- I remember {vehicle} on {day}. It must have been around {time}. It needed a wash.
- There was {vehicle} at {place}, {day}, around {time}. I only noticed because I was waiting for somebody.
- You mean like a car? There was {vehicle}, {day}, about {time}. I couldn't tell you more than that.

#### Posts

New ones, of 60 in all:

- Whoever returned my shopping cart, thank you.
- Finally tried making the good chili recipe. It was good.
- Does anyone else's internet go out when it rains?
- Ordered a small. Got a large. Best day of the week.
- Who decided Mondays go first?
- Third red light in a row. I'm taking it personally.
- If you're missing a brown dog, he's on our porch and he's fine.
- Dog has been picked up. Thanks, everybody.
- Tried to fix the sink. Called a plumber.
- Good book, good chair, phone off.
- Who has a ladder I can borrow?
- Ladder found. You people are great.
- Walked all the way home before I remembered I'd driven.
- Four tries to parallel park. There was an audience.
- Looking for a used dryer that works. The last word matters.
- Somebody left a whole pie on the wrong porch. It was the right porch.
- Free to a good home: one treadmill, barely used.
- Selling two tickets for Friday. Message me.
- Bake sale at the church on Saturday. I'm bringing the lemon bars.
- Somebody at work keeps eating my lunch. I will find out.
- Does the laundromat take cards now?
- Haircut. Nobody noticed.
- Not one good thing on TV.
- Anyone have a truck I can borrow for an hour?
- I have been on hold for forty minutes. I know the song now.
- The new stop sign is doing its best.
- Garage sale Saturday, eight to noon. No early birds.
- I said no early birds.
- Why is every song on the radio from when I was in school?
- Pancakes for dinner. I'm an adult.
- The good scissors are missing again.
- Cleaned out the garage. Found a second garage.
- Trying to remember the name of that diner that closed.
- Burned the rice again.
- Does anyone want banana bread? Please want banana bread.
- Wrong number called again. We had a nice talk.
- Looking for the other half of a set of bookends.
- Could the person with the loud truck please not, at five in the morning?
- Anybody know who does good gutters?
- Won four dollars on a scratch ticket. I'm buying lunch.
- Finally fixed the porch light.
- Meeting could have been an email.
- Reunion photos are up. We all got old.
- Left my umbrella somewhere. If you find a green one, it's mine.
- The bakery was out of rye by nine.
- Whoever plays trumpet on Elm, you're getting better.
- Is the bridge open again?
- Five more minutes.

#### Photos

New ones, of 18 in all:

- A cat on a windowsill
- A birthday cake with too many candles
- A half-painted bedroom wall
- A child on a new bike
- Somebody's shoes at the edge of a lake
- A row of jars on a shelf
- A sunset over a parking lot
- A hand holding a small fish
- A table set for six
- An old photo of a wedding, held up to the camera
- A pile of laundry
- A cake that fell in the middle
