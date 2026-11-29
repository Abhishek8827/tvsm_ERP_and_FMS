import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { createLogger } from '../utils/logger.js';

const TENANT = 'tvsm';
const env = loadEnv({ MONGODB_URI: 'mongodb://unused', NODE_ENV: 'test', DEFAULT_TENANT_ID: TENANT });
const as = (t) => ({ Authorization: `Bearer ${t}` });

const sharedUid = { v: null };
function build() {
  sharedUid.v = null;
  const users = new Map(); // `${tenantId}:${uid}` -> user
  const addUser = (tenantId, uid, role, extra = {}) =>
    users.set(`${tenantId}:${uid}`, {
      _id: uid, firebaseUid: uid, email: `${uid}@x.com`, name: uid, role, tenantId, isActive: true, ...extra,
    });
  addUser(TENANT, 'admin', 'admin');
  addUser(TENANT, 'cashier', 'cashier');
  const schools = new Map([[TENANT, { tenantId: TENANT, schoolId: '572078', name: 'TVSM', status: 'active', studentCount: 3, userCount: 2 }]]);
  const profiles = [];
  const audits = [];
  const fbUsers = new Map();
  const claims = {};
  const owner = { _id: 'o1', firebaseUid: 'owner', email: 'owner@x.com', name: 'Owner', isActive: true };
  const platformStore = {
    findOwnerByUid: async (uid) => (uid === 'owner' || uid === sharedUid.v ? owner : null),
    touchOwnerLogin: async () => {},
    schoolStatus: async (t) => schools.get(t)?.status ?? null,
    getSchool: async (t) => schools.get(t) ?? null,
    findBySchoolId: async (id) => [...schools.values()].find((s) => s.schoolId === id) ?? null,
    listSchools: async () => [...schools.values()],
    createSchool: vi.fn(async (d) => {
      const s = { ...d, status: 'active', createdAt: 'now' };
      schools.set(d.tenantId, s);
      return s;
    }),
    createProfile: vi.fn(async (p) => profiles.push(p)),
    setStatus: async (t, { status, reason }) => {
      const s = schools.get(t);
      Object.assign(s, { status, suspendedReason: status === 'suspended' ? reason : undefined });
      return s;
    },
    audit: async (e) => audits.push(e),
    recentAudit: async () => audits,
  };
  const firebaseAuth = {
    createUser: vi.fn(async ({ email }) => {
      if ([...fbUsers.values()].includes(email)) throw Object.assign(new Error('x'), { code: 'auth/email-already-exists' });
      const uid = `fb-${fbUsers.size + 1}`;
      fbUsers.set(uid, email);
      return { uid };
    }),
    setCustomUserClaims: vi.fn(async (uid, c) => (claims[uid] = c)),
    deleteUser: vi.fn(async (uid) => fbUsers.delete(uid)),
    updateUser: vi.fn(async () => {}),
    revokeRefreshTokens: vi.fn(async () => {}),
    getUser: vi.fn(async (uid) => ({ uid, customClaims: claims[uid] ?? { role: 'admin', tenantId: TENANT } })),
  };
  const deps = {
    // tokens are "uid" or "uid@tenant"
    verifyToken: async (t) => {
      const [uid, tenantId] = t.split('@');
      if (uid === 'owner') return { uid, role: 'owner' };
      const role = users.get(`${tenantId ?? TENANT}:${uid}`)?.role ?? 'admin';
      return { uid, role, tenantId: tenantId ?? TENANT };
    },
    sessionStore: { isClosed: async () => false },
    userStore: {
      findByFirebaseUid: async (t, uid) => users.get(`${t}:${uid}`),
      findByEmail: async (t, email) => [...users.values()].find((u) => u.tenantId === t && u.email === email),
      create: vi.fn(async (t, d) => {
        users.set(`${t}:${d.firebaseUid}`, { ...d, _id: d.firebaseUid, tenantId: t });
        return users.get(`${t}:${d.firebaseUid}`);
      }),
      touchLogin: async () => {},
    },
    auditStore: { append: async () => {} },
    schoolStore: { get: async () => null },
    platformStore,
    firebaseAuth,
  };
  return { app: createApp(env, createLogger('silent'), deps), sharedUid, schools, profiles, audits, fbUsers, claims, firebaseAuth, platformStore, deps, addUser };
}
const newSchool = {
  name: 'Sunrise Public School',
  schoolId: 'sps123',
  adminName: 'Mr Admin',
  adminEmail: 'Admin@Sunrise.in',
  password: 'Str0ng-pass-1',
};

