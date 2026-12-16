import { z } from "zod";
import { SourceId } from "../model/ids";
import { refIf, type Vocabulary } from "./vocab-types";

export const LOCATION_DATA = "location_data";
export const CELL_TOWER = "cell_tower";
/** Location → the tower whose area it lies in. */
export const SERVED_BY = "served_by";
/** How much of the town lives in a tower's area, and how much of it works and shops there. */
export const HOMES = "homes";
export const JOBS = "jobs";

export const CELL_PING = "cell_ping";
export const PHONE_STATIONARY = "phone_stationary";
export const PHONE_OFF = "phone_off";
export const PHONE_ON = "phone_on";
export const CELL_CONTACT = "cell_contact";

const network = { presence: "colocated", requiresLocation: true, observable: false, phones: 1 } as const;

export const LOCATION_VOCABULARY: Vocabulary = {
  owner: LOCATION_DATA,
  attrs: [
    { name: HOMES, kinds: ["source"], sourceTypes: [CELL_TOWER], schema: z.number().min(0), doc: "Relative share of background people who live in this tower's area (default 1)." },
    { name: JOBS, kinds: ["source"], sourceTypes: [CELL_TOWER], schema: z.number().min(0), doc: "Relative share of background work and errands in this tower's area (default 1)." },
  ],
  links: {
    [SERVED_BY]: {
      from: ["location"],
      to: ["source"],
      single: true,
      doc: "The cell tower whose area this place lies in. A place without one takes it from the place it is `part_of`.",
    },
  },
  sourceTypes: { [CELL_TOWER]: { doc: "A cell tower. Its `name` is the area it covers, as the player reads it (\"Bus depot area\")." } },
  eventTypes: {
    [CELL_PING]: { ...network, doc: "A phone registers with the network at a place (location data, not something anyone sees)." },
    [PHONE_STATIONARY]: { ...network, doc: "A phone lies at one place over [t, tEnd], without whoever carries it: it sends nothing and answers nothing." },
    [PHONE_OFF]: { ...network, doc: "A phone is switched off at a place. Until `phone_on` it reaches no tower, sends nothing and answers nothing." },
    [PHONE_ON]: { ...network, doc: "A phone that was off is switched on again." },
    [CELL_CONTACT]: {
      presence: "remote",
      phones: 1,
      payload: z.strictObject({ area: SourceId }),
      refs: (p) => refIf("area", p["area"]),
      doc: "A phone comes into a tower's area on an ordinary day. Made when records need it (phone-life.ts), never authored: to put a phone somewhere, make it an actor of an event there.",
    },
  },
};
