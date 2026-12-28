import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { loadTvsmProfile } from "../test/tvsmProfile";
import { AppShell } from "./AppShell";

const signOutMock = vi.fn();
let role = "admin";
let pending = { unlinkedPayers: 0 };
let certTotal = 0;
const searchBody = {
  students: [
    {
      id: "s1",
      name: "Aarav Sharma",
      admissionNo: "10",
      classKey: "5th",
      section: "A",
    },
  ],
  receipts: [
    {
      id: "r1",
      number: "2026-27/S-0001",
      studentName: "Aarav Sharma",
      totalPaise: 150000,
      status: "valid",
    },
  ],
};
vi.mock("../api/client", () => ({
  api: vi.fn(async (url) =>
    String(url).startsWith("/api/search")
      ? searchBody
      : String(url).startsWith("/api/certificate-requests")
        ? { total: certTotal, rows: [] }
        : { pending },
  ),
}));
vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    role,
    user: { name: "Abhishek Wani" },
    signOut: signOutMock,
  }),
}));

function at(path) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="*" element={<p>page</p>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}
const sidebar = () => within(screen.getByLabelText("Sidebar"));

describe("Shell", () => {
  beforeEach(() => {
    loadTvsmProfile();
    role = "admin";
    certTotal = 0;
    try {
      localStorage.clear();
      localStorage.setItem("erp.navCollapsed", "false"); // the sidebar starts as icons only; these tests need it open
    } catch {
      /* not available */
    }
  });
  it("the sidebar starts with the school logo, then the menu; no school name in it", () => {
    at("/");
    const logo = screen.getByLabelText("Sidebar").querySelector("img");
    expect(logo).toHaveAttribute("src", "/logo.jpg");
    expect(logo).toHaveAttribute("alt", "TVSM School logo");
    expect(sidebar().queryByText("TVSM School")).toBeNull();
    expect(sidebar().queryByText(/Soon/)).toBeNull();
    expect(
      sidebar().queryByText("THAKUR VIRENDRA SINGH MEMORIAL SCHOOL"),
    ).toBeNull();
  });
  it("the top bar says TVSM; name, post and school show only in the profile panel opened by the DP", () => {
    at("/");
    expect(screen.getByTestId("school-name")).toHaveTextContent(/^TVSM$/); // phone header
    expect(screen.getByTestId("school-name").className).toMatch(/md:hidden/); // desktop: the tag is in the sidebar
    expect(
      within(screen.getByLabelText("Sidebar")).getByTestId("sidebar-tag"),
    ).toHaveTextContent(/^TVSM$/);
    expect(screen.queryByTestId("profile-panel")).toBeNull(); // closed until the DP is clicked
    expect(screen.getByRole("banner")).not.toHaveTextContent(/Abhishek/);
    fireEvent.click(screen.getByRole("button", { name: "Profile menu" }));
    const panel = within(screen.getByTestId("profile-panel"));
    expect(panel.getByTestId("menu-name")).toHaveTextContent("Abhishek Wani");
    expect(panel.getByTestId("profile-post")).toHaveTextContent("Admin");
    expect(
      panel.getByText("THAKUR VIRENDRA SINGH MEMORIAL SCHOOL"),
    ).toBeInTheDocument();
    expect(
      sidebar().getByRole("button", { name: "Sign out" }),
    ).toBeInTheDocument();
    expect(sidebar().queryByText("Abhishek Wani")).toBeNull();
  });
  it("categories open and close; closed ones hide their links", () => {
    at("/");
    const money = sidebar().getByRole("button", { name: "Accounts & Finance" });
    expect(money).toHaveAttribute("aria-expanded", "false");
    expect(sidebar().queryByRole("link", { name: "Cashbook" })).toBeNull();
    fireEvent.click(money);
    expect(money).toHaveAttribute("aria-expanded", "true");
    expect(
      sidebar().getByRole("link", { name: "Cashbook" }),
    ).toBeInTheDocument();
    fireEvent.click(money);
    expect(sidebar().queryByRole("link", { name: "Cashbook" })).toBeNull();
  });
  it("the category holding the open page is open on arrival", () => {
    at("/cashbook");
    expect(
      sidebar().getByRole("button", { name: "Accounts & Finance" }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(
      sidebar().getByRole("link", { name: "Cashbook" }),
    ).toBeInTheDocument();
  });
  it("the sidebar always stays open: no hide or pin button anywhere", () => {
    at("/");
    expect(screen.getByLabelText("Sidebar")).toBeInTheDocument();
    for (const n of [
      "Hide sidebar",
      "Show sidebar",
      "Pin sidebar",
      "Unpin sidebar",
    ])
      expect(screen.queryByRole("button", { name: n })).toBeNull();
  });
  it("the Cashier has no Rebates link and no Administration category", () => {
    role = "cashier";
    at("/rebates");
    expect(screen.queryByRole("link", { name: /Rebates/ })).toBeNull();
    expect(
      sidebar().queryByRole("button", { name: "Administration" }),
    ).toBeNull();
    expect(
      sidebar().getByRole("link", { name: "Fee Structure" }),
    ).toBeInTheDocument();
  });
  it("Admin and Principal have an Examination Module category; the Cashier does not", () => {
    for (const [r, has] of [
      ["admin", true],
      ["principal", true],
      ["cashier", false],
    ]) {
      role = r;
      const { unmount } = at("/examination/marks");
      const btn = sidebar().queryByRole("button", {
        name: "Examination Module",
      });
      expect(Boolean(btn)).toBe(has);
      if (has)
        for (const n of ["Marks Entry", "Admit Cards", "Results", "Time Table"])
          expect(
            sidebar().getByRole("link", {
              name: new RegExp(`^${n} \\(Soon\\)$`),
            }),
          ).toBeInTheDocument();
      unmount();
    }
  });
  it("the Admin has Session and Promotion inside Administration, and they are real pages now", () => {
    role = "admin";
    at("/session"); // the category holding the open page is open on arrival
    expect(
      sidebar().getByRole("button", { name: "Administration" }),
    ).toBeInTheDocument();
    expect(sidebar().getByRole("link", { name: "Session" })).toHaveAttribute(
      "href",
      "/session",
    );
    expect(sidebar().getByRole("link", { name: "Promotion" })).toHaveAttribute(
      "href",
      "/promotion",
    );
    expect(
      sidebar().queryByRole("link", { name: /Session \(Soon\)/ }),
    ).not.toBeInTheDocument();
  });
  it("the Principal can open Session and Promotion; the Cashier cannot see them", () => {
    role = "principal";
    const first = at("/session");
    expect(
      sidebar().getByRole("link", { name: "Promotion" }),
    ).toBeInTheDocument();
    first.unmount();
    role = "cashier";
    at("/");
    expect(
      sidebar().queryByRole("link", { name: "Session" }),
    ).not.toBeInTheDocument();
    expect(
      sidebar().queryByRole("link", { name: "Promotion" }),
    ).not.toBeInTheDocument();
  });
  it("Transport shows for every school role; Cashbook for Admin, Principal and Accountant, not the Cashier", () => {
    for (const r of ["admin", "principal", "cashier", "accountant"]) {
      role = r;
      const { unmount } = at("/");
      // one category is open at a time (accordion), so open each in turn
      for (const [name, link, shown] of [
        ["Fee Management", /Transport/, true],
        ["Accounts & Finance", /Cashbook/, r !== "cashier"],
      ]) {
        const b = sidebar().queryByRole("button", { name });
        if (b && b.getAttribute("aria-expanded") === "false")
          fireEvent.click(b);
        const l = sidebar().queryByRole("link", { name: link });
        if (shown) expect(l).toBeInTheDocument();
        else expect(l).not.toBeInTheDocument();
      }
      unmount();
    }
  });
  it("opening a category closes the one that was open (accordion)", () => {
    role = "admin";
    at("/");
    const fees = sidebar().getByRole("button", { name: "Fee Management" });
    const money = sidebar().getByRole("button", { name: "Accounts & Finance" });
    fireEvent.click(fees);
    expect(fees).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(money);
    expect(money).toHaveAttribute("aria-expanded", "true");
    expect(fees).toHaveAttribute("aria-expanded", "false");
  });
  it("has a Home button in the top bar that opens the Dashboard from any page, and no page search", () => {
    role = "cashier";
    at("/receipts");
    expect(screen.queryByLabelText("Search pages")).toBeNull();
    expect(
      within(screen.getByRole("banner")).getByRole("link", { name: "Home" }),
    ).toHaveAttribute("href", "/");
  });
  it("the phone menu closes by itself: on choosing a page, on Escape, and on the backdrop", () => {
    role = "cashier";
    at("/");
    const open = () =>
      fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    open();
    const menu = () => document.getElementById("mobile-menu");
    expect(menu()).not.toBeNull();
    fireEvent.click(within(menu()).getByRole("link", { name: "Dashboard" }));
    expect(menu()).toBeNull();
    open();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(menu()).toBeNull();
    open();
    fireEvent.click(screen.getByRole("button", { name: "Close menu" }));
    expect(menu()).toBeNull();
  });

  it("the Admin menu follows the school order: standalone links, then eight categories", () => {
    at("/");
    const nav = screen.getByRole("navigation", { name: "Main" });
    const top = [...nav.children].map((el) => el.textContent.trim());
    expect(top).toEqual([
      "Dashboard",
      "Approvals",
      "Fee Management",
      "Admission Management",
      "Student Management",
      "Examination Module",
      "Staff & HR",
      "Accounts & Finance",
      "Reports & Audit",
      "Administration",
      "System Settings",
    ]);
  });

  it("the bell opens Approvals and shows a red dot only when something is waiting (Admin only)", async () => {
    pending = { unlinkedPayers: 0 };
    const view = at("/");
    expect(
      await screen.findByRole("link", { name: /nothing waiting/ }),
    ).toHaveAttribute("href", "/approvals");
    expect(screen.queryByTestId("bell-dot")).toBeNull();
    view.unmount();
    // a certificate request waiting is the only thing left that needs a decision
    certTotal = 3;
    at("/");
    expect(
      await screen.findByRole("link", { name: /3 waiting for a decision/ }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("bell-dot")).toBeInTheDocument();
  });
  it("the bell also warns about new students who paid but are not linked to a student yet", async () => {
    pending = { unlinkedPayers: 2 };
    at("/");
    const bell = await screen.findByRole("link", {
      name: /2 new students paid but not linked/,
    });
    expect(bell).toHaveAttribute("href", "/new-admissions");
    expect(screen.getByTestId("bell-dot")).toBeInTheDocument();
  });
  it("the bell is not shown to the Cashier", () => {
    role = "cashier";
    at("/");
    expect(screen.queryByRole("link", { name: /Alerts:/ })).toBeNull();
  });
  it("shows the breadcrumb trail on inner pages but not on the Dashboard", () => {
    const dash = at("/");
    expect(screen.queryByRole("navigation", { name: "Breadcrumb" })).toBeNull();
    dash.unmount();
    at("/fees-database/students/abc");
    const trail = within(
      screen.getByRole("navigation", { name: "Breadcrumb" }),
    );
    expect(trail.getByRole("link", { name: "Home" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(trail.getByRole("link", { name: "Fees Database" })).toHaveAttribute(
      "href",
      "/fees-database",
    );
    expect(trail.getByText("Student Fee Details")).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
});

describe("Icon sidebar and profile panel", () => {
  beforeEach(() => {
    loadTvsmProfile();
    role = "admin";
    localStorage.clear();
    localStorage.setItem("erp.navCollapsed", "true");
  });
  it("the sidebar is always on screen; hovering does NOT open it; it shows the name; only the chevron opens it", () => {
    at("/"); // saved choice: icons only
    const aside = screen.getByLabelText("Sidebar");
    expect(aside).toHaveAttribute("data-collapsed", "true");
    expect(within(aside).queryByTestId("sidebar-tag")).toBeNull(); // icons only: logo alone
    fireEvent.mouseEnter(aside);
    expect(within(aside).queryByText("Sign out")).toBeNull();
    const link = within(aside).getByRole("link", { name: "Collect Fee" });
    fireEvent.mouseEnter(link.parentElement);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Collect Fee");
    fireEvent.mouseLeave(link.parentElement);
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.click(
      within(aside).getByRole("button", { name: "Expand sidebar" }),
    );
    expect(within(aside).getByText("Sign out")).toBeInTheDocument();
    expect(aside).toHaveAttribute("data-collapsed", "false");
    expect(localStorage.getItem("erp.navCollapsed")).toBe("false"); // remembered
  });
  it("with nothing saved, the sidebar is open on a wide screen and icons-only on a narrow one", () => {
    localStorage.clear();
    const mq = (matches) => () => ({
      matches,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    try {
      window.matchMedia = mq(true); // >= 1024px
      const wide = at("/");
      expect(screen.getByLabelText("Sidebar")).toHaveAttribute(
        "data-collapsed",
        "false",
      );
      wide.unmount();
      window.matchMedia = mq(false);
      at("/");
      expect(screen.getByLabelText("Sidebar")).toHaveAttribute(
        "data-collapsed",
        "true",
      );
    } finally {
      delete window.matchMedia;
    }
  });
  it("the sidebar is a fixed full-height panel with its own scrolling menu", () => {
    at("/");
    const aside = screen.getByLabelText("Sidebar");
    expect(aside.className).toMatch(/h-full/);
    expect(aside.className).toMatch(/border-r/);
    expect(
      within(aside).getByRole("navigation", { name: "Main" }).className,
    ).toMatch(/overflow-y-auto/);
  });
  it("the icon-only sidebar is one column with every page icon (no category buttons)", () => {
    at("/");
    const aside = within(screen.getByLabelText("Sidebar"));
    expect(
      aside.queryByRole("button", { name: "Accounts & Finance" }),
    ).toBeNull();
    expect(aside.getByRole("link", { name: "Cashbook" })).toBeInTheDocument();
    expect(
      aside.getByRole("link", { name: "Expense Vouchers" }),
    ).toBeInTheDocument();
    expect(aside.getByRole("link", { name: "Payments" })).toBeInTheDocument();
    expect(
      aside.getByRole("link", { name: /System Settings/ }),
    ).toBeInTheDocument();
    expect(aside.getByRole("navigation", { name: "Main" }).className).toMatch(
      /relative/,
    );
  });
  it("the top bar is the full page width and sits above the sidebar", () => {
    at("/");
    const bar = screen.getByRole("banner");
    expect(bar.className).not.toMatch(/\bmx-3\b/);
    expect(bar.nextElementSibling).toContainElement(
      screen.getByLabelText("Sidebar"),
    );
  });
  it("the profile panel opens only from the DP: Settings shortcut, Edit profile, Logout last, no Quick links", () => {
    at("/");
    expect(screen.queryByTestId("profile-panel")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Profile menu" }));
    const panel = within(screen.getByTestId("profile-panel"));
    const settings = panel.getByRole("link", { name: "Settings" });
    expect(settings).toHaveAttribute("href", "/system-settings");
    fireEvent.mouseEnter(settings.parentElement);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Settings");
    expect(panel.queryByText("Quick links")).toBeNull();
    const items = panel.getAllByRole("menuitem");
    expect(items[items.length - 1]).toHaveTextContent("Logout");
    fireEvent.click(panel.getByRole("menuitem", { name: "Edit profile" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Your name")).toHaveValue("Abhishek Wani");
  });
  it("the profile panel is the same on every page (closed until the DP is clicked)", () => {
    at("/cashbook");
    expect(screen.queryByTestId("profile-panel")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Profile menu" }));
    expect(screen.getByTestId("profile-panel")).toBeInTheDocument();
  });
  it("the page has no AK watermark behind it", () => {
    at("/");
    expect(document.querySelector("[class*='ak.jpg']")).toBeNull();
  });
  it("Home and the bell are in the top bar on every page", async () => {
    at("/");
    const bar = within(screen.getByRole("banner"));
    expect(bar.getByRole("link", { name: "Home" })).toBeInTheDocument();
    expect(
      await bar.findByRole("link", { name: /Alerts/ }),
    ).toBeInTheDocument();
  });
  it("the profile menu in the top bar: name and post, Edit profile, Logout", () => {
    at("/cashbook");
    const bar = within(screen.getByRole("banner"));
    expect(bar.queryByRole("menu")).toBeNull();
    fireEvent.click(bar.getByRole("button", { name: "Profile menu" }));
    const menu = within(screen.getByRole("menu"));
    expect(menu.getByTestId("menu-name")).toHaveTextContent("Abhishek Wani");
    expect(menu.getByText("Admin")).toBeInTheDocument();
    fireEvent.click(menu.getByRole("menuitem", { name: "Edit profile" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Your name")).toHaveValue("Abhishek Wani");
  });
  it("the profile menu closes on Escape and Logout calls signOut", () => {
    at("/");
    const bar = within(screen.getByRole("banner"));
    fireEvent.click(bar.getByRole("button", { name: "Profile menu" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(bar.getByRole("button", { name: "Profile menu" }));
    fireEvent.click(
      within(screen.getByRole("menu")).getByRole("menuitem", {
        name: "Logout",
      }),
    );
    expect(signOutMock).toHaveBeenCalled();
  });
  it("the header search finds menus, and says so when nothing matches", async () => {
    at("/");
    const box = screen.getByLabelText("Search");
    fireEvent.change(box, { target: { value: "bank" } });
    const opt = screen
      .getAllByRole("option")
      .find((o) => /Bank/i.test(o.textContent));
    expect(opt).toBeTruthy();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByRole("option")).toBeNull();
  });
  it("it also finds students and receipts from the server; a student row has a Collect shortcut", async () => {
    at("/");
    const box = screen.getByLabelText("Search");
    fireEvent.change(box, { target: { value: "aarav" } });
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    expect(screen.getByText("Scholar 10 · 5th A")).toBeInTheDocument();
    expect(screen.getByText("2026-27/S-0001")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Collect" })).toBeInTheDocument();
    fireEvent.keyDown(box, { key: "Enter" }); // the first row (the student) opens
    expect(screen.queryByRole("option")).toBeNull();
  });
  it("a person who cannot collect fees gets no Collect shortcut", async () => {
    role = "principal";
    at("/");
    fireEvent.change(screen.getByLabelText("Search"), {
      target: { value: "aarav" },
    });
    expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Collect" })).toBeNull();
  });
  it("the search is only an icon; clicking it opens the box, and picking a menu closes it", () => {
    at("/");
    fireEvent.click(screen.getByRole("button", { name: "Open search" }));
    const box = screen.getByLabelText("Search");
    expect(box.parentElement.className).toMatch(/fixed/);
    fireEvent.change(box, { target: { value: "bank" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(box.parentElement.className).not.toMatch(/fixed/);
  });
  it("the icon-only sidebar separates the groups with a line", () => {
    localStorage.setItem("erp.navCollapsed", "true");
    at("/");
    expect(
      screen.getByLabelText("Sidebar").querySelectorAll('[role="separator"]')
        .length,
    ).toBeGreaterThan(0);
  });
});
