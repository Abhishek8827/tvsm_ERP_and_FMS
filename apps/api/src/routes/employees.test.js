import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../utils/logger.js";

const TENANT = "tvsm";
const env = loadEnv({
  MONGODB_URI: "mongodb://unused",
  NODE_ENV: "test",
  DEFAULT_TENANT_ID: TENANT,
});
const mk = (id, role) => ({
  _id: id, firebaseUid: id, email: `${id}@x.com`, name: id, role, tenantId: TENANT, isActive: true,
}); // prettier-ignore
const users = {
  admin: mk("admin", "admin"),
  principal: mk("principal", "principal"),
  cashier: mk("cashier", "cashier"),
};
const as = (role) => ({ Authorization: `Bearer ${role}` });

let app, audit, emps, salary;
function build() {
  audit = [];
  emps = [];
  salary = [];
  const dup = () => Object.assign(new Error("dup"), { code: 11000 });
  const employeeStore = {
    list: async ({ page, pageSize, q, group, status }) => {
      let rows = emps.filter(
        (e) => (!group || e.group === group) && (!status || e.status === status) &&
          (!q || e.name.toLowerCase().includes(q.toLowerCase()) || e.empCode === q),
      ); // prettier-ignore
      return {
        rows: rows.slice((page - 1) * pageSize, page * pageSize),
        total: rows.length,
        counts: { active: emps.filter((e) => e.status === 'active').length, left: emps.filter((e) => e.status === 'left').length },
      }; // prettier-ignore
    },
    findById: async (_t, id) => emps.find((e) => String(e._id) === id) ?? null,
    create: async (_t, data, line) => {
      if (emps.some((e) => e.empCode === data.empCode)) throw dup();
      const e = {
        ...data,
        _id: `e${emps.length + 1}`,
        status: "active",
        leftAt: null,
        leftReason: null,
      };
      emps.push(e);
      salary.push({ ...line, _id: `s${salary.length + 1}`, employeeId: e._id });
      return e;
    },
    update: async (_t, id, data) => {
      if (
        data.empCode &&
        emps.some((e) => e.empCode === data.empCode && e._id !== id)
      )
        throw dup();
      const i = emps.findIndex((e) => e._id === id);
      if (i < 0) return null;
      // A new object, like a real database: the one the route already loaded stays as it was.
      emps[i] = { ...emps[i], ...data };
      return emps[i];
    },
    listSalary: async (_t, id) =>
      salary
        .filter((s) => s.employeeId === id)
        .sort((a, b) => b.fromMonth.localeCompare(a.fromMonth)),
    findSalary: async (_t, id, m) =>
      salary.find((s) => s.employeeId === id && s.fromMonth === m) ?? null,
    addSalary: async (_t, id, line) => {
      const s = { ...line, _id: `s${salary.length + 1}`, employeeId: id };
      salary.push(s);
      return s;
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
    employeeStore,
  });
}

const body = (o = {}) => ({
  empCode: '101', name: 'Sunita Verma', fatherName: 'R Verma', gender: 'FEMALE', phone: '9876543210',
  joiningDate: '2024-07-01', designation: 'PRT', group: 'teaching', esicApplies: true,
  aadhaar: '123456789012', pan: 'ABCDE1234F', bankAccount: '112233445566', ifsc: 'SBIN0001234',
  grossPaise: 2500000, fromMonth: '2024-07', ...o,
}); // prettier-ignore
const create = (o, role = "admin") =>
  request(app).post("/api/employees").set(as(role)).send(body(o));

beforeEach(build);

