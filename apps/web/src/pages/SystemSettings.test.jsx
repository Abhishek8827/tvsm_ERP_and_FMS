import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BackupReminder } from "../components/BackupReminder";
import { ToastProvider } from "../components/ui";
import { SystemSettings, SystemSettingsContent } from "./SystemSettings";

vi.mock("../api/client", () => ({ api: vi.fn() }));
vi.mock("../lib/saveFile", () => ({
  saveBlob: vi.fn(),
  istStamp: () => "2026-11-01-1000",
}));
import { api } from "../api/client";
import { saveBlob } from "../lib/saveFile";

let status;
const SCHOOL_DOC = {
  name: "TVSM School",
  shortName: "TVSM",
  addressLine: "Nepanagar",
  streetLine: "Nepanagar MP",
  societyLine: "",
  registrationNo: "",
  affiliationNo: "1234",
  schoolCode: "",
  email: "",
  mobiles: ["9876543210"],
  principalName: "",
  hasLogo: false,
  hasSignature: false,
  imagesVersion: 0,
};
// Every section loads at once on the single page, so every endpoint needs a proper answer.
const defaults = (url) => {
  if (url === "/api/backup/status") return status;
  if (url === "/api/money/overview")
    return { openingCashPaise: 0, openingPettyPaise: 0, banks: [] };
  if (url === "/api/reports/settings")
    return { fixedAssetsPaise: 0, capitalPaise: 0, history: [] };
  if (url === "/api/school") return SCHOOL_DOC;
  if (url === "/api/expense-heads") return { heads: [] };
  if (url === "/api/cashbook/settings")
    return {
      transportOpeningPaise: 0,
      transportStartDate: null,
      transportHeads: ["TRANSPORT SERVICES"],
      history: [],
    };
  if (url === "/api/certificates/settings")
    return {
      tcBookNo: "1",
      tcStartSl: 1,
      fy: "2026-27",
      startLocked: false,
      history: [],
    };
  if (url.startsWith("/api/fee-structure/")) return { dueDay: 10 };
  if (url.startsWith("/api/audit-log")) return { total: 0, rows: [] };
  return {};
};
const wrap = (ui) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  status = {
    lastBackupAt: null,
    daysSince: null,
    reminderDays: 7,
    reminder: true,
  };
  api.mockImplementation(async (url) => {
    if (url === "/api/backup/download") return new Blob(["{}"]);
    if (url.startsWith("/api/backup/restore"))
      return {
        collections: { Receipt: { inFile: 3, added: 1, skipped: 2 } },
        totals: { inFile: 3, added: 1, skipped: 2 },
        unknown: [],
      };
    return defaults(url);
  });
});

describe("System Settings: Backup & Restore", () => {
  it('shows "no backup yet" and downloads a backup file', async () => {
    wrap(<SystemSettingsContent />);
    expect(
      await screen.findByText(/No backup has been taken yet/),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Create Backup" }),
    );
    await waitFor(() =>
      expect(saveBlob).toHaveBeenCalledWith(
        expect.any(Blob),
        "tvsm-erp-backup-2026-11-01-1000.json",
      ),
    );
  });

  it("restore needs a file AND the exact phrase; it saves a safety copy first, then restores", async () => {
    wrap(<SystemSettingsContent />);
    const restoreBtn = await screen.findByRole("button", {
      name: "Restore from Backup",
    });
    expect(restoreBtn).toBeDisabled();
    const file = new File(['{"format":"x"}'], "b.json", {
      type: "application/json",
    });
    await userEvent.upload(screen.getByLabelText("Backup file"), file);
    expect(restoreBtn).toBeDisabled();
    await userEvent.type(
      screen.getByLabelText(/Type RESTORE BACKUP/),
      "RESTORE BACKUP",
    );
    expect(restoreBtn).toBeEnabled();
    await userEvent.click(restoreBtn);
    expect(await screen.findByText(/1 record added/)).toBeInTheDocument();
    expect(saveBlob).toHaveBeenCalledWith(
      expect.any(Blob),
      "safety-backup-before-restore-2026-11-01-1000.json",
    );
    const order = api.mock.calls.map((c) => c[0]);
    expect(order.indexOf("/api/backup/download")).toBeLessThan(
      order.findIndex((u) => u.startsWith("/api/backup/restore")),
    );
    const post = api.mock.calls.find((c) =>
      c[0].startsWith("/api/backup/restore"),
    );
    expect(post[0]).toBe("/api/backup/restore?confirm=RESTORE%20BACKUP");
    expect(post[1]).toMatchObject({ method: "POST", file });
  });
});

