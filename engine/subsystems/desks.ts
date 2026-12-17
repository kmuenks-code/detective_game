/**
 * Desks: how the player's actions are grouped (DESIGN §7, Actions). A desk is the office or
 * agency the player goes to for something: the DMV for a registration, a records clerk for a deed.
 * Each subsystem names its desk in its SubsystemDef, so a case can't regroup actions and a new
 * subsystem lands on the right desk with no UI code. The order here is the order the UI shows.
 */
export const DESKS = [
  { id: "field", label: "Field", doc: "Going places: visits, canvassing, searches, and what the lab makes of what they bring." },
  { id: "people", label: "People", doc: "Talking to people: interviews, and arrests." },
  { id: "vehicles", label: "Vehicles / DMV", doc: "Registrations, driver's licenses and plate readers." },
  { id: "cameras", label: "Cameras", doc: "CCTV footage." },
  { id: "phones", label: "Phones & Digital", doc: "Phone records, location data, social media." },
  { id: "records", label: "Records", doc: "Police records, public registers and court filings, and whether an institution has someone." },
  { id: "business", label: "Business & Financial", doc: "Business records, access logs, bank records and ticket sales." },
  { id: "public", label: "Public", doc: "Reaching the public: appeals. The tips they bring come to the inbox." },
] as const;

export type DeskId = (typeof DESKS)[number]["id"];

export function deskLabel(id: string): string {
  return DESKS.find((d) => d.id === id)?.label ?? id;
}