describe("who can do what", () => {
  it("the Cashier has no access at all", async () => {
    expect(
      (await request(app).get("/api/employees").set(as("cashier"))).status,
    ).toBe(403);
    expect((await create({}, "cashier")).status).toBe(403);
  });
  it("the Principal can look but never change anything", async () => {
    await create({});
    expect(
      (await request(app).get("/api/employees").set(as("principal"))).status,
    ).toBe(200);
    expect(
      (await request(app).get("/api/employees/e1").set(as("principal"))).status,
    ).toBe(200);
    expect((await create({ empCode: "102" }, "principal")).status).toBe(403);
    for (const [m, p, b] of [
      ["patch", "/api/employees/e1", { name: "X" }],
      [
        "post",
        "/api/employees/e1/leave",
        { leftAt: "2026-01-01", reason: "resigned" },
      ],
      ["post", "/api/employees/e1/reactivate", {}],
      [
        "post",
        "/api/employees/e1/salary",
        { fromMonth: "2026-01", grossPaise: 3000000, reason: "raise" },
      ],
    ])
      expect(
        (await request(app)[m](p).set(as("principal")).send(b)).status,
        p,
      ).toBe(403);
    expect(emps[0].name).toBe("Sunita Verma");
    expect(salary).toHaveLength(1);
  });
  it("needs a sign-in", async () => {
    expect((await request(app).get("/api/employees")).status).toBe(401);
  });
});

describe("create", () => {
  it("saves the employee with the first salary line and writes the audit", async () => {
    const r = await create({});
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({
      empCode: "101",
      group: "teaching",
      status: "active",
      esicApplies: true,
    });
    expect(r.body.salary).toEqual([
      expect.objectContaining({ fromMonth: "2024-07", grossPaise: 2500000 }),
    ]);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "create", entity: "employee" });
  });
  it("the audit never holds Aadhaar, PAN or bank details", async () => {
    await create({});
    await request(app)
      .patch("/api/employees/e1")
      .set(as("admin"))
      .send({ aadhaar: "999999999999", bankAccount: "5555", name: "Sunita V" });
    expect(JSON.stringify(audit)).not.toMatch(
      /123456789012|999999999999|ABCDE1234F|112233445566|5555|SBIN0001234/,
    );
  });
  it("Aadhaar must be 12 digits and PAN 10 characters (ABCDE1234F)", async () => {
    for (const bad of [
      { aadhaar: "12345" },
      { aadhaar: "12345678901a" },
      { pan: "ABCDE12345" },
      { pan: "ABC1234567" },
    ]) {
      const r = await create(bad);
      expect(r.status, JSON.stringify(bad)).toBe(400);
    }
    expect(emps).toHaveLength(0);
  });
  it("a small-letter PAN is accepted and stored in capitals by the schema rule", async () => {
    expect((await create({ pan: "abcde1234f" })).status).toBe(201);
  });
  it("salary must be whole paise and more than zero; month must be real", async () => {
    for (const bad of [
      { grossPaise: 0 },
      { grossPaise: 100.5 },
      { grossPaise: -5 },
      { fromMonth: "2024-13" },
      { fromMonth: "July" },
    ])
      expect((await create(bad)).status, JSON.stringify(bad)).toBe(400);
  });
  it("needs name, designation, group, joining date and e-Time code", async () => {
    for (const k of [
      "name",
      "designation",
      "group",
      "joiningDate",
      "empCode",
    ]) {
      const b = body();
      delete b[k];
      expect(
        (await request(app).post("/api/employees").set(as("admin")).send(b))
          .status,
        k,
      ).toBe(400);
    }
  });
  it("the same e-Time code twice is refused (409) and nothing extra is saved", async () => {
    await create({});
    const r = await create({ name: "Other" });
    expect(r.status).toBe(409);
    expect(r.body.error.fields.empCode).toBeTruthy();
    expect(emps).toHaveLength(1);
    expect(salary).toHaveLength(1);
  });
  it("an unknown group or document key is refused", async () => {
    expect((await create({ group: "peon" })).status).toBe(400);
    expect((await create({ documents: ["passport"] })).status).toBe(400);
  });
});

