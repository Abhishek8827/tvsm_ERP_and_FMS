import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../utils/logger.js";
import { settingsProblems } from "./payroll.js";
import { defaultTimings } from "@erp/shared";

const TENANT = "tvsm";
const env = loadEnv({
  MONGODB_URI: "mongodb://unused",
  NODE_ENV: "test",
  DEFAULT_TENANT_ID: TENANT,
});
const mk = (id, role) => ({
  _id: id, firebaseUid: id, email: `${id}@x.com`, name: id, role, tenantId: TENANT, isActive: true,
}); // prettier-ignore
const users = { admin: mk("admin", "admin"), principal: mk("principal", "principal"), cashier: mk("cashier", "cashier"), accountant: mk("accountant", "accountant"), teacher: mk("teacher", "teacher") }; // prettier-ignore
const as = (role) => ({ Authorization: `Bearer ${role}` });

let app, audit, settings, attendance, people, parsed, salary, entries, openings, runs, advPaid, vouchered; // prettier-ignore
function build() {
  audit = [];
  advPaid = new Map([["e2", 1000000]]); // Rs 10,000 of advance paid by voucher to e2
  vouchered = new Map();
  salary = [
    { employeeId: "e1", fromMonth: "2024-01", grossPaise: 6000000 },
    { employeeId: "e2", fromMonth: "2024-01", grossPaise: 3000000 },
  ];
  settings = [];
  entries = [];
  openings = [];
  runs = [];
  attendance = [];
  people = [
    {
      _id: "e1",
      empCode: "1",
      name: "Principal Sir",
      group: "principal",
      status: "active",
    },
    {
      _id: "e2",
      empCode: "2",
      name: "Sunita",
      group: "teaching",
      status: "active",
    },
    {
      _id: "e3",
      empCode: "3",
      name: "Ramesh",
      group: "non_teaching",
      status: "active",
    },
  ];
  const day = (d, i, o) => ({ day: d, in: i, out: o, status: i ? "P" : "A" });
  const emp = (code, name) => ({ empCode: code, name, header: { present: 1 }, days: [day(1, "07:45", "14:30")], warnings: [] }); // prettier-ignore
  parsed = { month: "2026-10", problems: [], employees: [emp("0001", "Principal Sir"), emp("0002", "Sunita"), emp("0003", "Ramesh")] }; // prettier-ignore
  const payrollStore = {
    getSettings: async (_t, m) => settings.find((s) => s.month === m) ?? null,
    latestSettingsBefore: async (_t, m) =>
      settings
        .filter((s) => s.month < m)
        .sort((a, b) => b.month.localeCompare(a.month))[0] ?? null,
    saveSettings: async (_t, m, data) => {
      const i = settings.findIndex((s) => s.month === m);
      const doc = {
        ...(i >= 0 ? settings[i] : {}),
        ...data,
        month: m,
        updatedAt: "2026-11-01T00:00:00Z",
      };
      if (i >= 0) settings[i] = doc;
      else settings.push(doc);
      return doc;
    },
    listEntries: async (_t, m) => entries.filter((x) => x.month === m),
    listLeaveBetween: async (_t, a, b) =>
      entries.filter((x) => x.type === "leave" && x.month >= a && x.month <= b),
    addEntry: async (_t, d) => {
      if (
        d.date &&
        entries.some(
          (x) =>
            x.employeeId === d.employeeId &&
            x.type === d.type &&
            x.date === d.date &&
            ["leave", "missed_punch_ok"].includes(d.type),
        )
      )
        throw Object.assign(new Error("dup"), { code: 11000 });
      const x = { ...d, _id: `n${entries.length + 1}` };
      entries.push(x);
      return x;
    },
    findEntry: async (_t, id) => entries.find((x) => x._id === id) ?? null,
    deleteEntry: async (_t, id) => {
      entries = entries.filter((x) => x._id !== id);
    },
    listClOpenings: async (_t, s) => openings.filter((o) => o.session === s),
    setClOpening: async (_t, e, s, d) => {
      openings = openings.filter(
        (o) => !(o.employeeId === e && o.session === s),
      );
      const o = { employeeId: e, session: s, ...d };
      openings.push(o);
      return o;
    },
    advanceRecovered: async (_t, ids, exclude) => {
      const done = new Map();
      for (const x of entries)
        if (
          x.type === "advance" &&
          x.month !== exclude &&
          runs.some((r) => r.month === x.month && r.status === "final")
        )
          done.set(x.employeeId, (done.get(x.employeeId) ?? 0) + x.amountPaise);
      return done;
    },
    findFinalRun: async (_t, m) =>
      runs.find((r) => r.month === m && r.status === "final") ?? null,
    createRun: async (_t, d) => {
      if (runs.some((r) => r.month === d.month && r.status === "final"))
        throw Object.assign(new Error("dup"), { code: 11000 });
      runs.push({ ...d });
      return d;
    },
    markReopened: async (_t, m, d) => {
      const r = runs.find((x) => x.month === m && x.status === "final");
      Object.assign(r, { status: "reopened", ...d });
      return r;
    },
    setFinalized: async (_t, m, when) => {
      const a = attendance.find((x) => x.month === m);
      if (a) a.finalizedAt = when;
    },
    getAttendance: async (_t, m) =>
      attendance.find((a) => a.month === m) ?? null,
    saveAttendance: async (_t, m, data) => {
      const i = attendance.findIndex((a) => a.month === m);
      const doc = { ...(i >= 0 ? attendance[i] : {}), ...data, month: m };
      if (i >= 0) attendance[i] = doc;
      else attendance.push(doc);
      return doc;
    },
  };
  app = createApp(env, createLogger("silent"), {
    verifyToken: async (t) => ({ uid: t, role: t, tenantId: TENANT }),
    sessionStore: { isClosed: async () => false },
    userStore: {
      findByFirebaseUid: async (_t, uid) => users[uid] ?? null,
      touchLogin: async () => {},
    },
    auditStore: { append: async (e) => audit.push(e) },
    employeeStore: {
      allForMatching: async () => people,
      findById: async (_t, id) => people.find((p) => p._id === id) ?? null,
      forPayroll: async (_t, ids) =>
        people
          .filter((p) => ids.includes(p._id))
          .map((p) => ({
            esicApplies: p._id === "e2",
            joiningDate: "2024-01-01",
            designation: "Teacher",
            bankAccount: "123456789012",
            ...p,
          })),
      salaryLinesFor: async (_t, ids) =>
        salary.filter((l) => ids.includes(l.employeeId)),
    },
    moneyStore: {
      advancePaid: async () => advPaid,
      salaryVouchered: async () => vouchered,
    },
    payrollStore,
    parseEtimePdf: async (buf) => {
      if (buf.toString() === "notpdf")
        throw new Error("This file is not a readable PDF.");
      return parsed;
    },
  });
}
beforeEach(build);

