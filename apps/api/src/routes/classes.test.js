import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../utils/logger.js";

const TENANT = "tvsm";
const env = loadEnv({
  MONGODB_URI: "mongodb://unused",
  NODE_ENV: "test",
  DEFAULT_TENANT_ID: TENANT,
});
const users = Object.fromEntries(
  ["admin", "principal", "cashier"].map((r) => [
    r,
    { _id: r, firebaseUid: r, email: `${r}@x.com`, name: r, role: r, tenantId: TENANT, isActive: true },
  ]),
); // prettier-ignore

function build({ doc = null, usage = [] } = {}) {
  const audit = [];
  const state = { doc };
  const db = [];
  const auth = {
    verifyToken: async (t) => ({ uid: t, role: t, tenantId: TENANT }),
    sessionStore: { isClosed: async () => false },
    userStore: { findByFirebaseUid: async (_t, uid) => users[uid], touchLogin: async () => {} },
    auditStore: { append: async (e) => audit.push(e) },
    classSetupStore: {
      get: async () => state.doc,
      save: async (_t, classes, streams) => (state.doc = { classes, streams }),
      usage: async () => usage,
    },
    studentStore: {
      create: async (_t, data) => {
        const s = { ...data, _id: `s${db.length + 1}` };
        db.push(s);
        return s;
      },
      findById: async (_t, id) => db.find((s) => s._id === id) ?? null,
      update: async (_t, id, data) => Object.assign(db.find((s) => s._id === id), data),
    },
    feeStore: { get: async () => null },
    chargeStore: { postMany: async () => 0 },
  }; // prettier-ignore
  return {
    app: createApp(env, createLogger("silent"), auth),
    audit,
    state,
    db,
  };
}
const as = (t) => ({ Authorization: `Bearer ${t}` });
const put = (app, classes, who = "admin") =>
  request(app).put("/api/classes").set(as(who)).send({ classes });
const only = (keys) => [
  ...["PG", "NURSERY", "LKG", "UKG", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]
    .filter((k) => !keys.includes(k))
    .map((key) => ({ key, enabled: false })),
]; // prettier-ignore

describe("class setup API", () => {
  it("everyone signed in reads it; with nothing saved all 16 classes are on", async () => {
    const { app } = build();
    for (const r of ["admin", "principal", "cashier"]) {
      const res = await request(app).get("/api/classes").set(as(r));
      expect(res.status).toBe(200);
      expect(res.body.classes).toHaveLength(16);
      expect(res.body.classes.every((c) => c.enabled)).toBe(true);
    }
    expect((await request(app).get("/api/classes")).status).toBe(401);
  });
  it("only the Admin changes it", async () => {
    const { app } = build();
    for (const r of ["principal", "cashier"])
      expect((await put(app, [], r)).status).toBe(403);
  });
  it("saves the classes a small school runs, with names and sections, and audits it", async () => {
    const { app, audit } = build();
    const res = await put(app, [
      ...only(["1", "2", "3", "4", "5"]),
      { key: "1", label: "Class One", enabled: true, sections: ["a", "b"] },
    ].filter((c, i, all) => all.findLastIndex((x) => x.key === c.key) === i)); // prettier-ignore
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const on = res.body.classes.filter((c) => c.enabled);
    expect(on.map((c) => c.key)).toEqual(["1", "2", "3", "4", "5"]);
    expect(on[0]).toMatchObject({
      label: "Class One",
      standardLabel: "1st",
      sections: ["A", "B"],
    });
    expect(audit.at(-1)).toMatchObject({
      action: "create",
      entity: "class_setup",
    });
  });
  it("refuses bad input: nothing on, duplicate names, bad sections", async () => {
    const { app } = build();
    expect((await put(app, only([]))).status).toBe(400);
    expect((await put(app, [{ key: "1", label: "Same" }, { key: "2", label: "same" }])).status).toBe(400);
    expect((await put(app, [{ key: "1", sections: ["A", "A"] }])).status).toBe(400);
    expect((await put(app, [{ key: "1", sections: ["A B"] }])).status).toBe(400);
    expect((await put(app, [{ key: "13" }])).status).toBe(400);
  }); // prettier-ignore
  it("a class with active students cannot be switched off", async () => {
    const { app, state } = build({
      usage: [{ classKey: "1", section: "A", count: 3 }],
    });
    const res = await put(app, only(["2"]));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CLASS_IN_USE");
    expect(res.body.error.message).toMatch(/3 active students/);
    expect(state.doc).toBeNull();
  });
  it("renaming a class with students is allowed", async () => {
    const { app } = build({
      usage: [{ classKey: "1", section: "A", count: 3 }],
    });
    expect(
      (await put(app, [{ key: "1", label: "Class One", enabled: true }]))
        .status,
    ).toBe(200);
  });
  it("a section with active students cannot be left off the list", async () => {
    const { app } = build({
      usage: [{ classKey: "1", section: "C", count: 2 }],
    });
    const bad = await put(app, [{ key: "1", sections: ["A", "B"] }]);
    expect(bad.status).toBe(409);
    expect(bad.body.error.code).toBe("SECTION_IN_USE");
    expect(
      (await put(app, [{ key: "1", sections: ["A", "B", "C"] }])).status,
    ).toBe(200);
    expect((await put(app, [{ key: "1", sections: [] }])).status).toBe(200); // no list = free text
  });
});

