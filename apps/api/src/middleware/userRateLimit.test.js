import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { perUserLimiter, withUserLimit } from "./userRateLimit.js";

/** A tiny app where the "token" is the user id, so two users share one IP (as a school does). */
function build(limit) {
  const app = express();
  const authenticate = (req, res, next) => {
    const who = req.get("x-user");
    if (!who)
      return res.status(401).json({ error: { code: "UNAUTHENTICATED" } });
    req.user = { id: who, tenantId: who.startsWith("o") ? null : "s-a" };
    next();
  };
  app.get(
    "/x",
    withUserLimit(authenticate, perUserLimiter({ limit })),
    (_q, r) => r.json({ ok: true }),
  );
  return app;
}

describe("per-user rate limit", () => {
  it("each signed-in user has their own budget, even behind one IP", async () => {
    const app = build(3);
    const hit = (who) => request(app).get("/x").set("x-user", who);
    for (let i = 0; i < 3; i++) expect((await hit("u1")).status).toBe(200);
    const blocked = await hit("u1");
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("RATE_LIMITED");
    // another person at the same school, same IP, is not locked out
    expect((await hit("u2")).status).toBe(200);
    expect((await hit("owner1")).status).toBe(200);
  });

  it("an unsigned request is refused before it uses anyone's budget", async () => {
    const app = build(1);
    expect((await request(app).get("/x")).status).toBe(401);
    expect((await request(app).get("/x")).status).toBe(401);
    expect((await request(app).get("/x").set("x-user", "u1")).status).toBe(200);
  });
});
