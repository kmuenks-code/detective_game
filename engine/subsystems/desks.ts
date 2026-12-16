/**
 * Desks: how the player's actions are grouped (DESIGN §7, Actions). A desk is the office or
 * agency the player goes to for something: the DMV for a registration, a records clerk for a deed.
 * Each subsystem names its desk in its SubsystemDef, so a case can't regroup actions and a new
 * subsystem lands on the right desk with no UI code. The order here is the order the UI shows.
 */
export const DESKS = [
  { id: "field", label: "Field", doc: "Going places: visits, and later canvassing, searches and forensics." },
  { id: "people", label: "People", doc: "Talking to people: interviews." },
  { id: "vehicles", label: "Vehicles / DMV", doc: "Registrations, driver's licenses and plate readers." },
  { id: "cameras", label: "Cameras", doc: "CCTV footage." },
  { id: "phones", label: "Phones & Digital", doc: "Phone records, location data, social media (milestone 8)." },
  { id: "records", label: "Records", doc: "Police records, and whether an institution has someone; later public and court records (milestone 8)." },
  { id: "business", label: "Business & Financial", doc: "Business records, access logs, bank records and ticket sales." },
  { id: "public", label: "Public", doc: "Reaching the public: media appeals, and later the tip line." },
] as const;

export type DeskId = (typeof DESKS)[number]["id"];

export function deskLabel(id: string): string {
  return DESKS.find((d) => d.id === id)?.label ?? id;
}
