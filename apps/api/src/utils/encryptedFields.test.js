import { describe, expect, it } from "vitest";
import { Employee } from "../models/Employee.js";
import { NewAdmission } from "../models/NewAdmission.js";
import { Student } from "../models/Student.js";

// An encrypted value is longer and mixed-case, so a field must not change or limit its text.
// (An `uppercase` setter on PAN once broke the stored encrypted text; a real-database test found it.)
const ENCRYPTED = [
  [Student, ["aadhaar", "bankAccount"]],
  [Employee, ["aadhaar", "pan", "bankAccount"]],
  [NewAdmission, ["aadhaar"]],
];

describe("encrypted fields have no length limit or case change in their schema", () => {
  for (const [model, fields] of ENCRYPTED)
    for (const f of fields)
      it(`${model.modelName}.${f}`, () => {
        const o = model.schema.path(f).options;
        for (const bad of [
          "uppercase",
          "lowercase",
          "maxlength",
          "minlength",
          "match",
          "enum",
          "set",
        ])
          expect(
            o[bad],
            `${bad} would damage the encrypted text`,
          ).toBeUndefined();
      });
});