describe("Backup reminder (Dashboard, Admin)", () => {
  it("shows when no backup exists or it is 7+ days old, and is silent otherwise", async () => {
    const { unmount } = wrap(<BackupReminder />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /No backup has been taken yet/,
    );
    unmount();
    status = {
      lastBackupAt: "x",
      daysSince: 9,
      reminderDays: 7,
      reminder: true,
    };
    const second = wrap(<BackupReminder />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/9 days ago/);
    second.unmount();
    status = {
      lastBackupAt: "x",
      daysSince: 2,
      reminderDays: 7,
      reminder: false,
    };
    wrap(<BackupReminder />);
    await waitFor(() => expect(api).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Hard reset card", () => {
  it("says it is switched off when the server has it off, with no form", async () => {
    api.mockImplementation(async (url) =>
      url === "/api/system/hard-reset/status"
        ? { enabled: false }
        : defaults(url),
    );
    wrap(<SystemSettingsContent />);
    expect(
      await screen.findByText(/Hard reset is switched off/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Erase all data" })).toBeNull();
  });

  it("needs a fresh backup and every field before Erase works, then sends them all", async () => {
    let fresh = false;
    api.mockImplementation(async (url, opts) => {
      if (url === "/api/system/hard-reset/status")
        return {
          enabled: true,
          question: "First school?",
          phrase: "ERASE ALL DATA",
          backupFresh: fresh,
        };
      if (url === "/api/backup/download") {
        fresh = true;
        return new Blob(["{}"]);
      }
      if (url === "/api/system/hard-reset" && opts?.method === "POST")
        return { removed: { Student: 3 }, reset: [] };
      return defaults(url);
    });
    wrap(<SystemSettingsContent />);
    const erase = await screen.findByRole("button", { name: "Erase all data" });
    await userEvent.type(screen.getByLabelText("Your password"), "pw");
    await userEvent.type(screen.getByLabelText("Reset key"), "K");
    await userEvent.type(screen.getByLabelText("First school?"), "Nepanagar");
    await userEvent.type(
      screen.getByLabelText("Why are you erasing everything?"),
      "Go live",
    );
    await userEvent.type(
      screen.getByLabelText(/Type ERASE ALL DATA/),
      "ERASE ALL DATA",
    );
    expect(erase).toBeDisabled(); // no backup yet
    await userEvent.click(
      screen.getByRole("button", { name: "Download backup now" }),
    );
    await waitFor(() => expect(erase).toBeEnabled());
    await userEvent.click(erase);
    expect(await screen.findByText(/Erased: Student 3/)).toBeInTheDocument();
    const post = api.mock.calls.find(
      (c) => c[0] === "/api/system/hard-reset" && c[1]?.method === "POST",
    );
    expect(post[1].body).toEqual({
      password: "pw",
      key: "K",
      answer: "Nepanagar",
      reason: "Go live",
      phrase: "ERASE ALL DATA",
    });
  });
});

const settingsApi = (extra = {}) =>
  api.mockImplementation(async (url, opts) => {
    const hit = Object.entries(extra).find(([k]) => String(url).startsWith(k));
    if (hit) return typeof hit[1] === 'function' ? hit[1](url, opts) : hit[1];
    if (url === '/api/money/overview')
      return {
        openingCashPaise: 100000,
        openingPettyPaise: 5000,
        banks: [
          { id: 'b1', name: 'IDFC', last4: '1234', active: true, defaultForModes: ['upi'], balancePaise: 0, openingPaise: 250000 },
        ],
      };
    if (url === '/api/reports/settings')
      return { fixedAssetsPaise: 100000, capitalPaise: 200000, history: [] };
    return defaults(url);
  }); // prettier-ignore

describe("System Settings: all settings on one page", () => {
  it("shows seven numbered sections and no View History / Change History buttons", async () => {
    settingsApi();
    wrap(<SystemSettingsContent />);
    for (const n of [
      "School Profile",
      "Accounts & Opening Balances",
      "Expense Heads",
      "Transport Account",
      "Fee Due Date",
      "TC Numbering",
      "Backup & Safety",
    ])
      expect(screen.getByRole("heading", { name: n })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /History/ })).toBeNull();
  });

  it("accounts: one reason, one Save; changed balances and fixed assets are sent", async () => {
    settingsApi();
    wrap(<SystemSettingsContent />);
    const cash = await screen.findByLabelText("Cash in hand");
    const save = screen.getByRole("button", {
      name: "Save Accounts & Balances",
    });
    expect(cash).toHaveValue("1000.00");
    expect(screen.getByLabelText("IDFC (Bank)")).toHaveValue("2500.00");
    expect(save).toBeDisabled();
    await userEvent.clear(cash);
    await userEvent.type(cash, "1500");
    await userEvent.clear(screen.getByLabelText("Fixed assets (₹)"));
    await userEvent.type(screen.getByLabelText("Fixed assets (₹)"), "2000");
    expect(save).toBeDisabled(); // reason missing
    await userEvent.type(
      screen.getAllByLabelText("Reason for change (required)")[0],
      "Correction",
    );
    expect(save).toBeEnabled();
    await userEvent.click(save);
    await waitFor(() => {
      const open = api.mock.calls.find((c) => c[0] === "/api/money/opening");
      expect(open[1].body).toEqual({
        account: "cash",
        amountPaise: 150000,
        reason: "Correction",
      });
      const rep = api.mock.calls.find(
        (c) => c[0] === "/api/reports/settings" && c[1]?.method === "PUT",
      );
      expect(rep[1].body).toMatchObject({
        fixedAssetsRupees: "2000",
        reason: "Correction",
      });
    });
    // unchanged accounts are not sent
    expect(
      api.mock.calls.filter((c) => c[0] === "/api/money/opening"),
    ).toHaveLength(1);
  });

  it("accounts: the account number stays masked; a bad amount blocks Save; no reason, no Save", async () => {
    settingsApi();
    wrap(<SystemSettingsContent />);
    expect(await screen.findByText("•••• 1234")).toBeInTheDocument();
    expect(screen.queryByText("1234")).toBeNull();
    const save = screen.getByRole("button", {
      name: "Save Accounts & Balances",
    });
    const cash = screen.getByLabelText("Cash in hand");
    await userEvent.clear(cash);
    await userEvent.type(cash, "12abc");
    await userEvent.type(
      screen.getAllByLabelText("Reason for change (required)")[0],
      "Check",
    );
    expect(save).toBeDisabled(); // invalid amount
    await userEvent.clear(cash);
    await userEvent.type(cash, "2000");
    expect(save).toBeEnabled();
    await userEvent.clear(
      screen.getAllByLabelText("Reason for change (required)")[0],
    );
    expect(save).toBeDisabled(); // reason is mandatory
  });

  it("accounts: the pencil edits a bank; Add Bank Account opens the add form", async () => {
    settingsApi({ "/api/banks": { ok: true } });
    wrap(<SystemSettingsContent />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Edit IDFC" }),
    );
    const dlg = within(await screen.findByRole("dialog"));
    await userEvent.clear(dlg.getByLabelText("Bank name"));
    await userEvent.type(dlg.getByLabelText("Bank name"), "IDFC First");
    await userEvent.click(dlg.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "/api/banks/b1",
        expect.objectContaining({
          method: "PATCH",
          body: { name: "IDFC First", active: true, defaultForModes: ["upi"] },
        }),
      ),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Add Bank Account" }),
    );
    expect(await screen.findByText("Add bank account")).toBeInTheDocument();
  });

  it("expense heads: Add Expense Head adds a head", async () => {
    settingsApi({
      "/api/expense-heads": (u, o) =>
        o?.method === "POST"
          ? { id: "h2" }
          : { heads: [{ id: "h1", name: "Stationery", active: true }] },
    });
    wrap(<SystemSettingsContent />);
    expect(await screen.findByText("Stationery")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Add Expense Head" }),
    );
    const dlg = within(await screen.findByRole("dialog"));
    await userEvent.type(dlg.getByLabelText("Head name"), "Electricity");
    await userEvent.click(dlg.getByRole("button", { name: "Add head" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "/api/expense-heads",
        expect.objectContaining({
          method: "POST",
          body: { name: "Electricity", staffPayment: false },
        }),
      ),
    );
  });

  it("expense heads: a head can be marked as a staff payment head", async () => {
    settingsApi({
      "/api/expense-heads": (u, o) =>
        o?.method === "POST"
          ? { id: "h2" }
          : { heads: [{ id: "h1", name: "Stationery", active: true }] },
    });
    wrap(<SystemSettingsContent />);
    await screen.findByText("Stationery");
    await userEvent.click(
      screen.getByRole("button", { name: "Add Expense Head" }),
    );
    const dlg = within(await screen.findByRole("dialog"));
    await userEvent.type(dlg.getByLabelText("Head name"), "Salaries");
    await userEvent.click(dlg.getByLabelText(/Staff payment head/));
    await userEvent.click(dlg.getByRole("button", { name: "Add head" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "/api/expense-heads",
        expect.objectContaining({
          body: { name: "Salaries", staffPayment: true },
        }),
      ),
    );
  });

  it("expense heads: pencil renames, trash deletes; system heads can be renamed but not deleted", async () => {
    settingsApi({
      "/api/expense-heads": (u, o) =>
        o?.method
          ? { id: "h1" }
          : {
              heads: [
                { id: "h1", name: "Stationery", active: true },
                {
                  id: "hp",
                  name: "TRANSPORT SERVICES",
                  active: true,
                  system: true,
                },
              ],
            },
    });
    wrap(<SystemSettingsContent />);
    await screen.findByText("Stationery");
    expect(
      screen.getAllByRole("button", { name: /^Edit Stationery/ }),
    ).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: /Edit TRANSPORT SERVICES/ }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: /Delete TRANSPORT SERVICES/ }),
    );
    const sysDlg = within(await screen.findByRole("dialog"));
    expect(sysDlg.getByText(/used by the system/)).toBeInTheDocument();
    expect(sysDlg.getByRole("button", { name: "Delete" })).toBeDisabled();
    await userEvent.click(sysDlg.getByRole("button", { name: "Cancel" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Edit Stationery" }),
    );
    let dlg = within(await screen.findByRole("dialog"));
    await userEvent.clear(dlg.getByLabelText("Head name"));
    await userEvent.type(dlg.getByLabelText("Head name"), "Stationery & Print");
    await userEvent.click(dlg.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "/api/expense-heads/h1",
        expect.objectContaining({
          method: "PATCH",
          body: {
            name: "Stationery & Print",
            active: true,
            staffPayment: false,
          },
        }),
      ),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Delete Stationery" }),
    );
    dlg = within(await screen.findByRole("dialog"));
    await userEvent.click(dlg.getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "/api/expense-heads/h1",
        expect.objectContaining({ method: "DELETE" }),
      ),
    );
  });

  it("transport account: fixed head, no head options, saves with a reason and no heads", async () => {
    settingsApi({
      "/api/cashbook/settings": (u, o) =>
        o?.method === "PUT"
          ? { ok: true }
          : {
              transportOpeningPaise: 0,
              transportStartDate: null,
              transportHeads: ["TRANSPORT SERVICES"],
              history: [],
            },
    });
    wrap(<SystemSettingsContent />);
    const save = await screen.findByRole("button", {
      name: "Save Transport Account",
    });
    expect(screen.queryByText(/is fixed/)).toBeNull(); // the explanatory line was removed on request
    expect(
      screen.queryByRole("checkbox", { name: /TRANSPORT SERVICES/ }),
    ).toBeNull();
    expect(save).toBeDisabled();
    await userEvent.clear(screen.getByLabelText(/Opening amount/));
    await userEvent.type(screen.getByLabelText(/Opening amount/), "3000");
    const reasons = screen.getAllByLabelText("Reason for change (required)");
    await userEvent.type(reasons[reasons.length - 1], "start");
    await userEvent.click(save);
    await waitFor(() => {
      const put = api.mock.calls.find(
        (c) => c[0] === "/api/cashbook/settings" && c[1]?.method === "PUT",
      );
      expect(put[1].body).toMatchObject({
        openingRupees: "3000",
        reason: "start",
      });
      expect(put[1].body).not.toHaveProperty("heads");
    });
  });

  it("TC numbering: the start Sl. No. is locked once a TC exists", async () => {
    settingsApi({
      "/api/certificates/settings": {
        tcBookNo: "7",
        tcStartSl: 143,
        fy: "2026-27",
        startLocked: true,
        history: [],
      },
    });
    wrap(<SystemSettingsContent />);
    expect(await screen.findByLabelText(/First Sl. No./)).toBeDisabled();
    expect(screen.getByLabelText("Book No.")).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Save TC Numbering" }),
    ).toBeInTheDocument();
  });
});

