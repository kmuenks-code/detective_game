# Case 001: milestone 4 report (cameras, plate readers, registration)

As of 2026-12-14. Milestone 4 built CCTV, plate readers and vehicle registration as real subsystems. This report walks every cell of the Case 001 bible's evidence map (and the timeline, lies and mistakes rows) that relies on a camera, a plate reader or a registration record, and says for each one:

- **Expressible**: the engine can produce this evidence from events.
- **In data**: Case 001's events and sources produce it today.
- **Needs data** or **Engine gap**: what is missing.

**Status: decisions applied (2026-12-14).** You approved every recommendation. The data changes and the engine fixes G1 and G2 are in, the bible is updated, and Case 001 checks clean (`case:check -- cases/case-001 --seeds 5 --copresence`, all three run scripts). `tests/case-001.test.ts` now also plays the camera, plate-reader and registration paths below. The cell-by-cell walk that follows is the state **before** the changes, kept as the record of why each was made; "Applied" lists what changed.

## Applied

| Item | What changed |
| --- | --- |
| N1 | `concealed: [Cody]` on `evt.hooded_driver` and `evt.cody_walks_to_car`. The depot camera now shows one record at 00:22: average height, heavy, face hidden, unnamed |
| N2 | Daniel 183 cm, slight (camera: tall, slight); Cody 170 cm, heavy (average, heavy); Ruth 163 cm, medium (short); Travis 188 cm, heavy (tall). Values I chose; the bible only says Cody is shorter and heavier |
| N3 | Daniel: silver Honda Civic sedan `HKM-3082`. Ruth: blue Subaru Forester SUV `DWT-5619`. Cody: black Chevrolet Silverado pickup `JPF-7240`. Tow trucks (dark maroon Ford F-550): Travis `LVS-2958`, driver A `NZB-6031`, driver B `RCE-4476`. The three family plates share no letters, so a partial read can't confuse them. Colors are from the traffic catalog, so filters match background cars |
| N4 | `generators/traffic.json`: Main St and Route 9 (main-road profile, half volume), depot approach (side street), depot lot, CR-14 and Linden Court (side street, half). Window D-3 00:00 to D4 08:00: about 3,700 passes by 1,700 background vehicles, each with a named owner. The bake takes a few seconds |
| N5 | Hollis Drug is three places: `campaign:loc.hollis_drug` (front, sales floor, back office), `…_pharmacy` and `…_dock` (rear lot and loading dock), with `part_of` links and 1-minute travel edges. Dispensing, logins, the photographs, the late stays and the confrontation moved to the pharmacy; the abduction (disarm, parking, struggle, loading, rearm, the ping and both departures) and the dock evidence moved to the dock. The front camera covers Main St and the front; the dock camera covers the dock |
| N6 | `campaign:src.hollis_pharmacy_cam` (30-day default retention, owned by Hollis Drug); Gary can consent to it. It shows Daniel alone on Day -9 and with Kendra on Days -8 and -6, which settles Kendra's mistake |
| N7 | `evt.ruth_leaves_home` D-1 22:35 to 22:51 (her car, no phone), to the side street where she picks Cody up. The doorbell camera shows her car leaving |
| G1 | Cameras merge a subject's sightings at one place within `cctv.mergeWithinMinutes` (5) into one record; the face is hidden only if every merged sighting concealed it |
| G2 | New `listed_driver` link. Registration records list the drivers; "vehicles by owner" on a person also finds vehicles listing them. The three trucks list their drivers, so Travis's name leads to `LVS-2958`, registered to Pruitt Towing |
| Visits | A visit now also reveals the visited place's parts and wholes (`part_of`) and their cameras, so the player can reach the pharmacy and dock cameras from the store |
| D3, D4, D6 | Kept: default camera quality 0.7 everywhere, plate readers 30 days, access-event consolidation at milestone 8 |

Still open: the registration record's "Source" is the vehicle itself (no registry source yet), and vehicles have no `markings` (G3). Neither blocks a bible path.

How this was checked: a scan of every story event (tags `core`, `conspiracy`, `red_herring`, `coincidental`) that each camera and reader covers, using the same placement rules the subsystems use, plus a read of the sources, vehicles, characters and retention rules. The scan covers baked events only. Scheduled events (supply runs) and threat-clock events (tailing) are added at run time, and the subsystems read those too.

## Facts that matter for every camera cell

- **Default camera quality is 0.7** (`cctv.defaultQuality`, provisional). That is below `identifyMinQuality` (0.75), `makeMinQuality` (0.75) and `plateFullMin` (0.8). No Case 001 camera sets its own `quality`, so every camera gives **partial plates, no makes and no named faces**. Plate readers always give full plates. This matches the bible's intent (cameras narrow the search, readers and registrations close it), but it is a choice to confirm per camera (D3).
- **All six Case 001 vehicles have placeholder plates and makes** (`PLACEHOLDER-1` to `-6`), so a partial plate from a camera can't yet be searched meaningfully.
- **No character has `heightCm` or `build`**, so camera person records show no height band or build.
- **Hollis Drug is one place** (`campaign:loc.hollis_drug`) plus the drive-thru. The engine has no place nesting.
- **No traffic generators.** The readers and cameras show only story vehicles, so a search has no haystack.

