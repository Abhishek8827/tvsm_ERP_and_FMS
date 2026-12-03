import { afterEach, describe, expect, it } from "vitest";
import { loadTvsmProfile } from "../test/tvsmProfile";
import { letterheadHtml } from "./letterhead";
import {
  getSchool,
  resetSchool,
  setSchoolImage,
  setSchoolProfile,
} from "./school";

afterEach(resetSchool);

describe("school identity", () => {
  it("starts blank: before the school's own details arrive, no school's name or logo is shown", () => {
    const s = getSchool();
    expect(s.name).toBe("");
    expect(s.logoSrc).toMatch(/^data:image\/svg\+xml/);
    expect(s.signatureSrc).toBeNull();
    expect(letterheadHtml()).not.toContain("THAKUR");
    expect(letterheadHtml()).not.toContain("/logo.jpg");
  });
  it("the first school gets its TVSM details and logo from the server", () => {
    loadTvsmProfile();
    const s = getSchool();
    expect(s.shortName).toBe("TVSM");
    expect(s.logoSrc).toBe("/logo.jpg");
    expect(letterheadHtml()).toContain('src="/logo.jpg"');
  });
  it("a saved profile replaces name, logo and letterhead text", () => {
    setSchoolProfile({
      name: "Aksoft Public School",
      shortName: "APS",
      streetLine: "Bhopal",
      mobiles: [],
    });
    setSchoolImage("logo", "data:image/png;base64,AAAA");
    const html = letterheadHtml();
    expect(html).toContain("Aksoft Public School");
    expect(html).toContain("Bhopal");
    expect(html).toContain("data:image/png;base64,AAAA");
    expect(getSchool().shortName).toBe("APS");
  });
  it("a school that is not the first never shows TVSM's logo: a letter badge until it uploads its own", () => {
    setSchoolProfile({ name: "Sunrise School", builtInLogo: false });
    expect(getSchool().logoSrc).toMatch(/^data:image\/svg\+xml/);
    expect(decodeURIComponent(getSchool().logoSrc)).toContain(">S</text>");
    setSchoolImage("logo", "data:image/png;base64,AAAA");
    expect(getSchool().logoSrc).toBe("data:image/png;base64,AAAA");
  });

  it("removing a picture goes back to the built-in logo", () => {
    loadTvsmProfile();
    setSchoolImage("logo", "data:image/png;base64,AAAA");
    setSchoolImage("logo", null);
    expect(getSchool().logoSrc).toBe("/logo.jpg");
  });
});