describe("System Settings: Fee due date", () => {
  it("shows the warning and needs reason + typed phrase before it saves", async () => {
    const base = api.getMockImplementation();
    api.mockImplementation(async (url, opts) => {
      if (url.startsWith("/api/fee-structure/") && url.endsWith("/due-day"))
        return { dueDay: opts.body.dueDay, chargesMoved: 3 };
      if (url.startsWith("/api/fee-structure/")) return { dueDay: 10 };
      return base(url, opts);
    });
    wrap(<SystemSettingsContent />);
    expect(
      await screen.findByText(/changes money figures/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/10th of every month/)).toBeInTheDocument();
    const button = await screen.findByRole("button", {
      name: "Change Due Date",
    });
    expect(button).toBeDisabled();
    const day = screen.getByLabelText(/Due day of the month/);
    await userEvent.clear(day);
    await userEvent.type(day, "5");
    await userEvent.type(
      screen.getByLabelText("Why are you changing it?"),
      "Board decision",
    );
    expect(button).toBeDisabled();
    await userEvent.type(
      screen.getByLabelText(/Type CHANGE DUE DATE/),
      "CHANGE DUE DATE",
    );
    expect(button).toBeEnabled();
    await userEvent.click(button);
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        expect.stringMatching(/\/due-day$/),
        expect.objectContaining({
          method: "PUT",
          body: {
            dueDay: 5,
            reason: "Board decision",
            confirm: "CHANGE DUE DATE",
          },
        }),
      ),
    );
  });

  describe("PIN lock", () => {
    const lockApi = (set, verify) =>
      api.mockImplementation(async (url, o) => {
        if (url === "/api/settings-lock/status") return { set };
        if (
          url === "/api/settings-lock/verify" ||
          url === "/api/settings-lock/setup"
        )
          return verify(o);
        return defaults(url);
      });
    it("stays locked until the right PIN is typed; a wrong PIN shows the server message", async () => {
      lockApi(true, (o) => {
        if (o.body.pin !== "1234")
          throw Object.assign(new Error("Wrong PIN. 4 tries left."), {
            status: 403,
          });
        return { ok: true };
      });
      wrap(<SystemSettings />);
      await screen.findByText("Enter your 4-digit PIN to open.");
      expect(screen.queryByText("Backup & Restore")).toBeNull();
      await userEvent.type(screen.getByLabelText("PIN"), "0000");
      await userEvent.click(
        screen.getByRole("button", { name: "Open Settings" }),
      );
      expect(await screen.findByText(/Wrong PIN/)).toBeInTheDocument();
      await userEvent.type(screen.getByLabelText("PIN"), "1234");
      await userEvent.click(
        screen.getByRole("button", { name: "Open Settings" }),
      );
      expect(
        await screen.findByRole("button", { name: "Change PIN" }),
      ).toBeInTheDocument();
    });
    it("first time: asks for a new PIN twice and only letters-free 4 digits count", async () => {
      lockApi(false, () => ({ ok: true }));
      wrap(<SystemSettings />);
      await screen.findByText("Create a 4-digit PIN for this page.");
      await userEvent.type(screen.getByLabelText("New PIN"), "12ab34");
      expect(screen.getByLabelText("New PIN")).toHaveValue("1234");
      await userEvent.type(screen.getByLabelText("Type the PIN again"), "1111");
      expect(screen.getByRole("button", { name: "Create PIN" })).toBeDisabled();
      await userEvent.clear(screen.getByLabelText("Type the PIN again"));
      await userEvent.type(screen.getByLabelText("Type the PIN again"), "1234");
      await userEvent.click(screen.getByRole("button", { name: "Create PIN" }));
      expect(
        await screen.findByRole("button", { name: "Change PIN" }),
      ).toBeInTheDocument();
      expect(api).toHaveBeenCalledWith("/api/settings-lock/setup", {
        method: "POST",
        body: { pin: "1234" },
      });
    });
  });
});

