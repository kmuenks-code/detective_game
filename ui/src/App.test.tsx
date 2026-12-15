// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "./App";

afterEach(cleanup);

const select = (label: string, optionText: RegExp) => {
  const el = screen.getByLabelText(label, { exact: false, selector: "select" }) as HTMLSelectElement;
  const opt = [...el.options].find((o) => optionText.test(o.textContent ?? ""));
  if (!opt) throw new Error(`No option ${optionText} in ${label}: ${[...el.options].map((o) => o.textContent).join(", ")}`);
  fireEvent.change(el, { target: { value: opt.value } });
};
const type = (label: string, value: string, scope: HTMLElement = document.body) =>
  fireEvent.change(within(scope).getByLabelText(label, { exact: true, selector: "input" }), { target: { value } });

describe("UI smoke test", () => {
  it("opens the toy case, requests footage and a registration, and browses, pivots, groups and saves filters", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Borrowed Van/ }));
    await screen.findByLabelText("Clock");
    expect(screen.getByLabelText("Clock").textContent).toBe("D0 07:00");

    select("Action", /^Visit$/);
    select("Target", /Main Street/);
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    expect(screen.getByRole("status").textContent).toMatch(/Visit: done/);

    select("Action", /Request camera footage/);
    select("Target", /main st camera/);
    const act = screen.getByRole("heading", { name: "Act" }).parentElement!;
    type("From", "D-1 23:00", act);
    type("To", "D0 01:00", act);
    select("Legal basis", /consent/);
    expect(screen.getByText(/results 2 h 00 min later/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Do it" }));
    expect(screen.getByRole("status").textContent).toMatch(/Results will arrive at D0 09:41/);

    fireEvent.click(screen.getByRole("button", { name: "Until results arrive" }));
    expect(screen.getByLabelText("Clock").textContent).toBe("D0 09:41");

    // A registration lookup comes back at once; the registry is its source.
    select("Action", /Look up vehicle registration/);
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

    // Pivot from a known entity: everything involving the van, and how each record involves it.
    fireEvent.click(screen.getByRole("button", { name: "Records involving white van TOY-001" }));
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
    expect(within(table()).getByText("D0 00:11")).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("search all records…"), { target: { value: "" } });
    const firstTime = () => within(table()).getAllByRole("row")[1]!.querySelector("td")!.textContent;
    const earliest = firstTime();
    fireEvent.click(within(table()).getByText(/^Time/)); // already ascending: now descending
    expect(firstTime()).not.toBe(earliest);
  });
});
