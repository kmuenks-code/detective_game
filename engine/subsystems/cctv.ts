import { z } from "zod";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import { placementsOf } from "../model/event-types";
import type { WorldEvent } from "../model/event";
import type { CharId, EntityId, EvtId, LocId, SubsystemId } from "../model/ids";
import { parseId } from "../model/ids";
import { heightBand } from "../model/person";
import { GameTime } from "../model/time";
import type { CctvRules } from "../model/world-rules";
import { Rng } from "../rng/rng";
import type { EvidenceDraft, Resolver } from "../runtime/resolvers";
import { CCTV, CCTV_ATTR, CCTV_VOCABULARY } from "./cctv.vocab";
import { GAP_SPEC, cmpStr, coveredLocations, gapDrafts, inOutage, outagesOf, relevanceOf, retainedWindow } from "./common";
import { PERSON_ATTR } from "./core.vocab";
import { VEHICLE_ATTR } from "./vehicles.vocab";
import type { ProvenanceInput, SubsystemDef } from "./types";

/**
 * CCTV (DESIGN §6.2): a camera "sees" every vehicle and person that an event places at a place it
 * covers, inside the requested window and its retention. One evidence item per appearance: a
 * subject's sightings at one place within `cctv.mergeWithinMinutes` of each other are one record.
 *
 * What can be read depends on the camera's quality (world rules `cctv`): full or partial plates,
 * the make, and whether a face is clear. A clear, unconcealed face is named only if the player
 * already knows that person; anyone else is a description (height band, build). The masked
 * characters of a partial plate come from a fork of the bake seed keyed by camera, first event and
 * vehicle, so the same pass always reads the same, however often it is pulled.
 *
 * People riding in a vehicle (`occupantsHidden` event types) aren't seen; `unseen` actors aren't
 * there to see; `concealed` actors are seen but their faces are hidden.
 */

const Nullable = <T extends z.ZodType>(t: T) => t.nullable();

export const VehicleSeen = z.strictObject({
  until: Nullable(GameTime),
  color: Nullable(z.string()),
  bodyType: Nullable(z.string()),
  make: Nullable(z.string()),
  /** The plate as read: full, partial with `?` for unreadable characters, or null. */
  plate: Nullable(z.string()),
  /** The plate's issuing state: legible only on a full read. */
  state: Nullable(z.string()),
  plateRead: z.enum(["full", "partial", "none"]),
  direction: Nullable(z.string()),
});

export const PersonSeen = z.strictObject({
  until: Nullable(GameTime),
  height: z.enum(["short", "average", "tall", "unknown"]),
  build: z.enum(["slight", "medium", "heavy", "unknown"]),
  face: z.enum(["clear", "unclear", "hidden"]),
  /** The person's name, only when the face is clear and the player knows them. */
  name: Nullable(z.string()),
});

export function cctvQuality(cam: Entity | Character, rules: CctvRules): number {
  const q = cam.attrs[CCTV_ATTR.quality];
  return typeof q === "number" ? q : rules.defaultQuality;
}

function buildOf(v: unknown): "slight" | "medium" | "heavy" | "unknown" {
  return v === "slight" || v === "medium" || v === "heavy" ? v : "unknown";
}

/** Masks some characters of a plate. Fewer masked the closer quality is to a full read. */
export function partialPlate(plate: string, quality: number, rules: CctvRules, rng: Rng): string {
  const positions = [...plate].map((ch, i) => (/[A-Za-z0-9]/.test(ch) ? i : -1)).filter((i) => i >= 0);
  const span = rules.plateFullMin - rules.platePartialMin;
  const lost = span > 0 ? (rules.plateFullMin - quality) / span : 1;
  const k = Math.min(Math.max(1, 1 + Math.floor(lost * 3)), Math.max(1, positions.length - 2));
  const masked = new Set(rng.shuffle(positions).slice(0, k));
  return [...plate].map((ch, i) => (masked.has(i) ? "?" : ch)).join("");
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** One subject at one covered place during one event, clipped to the request. */
interface Sighting {
  kind: "veh" | "char";
  entity: string;
  location: string;
  tFrom: number;
  tTo: number;
  events: WorldEvent[];
  /** The face is hidden: concealed in every merged sighting (one clear look is enough). */
  concealed: boolean;
  direction: string | null;
}

/**
 * Joins sightings of the same subject at the same place that overlap or follow within `within`
 * minutes. A merged sighting spans them all and derives from all their events; its face is hidden
 * only if every part was concealed; its direction is the first one recorded.
 */
export function mergeSightings(sightings: readonly Sighting[], within: number): Sighting[] {
  const sorted = [...sightings].sort(
    (a, b) => cmpStr(a.entity, b.entity) || cmpStr(a.location, b.location) || a.tFrom - b.tFrom || cmpStr(a.events[0]!.id, b.events[0]!.id),
  );
  const out: Sighting[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && last.entity === s.entity && last.location === s.location && s.tFrom <= last.tTo + within) {
      last.tTo = Math.max(last.tTo, s.tTo);
      last.events.push(...s.events);
      last.concealed = last.concealed && s.concealed;
      last.direction ??= s.direction;
    } else out.push({ ...s, events: [...s.events] });
  }
  return out;
}