const settingsBody = (o = {}) => ({
  timings: defaultTimings(),
  holidays: [{ date: "2026-10-02", name: "Gandhi Jayanti" }],
  relaxationDays: [],
  missedPunchRelaxationDays: [],
  ...o,
});
const put = (month, b, role = "admin") =>
  request(app).put(`/api/payroll/settings/${month}`).set(as(role)).send(b);
const upload = (q = "", role = "admin", file = "pdf-bytes-1") =>
  request(app)
    .post(`/api/payroll/attendance?month=2026-10${q}`)
    .set(as(role))
    .set("Content-Type", "application/octet-stream")
    .send(Buffer.from(file));

describe("who can do what", () => {
  it("the Cashier has no access", async () => {
    expect(
      (
        await request(app)
          .get("/api/payroll/settings?month=2026-10")
          .set(as("cashier"))
      ).status,
    ).toBe(403);
    expect((await upload("", "cashier")).status).toBe(403);
  });
  it("the Principal can look but not change", async () => {
    expect(
      (
        await request(app)
          .get("/api/payroll/settings?month=2026-10")
          .set(as("principal"))
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .get("/api/payroll/attendance?month=2026-10")
          .set(as("principal"))
      ).status,
    ).toBe(200);
    expect((await put("2026-10", settingsBody(), "principal")).status).toBe(
      403,
    );
    expect((await upload("&commit=true", "principal")).status).toBe(403);
  });
});

describe("monthly settings", () => {
  it("a month nobody has set starts from the default timings, with no holidays", async () => {
    const r = await request(app)
      .get("/api/payroll/settings?month=2026-10")
      .set(as("admin"));
    expect(r.body.source).toBe("default");
    expect(r.body.timings.teaching).toMatchObject({ reportTime: "07:50", lcGraceMinutes: 10, halfDayLateMinutes: 50, leaveTime: "14:15" }); // prettier-ignore
    expect(r.body.holidays).toEqual([]);
  });
  it("saves, audits and returns what was saved", async () => {
    const r = await put("2026-10", settingsBody());
    expect(r.status).toBe(200);
    expect(r.body.source).toBe("saved");
    expect(r.body.holidays).toEqual([
      { date: "2026-10-02", name: "Gandhi Jayanti" },
    ]);
    expect(audit.map((a) => a.entity)).toEqual(["payroll_settings"]);
    expect(audit[0].action).toBe("create");
  });
  it("the next month copies the timings but not the holidays", async () => {
    const t = defaultTimings();
    t.principal.reportTime = "08:30";
    await put("2026-10", settingsBody({ timings: t }));
    const r = await request(app)
      .get("/api/payroll/settings?month=2026-11")
      .set(as("admin"));
    expect(r.body.source).toBe("previous");
    expect(r.body.timings.principal.reportTime).toBe("08:30");
    expect(r.body.holidays).toEqual([]);
  });
  it("saving the same month again updates it", async () => {
    await put("2026-10", settingsBody());
    await put("2026-10", settingsBody({ holidays: [] }));
    expect(settings).toHaveLength(1);
    expect(audit.map((a) => a.action)).toEqual(["create", "update"]);
  });
  it("refuses bad timings, dates outside the month, duplicate dates and unnamed holidays", async () => {
    const t = defaultTimings();
    t.teaching.leaveTime = "07:00";
    expect((await put("2026-10", settingsBody({ timings: t }))).status).toBe(
      400,
    );
    expect(
      (
        await put(
          "2026-10",
          settingsBody({ holidays: [{ date: "2026-11-02", name: "X" }] }),
        )
      ).status,
    ).toBe(400);
    expect(
      (await put("2026-10", settingsBody({ holidays: [{ date: "2026-10-02", name: "A" }, { date: "2026-10-02", name: "B" }] }))).status, // prettier-ignore
    ).toBe(400);
    expect(
      (
        await put(
          "2026-10",
          settingsBody({ holidays: [{ date: "2026-10-02", name: "" }] }),
        )
      ).status,
    ).toBe(400);
    expect((await put("2026-13", settingsBody())).status).toBe(400);
    expect(settings).toHaveLength(0);
    expect(audit).toHaveLength(0);
  });
  it("settingsProblems names the exact field", () => {
    const e = settingsProblems(
      "2026-10",
      settingsBody({ relaxationDays: [{ date: "2026-09-30", note: "" }] }),
    );
    expect(Object.keys(e)).toEqual(["relaxationDays.0.date"]);
  });
});

