import { afterEach, describe, expect, it } from "vitest";
import {
  CLASSES,
  activeClasses,
  applyClassSetup,
  checkClassSetup,
  classLabel,
  enabledClasses,
  resetClassSetup,
  resolveClassSetup,
  sectionsFor,
} from "./classes.js";

afterEach(resetClassSetup);

describe("a school's class setup", () => {
  it("with nothing saved every class is on with its standard name and no section list", () => {
    expect(enabledClasses(undefined)).toHaveLength(CLASSES.length);
    expect(enabledClasses({ classes: [] })[0]).toEqual({
      key: "PG",
      label: "Play Group",
      sections: [],
    });
    expect(classLabel("5")).toBe("5th");
  });
  it("a school with 1st to 10th only, its own names and sections", () => {
    const doc = {
      classes: checkClassSetup([
        ...["PG", "NURSERY", "LKG", "UKG", "11", "12"].map((key) => ({
          key,
          enabled: false,
        })),
        { key: "1", label: "Class 1", enabled: true, sections: ["a", "b"] },
      ]),
    };
    const on = enabledClasses(doc);
    expect(on.map((c) => c.key)).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
    ]);
    expect(on[0]).toEqual({ key: "1", label: "Class 1", sections: ["A", "B"] });
    applyClassSetup(doc);
    expect(activeClasses()).toHaveLength(10);
    expect(classLabel("1")).toBe("Class 1");
    expect(classLabel("11")).toBe("11th"); // a class that is off still prints its name on old records
    expect(sectionsFor("1")).toEqual(["A", "B"]);
    expect(sectionsFor("2")).toEqual([]);
  });
  it("the standard name is not stored as an own name", () => {
    const out = checkClassSetup([{ key: "1", label: "1st", enabled: true }]);
    expect(out.find((c) => c.key === "1")).not.toHaveProperty("label");
    expect(resolveClassSetup({ classes: out })[4].label).toBe("1st");
  });
  it("refuses bad input in plain words", () => {
    const all = (extra) => [{ key: "1", enabled: true, ...extra }];
    expect(() => checkClassSetup([{ key: "13" }])).toThrow("Unknown class");
    expect(() => checkClassSetup([{ key: "1" }, { key: "1" }])).toThrow(
      "listed twice",
    );
    expect(() => checkClassSetup(all({ label: "X".repeat(21) }))).toThrow(
      "too long",
    );
    expect(() =>
      checkClassSetup([
        { key: "1", label: "Same" },
        { key: "2", label: "same" },
      ]),
    ).toThrow("named");
    expect(() => checkClassSetup(all({ sections: ["A", "a"] }))).toThrow(
      "twice",
    );
    expect(() => checkClassSetup(all({ sections: ["A-1"] }))).toThrow(
      "not valid",
    );
    expect(() =>
      checkClassSetup(
        all({ sections: Array.from({ length: 13 }, (_, i) => `S${i}`) }),
      ),
    ).toThrow("at most");
    expect(() =>
      checkClassSetup(CLASSES.map((c) => ({ key: c.key, enabled: false }))),
    ).toThrow("At least one");
  });
  it("two classes may share a name only when one is off", () => {
    expect(() =>
      checkClassSetup([
        { key: "1", label: "Same", enabled: false },
        { key: "2", label: "Same" },
      ]),
    ).not.toThrow();
  });
});