/** Cameras see what's at their places; a camera covering several places sees each. */
const cctvPull: Resolver = (input, world) => {
  const cam = input.target;
  if (!cam || !input.window) return { evidence: [], reveals: [] };
  const rules = world.baked.worldRules.cctv;
  const reliability = world.baked.worldRules.reliability[CCTV] ?? 0.9;
  const quality = cctvQuality(cam, rules);
  const covered = coveredLocations(cam);
  const kept = retainedWindow(cam, input.window, input.retainedFrom);
  const notes = kept.note ? [kept.note] : [];
  if (kept.from > kept.to) return { evidence: [], reveals: [], notes };
  const { from, to } = kept;

  // Footage exists up to the moment the request was filed.
  const events = world.events().filter((e) => e.t <= input.requestedAt);
  const outages = outagesOf(events, cam.id, from, to);
  const evidence: EvidenceDraft[] = gapDrafts(CCTV, cam, outages, from, to, reliability);
  const { vocabulary } = world.baked;
  const seed = world.baked.bake.seed;

  // 1. Every sighting: one per subject, place and event.
  const sightings: Sighting[] = [];
  for (const e of events) {
    if (e.type === "source_outage" || vocabulary.eventType(e.type)?.observable === false) continue;
    const hasVehicle = e.actors.some((a) => parseId(a)?.kind === "veh");
    const hideOccupants = hasVehicle && vocabulary.eventType(e.type)?.occupantsHidden === true;
    const seen = new Set<string>();
    for (const p of placementsOf(vocabulary, e)) {
      if (!covered.has(p.location as LocId) || p.tEnd < from || p.t > to) continue;
      const kind = parseId(p.entity)?.kind;
      if (kind !== "veh" && kind !== "char") continue;
      if (kind === "char" && hideOccupants) continue;
      if (e.unseen?.includes(p.entity as CharId)) continue;
      const tFrom = Math.max(p.t, from);
      const tTo = Math.min(p.tEnd, to, input.requestedAt);
      if (inOutage(outages, tFrom) && inOutage(outages, tTo)) continue;
      const key = `${p.entity}|${p.location}`;
      if (seen.has(key)) continue;
      seen.add(key);
      sightings.push({
        kind,
        entity: p.entity,
        location: p.location,
        tFrom,
        tTo,
        events: [e],
        concealed: e.concealed?.includes(p.entity as CharId) === true,
        direction: e.type === "vehicle_pass" ? str(e.payload["direction"]) : null,
      });
    }
  }

  // 2. One record per stretch of footage: sightings of the same subject at the same place that
  //    overlap or follow within `mergeWithinMinutes` are one appearance on camera.
  for (const s of mergeSightings(sightings, rules.mergeWithinMinutes)) {
    const ent = world.entity(s.entity);
    if (!ent) continue;
    const until = s.tTo > s.tFrom ? s.tTo : null;
    const derivedFrom = s.events.map((e) => e.id as EvtId);
    const base = {
      category: CCTV as SubsystemId,
      source: cam.id as EntityId,
      eventTime: s.tFrom,
      locations: [s.location as LocId],
      reliability,
    };
    if (s.kind === "veh") {
      const plate = str(ent.attrs[VEHICLE_ATTR.plate]);
      let shown: string | null = null;
      let plateRead: "full" | "partial" | "none" = "none";
      if (plate && quality >= rules.plateFullMin) {
        shown = plate;
        plateRead = "full";
      } else if (plate && quality >= rules.platePartialMin) {
        shown = partialPlate(plate, quality, rules, new Rng(seed).fork(`cctv:${cam.id}:${derivedFrom[0]}:${ent.id}`));
        plateRead = "partial";
      }
      evidence.push({
        view: {
          ...base,
          subtype: "vehicle",
          characters: [],
          data: {
            until,
            color: str(ent.attrs[VEHICLE_ATTR.color]),
            bodyType: str(ent.attrs[VEHICLE_ATTR.bodyType]),
            make: quality >= rules.makeMinQuality ? str(ent.attrs[VEHICLE_ATTR.make]) : null,
            plate: shown,
            state: plateRead === "full" ? str(ent.attrs[VEHICLE_ATTR.plateState]) : null,
            plateRead,
            direction: s.direction,
          },
        },
        derivedFrom,
        relevance: relevanceOf(s.events),
        identifies: plateRead === "full" ? [ent.id as EntityId] : [],
      });
    } else {
      const cm = ent.attrs[PERSON_ATTR.height];
      const face = s.concealed ? "hidden" : quality >= rules.identifyMinQuality ? "clear" : "unclear";
      const named = face === "clear" && input.known.has(ent.id) && ent.kind === "character";
      evidence.push({
        view: {
          ...base,
          subtype: "person",
          characters: named ? [ent.id as CharId] : [],
          data: {
            until,
            height: typeof cm === "number" ? heightBand(cm) : "unknown",
            build: buildOf(ent.attrs[PERSON_ATTR.build]),
            face,
            name: named ? (ent as Character).name : null,
          },
        },
        derivedFrom,
        relevance: relevanceOf(s.events),
        identifies: named ? [ent.id as EntityId] : [],
      });
    }
  }
  evidence.sort((a, b) => (a.view.eventTime ?? 0) - (b.view.eventTime ?? 0) || cmpStr(a.derivedFrom[0]!, b.derivedFrom[0]!) || cmpStr(a.view.subtype, b.view.subtype));
  if (evidence.length === 0 && notes.length === 0) notes.push({ code: "no_records" });
  return { evidence, reveals: [], notes };
};

