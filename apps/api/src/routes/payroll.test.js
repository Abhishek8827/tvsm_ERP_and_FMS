import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../utils/logger.js";
import { settingsProblems } from "./payroll.js";
import { defaultTimings } from "@erp/shared";

const TENANT = "tvsm";
const env = loadEnv({ MONGODB_URI: "mongodb://unused", NODE_ENV: "test", DEFAULT_TENANT_ID: TENANT });
const mk = (id, role) => ({
  _id: id, firebaseUid: id, email: `${id}@x.com`, name: id, role, tenantId: TENANT, isActive: true,
}); // prettier-ignore
const users = { admin: mk("admin", "admin"), principal: mk("principal", "principal"), cashier: mk("cashier", "cashier") }; // prettier-ignore
const as = (role) => ({ Authorization: `Bearer ${role}` });

let app, audit, settings, attendance, people, parsed, salary; // prettier-ignore
function build() {
  audit = [];
  salary = [
    { employeeId: "e1", fromMonth: "2024-01", grossPaise: 6000000 },
    { employeeId: "e2", fromMonth: "2024-01", grossPaise: 3000000 },
  ];
  settings = [];
  attendance = [];
  people = [
    { _id: "e1", empCode: "1", name: "Principal Sir", group: "principal", status: "active" },
    { _id: "e2", empCode: "2", name: "Sunita", group: "teaching", status: "active" },
    { _id: "e3", empCode: "3", name: "Ramesh", group: "non_teaching", status: "active" },
  ];
  const day = (d, i, o) => ({ day: d, in: i, out: o, status: i ? "P" : "A" });
  const emp = (code, name) => ({ empCode: code, name, header: { present: 1 }, days: [day(1, "07:45", "14:30")], warnings: [] }); // prettier-ignore
  parsed = { month: "2026-10", problems: [], employees: [emp("0001", "Principal Sir"), emp("0002", "Sunita"), emp("0003", "Ramesh")] }; // prettier-ignore
  const payrollStore = {
    getSettings: async (_t, m) => settings.find((s) => s.month === m) ?? null,
    latestSettingsBefore: async (_t, m) =>
      settings.filter((s) => s.month < m).sort((a, b) => b.month.localeCompare(a.month))[0] ?? null,
    saveSettings: async (_t, m, data) => {
      const i = settings.findIndex((s) => s.month === m);
      const doc = { ...(i >= 0 ? settings[i] : {}), ...data, month: m, updatedAt: "2026-11-01T00:00:00Z" };
      if (i >= 0) settings[i] = doc;
      else settings.push(doc);
      return doc;
    },
    getAttendance: async (_t, m) => attendance.find((a) => a.month === m) ?? null,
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
    userStore: { findByFirebaseUid: async (_t, uid) => users[uid] ?? null, touchLogin: async () => {} },
    auditStore: { append: async (e) => audit.push(e) },
    employeeStore: {
      allForMatching: async () => people,
      forPayroll: async (_t, ids) =>
        people.filter((p) => ids.includes(p._id)).map((p) => ({ esicApplies: p._id === "e2", joiningDate: "2024-01-01", ...p })),
      salaryLinesFor: async (_t, ids) => salary.filter((l) => ids.includes(l.employeeId)),
    },
    payrollStore,
    parseEtimePdf: async (buf) => {
      if (buf.toString() === "notpdf") throw new Error("This file is not a readable PDF.");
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
const put = (month, b, role = "admin") => request(app).put(`/api/payroll/settings/${month}`).set(as(role)).send(b);
const upload = (q = "", role = "admin", file = "pdf-bytes-1") =>
  request(app)
    .post(`/api/payroll/attendance?month=2026-10${q}`)
    .set(as(role))
    .set("Content-Type", "application/octet-stream")
    .send(Buffer.from(file));

describe("who can do what", () => {
  it("the Cashier has no access", async () => {
    expect((await request(app).get("/api/payroll/settings?month=2026-10").set(as("cashier"))).status).toBe(403);
    expect((await upload("", "cashier")).status).toBe(403);
  });
  it("the Principal can look but not change", async () => {
    expect((await request(app).get("/api/payroll/settings?month=2026-10").set(as("principal"))).status).toBe(200);
    expect((await request(app).get("/api/payroll/attendance?month=2026-10").set(as("principal"))).status).toBe(200);
    expect((await put("2026-10", settingsBody(), "principal")).status).toBe(403);
    expect((await upload("&commit=true", "principal")).status).toBe(403);
  });
});

describe("monthly settings", () => {
  it("a month nobody has set starts from the default timings, with no holidays", async () => {
    const r = await request(app).get("/api/payroll/settings?month=2026-10").set(as("admin"));
    expect(r.body.source).toBe("default");
    expect(r.body.timings.teaching).toMatchObject({ reportTime: "07:50", lcGraceMinutes: 10, halfDayLateMinutes: 50, leaveTime: "14:15" }); // prettier-ignore
    expect(r.body.holidays).toEqual([]);
  });
  it("saves, audits and returns what was saved", async () => {
    const r = await put("2026-10", settingsBody());
    expect(r.status).toBe(200);
    expect(r.body.source).toBe("saved");
    expect(r.body.holidays).toEqual([{ date: "2026-10-02", name: "Gandhi Jayanti" }]);
    expect(audit.map((a) => a.entity)).toEqual(["payroll_settings"]);
    expect(audit[0].action).toBe("create");
  });
  it("the next month copies the timings but not the holidays", async () => {
    const t = defaultTimings();
    t.principal.reportTime = "08:30";
    await put("2026-10", settingsBody({ timings: t }));
    const r = await request(app).get("/api/payroll/settings?month=2026-11").set(as("admin"));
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
    expect((await put("2026-10", settingsBody({ timings: t }))).status).toBe(400);
    expect((await put("2026-10", settingsBody({ holidays: [{ date: "2026-11-02", name: "X" }] }))).status).toBe(400);
    expect(
      (await put("2026-10", settingsBody({ holidays: [{ date: "2026-10-02", name: "A" }, { date: "2026-10-02", name: "B" }] }))).status, // prettier-ignore
    ).toBe(400);
    expect((await put("2026-10", settingsBody({ holidays: [{ date: "2026-10-02", name: "" }] }))).status).toBe(400);
    expect((await put("2026-13", settingsBody())).status).toBe(400);
    expect(settings).toHaveLength(0);
    expect(audit).toHaveLength(0);
  });
  it("settingsProblems names the exact field", () => {
    const e = settingsProblems("2026-10", settingsBody({ relaxationDays: [{ date: "2026-09-30", note: "" }] }));
    expect(Object.keys(e)).toEqual(["relaxationDays.0.date"]);
  });
});

describe("attendance upload", () => {
  it("preview shows the rows and saves nothing", async () => {
    const r = await upload();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ saved: false, canCommit: true, month: "2026-10" });
    expect(r.body.rows).toHaveLength(3);
    expect(r.body.rows[0].match).toMatchObject({ employeeId: "e1", group: "principal" });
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
    expect(r.body.notInFile).toEqual([{ employeeId: "e3", empCode: "3", name: "Ramesh" }]);
  });
  it("a month mismatch blocks saving", async () => {
    parsed.month = "2026-09";
    const r = await upload("&commit=true");
    expect(r.status).toBe(409);
    expect(attendance).toHaveLength(0);
    expect((await upload()).body.canCommit).toBe(false);
  });
  it("an unknown e-Time code blocks saving", async () => {
    parsed.employees.push({ empCode: "0099", name: "Stranger", header: {}, days: [], warnings: [] });
    const r = await upload();
    expect(r.body.canCommit).toBe(false);
    expect(r.body.rows[3].matchProblem).toBe("NOT_FOUND");
    expect((await upload("&commit=true")).status).toBe(409);
  });
  it("two employees with the same code are ambiguous", async () => {
    people.push({ _id: "e9", empCode: "02", name: "Other", group: "admin", status: "active" });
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
    expect(attendance[0].employees.map((e) => e.employeeId)).toEqual(["e1", "e2", "e3"]);
    expect(attendance[0].employees[1].group).toBe("teaching");
    expect(audit.map((a) => a.entity)).toEqual(["payroll_attendance"]);
    const g = await request(app).get("/api/payroll/attendance?month=2026-10").set(as("principal"));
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
    const g = await request(app).get("/api/payroll/attendance?month=2026-10").set(as("admin"));
    expect(g.body).toEqual({ month: "2026-10", saved: false });
  });
  it("a bad month is refused", async () => {
    expect((await request(app).get("/api/payroll/attendance?month=oct").set(as("admin"))).status).toBe(400);
  });
});

describe("review (the month's pay, worked out fresh)", () => {
  const get = (role = "admin", m = "2026-10") => request(app).get(`/api/payroll/review?month=${m}`).set(as(role));
  const punch = (d, i, o) => ({ day: d, in: i, out: o, status: i || o ? "P" : "A" });
  const fullMonth = (over = {}) => {
    const days = [];
    for (let d = 1; d <= 31; d += 1) days.push(over[d] ?? punch(d, "07:45", "14:30"));
    return days;
  };
  beforeEach(async () => {
    parsed.employees = parsed.employees.map((e) => ({ ...e, header: {}, days: fullMonth() }));
    await upload("&commit=true");
  });

  it("says so when no attendance is saved for the month", async () => {
    expect((await get("admin", "2026-09")).body).toEqual({ month: "2026-09", hasAttendance: false });
  });
  it("works out each person: full pay, then ESIC for the one it applies to", async () => {
    const r = await get();
    expect(r.status).toBe(200);
    const [a, b] = r.body.rows;
    expect(a.summary).toMatchObject({ grossPaise: 6000000, earnedPaise: 6000000, esiPaise: 0, netPaise: 6000000 });
    expect(b.summary).toMatchObject({ earnedPaise: 3000000, esiPaise: 22500, netPaise: 2977500 });
    expect(a.days).toHaveLength(31);
  });
  it("uses the month's settings: holiday, and the group's own timing", async () => {
    const t = defaultTimings();
    t.teaching.reportTime = "07:40";
    t.teaching.leaveTime = "14:00";
    await put("2026-10", settingsBody({ timings: t, holidays: [{ date: "2026-10-02", name: "G" }] }));
    attendance[0].employees[1].days[0] = { day: 1, in: "08:05", out: "14:30", status: "P" }; // 25 min after 07:40 -> LC 1 (free)
    attendance[0].employees[1].days[1] = { day: 2, in: null, out: null, status: "A" }; // on the holiday
    const r = await get();
    const sunita = r.body.rows[1];
    expect(sunita.days[0].kind).toBe("lc");
    expect(sunita.days[1].kind).toBe("off");
    expect(sunita.summary.deductionDays).toBe(0);
    expect(r.body.settingsSource).toBe("saved");
  });
  it("a changed salary line changes the pay, an older line stays for older months", async () => {
    salary.push({ employeeId: "e2", fromMonth: "2026-11", grossPaise: 4000000 });
    expect((await get()).body.rows[1].summary.grossPaise).toBe(3000000);
    expect((await get("admin", "2026-10")).body.totals.grossPaise).toBe(9000000);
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
    expect((await get()).body.rows[2].warnings.join()).toMatch(/Left this month/);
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