describe("attendance upload", () => {
  it("preview shows the rows and saves nothing", async () => {
    const r = await upload();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      saved: false,
      canCommit: true,
      month: "2026-10",
    });
    expect(r.body.rows).toHaveLength(3);
    expect(r.body.rows[0].match).toMatchObject({
      employeeId: "e1",
      group: "principal",
    });
    expect(attendance).toHaveLength(0);
    expect(audit).toHaveLength(0);
  });
  it("e-Time code 0002 matches employee code 2", async () => {
    const r = await upload();
    expect(r.body.rows[1].match.employeeId).toBe("e2");
  });
  it("lists active staff who are missing from the file, as information", async () => {
    parsed.employees.pop();
    const r = await upload();
    expect(r.body.canCommit).toBe(true);
    expect(r.body.notInFile).toEqual([
      { employeeId: "e3", empCode: "3", name: "Ramesh" },
    ]);
  });
  it("a month mismatch blocks saving", async () => {
    parsed.month = "2026-09";
    const r = await upload("&commit=true");
    expect(r.status).toBe(409);
    expect(attendance).toHaveLength(0);
    expect((await upload()).body.canCommit).toBe(false);
  });
  it("an unknown e-Time code blocks saving", async () => {
    parsed.employees.push({
      empCode: "0099",
      name: "Stranger",
      header: {},
      days: [],
      warnings: [],
    });
    const r = await upload();
    expect(r.body.canCommit).toBe(false);
    expect(r.body.rows[3].matchProblem).toBe("NOT_FOUND");
    expect((await upload("&commit=true")).status).toBe(409);
  });
  it("two employees with the same code are ambiguous", async () => {
    people.push({
      _id: "e9",
      empCode: "02",
      name: "Other",
      group: "admin",
      status: "active",
    });
    const r = await upload();
    expect(r.body.rows[1].matchProblem).toBe("AMBIGUOUS");
    expect(r.body.canCommit).toBe(false);
  });
  it("a Left employee is matched with a warning", async () => {
    people[2].status = "left";
    const r = await upload();
    expect(r.body.canCommit).toBe(true);
    expect(r.body.rows[2].warnings.join()).toMatch(/Left/);
  });
  it("problems from the PDF reader block saving", async () => {
    parsed.problems = ["Duplicate employee 0002"];
    expect((await upload()).body.canCommit).toBe(false);
  });
  it("a file that is not a PDF gives a clear error; no file gives another", async () => {
    const r = await upload("", "admin", "notpdf");
    expect(r.status).toBe(400);
    expect(r.body.error?.code ?? r.body.code).toBe("BAD_PDF");
    const none = await request(app).post("/api/payroll/attendance?month=2026-10").set(as("admin")).set("Content-Type", "application/octet-stream"); // prettier-ignore
    expect(none.status).toBe(400);
  });
  it("saves on commit, audits, and returns it from GET", async () => {
    const r = await upload("&commit=true&fileName=oct.pdf");
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ saved: true, unchanged: false });
    expect(attendance[0].employees.map((e) => e.employeeId)).toEqual([
      "e1",
      "e2",
      "e3",
    ]);
    expect(attendance[0].employees[1].group).toBe("teaching");
    expect(audit.map((a) => a.entity)).toEqual(["payroll_attendance"]);
    const g = await request(app)
      .get("/api/payroll/attendance?month=2026-10")
      .set(as("principal"));
    expect(g.body).toMatchObject({ saved: true, fileName: "oct.pdf" });
    expect(g.body.employees).toHaveLength(3);
  });
  it("the same file twice changes nothing (no second audit)", async () => {
    await upload("&commit=true");
    const r = await upload("&commit=true");
    expect(r.status).toBe(200);
    expect(r.body.unchanged).toBe(true);
    expect(audit).toHaveLength(1);
  });
  it("a different file replaces the old one and is audited", async () => {
    await upload("&commit=true");
    const r = await upload("&commit=true", "admin", "pdf-bytes-2");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ replaced: true, unchanged: false });
    expect(attendance).toHaveLength(1);
    expect(audit.map((a) => a.action)).toEqual(["create", "update"]);
  });
  it("a finalised month cannot be replaced", async () => {
    await upload("&commit=true");
    attendance[0].finalizedAt = "2026-11-05T00:00:00Z";
    const r = await upload("&commit=true", "admin", "pdf-bytes-2");
    expect(r.status).toBe(409);
    expect(r.body.error?.code ?? r.body.code).toBe("PAYROLL_LOCKED");
  });
  it("GET for a month with no upload says so", async () => {
    const g = await request(app)
      .get("/api/payroll/attendance?month=2026-10")
      .set(as("admin"));
    expect(g.body).toEqual({ month: "2026-10", saved: false });
  });
  it("a bad month is refused", async () => {
    expect(
      (
        await request(app)
          .get("/api/payroll/attendance?month=oct")
          .set(as("admin"))
      ).status,
    ).toBe(400);
  });
});