/** Checks a camera item: the event really put something at a covered place inside the request and retention. */
export function checkSourceProvenance(i: ProvenanceInput, projected: (e: WorldEvent) => boolean): string[] {
  const out: string[] = [];
  const src = i.baked.entities.get(i.view.source);
  if (!src) return [`source ${i.view.source} doesn't exist`];
  const covered = coveredLocations(src);
  const w = i.request?.window;
  const retention = i.retentionOf(src);
  const oldest = retention === undefined || !i.request ? -Infinity : i.request.at - retention;
  for (const e of i.events) {
    if (i.view.subtype === "gap") {
      if (e.type !== "source_outage" || !e.actors.includes(src.id as EntityId)) out.push(`gap derives from ${e.id}, which is not an outage of ${src.id}`);
      continue;
    }
    if (!projected(e)) {
      out.push(`${e.id} (${e.type}) is not something ${src.id} records`);
      continue;
    }
    const at = placementsOf(i.baked.vocabulary, e).filter((p) => covered.has(p.location as LocId));
    if (at.length === 0) {
      out.push(`${e.id} happened at no place ${src.id} covers`);
      continue;
    }
    if (w && !at.some((p) => p.tEnd >= w.from && p.t <= w.to)) out.push(`${e.id} is outside the requested window`);
    if (!at.some((p) => p.tEnd >= oldest)) out.push(`${e.id} was overwritten before the request`);
  }
  return out;
}

export const CCTV_SUBSYSTEM: SubsystemDef = {
  id: CCTV,
  label: "CCTV",
  desk: "cameras",
  vocabulary: CCTV_VOCABULARY,
  resolvers: { cctv_pull: cctvPull },
  evidence: {
    vehicle: {
      label: "Vehicle on camera",
      data: VehicleSeen,
      columns: [
        { key: "color", label: "Color", format: "text" },
        { key: "bodyType", label: "Body", format: "enum" },
        { key: "make", label: "Make", format: "text" },
        { key: "plate", label: "Plate", format: "plate", qualifier: "state" },
        { key: "state", label: "State", format: "enum" },
        { key: "direction", label: "Direction", format: "enum" },
        { key: "until", label: "Until", format: "time" },
      ],
    },
    person: {
      label: "Person on camera",
      data: PersonSeen,
      columns: [
        { key: "name", label: "Recognized", format: "text" },
        { key: "height", label: "Height", format: "enum" },
        { key: "build", label: "Build", format: "enum" },
        { key: "face", label: "Face", format: "enum" },
        { key: "until", label: "Until", format: "time" },
      ],
    },
    gap: GAP_SPEC,
  },
  checkEntity(e, _rules, err) {
    if (e.kind !== "source" || e.attrs["sourceType"] !== CCTV) return;
    if (coveredLocations(e).size === 0) err(["links"], `A camera needs at least one "covers" link to a place`);
  },
  checkProvenance: (i) =>
    checkSourceProvenance(i, (e) => i.baked.vocabulary.eventType(e.type)?.observable !== false && e.type !== "source_outage"),
};