describe("what each role sees", () => {
  it("Admin gets Aadhaar, PAN and bank in full", async () => {
    await create({});
    const r = await request(app).get("/api/employees/e1").set(as("admin"));
    expect(r.body).toMatchObject({
      aadhaar: "123456789012",
      pan: "ABCDE1234F",
      bankAccount: "112233445566",
      ifsc: "SBIN0001234",
    });
  });
  it("Principal gets them masked and no bank details, in the detail and in the list", async () => {
    await create({});
    const one = await request(app)
      .get("/api/employees/e1")
      .set(as("principal"));
    const list = await request(app).get("/api/employees").set(as("principal"));
    for (const e of [one.body, list.body.rows[0]]) {
      expect(e.aadhaar).toBe("XXXXXXXX9012");
      expect(e.pan).toBe("XXXXXX234F");
      expect(e).not.toHaveProperty("bankAccount");
      expect(e).not.toHaveProperty("ifsc");
    }
    expect(JSON.stringify(list.body)).not.toMatch(
      /123456789012|ABCDE1234F|112233445566/,
    );
  });
  it("the Principal can see the salary history", async () => {
    await create({});
    const r = await request(app).get("/api/employees/e1").set(as("principal"));
    expect(r.body.salary[0].grossPaise).toBe(2500000);
  });
});

describe("list, edit", () => {
  it("filters by group, status and search; counts active and left", async () => {
    await create({});
    await create({ empCode: "102", name: "Ramesh Jain", group: "admin" });
    const g = await request(app)
      .get("/api/employees?group=admin")
      .set(as("admin"));
    expect(g.body.rows.map((e) => e.empCode)).toEqual(["102"]);
    const s = await request(app)
      .get("/api/employees?q=sunita")
      .set(as("admin"));
    expect(s.body.rows).toHaveLength(1);
    expect(s.body.counts).toEqual({ active: 2, left: 0 });
    expect(
      (await request(app).get("/api/employees?status=bogus").set(as("admin")))
        .status,
    ).toBe(400);
  });
  it("edits personal details, the document checklist and audits what changed", async () => {
    await create({});
    const r = await request(app)
      .patch("/api/employees/e1")
      .set(as("admin"))
      .send({ designation: "TGT", documents: ["photo", "aadhaar_copy"] });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      designation: "TGT",
      documents: ["photo", "aadhaar_copy"],
    });
    expect(audit.at(-1)).toMatchObject({
      action: "update",
      entity: "employee",
      oldValue: { designation: "PRT" },
      newValue: { designation: "TGT" },
    });
  });
  it("the status and the salary cannot be changed through a plain edit", async () => {
    await create({});
    await request(app)
      .patch("/api/employees/e1")
      .set(as("admin"))
      .send({ status: "left", grossPaise: 1, leftReason: "resigned" });
    expect(emps[0].status).toBe("active");
    expect(salary).toHaveLength(1);
    expect(emps[0].leftReason).toBeNull();
  });
  it("an e-Time code already used by someone else is refused on edit", async () => {
    await create({});
    await create({ empCode: "102", name: "B" });
    expect(
      (
        await request(app)
          .patch("/api/employees/e2")
          .set(as("admin"))
          .send({ empCode: "101" })
      ).status,
    ).toBe(409);
  });
  it("an unknown or malformed id is a 404", async () => {
    expect(
      (await request(app).get("/api/employees/nope").set(as("admin"))).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .patch("/api/employees/nope")
          .set(as("admin"))
          .send({ name: "x" })
      ).status,
    ).toBe(404);
  });
});

