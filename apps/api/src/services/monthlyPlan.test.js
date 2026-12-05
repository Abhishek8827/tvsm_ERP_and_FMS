import { describe, expect, it } from "vitest";
import { lastPlanRun, runMonthlyPlan } from "./monthlyPlan.js";

const quiet = { info() {}, warn() {}, error() {} };
// No fee chart exists, so every student is skipped: exactly what the Dashboard warning lists.
const depsFor = (students) => ({
  studentStore: { activeForPlan: async () => students },
  feeStore: { get: async () => null },
  chargeStore: { postMany: async () => 0 },
});

describe("monthly plan warning is kept per school", () => {
  it("one school's skipped students never show for another school", async () => {
    await runMonthlyPlan({
      deps: depsFor([{ _id: "1", admissionNo: "77", name: "Priya Verma" }]),
      tenantId: "school-a",
      logger: quiet,
    });
    await runMonthlyPlan({
      deps: depsFor([{ _id: "2", admissionNo: "5", name: "Ravi Patel" }]),
      tenantId: "school-b",
      logger: quiet,
    });
    const a = JSON.stringify(lastPlanRun("school-a"));
    const b = JSON.stringify(lastPlanRun("school-b"));
    expect(a).toContain("Priya Verma");
    expect(a).not.toContain("Ravi Patel");
    expect(b).toContain("Ravi Patel");
    expect(b).not.toContain("Priya Verma");
    expect(lastPlanRun("school-c")).toBeNull();
  });
});
