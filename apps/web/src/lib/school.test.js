import { afterEach, describe, expect, it } from 'vitest';
import { letterheadHtml } from './letterhead';
import { getSchool, resetSchool, setSchoolImage, setSchoolProfile } from './school';

afterEach(resetSchool);

describe('school identity', () => {
  it('starts with the built-in TVSM details and logo', () => {
    const s = getSchool();
    expect(s.shortName).toBe('TVSM');
    expect(s.logoSrc).toBe('/logo.jpg');
    expect(s.signatureSrc).toBeNull();
    expect(letterheadHtml()).toContain('src="/logo.jpg"');
  });
  it('a saved profile replaces name, logo and letterhead text', () => {
    setSchoolProfile({ name: 'Aksoft Public School', shortName: 'APS', streetLine: 'Bhopal', mobiles: [] });
    setSchoolImage('logo', 'data:image/png;base64,AAAA');
    const html = letterheadHtml();
    expect(html).toContain('Aksoft Public School');
    expect(html).toContain('Bhopal');
    expect(html).toContain('data:image/png;base64,AAAA');
    expect(getSchool().shortName).toBe('APS');
  });
  it('removing a picture goes back to the built-in logo', () => {
    setSchoolImage('logo', 'data:image/png;base64,AAAA');
    setSchoolImage('logo', null);
    expect(getSchool().logoSrc).toBe('/logo.jpg');
  });
});