describe("System Settings: School Profile", () => {
  it("shows the saved details and sends the edited ones (phones as a list)", async () => {
    wrap(<SystemSettingsContent />);
    const name = await screen.findByLabelText("School name");
    expect(name).toHaveValue("TVSM School");
    expect(
      screen.getByLabelText("Phone numbers (comma separated)"),
    ).toHaveValue("9876543210");
    await userEvent.clear(name);
    await userEvent.type(name, "Aksoft Public School");
    await userEvent.clear(
      screen.getByLabelText("Phone numbers (comma separated)"),
    );
    await userEvent.type(
      screen.getByLabelText("Phone numbers (comma separated)"),
      "9876543210, 9123456789",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Save school profile" }),
    );
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "/api/school",
        expect.objectContaining({
          method: "PUT",
          body: expect.objectContaining({
            name: "Aksoft Public School",
            mobiles: ["9876543210", "9123456789"],
          }),
        }),
      ),
    );
  });

  it("refuses a wrong picture type or an over-size picture without calling the server", async () => {
    wrap(<SystemSettingsContent />);
    const input = await screen.findByLabelText("School logo file");
    await userEvent.upload(
      input,
      new File(["x"], "a.gif", { type: "image/gif" }),
      { applyAccept: false },
    );
    expect(
      await screen.findByText("Choose a PNG or JPG picture."),
    ).toBeInTheDocument();
    const big = new File([new Uint8Array(600 * 1024)], "big.png", {
      type: "image/png",
    });
    await userEvent.upload(input, big);
    expect(await screen.findByText(/too big/)).toBeInTheDocument();
    expect(api).not.toHaveBeenCalledWith(
      expect.stringContaining("/api/school/image"),
      expect.anything(),
    );
  });
});
