import { afterEach, describe, expect, it } from "vitest";
import { bonafideHtml, tcHtml } from "./certificateHtml";
import { resetSchool, setSchoolImage, setSchoolProfile } from "./school";

afterEach(resetSchool);

const bf = {
  number: "B-1",
  dateOfIssue: "2026-11-01",
  academicYear: "2026-27",
  purpose: "bank",
  snapshot: {
    name: "Aarav",
    fatherName: "Rajesh",
    admissionNo: "10",
    dob: "2015-01-01",
    gender: "MALE",
    classKey: "1",
  },
};
const tc = { number: "T-1", snapshot: bf.snapshot, entered: {} };

describe("Principal on certificates: name only, never a picture", () => {
  it("prints the Principal name under the Principal line on the Bonafide and the TC", () => {
    setSchoolProfile({ principalName: "Mrs. Shubhangi Patil" });
    expect(bonafideHtml(bf)).toContain(
      "Principal<br><b>Mrs. Shubhangi Patil</b>",
    );
    expect(tcHtml(tc)).toContain("Principal<br><b>Mrs. Shubhangi Patil</b>");
  });
  it("prints no name when none is saved, and never prints the signature picture", () => {
    expect(bonafideHtml(bf)).not.toContain("<br><b>");
    setSchoolProfile({ principalName: "Mrs. Patil" });
    setSchoolImage("signature", "data:image/png;base64,SIGN");
    expect(bonafideHtml(bf)).not.toContain("data:image/png;base64,SIGN");
    expect(tcHtml(tc)).not.toContain("base64,SIGN");
  });
  it("escapes the name", () => {
    setSchoolProfile({ principalName: "<script>x</script>" });
    expect(bonafideHtml(bf)).not.toContain("<script>x");
  });
});
