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
  it("opens the toy case, requests footage, waits for it and browses the records", async () => {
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

    fireEvent.click(screen.getByRole("tab", { name: /^Vehicle/ }));
    const table = screen.getByRole("table");
    const rows = () => within(table).getAllByRole("row").length - 1;
    expect(rows()).toBeGreaterThan(5);
    fireEvent.change(screen.getByPlaceholderText("plate, color…"), { target: { value: "TOY-001" } });
    // The van's pass, and the neighbor's sighting of it a minute later (one record per event).
    expect(rows()).toBe(2);
    expect(within(table).getAllByText("TOY-001")).toHaveLength(2);
    expect(within(table).getByText("D0 00:11")).toBeTruthy();

    // Sorting: clicking Time twice puts the latest first.
    fireEvent.change(screen.getByPlaceholderText("plate, color…"), { target: { value: "" } });
    const firstTime = () => within(table).getAllByRole("row")[1]!.querySelector("td")!.textContent;
    const earliest = firstTime();
    fireEvent.click(within(table).getByText(/^Time/));
    expect(firstTime()).not.toBe(earliest);
  });
});