describe("review (the month's pay, worked out fresh)", () => {
  const get = (role = "admin", m = "2026-10") =>
    request(app).get(`/api/payroll/review?month=${m}`).set(as(role));
  const punch = (d, i, o) => ({
    day: d,
    in: i,
    out: o,
    status: i || o ? "P" : "A",
  });
  const fullMonth = (over = {}) => {
    const days = [];
    for (let d = 1; d <= 31; d += 1)
      days.push(over[d] ?? punch(d, "07:45", "14:30"));
    return days;
  };
  beforeEach(async () => {
    parsed.employees = parsed.employees.map((e) => ({
      ...e,
      header: {},
      days: fullMonth(),
    }));
    await upload("&commit=true");
  });

  it("says so when no attendance is saved for the month", async () => {
    expect((await get("admin", "2026-09")).body).toEqual({
      month: "2026-09",
      hasAttendance: false,
    });
  });
  it("works out each person: full pay, then ESIC for the one it applies to", async () => {
    const r = await get();
    expect(r.status).toBe(200);
    const [a, b] = r.body.rows;
    expect(a.summary).toMatchObject({
      grossPaise: 6000000,
      earnedPaise: 6000000,
      esiPaise: 0,
      netPaise: 6000000,
    });
    expect(b.summary).toMatchObject({
      earnedPaise: 3000000,
      esiPaise: 22500,
      netPaise: 2977500,
    });
    expect(a.days).toHaveLength(31);
  });
  it("uses the month's settings: holiday, and the group's own timing", async () => {
    const t = defaultTimings();
    t.teaching.reportTime = "07:40";
    t.teaching.leaveTime = "14:00";
    await put(
      "2026-10",
      settingsBody({
        timings: t,
        holidays: [{ date: "2026-10-02", name: "G" }],
      }),
    );
    attendance[0].employees[1].days[0] = {
      day: 1,
      in: "08:05",
      out: "14:30",
      status: "P",
    }; // 25 min after 07:40 -> LC 1 (free)
    attendance[0].employees[1].days[1] = {
      day: 2,
      in: null,
      out: null,
      status: "A",
    }; // on the holiday
    const r = await get();
    const sunita = r.body.rows[1];
    expect(sunita.days[0].kind).toBe("lc");
    expect(sunita.days[1].kind).toBe("off");
    expect(sunita.summary.deductionDays).toBe(0);
    expect(r.body.settingsSource).toBe("saved");
  });
  it("a changed salary line changes the pay, an older line stays for older months", async () => {
    salary.push({
      employeeId: "e2",
      fromMonth: "2026-11",
      grossPaise: 4000000,
    });
    expect((await get()).body.rows[1].summary.grossPaise).toBe(3000000);
    expect((await get("admin", "2026-10")).body.totals.grossPaise).toBe(
      9000000,
    );
  });
  it("an employee with no salary line gets the days but no amount, with a warning", async () => {
    salary = salary.filter((l) => l.employeeId !== "e2");
    const r = await get();
    expect(r.body.rows[1].summary.netPaise).toBeNull();
    expect(r.body.rows[1].warnings.join()).toMatch(/No salary line/);
    expect(r.body.totals.withoutSalary).toBe(2);
  });
  it("warns when the e-Time header totals differ from the days", async () => {
    attendance[0].employees[0].header = { present: 20, absent: 0 };
    const w = (await get()).body.rows[0].warnings.join();
    expect(w).toMatch(/Present 20 but the days add up to 31/);
  });
  it("shows a Left employee's month with a warning", async () => {
    people[2].status = "left";
    people[2].leftAt = "2026-10-15";
    expect((await get()).body.rows[2].warnings.join()).toMatch(
      /Left this month/,
    );
  });
  it("saves nothing: no audit entry and no change to the attendance", async () => {
    const before = JSON.stringify(attendance);
    const n = audit.length;
    await get();
    expect(audit.length).toBe(n);
    expect(JSON.stringify(attendance)).toBe(before);
  });
  it("the Principal can look; the Cashier cannot", async () => {
    expect((await get("principal")).status).toBe(200);
    expect((await get("cashier")).status).toBe(403);
  });
  it("a bad month is refused", async () => {
    expect((await get("admin", "oct")).status).toBe(400);
  });
});

