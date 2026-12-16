import { z } from "zod";
import { idOfKinds } from "../model/ids";
import { Party, partyRef, type Vocabulary } from "./vocab-types";

export const FINANCIAL = "financial";
/** The source type of the banks: one for a case, whoever the accounts are with. */
export const BANK = "bank_records";

export const ACCOUNT_TYPES = ["checking", "savings", "credit_card", "business"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const ACCOUNT_TYPE = "type";
export const ENDING = "ending";
export const BALANCE = "balance";
export const SELLS = "sells";
export const HELD_BY = "held_by";

export const CARD_TRANSACTION = "card_transaction";
export const CASH_DEPOSIT = "cash_deposit";
export const TRANSFER = "account_transfer";
/** Derived at bake, one per account: who opened it. */
export const ACCOUNT_OPENED = "account_opened";

const text = z.string().trim().min(1);
/** Dollars and cents. */
const Amount = z
  .number()
  .positive()
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, { message: "An amount has at most two decimals" });

/** Who money went to or came from: an organization or a person, or plain text for one that isn't in the case. */
const Payee = z.union([idOfKinds(["org"]), Party]);

export const FINANCIAL_VOCABULARY: Vocabulary = {
  owner: FINANCIAL,
  sourceTypes: { [BANK]: { doc: "What banks and card companies keep: accounts and everything paid in and out. A case that lists financial has exactly one (in the case or its setting)." } },
  attrs: [
    { name: ACCOUNT_TYPE, kinds: ["account"], schema: z.enum(ACCOUNT_TYPES), doc: "What kind of account it is: checking (with its debit card), savings, credit_card or business." },
    {
      name: ENDING,
      kinds: ["account"],
      schema: z.string().regex(/^\d{4}$/, 'Expected the last four digits, like "4821"'),
      public: true,
      identifier: "account",
      doc: "The last four digits of the account's card or number, which other records show. Left out, they are drawn when the case is baked.",
    },
    { name: BALANCE, kinds: ["account"], schema: z.number(), doc: "Balance at T0, in dollars. What is owed on a credit card is below zero. Left out, it is drawn when the case is baked." },
    { name: SELLS, kinds: ["organization"], schema: z.string().regex(/^[a-z0-9_]+$/), doc: "What kind of shop it is: one of world rules background.spending.shops. People buy things there on ordinary days, unless a camera covers the place." },
  ],
  eventTypes: {
    [CARD_TRANSACTION]: {
      presence: "colocated",
      living: true,
      accounts: 1,
      payload: z.strictObject({ merchant: Payee, amount: Amount, channel: z.enum(["in_person", "phone", "online"]).optional(), memo: text.optional() }),
      refs: (p) => partyRef("merchant", p["merchant"]),
      doc: "A card payment. Actors: exactly one account, and whoever paid if they were there. Paid in person (the default), it needs a location; `channel` says if it was by phone or online. `memo` is a line of text on the statement.",
    },
    [CASH_DEPOSIT]: {
      presence: "remote",
      accounts: 1,
      payload: z.strictObject({ amount: Amount, method: z.enum(["counter", "atm"]) }),
      doc: "Cash paid into an account (an actor), over the counter or at a machine. A bank's counter is closed at night and on Sundays.",
    },
    [TRANSFER]: {
      presence: "remote",
      accounts: 1,
      payload: z.strictObject({ direction: z.enum(["in", "out"]), other: Payee, amount: Amount, automatic: z.boolean().optional(), memo: text.optional() }),
      refs: (p) => partyRef("other", p["other"]),
      doc: "Money paid into or out of an account (an actor) other than by card or in cash: pay, rent, a bill. `other`: who it came from or went to. `automatic`: nobody did anything for it that day.",
    },
    [ACCOUNT_OPENED]: { presence: "remote", accounts: 1, doc: "An account in someone's name. Derived at bake from each account's `held_by` link." },
  },
};
