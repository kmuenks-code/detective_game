// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "./App";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const select = (label: string, optionText: RegExp) => {
  const el = screen.getByLabelText(label, { exact: false, selector: "select" }) as HTMLSelectElement;
  const opt = [...el.options].find((o) => optionText.test(o.textContent ?? ""));
  if (!opt) throw new Error(`No option ${optionText} in ${label}: ${[...el.options].map((o) => o.textContent).join(", ")}`);
  fireEvent.change(el, { target: { value: opt.value } });
};
const type = (label: string, value: string, scope: HTMLElement = document.body) =>
  fireEvent.change(within(scope).getByLabelText(label, { exact: true, selector: "input" }), { target: { value } });
const tab = (name: string | RegExp) => fireEvent.click(screen.getByRole("tab", { name }));
const action = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));

describe("UI smoke test", () => {
  it("opens the toy case, requests footage and a registration, and browses, pivots, groups and saves filters", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Borrowed Van/ }));
    await screen.findByLabelText("Clock");
    expect(screen.getByLabelText("Clock").textContent).toBe("D0 07:00");

    // Actions sit on desks, in a fixed order; a case shows only the desks its subsystems use.
    const desks = within(screen.getByRole("tablist", { name: "Desks" })).getAllByRole("tab");
    expect(desks.map((d) => d.textContent)).toEqual(["Field", "People", "Vehicles / DMV", "Cameras", "Phones & Digital", "Records", "Business & Financial", "Public"]);
    expect(screen.getByRole("tab", { name: "Field" }).getAttribute("aria-selected")).toBe("true");

    action(/^Visit/);
    select("Target", /Main Street/);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    expect(screen.getByRole("status").textContent).toMatch(/Visit: done/);

    tab("Cameras");
    action(/^Request camera footage/);
    select("Target", /main st camera/);
    const act = screen.getByRole("heading", { name: "Act" }).parentElement!;
    type("From", "D-1 23:00", act);
    type("To", "D0 01:00", act);
    expect(screen.getByText(/^Takes .*; results 2 h 00 min later/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Request camera footage .*results 2 h 00 min later/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    expect(screen.getByRole("status").textContent).toMatch(/Results will arrive at D0 09:41/);

    fireEvent.click(screen.getByRole("button", { name: "Until results arrive" }));
    expect(screen.getByLabelText("Clock").textContent).toBe("D0 09:41");

    // A registration lookup comes back at once; the registry is its source.
    tab("Vehicles / DMV");
    expect(screen.getByRole("button", { name: /^Look up vehicle registration/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Request camera footage/ })).toBeNull();
    action(/^Look up vehicle registration/);
    type("Plate", "TOY-001", act);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));

    // All records: search spans every kind.
    const evidence = screen.getByRole("heading", { name: "Evidence" }).parentElement!;
    const table = () => within(evidence).getByRole("table");
    const rows = () => within(table()).getAllByRole("row").length - 1;
    expect(screen.getByRole("tab", { name: /^All records/ }).getAttribute("aria-selected")).toBe("true");
    expect(rows()).toBeGreaterThan(5);
    fireEvent.change(screen.getByPlaceholderText("search all records…"), { target: { value: "TOY-001" } });
    // The van's camera record (its pass and the neighbor's sighting merged) and its registration.
    expect(rows()).toBe(2);
    expect(within(table()).getByText("Motor vehicle registry")).toBeTruthy();

    // Workspaces: switching to Known and back keeps the evidence browser as it was.
    tab(/^Known/);
    expect(screen.queryByRole("table")).toBeNull();
    tab("Evidence");
    expect((screen.getByPlaceholderText("search all records…") as HTMLInputElement).value).toBe("TOY-001");
    expect(rows()).toBe(2);

    // Pivot from a known entity: everything involving the van, and how each record involves it.
    tab(/^Known/);
    expect(screen.getByText("plate state: OH")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Records involving white van TOY-001 (OH)" }));
    expect(screen.getByRole("tab", { name: "Evidence" }).getAttribute("aria-selected")).toBe("true");
    expect((screen.getByPlaceholderText("search all records…") as HTMLInputElement).value).toBe("");
    expect(rows()).toBe(2);
    expect(within(table()).getAllByText("plate")).toHaveLength(2);

    // Save this filter, clear, and apply it again.
    type("Filter name", "The van");
    fireEvent.click(screen.getByRole("button", { name: "Save filter" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(rows()).toBeGreaterThan(5);
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(rows()).toBe(2);
    expect(screen.getByLabelText("Clock").textContent).toBe("D0 09:51"); // saving took no time
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));

    // Group by plate: TOY-001 shows on two records, from two sources; picking it narrows to them.
    select("Group by", /^Plate$/);
    const group = within(table()).getByText("TOY-001").closest("tr")!;
    expect(within(group).getByText("2")).toBeTruthy();
    expect(within(group).getByText(/^2 \(/)).toBeTruthy();
    fireEvent.click(group);
    expect(screen.getByText(/Showing only: Plate: TOY-001/)).toBeTruthy();
    expect(rows()).toBe(2);

    // Open the camera record: its details, and what else the camera saw around then.
    fireEvent.click(within(table()).getAllByRole("row").find((r) => /Vehicle on camera/.test(r.textContent ?? ""))!);
    const detail = screen.getByRole("complementary", { name: "Record" });
    expect(within(detail).getByText("Reliability").nextSibling?.textContent).toBe("high");
    expect(within(detail).getByText(/Request camera footage: main st camera, arrived D0 09:41/)).toBeTruthy();
    fireEvent.change(within(detail).getByLabelText("Minutes"), { target: { value: "60" } });
    expect(within(detail).getAllByRole("listitem").length).toBeGreaterThan(2);
    fireEvent.click(within(detail).getByRole("button", { name: "close" }));
    fireEvent.click(screen.getByRole("button", { name: "show all" }));

    // One kind at a time, with its own columns; clicking Time puts the latest first.
    fireEvent.click(screen.getByRole("tab", { name: /^Vehicle on camera/ }));
    fireEvent.change(screen.getByPlaceholderText("search all records…"), { target: { value: "TOY-001" } });
    expect(rows()).toBe(1);
    expect(within(table()).getAllByText("TOY-001")).toHaveLength(1);
    expect(within(table()).getByText("OH")).toBeTruthy(); // a full plate read shows the state
    expect(within(table()).getByText("D0 00:11")).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("search all records…"), { target: { value: "" } });
    const firstTime = () => within(table()).getAllByRole("row")[1]!.querySelector("td")!.textContent;
    const earliest = firstTime();
    fireEvent.click(within(table()).getByText(/^Time/)); // already ascending: now descending
    expect(firstTime()).not.toBe(earliest);
  });

  it("keeps a page per person: blank until a record fills it, with sources, checks and notes", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Borrowed Van/ }));
    await screen.findByLabelText("Clock");
    tab(/^People \(/);
    const list = within(screen.getByRole("list", { name: "Known people" }));
    const name = list.getAllByRole("button")[0]!.textContent!;
    fireEvent.click(list.getByRole("button", { name }));
    const page = () => within(screen.getByRole("article", { name }));
    const value = (label: string) => page().getByText(label).nextSibling!.textContent;
    for (const f of ["Age", "Height", "Weight", "Build", "Home address", "Criminal record"]) expect(value(f), f).toBe("");

    tab("Vehicles / DMV");
    action(/^Look up driver's license/);
    select("Target", new RegExp(name));
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    tab("Records");
    action(/^Check police records for a person/);
    select("Target", new RegExp(name));
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    tab(/^People \(/);
    expect(value("Height")).toMatch(/^\d'\d+" \(\d+ cm\), (short|average|tall) Driver's license$/);
    expect(value("Criminal record")).toMatch(/^Nothing on file \(checked D0 \d\d:\d\d\)$/);

    const notes = () => page().getByLabelText(`Notes on ${name}`) as HTMLTextAreaElement;
    fireEvent.change(notes(), { target: { value: "Ask about the van" } });
    fireEvent.blur(notes());
    fireEvent.click(page().getByRole("button", { name: /^Source of height/ }));
    expect(screen.getByRole("tab", { name: "Evidence" }).getAttribute("aria-selected")).toBe("true");
    const detail = within(screen.getByRole("complementary", { name: "Record" }));
    fireEvent.click(detail.getByRole("button", { name: `Open ${name}'s page` }));
    expect(notes().value).toBe("Ask about the van");

    // People have their own tab: the Known tab lists everything else.
    tab(/^Known/);
    expect(screen.queryByRole("button", { name: `Records involving ${name}` })).toBeNull();
  });

  it("interviews: asks, hears a lie, breaks it with a record, and resumes mid-interview", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Borrowed Van/ }));
    await screen.findByLabelText("Clock");
    const act = screen.getByRole("heading", { name: "Act" }).parentElement!;
    const interview = (who: RegExp) => {
      tab("People");
      action(/^Interview/);
      select("Target", who);
      fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    };
    const log = () => screen.getByRole("log", { name: "Transcript" });
    const question = (label: string) => fireEvent.change(screen.getByLabelText("Question", { selector: "select" }), { target: { value: label } });

    // Footage first, so there is something to show.
    action(/^Visit/);
    select("Target", /Main Street/);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    tab("Cameras");
    action(/^Request camera footage/);
    select("Target", /main st camera/);
    type("From", "D-1 23:00", act);
    type("To", "D0 01:00", act);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    fireEvent.click(screen.getByRole("button", { name: "Until results arrive" }));

    // Starting an interview brings up its tab. The owner names someone new.
    interview(/Toy Owner/);
    expect(screen.getByRole("tab", { name: "Interviews (1)" }).getAttribute("aria-selected")).toBe("true");
    expect(log().textContent).toMatch(/the neighbor across the road/);
    expect(within(screen.getByRole("group", { name: "Ask" })).getByRole("option", { name: "Toy Neighbor" })).toBeTruthy();
    const offered = () => [...(screen.getByLabelText("Question", { selector: "select" }) as HTMLSelectElement).options].map((o) => o.textContent);
    const questions = offered();

    // Another interview ends this one; the questions are the same for everyone.
    interview(/Toy Employee/);
    expect(screen.getByRole("tab", { name: "Interviews (2)" })).toBeTruthy();
    expect(offered()).toEqual(questions);
    question("campaign:topic.whereabouts");
    const talk = screen.getByRole("group", { name: "Ask" });
    type("Between", "yesterday", talk);
    fireEvent.click(within(talk).getByRole("button", { name: /^Ask/ }));
    expect(screen.getByRole("alert").textContent).toBeTruthy();
    type("Between", "D-1 23:00", talk);
    type("and", "D0 03:00", talk);
    fireEvent.click(within(talk).getByRole("button", { name: /^Ask/ }));
    expect(log().textContent).toMatch(/I was home all night/);

    // Close and come back: still talking.
    fireEvent.click(screen.getByRole("button", { name: "Close case" }));
    fireEvent.click(screen.getByRole("button", { name: /Borrowed Van/ }));
    await screen.findByLabelText("Clock");
    expect(screen.getByRole("tab", { name: "Interviews (2)" }).getAttribute("aria-selected")).toBe("true");

    // Show the van's camera record from the record itself.
    tab("Evidence");
    fireEvent.change(screen.getByPlaceholderText("search all records…"), { target: { value: "TOY-001" } });
    fireEvent.click(within(within(screen.getByRole("heading", { name: "Evidence" }).parentElement!).getByRole("table")).getAllByRole("row")[1]!);
    fireEvent.click(screen.getByRole("button", { name: "Show to Toy Employee" }));
    expect(log().textContent).toMatch(/I took the van/);
    fireEvent.click(screen.getByRole("button", { name: "End the interview" }));
    expect(log().textContent).toMatch(/You ended the interview/);

    // Both statements are on their page, the lie and the truth side by side.
    fireEvent.click(within(screen.getByRole("article", { name: "Interview with Toy Employee" })).getByRole("button", { name: "page" }));
    const said = within(screen.getByRole("article", { name: "Toy Employee" })).getByText("Statements").nextSibling!.textContent;
    expect(said).toMatch(/home all night/);
    expect(said).toMatch(/I took the van/);
  });

  it("asks an owner for consent, then cites a record in a subpoena for what they keep", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Borrowed Van/ }));
    await screen.findByLabelText("Clock");
    const act = screen.getByRole("heading", { name: "Act" }).parentElement!;
    const basis = () => [...(within(act).getByLabelText("Legal basis", { exact: false, selector: "select" }) as HTMLSelectElement).options].map((o) => o.textContent);
    action(/^Visit/);
    select("Target", /^Bakery/);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));

    // Nobody has agreed yet: ask the bakery, or a court.
    tab("Cameras");
    action(/^Request camera footage/);
    expect(basis()).toEqual(["Consent: ask The Bakery (answer in 4 h 00 min)", "Subpoena (answer in 4 h 00 min)"]);

    tab("People");
    action(/^Interview/);
    select("Target", /Toy Owner/);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    select("Question", /Consent/);
    select("About", /camera/);
    fireEvent.click(screen.getByRole("button", { name: /^Ask/ }));
    fireEvent.click(screen.getByRole("button", { name: "End the interview" }));

    tab("Cameras");
    action(/^Request camera footage/);
    expect(basis()[0]).toBe("Consent: Toy Owner agreed");
    type("From", "D-1 23:00", act);
    type("To", "D0 01:00", act);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    fireEvent.click(screen.getByRole("button", { name: "Until results arrive" }));
    tab("Evidence");
    const evidence = screen.getByRole("heading", { name: "Evidence" }).parentElement!;
    fireEvent.click(within(within(evidence).getByRole("table")).getAllByRole("row")[1]!);
    expect(within(screen.getByRole("complementary", { name: "Record" })).getByText(/consent: Toy Owner agreed/)).toBeTruthy();

    // A subpoena cites a record; the answer comes before the records do.
    tab("Business & Financial");
    action(/^Request access log/);
    select("Legal basis", /^Subpoena/);
    fireEvent.click(within(screen.getByRole("list", { name: "Records to cite" })).getAllByRole("button", { name: "Cite" })[0]!);
    expect(within(screen.getByRole("list", { name: "Cited records" })).getAllByRole("listitem")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    expect(screen.getByRole("status").textContent).toMatch(/The court will answer by/);
    fireEvent.click(screen.getByRole("button", { name: "Until results arrive" }));
    const inbox = screen.getByRole("heading", { name: "Inbox" }).parentElement!;
    expect(inbox.textContent).toMatch(/Result due at/);
    expect(inbox.textContent).toMatch(/The court granted it\. What comes of it arrives at/);
  });

  it("canvasses a street, reads posts as a feed, and gets a tip in the inbox", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Borrowed Van/ }));
    await screen.findByLabelText("Clock");
    action(/^Canvass/);
    select("Target", /Main Street/);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    expect(screen.getByRole("status").textContent).toMatch(/You asked for 6 people\. \d answered, and \d had something to say\./);

    tab(/^Phones/);
    const act = () => screen.getByRole("heading", { name: "Act" }).parentElement!;
    action(/^Search public posts/);
    type("From", "D-1 00:00", act());
    type("To", "D0 08:00", act());
    fireEvent.change(within(act()).getByLabelText(/^Words/), { target: { value: "wheels" } });
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    fireEvent.click(screen.getByRole("tab", { name: /^Social media post/ }));
    const feed = screen.getByRole("list", { name: "Posts" });
    expect(within(feed).getAllByText(/Got wheels for the weekend/)).toHaveLength(2);
    expect(feed.textContent).toMatch(/Shared from @rolls_and_wheels \(T\. Employee\)/);
    fireEvent.click(screen.getByRole("button", { name: "show as a table" }));
    expect(screen.queryByRole("list", { name: "Posts" })).toBeNull();

    for (let i = 0; i < 9; i++) fireEvent.click(screen.getByRole("button", { name: "1 h" }));
    expect(screen.getByRole("status").textContent).toMatch(/A tip came in/);
    const inbox = screen.getByRole("heading", { name: "Inbox" }).parentElement!;
    expect(inbox.textContent).toMatch(/Tip from a caller who gave no name, 555-\d{4}“The bakery's van went down Main Street/);
  });

  it("keeps a timeline from records, shows a conflict side by side, and resumes it from the autosave", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Borrowed Van/ }));
    await screen.findByLabelText("Clock");
    action(/^Visit/);
    select("Target", /Main Street/);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    tab("Cameras");
    action(/^Request camera footage/);
    select("Target", /main st camera/);
    const act = screen.getByRole("heading", { name: "Act" }).parentElement!;
    type("From", "D-1 23:00", act);
    type("To", "D0 01:00", act);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    fireEvent.click(screen.getByRole("button", { name: "Until results arrive" }));

    // Open the van's camera record and add it to the timeline as confirmed.
    fireEvent.change(screen.getByPlaceholderText("search all records…"), { target: { value: "TOY-001" } });
    const evidence = screen.getByRole("heading", { name: "Evidence" }).parentElement!;
    fireEvent.click(within(within(evidence).getByRole("table")).getAllByRole("row")[1]!);
    const detail = screen.getByRole("complementary", { name: "Record" });
    fireEvent.click(within(detail).getByRole("button", { name: "Add to timeline" }));
    expect(screen.getByRole("tab", { name: /^Timeline/ }).getAttribute("aria-selected")).toBe("true");
    let form = screen.getByRole("form", { name: "New timeline entry" });
    expect((within(form).getByLabelText("Start") as HTMLInputElement).value).toBe("D0 00:11");
    expect((within(form).getByLabelText("Place", { selector: "select" }) as HTMLSelectElement).value).toBe("case-000:loc.main_street");
    expect(within(form).getByText(/Records \(1\)/)).toBeTruthy();
    fireEvent.change(within(form).getByLabelText("Lane", { selector: "select" }), { target: { value: "confirmed" } });
    fireEvent.click(within(form).getByLabelText(/white van TOY-001/));
    fireEvent.click(within(form).getByRole("button", { name: "Add to timeline" }));
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.getByRole("tab", { name: "Timeline (1)" })).toBeTruthy();

    // A hypothesis with no records puts the van somewhere else at the same minute: a conflict.
    fireEvent.click(screen.getByRole("button", { name: "New entry" }));
    form = screen.getByRole("form", { name: "New timeline entry" });
    type("Start", "D0 00:11", form);
    fireEvent.change(within(form).getByLabelText("What happened"), { target: { value: "Van already at the river" } });
    fireEvent.change(within(form).getByLabelText("Place", { selector: "select" }), { target: { value: "case-000:loc.river_lot" } });
    fireEvent.click(within(form).getByLabelText(/white van TOY-001/));
    fireEvent.click(within(form).getByRole("button", { name: "Add to timeline" }));
    const grid = screen.getByRole("table");
    const rows = within(grid).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(1); // same time: one row, the two cards side by side
    const cells = within(rows[0]!).getAllByRole("cell");
    expect(within(cells[1]!).getByRole("article", { name: "Entry t1" })).toBeTruthy(); // Confirmed lane
    expect(within(cells[4]!).getByRole("article", { name: "Entry t2" })).toBeTruthy(); // Hypothesis lane
    expect(within(rows[0]!).getAllByLabelText("conflict")).toHaveLength(2);
    expect(screen.getByText(/2 of 2 entries · 1 conflict/)).toBeTruthy();

    // The record links back to its entry.
    fireEvent.click(within(cells[1]!).getByRole("button", { name: "1 record" }));
    expect(screen.getByRole("tab", { name: "Evidence" }).getAttribute("aria-selected")).toBe("true");
    expect(within(screen.getByRole("list", { name: "On your timeline" })).getByText(/Vehicle on camera/)).toBeTruthy();

    // Close and come back: the picker offers the saved game, and the timeline is still there.
    const clock = screen.getByLabelText("Clock").textContent!;
    fireEvent.click(screen.getByRole("button", { name: "Close case" }));
    expect(await screen.findByText(new RegExp(`in progress, ${clock}`))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Borrowed Van/ }));
    await screen.findByLabelText("Clock");
    expect(screen.getByLabelText("Clock").textContent).toBe(clock);
    expect(screen.getByRole("tab", { name: "Timeline (2)" })).toBeTruthy();

    // Starting over asks first, then replaces the save.
    fireEvent.click(screen.getByRole("button", { name: "Close case" }));
    fireEvent.click(await screen.findByRole("button", { name: "start over" }));
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    await screen.findByLabelText("Clock");
    expect(screen.getByLabelText("Clock").textContent).toBe("D0 07:00");
    expect(screen.getByRole("tab", { name: "Timeline (0)" })).toBeTruthy();
  });

  it("marks records, builds a board with a cited connection, keeps a notebook, and has it all after closing", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Borrowed Van/ }));
    await screen.findByLabelText("Clock");
    action(/^Visit/);
    select("Target", /Main Street/);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    tab("Cameras");
    action(/^Request camera footage/);
    select("Target", /main st camera/);
    const act = screen.getByRole("heading", { name: "Act" }).parentElement!;
    type("From", "D-1 23:00", act);
    type("To", "D0 01:00", act);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    fireEvent.click(screen.getByRole("button", { name: "Until results arrive" }));
    const clock = screen.getByLabelText("Clock").textContent!;

    // Flag and tag the van's record, then find it by both.
    fireEvent.change(screen.getByPlaceholderText("search all records…"), { target: { value: "TOY-001" } });
    const evidence = screen.getByRole("heading", { name: "Evidence" }).parentElement!;
    const rows = () => within(within(evidence).getByRole("table")).getAllByRole("row").slice(1);
    fireEvent.click(rows()[0]!);
    const detail = screen.getByRole("complementary", { name: "Record" });
    fireEvent.click(within(detail).getByRole("button", { name: /Flag/ }));
    type("New tag", "van", detail);
    fireEvent.submit(within(detail).getByLabelText("New tag").closest("form")!);
    const note = within(detail).getByLabelText("Note on this record");
    fireEvent.change(note, { target: { value: "Who is driving?" } });
    fireEvent.blur(note);
    fireEvent.click(within(detail).getByRole("button", { name: "Add to board" }));
    expect(within(detail).getByRole("button", { name: "on the board" })).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("search all records…"), { target: { value: "" } });
    expect(rows().length).toBeGreaterThan(1);
    fireEvent.click(within(evidence).getByLabelText("Flagged"));
    expect(rows()).toHaveLength(1);
    expect(within(rows()[0]!).getByLabelText("flagged")).toBeTruthy();
    fireEvent.click(within(evidence).getByLabelText("Flagged"));
    fireEvent.change(within(evidence).getByLabelText("Tag"), { target: { value: "van" } });
    expect(rows()).toHaveLength(1);

    // A question that starts from the record.
    fireEvent.click(within(detail).getByRole("button", { name: "Ask in notebook" }));
    expect(screen.getByRole("tab", { name: /^Notebook/ }).getAttribute("aria-selected")).toBe("true");
    const form = screen.getByRole("form", { name: "New question" });
    fireEvent.change(within(form).getByLabelText("Question"), { target: { value: "Where was it going?" } });
    expect(within(form).getByText("Records (1)")).toBeTruthy();
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(within(screen.getByRole("region", { name: "Open questions" })).getByText("Where was it going?")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Marked records" })).getByText("Who is driving?")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("article", { name: "Notebook entry n1" })).getByRole("button", { name: "answer" }));
    fireEvent.change(screen.getByLabelText("Answer"), { target: { value: "To the river" } });
    fireEvent.click(screen.getByRole("button", { name: "Save answer" }));
    expect(within(screen.getByRole("region", { name: "Answered" })).getByText("To the river")).toBeTruthy();

    // Two things and the player's own words on the board, and a connection citing a record that has both.
    tab(/^Board/);
    for (const [find, name] of [["TOY-001", /TOY-001/], ["Main Street", /^Main Street$/]] as const) {
      type("Find someone or something to add", find);
      fireEvent.click(within(screen.getByRole("list", { name: "Found to add" })).getByRole("button", { name }));
    }
    type("A card in your own words", "someone in a cap");
    fireEvent.click(screen.getByRole("button", { name: "Add card" }));
    expect(screen.getByRole("tab", { name: "Board (4)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Card: .*TOY-001/ }));
    fireEvent.click(screen.getByRole("button", { name: "Connect…" }));
    fireEvent.click(screen.getByRole("button", { name: "Card: Main Street" }));
    const link = screen.getByRole("form", { name: "New connection" });
    type("Connection", "seen at", link);
    fireEvent.click(within(link).getByLabelText("Backed by records"));
    fireEvent.click(within(link).getByRole("button", { name: "Connect" }));
    expect(within(link).getByRole("alert").textContent).toMatch(/needs at least one record/);
    fireEvent.click(within(within(link).getByRole("list", { name: "Records that involve both" })).getAllByRole("checkbox")[0]!);
    fireEvent.click(within(link).getByRole("button", { name: "Connect" }));
    expect(screen.queryByRole("form", { name: "New connection" })).toBeNull();
    expect(screen.getByRole("button", { name: /^Connection from .*TOY-001.* to Main Street: seen at, backed by records/ })).toBeTruthy();

    // A theory, through the list instead of the pointer. It can be hidden; the other line stays.
    fireEvent.click(screen.getByRole("button", { name: "Card: someone in a cap" }));
    fireEvent.change(screen.getByLabelText("Connect to"), { target: { value: "b2" } });
    fireEvent.click(within(screen.getByRole("form", { name: "New connection" })).getByRole("button", { name: "Connect" }));
    expect(screen.getAllByRole("button", { name: /^Connection from/ })).toHaveLength(2);
    fireEvent.click(screen.getByLabelText("Show theories"));
    expect(screen.getAllByRole("button", { name: /^Connection from/ })).toHaveLength(1);

    // Moving: by dragging (kept on letting go, and the click that ends it picks nothing), and by arrow key.
    const main = () => screen.getByRole("button", { name: "Card: Main Street" });
    const [left, top] = [main().style.left, main().style.top].map(Number.parseFloat) as [number, number];
    fireEvent.pointerDown(main(), { clientX: 100, clientY: 100, button: 0 });
    fireEvent.pointerMove(main(), { clientX: 140, clientY: 130 });
    expect(main().style.left).toBe(`${left + 40}px`);
    fireEvent.pointerUp(main(), { clientX: 150, clientY: 130 });
    fireEvent.click(main());
    expect([main().style.left, main().style.top]).toEqual([`${left + 50}px`, `${top + 30}px`]);
    expect(main().getAttribute("aria-pressed")).toBe("false");
    fireEvent.keyDown(main(), { key: "ArrowRight" });
    fireEvent.keyUp(main(), { key: "ArrowRight" });
    expect(main().style.left).toBe(`${left + 60}px`);

    // None of it took game time, and all of it is there after closing.
    expect(screen.getByLabelText("Clock").textContent).toBe(clock);
    fireEvent.click(screen.getByRole("button", { name: "Close case" }));
    expect(await screen.findByText(new RegExp(`in progress, ${clock}`))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Borrowed Van/ }));
    await screen.findByLabelText("Clock");
    expect(screen.getByRole("tab", { name: "Notebook (1)" })).toBeTruthy();
    tab("Board (4)");
    expect(main().style.left).toBe(`${left + 60}px`);
    expect(screen.getAllByRole("button", { name: /^Connection from/ })).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: /^Card: Vehicle on camera/ }));
    fireEvent.click(screen.getByRole("button", { name: "Open record" }));
    expect(within(screen.getByRole("complementary", { name: "Record" })).getByRole("button", { name: "⚑ Flagged" })).toBeTruthy();
  });

  it("searches open ground without a legal basis, then sends a search unit over the area it leads to", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Borrowed Van/ }));
    await screen.findByLabelText("Clock");
    action(/^Search a place/);
    select("Target", /River parking lot/);
    expect(screen.getByText(/anyone may look around there/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    action(/^Visit/);
    select("Target", /River parking lot/);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));

    action(/^Send out search units/);
    select("Target", /River bank/);
    expect(screen.getByText(/Weather now: clear/)).toBeTruthy();
    select("Unit", /dogs/);
    select("Hours", /2/);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    expect(screen.getByRole("status").textContent).toMatch(/Results will arrive at/);
  });

  it("writes findings, files the report and shows the debrief, which is still there after reopening", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Borrowed Van/ }));
    await screen.findByLabelText("Clock");
    action(/^Visit/);
    select("Target", /Main Street/);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    tab("Cameras");
    action(/^Request camera footage/);
    select("Target", /main st camera/);
    const act = screen.getByRole("heading", { name: "Act" }).parentElement!;
    type("From", "D-1 23:00", act);
    type("To", "D0 01:00", act);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    fireEvent.click(screen.getByRole("button", { name: "Until results arrive" }));

    tab(/^Report/);
    const panel = within(screen.getByRole("tabpanel", { name: /^Report/ }));
    expect(panel.getByText(/Who took the bakery's van/)).toBeTruthy();
    fireEvent.click(panel.getByRole("button", { name: "New finding" }));
    const form = () => within(panel.getByRole("form"));
    const pick = (label: RegExp, option: string) => {
      const el = form().getByLabelText(label, { selector: "select" }) as HTMLSelectElement;
      fireEvent.change(el, { target: { value: [...el.options].find((o) => o.textContent === option)!.value } });
    };
    pick(/^What it says/, "Someone took a person or a thing");
    expect(form().getByText("… took … from …, around ….")).toBeTruthy();
    fireEvent.click(form().getByRole("button", { name: "Save finding" }));
    expect(form().getAllByRole("alert")[0]!.textContent).toMatch(/Fill in/);
    fireEvent.click(form().getByLabelText("Toy Employee", { selector: "input" }));
    pick(/^Who or what they took/, "white van TOY-001 (OH)");
    pick(/^From where/, "Bakery");
    fireEvent.change(form().getByLabelText(/^When/), { target: { value: "D0 00:05" } });
    expect(form().getByText("Toy Employee took white van TOY-001 (OH) from Bakery, around D0 00:05.")).toBeTruthy();

    // Records and checks are cited; so is the reasoning, which nobody grades.
    const open = (title: string) => {
      const d = form().getByText(title).parentElement as HTMLDetailsElement;
      d.open = true;
      fireEvent(d, new Event("toggle"));
    };
    open("Cite a record");
    fireEvent.change(form().getByLabelText("Find a record that shows it"), { target: { value: "TOY-001" } });
    fireEvent.click(within(form().getByRole("list", { name: "Records that could show it" })).getAllByRole("button", { name: "Cite" })[0]!);
    open("Cite a check that found nothing");
    expect(form().getByRole("list", { name: "Checks to cite" }).textContent).toMatch(/Request camera footage.*D-1 23:00 to D0 01:00.*records/);
    fireEvent.change(form().getByLabelText(/^Your reasoning/), { target: { value: "On film." } });
    expect(form().getByText("What shows it (1 of at most 8)")).toBeTruthy();
    fireEvent.click(form().getByRole("button", { name: "Save finding" }));
    expect(panel.queryByRole("form")).toBeNull();

    // It starts as a theory.
    const list = (name: string) => within(panel.getByRole("region", { name }));
    expect(list("Theories").getByText(/^Toy Employee took/)).toBeTruthy();
    fireEvent.click(list("Theories").getByRole("button", { name: "put in the report" }));
    expect(list("In the report").getByText(/^Toy Employee took/)).toBeTruthy();

    fireEvent.click(panel.getByRole("button", { name: "File the report…" }));
    const sure = within(panel.getByRole("alertdialog"));
    expect(sure.getByText(/Filing is final/).parentElement!.textContent).toMatch(/one thing/);
    expect(sure.getByText(/nobody takes over/)).toBeTruthy();
    fireEvent.click(sure.getByRole("button", { name: "File it" }));

    const debrief = () => screen.getByRole("status", { name: "Debrief" }).textContent;
    expect(debrief()).toMatch(/Case closed at D2 07:00.*still missing/);
    expect(debrief()).toMatch(/1 of 1 finding supported.*1 important matter isn't in it/);
    expect(debrief()).toMatch(/What could have gone better/);
    expect(list("In the report").getByText("supported")).toBeTruthy();
    expect(panel.queryByRole("button", { name: /New finding|edit|delete/ })).toBeNull();

    const told = debrief();
    fireEvent.click(screen.getByRole("button", { name: "Close case" }));
    expect(await screen.findByText(/report filed, D2 07:00/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Borrowed Van/ }));
    await screen.findByLabelText("Clock");
    expect(debrief()).toBe(told);
  });
});