## The evidence map, cell by cell

| Fact / path | What the bible says | Expressible | In data | Needs |
| --- | --- | --- | --- | --- |
| not_voluntary, A (CCTV) | Depot CCTV at 00:22: a hooded driver, shorter and heavier than Daniel, leaves the car and walks away | Yes: person records with height band, build and `face: hidden` | Partly. `depot_cam` covers the lot; `evt.hooded_driver` (00:22) and `evt.cody_walks_to_car` (00:22) both place Cody there | **N1**: `concealed: [cody]` on both events. Without it, a camera of quality ≥ 0.75 would name Cody once the player knows him. **N2**: `heightCm` and `build` for Cody and Daniel. Today the record says only "a person". **G1**: these are two records for one moment |
| not_voluntary, A (car arrives) | Depot lot: Daniel's car at 00:20 | Yes | Yes. `evt.daniel_car_lot_reader` (00:19) is read by `depot_lot_reader` (full plate) and seen by `depot_cam` (partial plate) | **N3**: real plate |
| car_staged, A (plate readers) | Cody's plate near the depot at 22:50 and leaving at 00:41 | Yes: reader pull or plate search | Yes. `depot_area_reader`: `cody_depot_approach_in` D-1 22:48 and `_out` D0 00:41 | N3; **N4**: traffic for volume, so "search near the depot that night" means sifting |
| wade_ring, A (registration) | The dispensing-log "patients" are three people whose vehicles are registered to Pruitt Towing's LLC | Partly | The three trucks are `registered_to` `org.pruitt_towing` and `driven_by` Travis and the two drivers. "Vehicles by owner" on Pruitt Towing returns all three | **G2**: a registration record names only the owner. Nothing connects a *person* in the dispensing log to a truck: "vehicles by owner" on Travis finds nothing. See G2 |
| wade_ring, A (drive-thru CCTV) | Drive-thru CCTV shows Pruitt tow trucks at pickup times | Yes: vehicle records (color, body type, partial plate) | Yes. `hollis_drive_thru_cam` sees each forged pickup. With the 30-day store retention, the last 6 series pickups plus Day -8 and Day -5 are retrievable | **G3** (optional): "Pruitt" lettering on the trucks. Today the player gets "dark maroon tow truck, partial plate" and must use registration to name the company, which is arguably the lesson |
| abduction, A (Main St CCTV) | Main St CCTV shows Ruth's car turning into the rear lot | Yes | Yes. `hollis_front_cam` covers Main St: `ruth_car_main_st` D-1 23:08, direction `into_rear_lot`. Occupants (Ruth, Cody) are hidden, as intended | N3 |
| location, A (plate readers) | Ruth's car at the CR-14 junction reader D0 00:58 and on each supply run | Yes | Yes. `cr14_reader`: `ruth_cr14_out_d0` 00:58, `_back_d0` 02:32, and `supply_dN.cr14_out/back` from the schedule | N3 |
| location, B (store CCTV, timeline only) | Harlan Farm and Feed CCTV of the supply run | Yes | Yes, at run time: the supply runs place Ruth at `harlan_feed`, which `feed_store_cam` covers | N2 for Ruth if the description matters |
| apartment_search, A (building camera) | Linden Court camera: a Pruitt tow truck at 13:58 on Day 0, lost at T+30 | Yes, including the overwrite note | Yes. `linden_cam` sees `tow_truck_linden_in` 13:58, `_parked`, `_out` 14:38. Retention `cctv_linden_court` (48 h) overwrites it at exactly T+30 | N3. Travis is also seen as a person through the neighbor's sighting at 14:02 (see G1) |
| apartment_search, C (plate readers) | Travis's truck on Route 9 heading toward Linden Court at 13:50 | Yes | Yes. `route9_reader`: `travis_route9_in_d0` 13:50, `_out_d0` 14:46 | N3 |
| wade_threat, A (plate readers) | Ruth's visit to the tow lot (Route 9 reader); Travis behind Ruth at CR-14 once tailing starts | Yes | Yes. `ruth_route9_in_d2` 13:02 and `_out_d2` 13:48; `tail_d2.cr14` and `tail_d3.cr14` are added by the threat clock 4 minutes after Ruth's pass | N3 |

## Timeline, lies and mistakes rows