describe('Owner panel: who may use it', () => {
  it('the Owner sees the schools; school roles get 403; no token gets 401', async () => {
    const { app } = build();
    const ok = await request(app).get('/api/owner/schools').set(as('owner'));
    expect(ok.status).toBe(200);
    expect(ok.body.rows[0]).toMatchObject({ tenantId: 'tvsm', schoolId: '572078', studentCount: 3 });
    for (const who of ['admin', 'cashier'])
      expect((await request(app).get('/api/owner/schools').set(as(who))).status).toBe(403);
    expect((await request(app).get('/api/owner/schools')).status).toBe(401);
  });
  it('the Owner cannot reach any school data: only /api/owner and /api/auth', async () => {
    const { app } = build();
    for (const path of ['/api/school', '/api/students', '/api/users', '/api/receipts'])
      expect((await request(app).get(path).set(as('owner'))).status).toBe(403);
    expect((await request(app).get('/api/auth/me').set(as('owner'))).body.user).toMatchObject({ role: 'owner', tenantId: null });
  });
  it('a school Admin cannot be turned into an Owner by a role claim: Owner must exist in the platform list', async () => {
    const { app, deps } = build();
    deps.platformStore.findOwnerByUid = async () => null;
    expect((await request(app).get('/api/owner/schools').set(as('owner'))).status).toBe(403);
  });
});

describe('Owner panel: create a school', () => {
  it('creates the school, its own profile (not TVSM), the first Admin with the school claim, and audits it without the password', async () => {
    const { app, schools, profiles, claims, audits, deps } = build();
    const r = await request(app).post('/api/owner/schools').set(as('owner')).send(newSchool);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ tenantId: 's-sps123', schoolId: 'SPS123', name: 'Sunrise Public School', status: 'active' });
    expect(schools.has('s-sps123')).toBe(true);
    expect(profiles[0]).toMatchObject({ tenantId: 's-sps123', name: 'Sunrise Public School', affiliationNo: 'SPS123' });
    expect(claims['fb-1']).toEqual({ role: 'admin', tenantId: 's-sps123' });
    expect(deps.userStore.create).toHaveBeenCalledWith('s-sps123', expect.objectContaining({ role: 'admin', email: 'admin@sunrise.in' }));
    expect(audits[0]).toMatchObject({ action: 'create_school', targetTenantId: 's-sps123' });
    expect(JSON.stringify(audits)).not.toContain('Str0ng');
    expect(JSON.stringify(r.body)).not.toContain('Str0ng');
  });
  it('the new school Admin works inside the new school only', async () => {
    const { app } = build();
    await request(app).post('/api/owner/schools').set(as('owner')).send(newSchool);
    const me = await request(app).get('/api/auth/me').set(as('fb-1@s-sps123'));
    expect(me.body.user).toMatchObject({ role: 'admin', tenantId: 's-sps123' });
    // the same person with TVSM's tenant in the token is not a TVSM user
    expect((await request(app).get('/api/auth/me').set(as('fb-1@tvsm'))).status).toBe(403);
  });
  it('refuses a School ID or email that already exists, and creates nothing', async () => {
    const { app, schools, fbUsers } = build();
    expect((await request(app).post('/api/owner/schools').set(as('owner')).send({ ...newSchool, schoolId: '572078' })).status).toBe(409);
    expect(fbUsers.size).toBe(0);
    await request(app).post('/api/owner/schools').set(as('owner')).send(newSchool);
    const again = await request(app).post('/api/owner/schools').set(as('owner')).send({ ...newSchool, schoolId: 'OTHER1' });
    expect(again.status).toBe(409);
    expect(schools.size).toBe(2);
  });
  it('validates the form and does not leave a sign-in account behind when saving fails', async () => {
    const { app, platformStore, fbUsers, firebaseAuth } = build();
    const bad = await request(app).post('/api/owner/schools').set(as('owner')).send({ ...newSchool, schoolId: 'a b', password: 'short' });
    expect(bad.status).toBe(400);
    platformStore.createProfile.mockRejectedValueOnce(new Error('db down'));
    const r = await request(app).post('/api/owner/schools').set(as('owner')).send(newSchool);
    expect(r.status).toBe(500);
    expect(firebaseAuth.deleteUser).toHaveBeenCalled();
    expect(fbUsers.size).toBe(0);
  });
});

