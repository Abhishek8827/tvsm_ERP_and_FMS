import { describe, expect, it } from "vitest";
import { missingFieldsPatch, parseStudentSheet } from "./studentImport.js";

describe("missingFieldsPatch", () => {
  it("fills only empty fields and never replaces a saved value", () => {
    const patch = missingFieldsPatch(
      { fatherName: "Rajesh", contactNo: "", section: undefined, pen: null },
      {
        fatherName: "Other",
        contactNo: "9876543210",
        section: "a",
        pen: "P1",
        motherName: "",
      },
    );
    expect(patch).toEqual({ contactNo: "9876543210", section: "A", pen: "P1" });
  });
  it("gives an empty patch when nothing is missing", () => {
    expect(
      missingFieldsPatch({ fatherName: "R" }, { fatherName: "S" }),
    ).toEqual({});
  });
});

describe("importing into a school with its own classes", () => {
  const head = ["SCH.", "STUDENT'S NAME", "CLASS", "SEC"];
  const setup = {
    classes: [
      { key: "PG", enabled: false },
      { key: "1", enabled: true, sections: ["A", "B"] },
    ],
  };
  const run = (rows, doc) => parseStudentSheet([head, ...rows], doc);

  it("accepts a class the school runs with a listed section", () => {
    const r = run([["1", "Asha Verma", "1", "b"]], setup);
    expect(r.errors).toEqual([]);
    expect(r.students).toHaveLength(1);
  });
  it("refuses a class the school switched off and a section not on the list", () => {
    const r = run([["1", "Asha Verma", "PG", ""], ["2", "Ravi Verma", "1", "Z"]], setup); // prettier-ignore
    expect(r.students).toHaveLength(0);
    expect(r.errors.map((e) => e.message).join(" | ")).toMatch(
      /not run by this school/,
    );
    expect(r.errors.map((e) => e.message).join(" | ")).toMatch(
      /not a section of 1st \(A, B\)/,
    );
  });
  it("a class with no section list takes any section; no setup takes everything", () => {
    expect(run([["1", "Asha Verma", "2", "Q"]], setup).students).toHaveLength(
      1,
    );
    expect(
      run([["1", "Asha Verma", "PG", "Q"]], undefined).students,
    ).toHaveLength(1);
  });
});