describe("leave, advances and extras", () => {
  const post = (b, role = "admin") => request(app).post("/api/payroll/entries").set(as(role)).send({ month: "2026-10", employeeId: "e2", ...b }); // prettier-ignore
  const del = (id, role = "admin") =>
    request(app).delete(`/api/payroll/entries/${id}`).set(as(role));
  const list = (role = "admin") =>
    request(app).get("/api/payroll/entries?month=2026-10").set(as(role));
  const rev = () =>
    request(app).get("/api/payroll/review?month=2026-10").set(as("admin"));
  const fullMonth = () =>
    Array.from({ length: 31 }, (_, i) => ({
      day: i + 1,
      in: "07:45",
      out: "14:30",
      status: "P",
    }));
  async function withAttendance() {
    parsed.employees = parsed.employees.map((e) => ({
      ...e,
      header: {},
      days: fullMonth(),
    }));
    await upload("&commit=true");
  }

  it("only the Admin writes; the Principal looks; the Cashier has nothing", async () => {
    expect(
      (await post({ type: "leave", date: "2026-10-01" }, "principal")).status,
    ).toBe(403);
    expect(
      (await post({ type: "leave", date: "2026-10-01" }, "cashier")).status,
    ).toBe(403);
    expect((await list("principal")).status).toBe(200);
    expect((await list("cashier")).status).toBe(403);
    await post({ type: "leave", date: "2026-10-01" });
    expect((await del("n1", "principal")).status).toBe(403);
  });
  it("adds approved leave, lists it with the employee and audits it", async () => {
    const r = await post({
      type: "leave",
      date: "2026-10-01",
      paperLate: true,
    });
    expect(r.status).toBe(201);
    const l = (await list()).body;
    expect(l.entries[0]).toMatchObject({
      type: "leave",
      date: "2026-10-01",
      paperLate: true,
      employeeName: "Sunita",
    });
    expect(l.employees.map((e) => e.name)).toContain("Sunita");
    expect(audit.at(-1)).toMatchObject({
      entity: "payroll_entry",
      action: "create",
    });
  });
  it("refuses a date outside the month, a Sunday, a saved holiday, and the same day twice", async () => {
    expect((await post({ type: "leave", date: "2026-11-02" })).status).toBe(
      400,
    );
    expect((await post({ type: "leave" })).status).toBe(400);
    expect((await post({ type: "leave", date: "2026-10-04" })).status).toBe(
      400,
    ); // Sunday
    await put("2026-10", settingsBody()); // holiday 2 Oct
    expect((await post({ type: "leave", date: "2026-10-02" })).status).toBe(
      400,
    );
    expect((await post({ type: "leave", date: "2026-10-01" })).status).toBe(
      201,
    );
    expect((await post({ type: "leave", date: "2026-10-01" })).status).toBe(
      409,
    );
    expect(entries).toHaveLength(1);
  });
  it("an advance deduction is limited to the advance really paid by voucher and not yet taken back", async () => {
    expect(
      (await post({ type: "advance", amountPaise: 600000, note: "Take back" }))
        .status,
    ).toBe(201);
    const over = await post({
      type: "advance",
      amountPaise: 500000,
      note: "More",
    });
    expect(over.status).toBe(400);
    expect(over.body.error.fields.amountPaise).toMatch(/4,000/);
    advPaid = new Map(); // nothing was paid as advance
    const none = await post({
      type: "advance",
      amountPaise: 100,
      note: "Nothing paid",
      employeeId: "e3",
    });
    expect(none.status).toBe(400);
    expect(none.body.error.fields.amountPaise).toMatch(/No advance/);
  });
  it("review shows the advance still to take back, and what is left after finalised months", async () => {
    await withAttendance();
    let s = (await rev()).body.rows.find((r) => r.employeeId === "e2");
    expect(s.advanceOutstandingPaise).toBe(1000000);
    expect(s.warnings.join(" ")).toMatch(/Advance still to take back/);
    await post({ type: "advance", amountPaise: 400000, note: "Take back" });
    s = (await rev()).body.rows.find((r) => r.employeeId === "e2");
    expect(s.summary.advancesPaise).toBe(400000);
    expect(s.advanceOutstandingPaise).toBe(1000000); // before this month's deduction
    // a finalised EARLIER month already took 3,000 back
    entries.push({
      month: "2026-09",
      employeeId: "e2",
      type: "advance",
      amountPaise: 300000,
    });
    runs.push({ month: "2026-09", status: "final" });
    s = (await rev()).body.rows.find((r) => r.employeeId === "e2");
    expect(s.advanceOutstandingPaise).toBe(700000);
  });
  it("advances and extras need an amount and a note; they can repeat", async () => {
    expect((await post({ type: "advance", note: "x" })).status).toBe(400);
    expect(
      (await post({ type: "advance", amountPaise: 500000, note: "" })).status,
    ).toBe(400);
    expect(
      (await post({ type: "advance", amountPaise: 0, note: "Advance" })).status,
    ).toBe(400);
    expect(
      (
        await post({
          type: "advance",
          amountPaise: 500000,
          note: "Festival advance",
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await post({
          type: "advance",
          amountPaise: 500000,
          note: "Festival advance",
        })
      ).status,
    ).toBe(201);
    expect(
      (await post({ type: "extra", amountPaise: 100000, note: "Exam duty" }))
        .status,
    ).toBe(201);
  });
  it("refuses an unknown employee and a bad type", async () => {
    expect(
      (await post({ type: "leave", date: "2026-10-01", employeeId: "nope" }))
        .status,
    ).toBe(404);
    expect(
      (await post({ type: "bonus", amountPaise: 1, note: "abc" })).status,
    ).toBe(400);
  });
  it("removes a line and audits it; a missing line is a 404", async () => {
    await post({ type: "extra", amountPaise: 100000, note: "Exam duty" });
    expect((await del("n1")).status).toBe(200);
    expect(entries).toHaveLength(0);
    expect(audit.at(-1)).toMatchObject({
      action: "delete",
      entity: "payroll_entry",
    });
    expect((await del("n1")).status).toBe(404);
  });
  it("a finalised month cannot be changed", async () => {
    await withAttendance();
    attendance[0].finalizedAt = "2026-11-05T00:00:00Z";
    expect((await post({ type: "leave", date: "2026-10-01" })).status).toBe(
      409,
    );
    entries.push({
      _id: "z",
      month: "2026-10",
      employeeId: "e2",
      type: "extra",
      amountPaise: 1,
      note: "abc",
    });
    expect((await del("z")).status).toBe(409);
    expect((await list()).body.locked).toBe(true);
  });
  it("review: approved leave is paid from CL, a missing OUT is forgiven, advance and extra change the net", async () => {
    await withAttendance();
    attendance[0].employees[1].days[0] = {
      day: 1,
      in: null,
      out: null,
      status: "A",
    };
    attendance[0].employees[1].days[1] = {
      day: 2,
      in: "07:45",
      out: null,
      status: "P",
    };
    await post({ type: "leave", date: "2026-10-01" });
    await post({ type: "missed_punch_ok", date: "2026-10-02" });
    await post({ type: "advance", amountPaise: 100000, note: "Advance" });
    await post({ type: "extra", amountPaise: 50000, note: "Duty" });
    const s = (await rev()).body.rows[1].summary;
    // Oct = 7th CL of the session, none used earlier
    expect(s).toMatchObject({ approvedLeaveDays: 1, clUsed: 1, clAvailable: 7, clRemaining: 6, deductionDays: 0, advancesPaise: 100000, extrasPaise: 50000 }); // prettier-ignore
    expect(s.netPaise).toBe(3000000 - 22500 - 100000 + 50000);
  });
  it("review: leave in earlier months of the session uses up CL, and the Admin's opening adds to it", async () => {
    await withAttendance();
    entries.push(
      {
        _id: "a",
        month: "2026-04",
        employeeId: "e2",
        type: "leave",
        date: "2026-04-01",
      },
      {
        _id: "b",
        month: "2026-04",
        employeeId: "e2",
        type: "leave",
        date: "2026-04-02",
      },
    );
    expect((await rev()).body.rows[1].summary.clAvailable).toBe(6); // Apr: 1, used 1 (2nd day unpaid) -> then May..Oct +6
    await request(app)
      .put("/api/payroll/cl-opening/e2?session=2026-27")
      .set(as("admin"))
      .send({ days: 3 });
    expect((await rev()).body.rows[1].summary.clAvailable).toBe(8); // 3 opening + 1 in April, both April leaves now paid from CL
  });
  it("review: paper that came late costs one extra day", async () => {
    await withAttendance();
    await post({ type: "leave", date: "2026-10-01", paperLate: true });
    expect((await rev()).body.rows[1].summary).toMatchObject({
      paperLateDays: 1,
      deductionDays: 1,
    });
  });
  it("review: leave on a Sunday has no effect and says so", async () => {
    await withAttendance();
    entries.push({
      _id: "s",
      month: "2026-10",
      employeeId: "e2",
      type: "leave",
      date: "2026-10-04",
    });
    const r = (await rev()).body.rows[1];
    expect(r.warnings.join()).toMatch(/no effect/);
    expect(r.summary.clUsed).toBe(0);
  });
  it("CL opening: Admin sets it, everyone allowed can read it, bad values are refused", async () => {
    const put1 = (q, b, role = "admin") =>
      request(app).put(`/api/payroll/cl-opening/e2${q}`).set(as(role)).send(b);
    expect((await put1("?session=2026-27", { days: 4 })).body.openingDays).toBe(
      4,
    );
    expect(
      (await put1("?session=2026-27", { days: 4 }, "principal")).status,
    ).toBe(403);
    expect((await put1("?session=2026-28", { days: 4 })).status).toBe(400);
    expect((await put1("?session=2026-27", { days: -1 })).status).toBe(400);
    expect((await put1("?session=2026-27", { days: 1.5 })).status).toBe(400);
    const g = await request(app)
      .get("/api/payroll/cl-opening?session=2026-27")
      .set(as("principal"));
    expect(g.body.openings).toEqual([{ employeeId: "e2", openingDays: 4 }]);
    expect(audit.at(-1)).toMatchObject({ entity: "cl_opening" });
  });
});

describe("finalise, reopen and the Excel sheet", () => {
  const fin = (role = "admin", b = { month: "2026-10" }) =>
    request(app).post("/api/payroll/finalize").set(as(role)).send(b);
  const reopen = (b, role = "admin") =>
    request(app).post("/api/payroll/reopen").set(as(role)).send(b);
  const rev = (role = "admin") =>
    request(app).get("/api/payroll/review?month=2026-10").set(as(role));
  const xlsx = (role = "admin") =>
    request(app)
      .get("/api/payroll/export?month=2026-10")
      .set(as(role))
      .buffer(true)
      .parse((res, cb) => {
        const c = [];
        res.on("data", (d) => c.push(d));
        res.on("end", () => cb(null, Buffer.concat(c)));
      });
  async function ready() {
    parsed.employees = parsed.employees.map((e) => ({ ...e, header: {}, days: Array.from({ length: 31 }, (_, i) => ({ day: i + 1, in: "07:45", out: "14:30", status: "P" })) })); // prettier-ignore
    await upload("&commit=true");
    salary.push({
      employeeId: "e3",
      fromMonth: "2024-01",
      grossPaise: 2000000,
    }); // everyone has a salary
  }

  it("the Accountant prepares and finalises; only the Admin reopens; Principal, Cashier, Teacher are refused", async () => {
    await ready();
    for (const who of ["principal", "cashier", "teacher"])
      expect((await fin(who)).status, who).toBe(403);
    expect((await fin("accountant")).status).toBe(201);
    expect((await xlsx("accountant")).status).toBe(200);
    expect((await xlsx("teacher")).status).toBe(403);
    for (const who of ["accountant", "principal", "cashier", "teacher"])
      expect((await reopen({ month: "2026-10", reason: "Fix leave" }, who)).status, who).toBe(403); // prettier-ignore
    expect(runs[0].status).toBe("final");
    expect((await reopen({ month: "2026-10", reason: "Fix leave" })).status).toBe(200); // prettier-ignore
    expect(audit.some((e) => e.action === "finalize")).toBe(true);
    expect((await rev("accountant")).status).toBe(200);
    expect((await rev("teacher")).status).toBe(403);
  });

  it("needs attendance, and a salary line for everyone", async () => {
    expect((await fin()).status).toBe(409);
    await ready();
    salary = salary.filter((l) => l.employeeId !== "e3");
    const r = await fin();
    expect(r.status).toBe(409);
    expect(r.body.error?.message ?? r.body.message).toMatch(/no salary line/);
    expect(runs).toHaveLength(0);
    expect(attendance[0].finalizedAt).toBeUndefined();
  });
  it("freezes the month: snapshot saved, attendance locked, audited", async () => {
    await ready();
    const r = await fin();
    expect(r.status).toBe(201);
    expect(runs).toHaveLength(1);
    expect(runs[0].rows).toHaveLength(3);
    expect(runs[0].totals.netPaise).toBe(6000000 + 2977500 + 2000000);
    expect(attendance[0].finalizedAt).toBeTruthy();
    expect(audit.at(-1)).toMatchObject({
      action: "finalize",
      entity: "payroll_run",
    });
    expect((await upload("&commit=true", "admin", "pdf-bytes-2")).status).toBe(
      409,
    ); // locked
  });
  it("pressing Finalise twice makes one snapshot and one audit entry", async () => {
    await ready();
    await fin();
    const n = audit.length;
    const again = await fin();
    expect(again.status).toBe(200);
    expect(again.body.alreadyFinalized).toBe(true);
    expect(runs).toHaveLength(1);
    expect(audit.length).toBe(n);
  });
  it("after finalising, review shows the frozen numbers even if the salary changes", async () => {
    await ready();
    await fin();
    salary.find((l) => l.employeeId === "e1").grossPaise = 9999999;
    const r = (await rev()).body;
    expect(r.finalized).toBe(true);
    expect(r.rows[0].summary.grossPaise).toBe(6000000);
    expect(r.rows[0].designation).toBe("Teacher");
  });
  it("bank digits are for the Admin only", async () => {
    await ready();
    await fin();
    expect((await rev("admin")).body.rows[0].bankLast4).toBe("9012");
    expect((await rev("principal")).body.rows[0].bankLast4).toBeUndefined();
    expect(JSON.stringify((await rev("principal")).body)).not.toMatch(
      /9012|123456789012/,
    );
  });
  it("only the Admin can finalise or reopen", async () => {
    await ready();
    expect((await fin("principal")).status).toBe(403);
    expect((await fin("cashier")).status).toBe(403);
    await fin();
    expect(
      (await reopen({ month: "2026-10", reason: "Fix leave" }, "principal"))
        .status,
    ).toBe(403);
  });
  it("reopen needs a reason, unlocks the month, keeps history, and a new finalise works", async () => {
    await ready();
    await fin();
    expect((await reopen({ month: "2026-10", reason: "" })).status).toBe(400);
    expect(
      (await reopen({ month: "2026-10", reason: "Fix leave" })).status,
    ).toBe(200);
    expect(runs[0]).toMatchObject({
      status: "reopened",
      reopenReason: "Fix leave",
    });
    expect(attendance[0].finalizedAt).toBeNull();
    expect(audit.at(-1)).toMatchObject({ action: "reopen" });
    expect((await rev()).body.finalized).toBe(false);
    expect((await fin()).status).toBe(201);
    expect(runs).toHaveLength(2);
    expect(
      (await reopen({ month: "2026-09", reason: "Not final" })).status,
    ).toBe(409);
  });
  it("a re-finalise is blocked while a salary voucher is above the new net pay, and allowed when it is equal or below", async () => {
    await ready();
    await fin();
    await reopen({ month: "2026-10", reason: "Fix leave" });
    const net = (await rev()).body.rows[0].summary.netPaise;
    const message =
      "A paid voucher is above the new net pay. Fix the voucher first.";
    vouchered = new Map([["e1", net + 1]]);
    const blocked = await fin();
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("CANNOT_FINALIZE");
    expect(blocked.body.error.message).toContain(message);
    expect((await rev()).body.blockers.join(" ")).toContain(message);
    expect(runs.filter((r) => r.status === "final")).toHaveLength(0);
    vouchered = new Map([["e1", net]]);
    expect((await rev()).body.blockers).toEqual([]);
    expect((await fin()).status).toBe(201);
  });
  it("a finalise that stopped half-way (snapshot saved, month not locked) is completed by pressing again", async () => {
    await ready();
    await fin();
    attendance[0].finalizedAt = null; // the lock write was lost
    const r = await fin();
    expect(r.body.alreadyFinalized).toBe(true);
    expect(attendance[0].finalizedAt).toBeTruthy();
    expect(runs.filter((x) => x.status === "final")).toHaveLength(1);
  });
  it("a reopen that stopped half-way (snapshot released, month still locked) is completed by pressing again", async () => {
    await ready();
    await fin();
    runs[0].status = "reopened"; // the snapshot was released, the unlock was lost
    expect(attendance[0].finalizedAt).toBeTruthy();
    expect(
      (await reopen({ month: "2026-10", reason: "Fix leave" })).status,
    ).toBe(200);
    expect(attendance[0].finalizedAt).toBeNull();
  });
  it("Excel: only for a finalised month; Admin and Principal can download; no bank details", async () => {
    await ready();
    expect((await xlsx()).status).toBe(409);
    await fin();
    expect((await xlsx("cashier")).status).toBe(403);
    const a = await xlsx("admin");
    expect(a.status).toBe(200);
    expect(a.headers["content-type"]).toMatch(/spreadsheetml/);
    expect(a.headers["content-disposition"]).toMatch(/payroll-2026-10\.xlsx/);
    expect(a.body.subarray(0, 2).toString()).toBe("PK");
    const p = await xlsx("principal");
    expect(p.status).toBe(200);
    expect(audit.at(-1)).toMatchObject({
      action: "export",
      entity: "payroll_run",
    });
  });
  it("Excel holds the right rows and a total", async () => {
    await ready();
    await fin();
    const { readSheet } = await import("read-excel-file/universal");
    const rows = await readSheet(new Blob([(await xlsx()).body]));
    expect(rows[0][0]).toBe("Code");
    expect(rows).toHaveLength(1 + 3 + 1);
    expect(rows[1][1]).toBe("Principal Sir");
    expect(rows.at(-1)[1]).toBe("Total (3)");
    expect(rows.at(-1)[14]).toBe((6000000 + 2977500 + 2000000) / 100);
    expect(JSON.stringify(rows)).not.toMatch(/123456789012|9012/);
  });
});
