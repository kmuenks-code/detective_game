import { z } from "zod";
import { FactId } from "../model/ids";
import { refsIn, type EventTypeDef, type Vocabulary } from "./vocab-types";

/**
 * Names for Tier 1 subsystems that are not built yet (milestone 8). Registering them now keeps
 * every name checked: a case may use them, and `case:check` lists them as "awaiting subsystem".
 * When a subsystem is built, its vocabulary moves into its SubsystemDef.
 */

const colocated = (doc: string): EventTypeDef => ({ presence: "colocated", doc });
const remote = (doc: string): EventTypeDef => ({ presence: "remote", doc });
const text = z.string().min(1);

export const PLANNED_VOCABULARIES: readonly Vocabulary[] = [
  {
    owner: "phone",
    attrs: [
      { name: "number", kinds: ["phone"], schema: text, public: true, doc: "The phone number." },
      { name: "line", kinds: ["phone"], schema: z.enum(["personal", "business"]), doc: "Personal or business line." },
    ],
    eventTypes: {
      call: remote("A phone call between the actors' phones."),
      text: remote("A text message."),
      email: remote("An email."),
      messages_deleted: remote("Someone deletes messages from a phone."),
    },
  },
  {
    owner: "location_data",
    eventTypes: {
      cell_ping: { presence: "colocated", requiresLocation: true, observable: false, doc: "A phone registers with the network at a place (location data, not something anyone sees)." },
      phone_stationary: { presence: "colocated", requiresLocation: true, observable: false, doc: "A phone stays at one place over [t, tEnd]." },
    },
  },
  {
    owner: "police_records",
    eventTypes: {
      parking_ticket: colocated("A parking ticket is written for a vehicle."),
      police_field_contact: remote("A police field contact (who was stopped, who else was present)."),
      report_filed: colocated("A police report is filed."),
      missing_person_report: remote("A missing-person report is made."),
    },
  },
  {
    owner: "public_records",
    attrs: [
      { name: "county", kinds: ["location", "property"], schema: text, public: true, doc: "County, for deeds and permits." },
      { name: "state", kinds: ["property"], schema: text, public: true, doc: "State, for deeds." },
      { name: "titleHolder", kinds: ["property"], schema: text, doc: "Who holds title (as the deed records it)." },
    ],
    links: {
      parcel_of: { from: ["property"], to: ["location"], doc: "The land parcel a place stands on." },
    },
    eventTypes: {
      license_status_change: remote("A professional license changes status."),
      property_purchase: remote("A property is bought (a deed is recorded)."),
    },
  },
  {
    owner: "business_records",
    links: {
      pharmacist_in_charge_at: { from: ["character"], to: ["organization"], doc: "The pharmacist responsible for a pharmacy's controlled-drug records." },
    },
    sourceTypes: { business_records: { doc: "A business's internal records (schedules, logs, reports)." } },
    eventTypes: {
      dispense: colocated("A pharmacy dispenses a prescription."),
      inventory_report: colocated("An inventory report is made."),
      shrink_adjustment: colocated("Inventory is written off as shrink."),
      maintenance_ticket: colocated("A maintenance ticket is opened or updated."),
    },
  },
  {
    owner: "access_logs",
    sourceTypes: { access_log: { doc: "Alarm, badge or login system logging who accessed what." } },
    eventTypes: {
      alarm_arm: colocated("An alarm is armed with a user code."),
      alarm_disarm: colocated("An alarm is disarmed with a user code."),
      badge_out: colocated("A badge swipe out."),
      system_login: colocated("A login to a register or system."),
    },
  },
  {
    owner: "travel",
    sourceTypes: { travel: { doc: "Ticketing or trip records (bus, train, rideshare)." } },
    eventTypes: {
      ticket_purchase: colocated("A ticket is bought."),
      bus_departure: colocated("A bus departs (with its passengers)."),
    },
  },
  {
    owner: "social",
    eventTypes: {
      social_post: remote("A post on a social platform."),
      posts_deleted: remote("Posts are deleted."),
    },
  },
  {
    owner: "financial",
    attrs: [
      { name: "type", kinds: ["account"], schema: text, doc: "Account type (checking, savings, card, business)." },
      { name: "balance", kinds: ["account"], schema: z.number(), doc: "Balance at T0." },
    ],
    eventTypes: {
      card_transaction: colocated("A card payment at a merchant."),
      cash_deposit: remote("A cash deposit to an account."),
    },
  },
  {
    owner: "tips",
    eventTypes: {
      tip_call: {
        presence: "remote",
        payload: z.strictObject({ claim: text.optional(), claims: z.array(FactId).default([]) }),
        refs: (p) => refsIn("claims", p["claims"]),
        doc: "Someone phones the tip line. `claims` are the facts the tip asserts (true, mistaken or false); `claim` is the author's summary.",
      },
    },
  },
  { owner: "search_ops", eventTypes: {} },
  { owner: "institutional", eventTypes: {} },
  { owner: "physical", eventTypes: {} },
];
