import { z } from "zod";
import { Slug, VehId } from "../model/ids";
import { UsState } from "../model/plates";
import { GameTime } from "../model/time";
import { refIf, type Vocabulary } from "./vocab-types";

/** Attribute and link names the vehicles subsystem (and the traffic generator) read. */
export const VEHICLE_ATTR = {
  plate: "plate",
  plateState: "plateState",
  bodyType: "bodyType",
  color: "color",
  make: "make",
  registeredSince: "registeredSince",
} as const;

export const REGISTERED_TO = "registered_to";
export const LISTED_DRIVER = "listed_driver";
export const PLATE_READER = "plate_reader";
export const VEHICLE_REGISTRY = "vehicle_registry";

export const VEHICLES_VOCABULARY: Vocabulary = {
  owner: "vehicles",
  attrs: [
    {
      name: VEHICLE_ATTR.plate,
      kinds: ["vehicle"],
      schema: z.string().min(1),
      public: true,
      identifier: "plate",
      qualifiedBy: "plateState",
      doc: "License plate. Plate and plateState together are unique across every vehicle in the case.",
    },
    {
      name: VEHICLE_ATTR.plateState,
      kinds: ["vehicle"],
      schema: UsState,
      public: true,
      doc: "The state that issued the plate (USPS code). Default: the setting's (or case's) plates.home.",
    },
    { name: VEHICLE_ATTR.bodyType, kinds: ["vehicle"], schema: Slug, public: true, doc: "Body type slug: sedan, suv, pickup, van, tow_truck..." },
    { name: VEHICLE_ATTR.color, kinds: ["vehicle"], schema: z.string().min(1), public: true, doc: "Color as a witness or camera would name it." },
    { name: VEHICLE_ATTR.make, kinds: ["vehicle"], schema: z.string().min(1), public: true, doc: "Make (and model), e.g. a registration record shows it." },
    {
      name: VEHICLE_ATTR.registeredSince,
      kinds: ["vehicle"],
      schema: GameTime,
      doc: "When the current registration began (game time). Default: world rules registration.defaultSince.",
    },
  ],
  links: {
    [REGISTERED_TO]: { from: ["vehicle"], to: ["character", "organization"], single: true, connects: true, doc: "The registered owner. Registration lookups return it." },
    [LISTED_DRIVER]: {
      from: ["vehicle"],
      to: ["character"],
      doc: "A driver named on the registration (fleet and company vehicles). Registration records list them, and a lookup by person finds the vehicle.",
    },
    driven_by: { from: ["vehicle"], to: ["character"], doc: "Who usually drives it (not a record: a fact about the world)." },
  },
  sourceTypes: {
    [PLATE_READER]: { doc: "A fixed license plate reader: logs every vehicle that passes the place it covers." },
    [VEHICLE_REGISTRY]: {
      doc: "The motor vehicle registry: the source registration records come from. A case (or its setting) with registered vehicles has exactly one.",
    },
  },
  eventTypes: {
    vehicle_pass: {
      presence: "colocated",
      requiresLocation: true,
      payload: z.strictObject({ vehicle: VehId, direction: Slug.optional() }),
      refs: (p) => refIf("vehicle", p["vehicle"], true),
      occupantsHidden: true,
      doc: "A vehicle passes a point (seen by cameras, plate readers, witnesses). Plate, color and body type come from the vehicle entity, never from the payload, so every record agrees.",
    },
    vehicle_registration: {
      presence: "remote",
      payload: z.strictObject({}),
      doc: "A vehicle is registered to its owner. Actors: the vehicle, the owner, then any listed drivers. Derived at bake from `registered_to` and `listed_driver` links unless authored (author one to attach facts).",
    },
  },
};
