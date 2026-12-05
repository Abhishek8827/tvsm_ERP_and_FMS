import { SCHOOL } from "@erp/shared";
import { setSchoolProfile } from "../lib/school";

/** What the server sends for the first school (TVSM): used by tests that print its letterhead. */
export const loadTvsmProfile = () =>
  setSchoolProfile({
    name: SCHOOL.name,
    shortName: "TVSM",
    addressLine: SCHOOL.addressLine,
    streetLine: SCHOOL.streetLine,
    societyLine: SCHOOL.societyLine,
    registrationNo: SCHOOL.registrationNo,
    affiliationNo: SCHOOL.affiliationNo,
    schoolCode: SCHOOL.schoolCode,
    email: SCHOOL.email,
    mobiles: [...SCHOOL.mobiles],
    builtInLogo: true,
  });
