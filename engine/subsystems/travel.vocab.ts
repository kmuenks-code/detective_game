import { z } from "zod";
import { EntityId, parseId } from "../model/ids";
import { GameTime } from "../model/time";
import { Party, partyRef, refIf, type Vocabulary } from "./vocab-types";

export const TRAVEL = "travel";
/** The source type of whoever sells tickets: it keeps the sales and departures of the stations it covers. */
export const TICKETING = "ticketing";

export const TICKET_PURCHASE = "ticket_purchase";
export const BUS_DEPARTURE = "bus_departure";
export const BUS_ARRIVAL = "bus_arrival";

const text = z.string().trim().min(1);

export const TRAVEL_VOCABULARY: Vocabulary = {
  owner: TRAVEL,
  sourceTypes: { [TICKETING]: { doc: "A bus or train line's ticketing: every ticket, in whose name, and every departure. It `covers` the stations it serves." } },
  eventTypes: {
    [TICKET_PURCHASE]: {
      presence: "colocated",
      requiresLocation: true,
      payload: z
        .strictObject({
          passenger: Party,
          route: text,
          departs: GameTime,
          price: z.number().positive(),
          payment: z.enum(["card", "cash"]),
          account: EntityId.refine((id) => parseId(id)?.kind === "acct", { message: "Expected an account id (acct)" }).optional(),
        })
        .refine((p) => p.account === undefined || p.payment === "card", { message: "Only a card payment has an account", path: ["account"] }),
      refs: (p) => [...partyRef("passenger", p["passenger"]), ...refIf("account", p["account"])],
      doc: "A ticket is sold, always in the passenger's name. Location: the station it is for. Actors: whoever stands at the counter; leave them out for one bought online. `departs` takes time notation. Paid by card, `account` is whose: the sale is then on that account's records too, so don't write a card_transaction for it.",
    },
    [BUS_DEPARTURE]: {
      presence: "colocated",
      requiresLocation: true,
      payload: z.strictObject({ route: text }),
      doc: "A bus or train leaves a station. Actors: the people who get on there, with their phones. Give it the same route as their tickets.",
    },
    [BUS_ARRIVAL]: {
      presence: "colocated",
      requiresLocation: true,
      payload: z.strictObject({ route: text }),
      doc: "Passengers get where they were going. With a tEnd, they stay there until then. No record shows it.",
    },
  },
};