describe('Owner panel: switch a school off and on, reset an Admin', () => {
  it('a switched-off school cannot sign in (403 SCHOOL_SUSPENDED) until it is switched on again; reason is required', async () => {
    const { app, audits } = build();
    const patch = (b) => request(app).patch('/api/owner/schools/tvsm/status').set(as('owner')).send(b);
    expect((await patch({ status: 'suspended' })).status).toBe(400);
    expect((await patch({ status: 'suspended', reason: 'Fees not paid' })).status).toBe(200);
    const blocked = await request(app).get('/api/auth/me').set(as('admin'));
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('SCHOOL_SUSPENDED');
    expect((await patch({ status: 'suspended', reason: 'again' })).status).toBe(409);
    expect((await patch({ status: 'active' })).status).toBe(200);
    expect((await request(app).get('/api/auth/me').set(as('admin'))).status).toBe(200);
    expect(audits.map((a) => a.action)).toEqual(['suspend_school', 'reactivate_school']);
  });
  it("only the Owner may switch; an unknown school is 404", async () => {
    const { app } = build();
    expect((await request(app).patch('/api/owner/schools/tvsm/status').set(as('admin')).send({ status: 'active' })).status).toBe(403);
    expect((await request(app).patch('/api/owner/schools/nope/status').set(as('owner')).send({ status: 'active' })).status).toBe(404);
  });
  it("resets one school Admin's password and signs them out; a non-admin account is refused; password is never audited", async () => {
    const { app, firebaseAuth, audits } = build();
    const url = '/api/owner/schools/tvsm/reset-admin';
    const ok = await request(app).post(url).set(as('owner')).send({ email: 'admin@x.com', password: 'N3w-strong-pass' });
    expect(ok.status).toBe(204);
    expect(firebaseAuth.updateUser).toHaveBeenCalledWith('admin', { password: 'N3w-strong-pass' });
    expect(firebaseAuth.revokeRefreshTokens).toHaveBeenCalledWith('admin');
    expect((await request(app).post(url).set(as('owner')).send({ email: 'cashier@x.com', password: 'N3w-strong-pass' })).status).toBe(404);
    expect(JSON.stringify(audits)).not.toContain('N3w-strong');
  });
});

describe('School ID at sign-in', () => {
  const me = (app, token, id) => {
    const r = request(app).get('/api/auth/me').set(as(token));
    return id === undefined ? r : r.set('X-School-Id', id);
  };
  it("accepts the school's own School ID (any letter case, spaces trimmed) and refuses another school's or a made-up one", async () => {
    const { app } = build();
    expect((await me(app, 'admin', '572078')).status).toBe(200);
    expect((await me(app, 'admin', ' 572078 ')).status).toBe(200);
    for (const wrong of ['999999', '00001', 'SPS123']) {
      const r = await me(app, 'admin', wrong);
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe('WRONG_LOGIN');
      // the message never says which part was wrong
      expect(r.body.error.message).toMatch(/School ID, email or password/);
    }
  });
  it("a new school's Admin signs in with that school's ID, not TVSM's", async () => {
    const { app } = build();
    await request(app).post('/api/owner/schools').set(as('owner')).send(newSchool);
    expect((await me(app, 'fb-1@s-sps123', 'SPS123')).status).toBe(200);
    expect((await me(app, 'fb-1@s-sps123', '572078')).status).toBe(403);
  });
  it('the Owner signs in with 00001 only; no school can take 00001', async () => {
    const { app } = build();
    expect((await me(app, 'owner', '00001')).status).toBe(200);
    expect((await me(app, 'owner', '572078')).status).toBe(403);
    const r = await request(app).post('/api/owner/schools').set(as('owner')).send({ ...newSchool, schoolId: '00001' });
    expect(r.status).toBe(400);
  });
  it('a switched-off school is refused with its own message even with the right School ID', async () => {
    const { app } = build();
    await request(app).patch('/api/owner/schools/tvsm/status').set(as('owner')).send({ status: 'suspended', reason: 'Fees not paid' });
    const r = await me(app, 'admin', '572078');
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('SCHOOL_SUSPENDED');
  });
});

describe('one email, one account: the Owner and a school login can never share', () => {
  it("refuses to reset a school Admin whose sign-in account is also the Owner's, and changes nothing", async () => {
    const { app, firebaseAuth, sharedUid } = build();
    sharedUid.v = 'admin'; // the school Admin's Firebase account is the Owner's account too
    const r = await request(app).post('/api/owner/schools/tvsm/reset-admin').set(as('owner')).send({ email: 'admin@x.com', password: 'N3w-strong-pass' });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('SHARED_ACCOUNT');
    expect(firebaseAuth.updateUser).not.toHaveBeenCalled();
  });
  it('refuses an account whose claims say Owner or another school', async () => {
    const { app, firebaseAuth, claims } = build();
    claims.admin = { role: 'owner' };
    expect((await request(app).post('/api/owner/schools/tvsm/reset-admin').set(as('owner')).send({ email: 'admin@x.com', password: 'N3w-strong-pass' })).status).toBe(409);
    claims.admin = { role: 'admin', tenantId: 'other-school' };
    expect((await request(app).post('/api/owner/schools/tvsm/reset-admin').set(as('owner')).send({ email: 'admin@x.com', password: 'N3w-strong-pass' })).status).toBe(409);
    expect(firebaseAuth.updateUser).not.toHaveBeenCalled();
  });
});
