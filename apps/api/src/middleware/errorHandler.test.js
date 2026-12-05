import { describe, expect, it, vi } from "vitest";
import { createErrorHandler } from "./errorHandler.js";

function run(err) {
  const logger = { error: vi.fn() };
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  createErrorHandler(logger, true)(err, { id: "r1" }, res, () => {});
  return { res, logger };
}

describe("error handler", () => {
  it("a malformed id (Mongoose CastError) is a clean 400, not a 500", () => {
    const e = Object.assign(new Error("Cast to ObjectId failed"), {
      name: "CastError",
    });
    const { res, logger } = run(e);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].error.code).toBe("BAD_ID");
    expect(logger.error).not.toHaveBeenCalled();
  });
  it("an unknown error is still a 500 with no internals", () => {
    const { res } = run(new Error("secret detail"));
    expect(res.status).toHaveBeenCalledWith(500);
    expect(JSON.stringify(res.json.mock.calls[0][0])).not.toContain(
      "secret detail",
    );
  });
});