| Row | Bible | Status | Needs |
| --- | --- | --- | --- |
| Day -1 22:14: Daniel arms the alarm (front CCTV) | The front camera sees him close up | **Not in data.** `daniel_arms_d1` happens inside `loc.hollis_drug`. The front camera covers Main St, so it sees only his car leaving at 22:16 | **N5**: split Hollis Drug into places (front, pharmacy, dock) and point the front camera at the front |
| Days -8 to -4: Daniel lingers after close (store CCTV) | Store CCTV shows it | **Not in data.** The only camera covering the store interior is the dock camera, which has been in outage since D-121 | N5 plus **N6**: a pharmacy-area camera |
| Kendra's mistake ("three or four times") | Exposed by the schedule and pharmacy-area CCTV | Same: no pharmacy camera | N5, N6 |
| Day -1 23:21: rear dock camera broken for four months | Maintenance ticket; no footage | **In data.** `evt.dock_cam_down` (D-121) is a `source_outage`. A dock pull returns a gap record with reason `broken`, derived from the outage | Today the dock camera covers all of Hollis Drug, so the outage also hides the store interior. N5 fixes that |
| Cody's lie ("home all night") | Plate readers near the depot | In data (see car_staged) | N3 |
| Travis's alibi (via Wade) | Building camera; Route 9 reader | In data (see apartment_search) | N3 |
| Ruth's home (locations table) | Doorbell camera across the street | Partly. `orchard_rd_doorbell` sees her car arrive home at D0 02:15. No event shows her leaving home that evening | **N7** (optional): a departure event, if the doorbell should support "her car left at …" |
| Retention schedule | Store 30 d, depot camera and lot reader 14 d, Linden Court 48 h | In data: `cctv` 30 d by default, plus overrides `cctv_depot`, `plate_reader_depot`, `cctv_linden_court` | Readers default to 30 days (provisional). That means Route 9 shows only the last month of the 14-month pickup pattern (D4) |

## Proposed data changes (approved)

| # | Change | Files |
| --- | --- | --- |
| N1 | `concealed: ["case-001:char.cody"]` on `evt.hooded_driver` and `evt.cody_walks_to_car` | `truth/events-3-abduction.json` |
| N2 | `heightCm` and `build` for Cody and Daniel, at least (the bible says only that Cody is "shorter and heavier"). Optionally Ruth and Travis. **I need the values from you** | `world/characters.json` |
| N3 | Real plates, makes and colors for the six vehicles. **I need these from you** or your OK to pick them. Constraint: Cody's, Ruth's and Daniel's plates should stay distinct under a partial read | `world/things.json` |
| N4 | Traffic generators at the depot approach, depot lot, Route 9, CR-14, Main St and Linden Court (existing `vehicle_traffic`, existing profiles), with owners named from the catalog | `generators/traffic.json` (new) |
| N5 | Split Hollis Drug into front, pharmacy and dock places; move the store events to the right part; point the front, dock and new pharmacy cameras at their parts; add travel edges | `settings/bellwether/world/places.json`, `sources.json`, Case 001 truth files |
| N6 | A pharmacy-area camera (30-day retention, owned by Hollis Drug, Gary can consent) | `settings/bellwether/world/sources.json` |
| N7 | Optional: Ruth's departure from home on D-1, so the doorbell shows her car leaving | `truth/events-3-abduction.json` |

## Engine gaps (generic fixes)

- **G1: duplicate camera records.** A camera makes one record per event, so two events covering one moment give two records: the hooded-driver sighting plus Cody's walk; the neighbor's sighting plus Travis's visit. Each is accurate, but it reads as two people. **Proposed fix:** merge observations of the same entity by the same camera within a few minutes into one record that derives from all of them (window in world rules). Both case-000 and case-002 show this too (a witness sighting duplicates the vehicle pass).
- **G2: fleet vehicles and their drivers.** Registration records show only the registered owner. **Proposed fix:** registration records also list the vehicle's `driven_by` people as "listed drivers", and "vehicles by owner" becomes "vehicles by person or company", finding vehicles a person owns *or* is listed on. This is generic: fleet and insurance registrations commonly list drivers. Alternative (data only): give each driver a personal vehicle registered to the LLC. That reads less naturally and loses the truck-at-the-drive-thru link.
- **G3 (optional): vehicle markings.** A public vehicle attribute `markings` (lettering or livery, for example "Pruitt Towing") that cameras report above a quality threshold. Without it, the drive-thru footage points at "a dark maroon tow truck".
- **Registration source label.** The record's "Source" column currently shows the vehicle itself. It should name the registry (a world-rules or setting source such as a state motor-vehicle registry). Small and generic; needs a setting source entity for Bellwether.

## Decisions (approved as recommended)

- **D1:** Approve N1, N4, N5 and N6 as proposed?
- **D2:** For N2 and N3, will you supply the heights, builds, plates, makes and colors, or should I pick values that satisfy the constraints?
- **D3:** Camera qualities. Keep the 0.7 default everywhere (partial plates, no faces), or raise specific cameras? For example, the drive-thru camera to 0.8 for full plates. The depot camera should stay below 0.75 either way, so it never names the hooded driver.
- **D4:** Plate-reader retention. 30 days by default (provisional), or longer so Route 9 shows more of the 14-month pickup pattern?
- **D5:** Fix G1 and G2 now, as part of applying the checkpoint, or schedule them?
- **D6:** Leave the M8 event-type consolidation (`alarm_arm`, `alarm_disarm`, `badge_out`, `system_login` → one `access` type with an `action` payload) for milestone 8, when the access-log subsystem is built? I recommend yes; today these types sit in the access-log vocabulary marked "awaiting subsystem".
