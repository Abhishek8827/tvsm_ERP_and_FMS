import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activeClasses, resetClassSetup } from "@erp/shared";
import { ToastProvider } from "../components/ui";
import { ClassSetup } from "./ClassSetup";

vi.mock("../api/client", () => ({ api: vi.fn() }));
import { api } from "../api/client";

const list = [["PG", "Play Group"], ["1", "1st"], ["2", "2nd"]]; // prettier-ignore
const std = Object.fromEntries(list);
const classes = list.map(([key, standardLabel]) => ({
  key,
  label: standardLabel,
  standardLabel,
  enabled: true,
  sections: [],
  students: key === "1" ? 4 : 0,
}));

const streams = [["ARTS", "Arts"], ["COMMERCE", "Commerce"], ["SCIENCE", "Science"]].map(([key, standardLabel]) => ({ key, label: standardLabel, standardLabel, enabled: true, students: key === "ARTS" ? 3 : 0 })); // prettier-ignore

function show() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <ClassSetup />
      </ToastProvider>
    </QueryClientProvider>,
  );
}
const put = () => api.mock.calls.find((c) => c[1]?.method === "PUT")?.[1].body;

describe("Classes & sections screen", () => {
  beforeEach(() => {
    api.mockReset();
    api.mockImplementation(
      async (url, opts) =>
      url === "/api/class-teachers" && !opts ? { rows: [] } : url.startsWith("/api/employees") ? { rows: [] } : opts?.method === "PUT" ? { classes: opts.body.classes.map((c) => ({ ...c, standardLabel: std[c.key], label: c.label || std[c.key], sections: c.sections, students: 0 })) } : { classes, streams }, // prettier-ignore
    );
  });
  afterEach(resetClassSetup);

  it("shows every class with its student count", async () => {
    show();
    expect(await screen.findByLabelText("1st is on")).toBeChecked();
    expect(screen.getByText("(4 students)")).toBeInTheDocument();
  });
  it("saves the classes the school runs, with its own name and sections", async () => {
    show();
    await userEvent.click(await screen.findByLabelText("Play Group is on"));
    const name = screen.getByLabelText("2nd - name");
    await userEvent.type(name, "Class Two");
    await userEvent.type(screen.getByLabelText("2nd - sections"), "a, b  c");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(put()).toBeDefined());
    expect(put().classes).toEqual([
      { key: "PG", label: "", enabled: false, sections: [] },
      { key: "1", label: "", enabled: true, sections: [] },
      { key: "2", label: "Class Two", enabled: true, sections: ["a", "b", "c"] },
    ]); // prettier-ignore
    // The other screens see the new list straight away.
    await waitFor(() =>
      expect(activeClasses().some((c) => c.key === "PG")).toBe(false),
    );
    expect(await screen.findByText("Classes saved.")).toBeInTheDocument();
  });
  it("will not save with every class off", async () => {
    show();
    for (const n of ["Play Group", "1st", "2nd"])
      await userEvent.click(await screen.findByLabelText(`${n} is on`));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "At least one class",
    );
    expect(put()).toBeUndefined();
  });
  it("shows the server's reason when a class with students cannot be switched off", async () => {
    api.mockImplementation(async (url, opts) => {
      if (url === "/api/class-teachers" || url.startsWith("/api/employees")) return { rows: [] }; // prettier-ignore
      if (opts?.method === "PUT")
        throw Object.assign(new Error("1st has 4 active students, so it cannot be switched off."), { status: 409 }); // prettier-ignore
      return { classes, streams };
    });
    show();
    await userEvent.click(await screen.findByLabelText("1st is on"));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "4 active students",
    );
  });
  it("saves the streams: one switched off, one renamed", async () => {
    show();
    expect(
      await screen.findByText("(3 students)", { selector: "span" }),
    ).toBeInTheDocument();
    await userEvent.click(
      await screen.findByLabelText("Commerce stream is on"),
    );
    const name = screen.getByLabelText("Science stream - name");
    await userEvent.type(name, "Science (PCM)");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(put()).toBeDefined());
    expect(put().streams).toEqual([
      { key: "ARTS", label: "", enabled: true },
      { key: "COMMERCE", label: "", enabled: false },
      { key: "SCIENCE", label: "Science (PCM)", enabled: true },
    ]);
  });
});