describe("students must follow the class setup", () => {
  const doc = {
    classes: [
      ...only(["1", "2"]),
      { key: "1", enabled: true, sections: ["A", "B"] },
    ].filter((c, i, all) => all.findLastIndex((x) => x.key === c.key) === i), // prettier-ignore
  };
  const student = {
    admissionNo: "9",
    name: "Asha Verma",
    classKey: "1",
    section: "A",
    isNewAdmission: false,
  };
  const create = (app, s) =>
    request(app).post("/api/students").set(as("admin")).send(s);

  it("accepts a class the school runs with a listed section", async () => {
    const { app } = build({ doc });
    expect((await create(app, student)).status).toBe(201);
  });
  it("refuses a class the school does not run", async () => {
    const { app } = build({ doc });
    const res = await create(app, { ...student, classKey: "9" });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.classKey).toMatch(/not run/);
  });
  it("refuses a section that is not on the class's list, but class 2 has no list so any section goes", async () => {
    const { app } = build({ doc });
    const bad = await create(app, {
      ...student,
      admissionNo: "10",
      section: "Z",
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.section).toMatch(/A, B/);
    expect(
      (
        await create(app, {
          ...student,
          admissionNo: "11",
          classKey: "2",
          section: "Z",
        })
      ).status,
    ).toBe(201);
  });
  it("with no setup saved nothing changes", async () => {
    const { app } = build();
    expect(
      (await create(app, { ...student, classKey: "9", section: "Z" })).status,
    ).toBe(201);
  });
  it("editing a student's phone never fails because the class was switched off later", async () => {
    const { app, db } = build({ doc });
    db.push({
      _id: "s1",
      admissionNo: "5",
      name: "Old Student",
      classKey: "9",
      section: "Q",
      status: "active",
    });
    const res = await request(app)
      .patch("/api/students/s1")
      .set(as("admin"))
      .send({ contactNo: "9876543210" });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const move = await request(app)
      .patch("/api/students/s1")
      .set(as("admin"))
      .send({ section: "B" });
    expect(move.status).toBe(400); // moving him IS checked: class 9 is not run
  });
});

describe("streams in the class setup", () => {
  it("lists the three streams, and saving without streams keeps them", async () => {
    const { app } = build();
    const got = await request(app).get("/api/classes").set(as("admin"));
    expect(got.body.streams.map((s) => s.key)).toEqual([
      "ARTS",
      "COMMERCE",
      "SCIENCE",
    ]);
    await request(app).put("/api/classes").set(as("admin")).send({ classes: [], streams: [{ key: "ARTS", enabled: false }, { key: "SCIENCE", label: "Science (PCM)" }] }); // prettier-ignore
    const again = await request(app)
      .put("/api/classes")
      .set(as("admin"))
      .send({ classes: [] });
    expect(again.body.streams.find((s) => s.key === "ARTS").enabled).toBe(
      false,
    );
    expect(again.body.streams.find((s) => s.key === "SCIENCE").label).toBe(
      "Science (PCM)",
    );
  });
  it("a stream with active students cannot be switched off", async () => {
    const { app } = build({
      usage: [{ classKey: "11", section: null, stream: "ARTS", count: 2 }],
    });
    const res = await request(app).put("/api/classes").set(as("admin")).send({ classes: [], streams: [{ key: "ARTS", enabled: false }] }); // prettier-ignore
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("STREAM_IN_USE");
  });
  it("refuses two streams with one name", async () => {
    const { app } = build();
    const res = await request(app).put("/api/classes").set(as("admin")).send({ classes: [], streams: [{ key: "ARTS", label: "Same" }, { key: "SCIENCE", label: "same" }] }); // prettier-ignore
    expect(res.status).toBe(400);
  });
  it("a student cannot join a stream the school switched off", async () => {
    const { app } = build({
      doc: { classes: [], streams: [{ key: "ARTS", enabled: false }] },
    });
    const res = await request(app).post("/api/students").set(as("admin")).send({ admissionNo: "9", name: "Asha Verma", classKey: "11", stream: "ARTS", section: "A", isNewAdmission: false }); // prettier-ignore
    expect(res.status).toBe(400);
    expect(res.body.error.fields.stream).toMatch(/not run/);
  });
});