describe("leave and come back", () => {
  const leave = (b) =>
    request(app).post("/api/employees/e1/leave").set(as("admin")).send(b);
  it("marks the employee as left with a date and reason, and audits it", async () => {
    await create({});
    const r = await leave({ leftAt: "2026-03-31", reason: "resigned" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: "left", leftReason: "resigned" });
    expect(audit.at(-1).newValue).toMatchObject({
      status: "left",
      leftReason: "resigned",
    });
    expect(emps).toHaveLength(1); // never deleted
  });
  it("needs a valid reason, and a date not before joining", async () => {
    await create({});
    expect(
      (await leave({ leftAt: "2026-03-31", reason: "fired" })).status,
    ).toBe(400);
    expect((await leave({ reason: "resigned" })).status).toBe(400);
    expect(
      (await leave({ leftAt: "2020-01-01", reason: "resigned" })).status,
    ).toBe(400);
    expect(emps[0].status).toBe("active");
  });
  it("leaving twice is refused; reactivating clears the date and reason", async () => {
    await create({});
    await leave({ leftAt: "2026-03-31", reason: "retired" });
    expect(
      (await leave({ leftAt: "2026-04-01", reason: "retired" })).status,
    ).toBe(409);
    const r = await request(app)
      .post("/api/employees/e1/reactivate")
      .set(as("admin"))
      .send({});
    expect(r.body).toMatchObject({
      status: "active",
      leftAt: null,
      leftReason: null,
    });
    expect(
      (
        await request(app)
          .post("/api/employees/e1/reactivate")
          .set(as("admin"))
          .send({})
      ).status,
    ).toBe(409);
  });
});

describe("salary history is insert-only", () => {
  const raise = (b) =>
    request(app).post("/api/employees/e1/salary").set(as("admin")).send(b);
  it("a raise is a new line; the old line stays", async () => {
    await create({});
    const r = await raise({
      fromMonth: "2026-07",
      grossPaise: 2800000,
      reason: "Yearly increment",
    });
    expect(r.status).toBe(201);
    const d = await request(app).get("/api/employees/e1").set(as("admin"));
    expect(d.body.salary.map((s) => [s.fromMonth, s.grossPaise])).toEqual([
      ["2026-07", 2800000],
      ["2024-07", 2500000],
    ]);
    expect(audit.at(-1)).toMatchObject({
      entity: "employee_salary",
      oldValue: { grossPaise: 2500000 },
      newValue: { fromMonth: "2026-07", grossPaise: 2800000 },
      reason: "Yearly increment",
    });
  });
  it("sending the same line again (double-click / retry) saves it once", async () => {
    await create({});
    const b = {
      fromMonth: "2026-07",
      grossPaise: 2800000,
      reason: "Yearly increment",
    };
    expect((await raise(b)).status).toBe(201);
    expect((await raise(b)).status).toBe(200);
    expect(salary).toHaveLength(2);
    expect(audit.filter((a) => a.entity === "employee_salary")).toHaveLength(1);
  });
  it("the same month with a different amount is refused, never overwritten", async () => {
    await create({});
    const r = await raise({
      fromMonth: "2024-07",
      grossPaise: 9999900,
      reason: "oops",
    });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("SALARY_MONTH_EXISTS");
    expect(salary[0].grossPaise).toBe(2500000);
  });
  it("needs a reason, whole paise, more than zero, a real month", async () => {
    await create({});
    for (const b of [
      { fromMonth: "2026-07", grossPaise: 2800000 },
      { fromMonth: "2026-07", grossPaise: 2800000, reason: "ab" },
      { fromMonth: "2026-07", grossPaise: 0, reason: "raise" },
      { fromMonth: "2026-07", grossPaise: 10.5, reason: "raise" },
      { fromMonth: "2026-00", grossPaise: 2800000, reason: "raise" },
    ])
      expect((await raise(b)).status, JSON.stringify(b)).toBe(400);
    expect(salary).toHaveLength(1);
  });
  it("there is no way to edit or delete a salary line over HTTP", async () => {
    await create({});
    for (const m of ["put", "patch", "delete"]) {
      const call = request(app)[m]("/api/employees/e1/salary/s1");
      const r = await call.set(as("admin")).send({});
      expect(r.status, m).toBe(404);
    }
    expect(
      (await request(app).delete("/api/employees/e1").set(as("admin"))).status,
    ).toBe(404);
  });
});
