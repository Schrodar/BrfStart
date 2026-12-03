import assert from "node:assert/strict";
import { createHash, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import * as zod from "zod";

// Testerna transpilerar riktiga funktioner men tillåter endast explicit mockade
// imports. Ingen .env, Prisma-klient, Supabase-klient, server eller nätverks-API
// exponeras för projektkoden. Inga produktionsdata används.
const sourceCache = new Map();
function load(file, allowed, globals = {}) {
  if (!sourceCache.has(file)) {
    sourceCache.set(file, ts.transpileModule(readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText);
  }
  const exports = {};
  const context = {
    exports, module: { exports }, ...globals,
    require(name) {
      assert(Object.hasOwn(allowed, name), `Forbidden import in ${file}: ${name}`);
      return allowed[name];
    },
  };
  runInNewContext(sourceCache.get(file), context, { filename: file, timeout: 5000 });
  return context.module.exports;
}
const policy = load("src/lib/account-policy.ts", {});
const hash = (value) => createHash("sha256").update(value).digest("hex");
const CODE = "ABCDEFGH2345";
const NOW = Date.parse("2026-12-01T10:00:00Z");
const DAY = 86_400_000;
class Clock extends Date {
  constructor(value = NOW) { super(value); }
  static now() { return NOW; }
}
class Redirect extends Error {
  constructor(to) { super(to); this.to = to; }
}
const navigation = { redirect: (to) => { throw new Redirect(to); } };
const fd = (values) => ({ get: (name) => values[name] ?? null });
const forbidden = () => { throw new Error("Unmocked operation forbidden"); };
const redirects = (fn, to) => assert.rejects(fn, (error) => error instanceof Redirect && error.to === to);
const plain = (value) => JSON.parse(JSON.stringify(value));

function fixture() {
  const state = {
    user: { id: "auth-1", email: "admin@example.test" },
    member: { id: "member-1", email: "admin@example.test", role: "admin", status: "approved", canManageListing: false },
    account: null,
    apartment: { id: "apt-1", number: "23", owner: null, ownerMemberId: null, accessCodeHash: hash(CODE), accessCodeCreatedAt: new Date(NOW - DAY) },
    invitation: { id: "invite-1", email: "admin@example.test", role: "admin", resetsPassword: true, tokenHash: hash("invite-token"), usedAt: null, revokedAt: null, expiresAt: new Date(NOW + DAY), fullName: "Admin", apartment: "", canManageListing: false },
    authId: null, authFailure: null, throwAuth: false, memberFailure: false,
    getUserError: null, levelError: null, level: { currentLevel: "aal1", nextLevel: "aal1" },
    factors: [], factorError: null, verifyError: null, verifyElevates: true, enrollmentError: null,
    rate: { allowed: true }, support: null, cookie: null,
    // Codex tester gäller föreningar med strömbrytaren Tvåfaktor för styrelsen.
    features: { adminMfa: true },
    calls: [], mutations: [], doc: { visibility: "board", storagePath: "docs/test.pdf" },
  };
  const record = (name, value) => state.calls.push([name, value]);
  const validCode = (where) => {
    const row = state.apartment;
    if (!row) return false;
    if (where.accessCodeHash !== undefined && where.accessCodeHash !== row.accessCodeHash) return false;
    if (where.accessCodeCreatedAt) {
      if (!row.accessCodeCreatedAt) return false;
      const time = row.accessCodeCreatedAt.getTime();
      if (time <= where.accessCodeCreatedAt.gt.getTime() || time > where.accessCodeCreatedAt.lte.getTime()) return false;
    }
    if (Object.hasOwn(where, "ownerMemberId") && where.ownerMemberId !== row.ownerMemberId) return false;
    if (where.OR && row.owner?.role === "admin") return false;
    return true;
  };
  const validInvitation = (where) => {
    const row = state.invitation;
    return row && (!where.tokenHash || row.tokenHash === where.tokenHash)
      && (!Object.hasOwn(where, "usedAt") || row.usedAt === where.usedAt)
      && (!Object.hasOwn(where, "revokedAt") || row.revokedAt === where.revokedAt)
      && (!where.expiresAt || row.expiresAt > where.expiresAt.gt);
  };
  const db = {
    apartment: {
      findFirst: async ({ where }) => { record("apartment.read", where); return validCode(where) ? structuredClone(state.apartment) : null; },
      updateMany: async ({ where, data }) => {
        record("apartment.compareAndSwap", where);
        state.beforeClaim?.();
        state.beforeClaim = null;
        if (!validCode(where)) return { count: 0 };
        state.mutations.push(["apartment", data]);
        Object.assign(state.apartment, data);
        return { count: 1 };
      },
    },
    member: {
      findFirst: async () => { record("member.read"); return state.account; },
      create: async ({ data }) => {
        if (state.memberFailure) throw new Error("mock DB failure");
        state.mutations.push(["member.create", data]);
        state.account = { id: "member-new", ...data }; return state.account;
      },
      update: async ({ data }) => { state.mutations.push(["member.update", data]); return { ...state.account, ...data }; },
    },
    memberInvitation: {
      findFirst: async ({ where }) => { record("invitation.read", where); return validInvitation(where) ? { ...state.invitation } : null; },
      updateMany: async ({ where, data }) => {
        state.beforeInvitationClaim?.();
        state.beforeInvitationClaim = null;
        if (!validInvitation(where)) return { count: 0 };
        state.mutations.push(["invitation.claim", data]); Object.assign(state.invitation, data); return { count: 1 };
      },
    },
  };
  const adminMutation = async (name, data) => {
    state.mutations.push([name, data]);
    if (state.throwAuth) throw new Error("mock Auth timeout");
    return { error: state.authFailure };
  };
  const adminClient = { auth: { admin: {
    createUser: (data) => adminMutation("auth.create", data),
    updateUserById: (id, data) => adminMutation("auth.password", { id, ...data }),
    deleteUser: forbidden,
    mfa: { deleteFactor: forbidden },
  } } };
  const supabase = { auth: {
    getUser: async () => { record("getUser"); return { data: { user: state.user }, error: state.getUserError }; },
    signInWithPassword: async (data) => { record("signIn", data); return { error: state.authFailure }; },
    signOut: async (options) => { state.mutations.push(["signOut", options]); return { error: state.authFailure }; },
    mfa: {
      listFactors: async () => { record("factors.read"); return { data: { all: state.factors }, error: state.factorError }; },
      getAuthenticatorAssuranceLevel: async () => { record("aal.read"); return { data: state.level, error: state.levelError }; },
      unenroll: async ({ factorId }) => { state.mutations.push(["mfa.unenroll", factorId]); state.factors = state.factors.filter((f) => f.id !== factorId); return { error: null }; },
      enroll: async () => {
        state.mutations.push(["mfa.enroll"]);
        if (state.enrollmentError) return { error: state.enrollmentError, data: null };
        state.factors.push({ id: "new-factor", factor_type: "totp", status: "unverified" });
        return { data: { id: "new-factor", totp: { qr_code: "data:image/svg+xml,mock", secret: "TEST-ONLY-SECRET" } }, error: null };
      },
      challengeAndVerify: async (input) => {
        state.mutations.push(["mfa.verify", input]);
        if (!state.verifyError && state.verifyElevates) state.level = { currentLevel: "aal2", nextLevel: "aal2" };
        return { error: state.verifyError };
      },
    },
  } };
  const clients = { createSupabaseServerClient: async () => supabase };
  const limiter = {
    reserveAttempt: async (scope, account) => {
      record("rate", [scope, account]);
      return state.rate.allowed
        ? { allowed: true, refund: () => record("rate.refund", scope) }
        : { allowed: false, message: "Rate limit" };
    },
  };
  const settings = {
    getSiteSettings: async () => {
      record("settings.read");
      return { terms: { unitNumber: "lägenhetsnummer", unitGenitive: "lägenhetens" }, features: { ...state.features } };
    },
    isEnabled: async (key) => state.features[key],
  };
  const authData = {
    getMemberByEmail: async () => { record("membership.read"); return state.member; },
    getOwnedApartmentNumber: async () => "23",
    getLoginEmailForApartment: async () => "lgh-apt-1@konto.invalid",
    getDocumentForDownload: async () => state.doc,
  };
  const auth = load("src/lib/auth.ts", {
    react: { cache: (fn) => fn }, "next/navigation": navigation,
    "next/headers": { cookies: async () => ({ get: () => state.cookie ? { value: state.cookie } : null }) },
    "@/lib/data": authData, "@/lib/data/support": { SUPPORT_COOKIE: "support", getActiveSupportSession: async () => state.support },
    "@/lib/support-log": { markSupportRequest: (actor) => state.mutations.push(["support.context", actor]) },
    "@/lib/supabase/server": clients, "@/lib/account-policy": policy, "@/lib/site-settings": settings,
  });
  const dataDependencies = {
    "@/lib/tenant": { getTenantDb: async () => { record("tenant.read"); return { db, associationId: "tenant-1" }; } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => adminClient },
    "./auth-users": { findAuthUserId: async () => { record("authId.read"); return state.authId; } },
    "@/lib/account-policy": policy,
  };
  const codes = load("src/lib/data/access-codes.ts", {
    ...dataDependencies, "node:crypto": { createHash, randomInt }, "@prisma/client": { Prisma: { PrismaClientKnownRequestError: class extends Error {} } },
    "@/lib/numbering": { compareApartmentNumbers: forbidden }, "@/config/terms": { unitName: (_terms, number) => `Apartment ${number}` },
    "@/lib/site-settings": settings, "./apartments": { releaseApartment: forbidden },
  }, { Date: Clock });
  const invitations = load("src/lib/data/invitations.ts", {
    ...dataDependencies, "node:crypto": { createHash },
    "@/lib/supabase/password-check": { knowsPassword: async () => !state.authFailure },
  }, { Date: Clock });
  const mfa = load("src/app/(site)/tvafaktor/actions.ts", {
    "next/navigation": navigation, "@/lib/auth": auth, "@/lib/rate-limit": limiter,
    "@/lib/supabase/server": clients, "@/lib/site-settings": settings,
  });
  const login = load("src/lib/actions/auth.ts", {
    "next/navigation": navigation, zod, "@/lib/data": authData, "@/lib/site-settings": settings,
    "@/lib/utils": { safeNextPath: () => null }, "@/lib/supabase/server": clients, "@/lib/account-policy": policy, "@/lib/rate-limit": limiter,
  });
  const activation = load("src/app/(site)/aktivera/actions.ts", {
    "next/navigation": navigation, zod, "@/lib/data": { ...codes, ...invitations },
    "@/lib/supabase/server": clients, "@/lib/rate-limit": limiter, "@/lib/site-settings": settings,
  });
  class Response {
    constructor(body, options) { this.body = body; this.status = options.status; }
    static redirect(url) { return { status: 307, url }; }
  }
  const documents = load("src/app/(site)/dokument/[id]/ladda-ner/route.ts", {
    "next/server": { NextResponse: Response }, "@/lib/auth": auth, "@/lib/data": authData,
    "@/lib/storage": { BUCKET_DOCUMENTS: "documents", getSignedUrl: async () => { record("storage.sign"); return "https://example.test/signed"; } },
  });
  return { state, codes, invitations, auth, mfa, login, activation, documents };
}

test("concurrent redemption consumes one code and creates only one identity", async () => {
  const { state, codes } = fixture();
  const results = await Promise.all([codes.redeemAccessCode(CODE, "new-password"), codes.redeemAccessCode(CODE, "other-password")]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.equal(state.mutations.filter(([name]) => name === "auth.create").length, 1);
  assert.equal(state.apartment.accessCodeHash, null);
  assert.equal((await codes.redeemAccessCode(CODE, "replay-password")).ok, false);
});

for (const age of [14 * DAY, 15 * DAY, null, -DAY]) {
  test(`expired/missing/future creation time is rejected (${age})`, async () => {
    const { state, codes } = fixture();
    state.apartment.accessCodeCreatedAt = age === null ? null : new Date(NOW - age);
    assert.equal((await codes.redeemAccessCode(CODE, "new-password")).ok, false);
    assert.equal(state.mutations.length, 0);
  });
}

test("code rotated between read and claim cannot reset password", async () => {
  const { state, codes } = fixture();
  state.beforeClaim = () => { state.apartment.accessCodeHash = hash("REPLACEMENT"); };
  assert.equal((await codes.redeemAccessCode(CODE, "new-password")).ok, false);
  assert.equal(state.mutations.length, 0);
});

for (const kind of ["error", "timeout", "database"]) {
  test(`consumed code stays consumed after ${kind}; no user is deleted`, async () => {
    const { state, codes } = fixture();
    if (kind === "error") state.authFailure = { message: "mock failure" };
    if (kind === "timeout") state.throwAuth = true;
    if (kind === "database") state.memberFailure = true;
    const result = await codes.redeemAccessCode(CODE, "new-password");
    assert.equal(result.ok, false);
    assert.match(result.error, /förbrukad/);
    assert.equal(state.apartment.accessCodeHash, null);
    assert.equal((await codes.redeemAccessCode(CODE, "retry-password")).ok, false);
    assert.equal(state.mutations.filter(([name]) => name.startsWith("auth.")).length, 1);
  });
}

for (const role of ["admin", "member"]) {
  test(`hushållskod cannot take over ${role === "admin" ? "admin" : "another personal"} account`, async () => {
    const { state, codes } = fixture();
    state.apartment.owner = { id: "personal-owner", role, email: "personal@example.test" };
    state.apartment.ownerMemberId = "personal-owner";
    assert.equal((await codes.redeemAccessCode(CODE, "new-password")).ok, false);
    assert.equal(state.mutations.length, 0);
  });
}

test("stored admin membership blocks reset even when apartment owner relation is absent", async () => {
  const { state, codes } = fixture();
  state.account = { id: "legacy-admin", role: "admin", status: "approved" };
  assert.equal((await codes.redeemAccessCode(CODE, "new-password")).ok, false);
  assert.equal(state.mutations.length, 0);
});

test("ordinary recovery updates existing identity instead of deleting it", async () => {
  const { state, codes } = fixture();
  state.account = { id: "member-old", role: "member", status: "approved" };
  state.apartment.owner = { ...state.account };
  state.apartment.ownerMemberId = state.account.id;
  state.authId = "auth-existing";
  assert.equal((await codes.redeemAccessCode(CODE, "new-password")).ok, true);
  assert.deepEqual(plain(state.mutations.filter(([name]) => name.startsWith("auth."))), [["auth.password", { id: "auth-existing", password: "new-password" }]]);
});

test("personal invitation rejects household identity before Auth or claim", async () => {
  const { state, invitations } = fixture();
  state.invitation.email = "LGH-APT-1@KONTO.INVALID";
  assert.equal(await invitations.getActivation("invite-token"), null);
  assert.equal((await invitations.redeemInvitation("invite-token", { fullName: "Admin", apartment: "", password: "new-password" })).ok, false);
  assert.equal(state.mutations.length, 0);
});

test("concurrent personal reset uses one invitation; MFA is never removed", async () => {
  const { state, invitations } = fixture();
  state.authId = "personal-auth";
  state.account = { id: "member-1" };
  const input = { fullName: "Admin", apartment: "", password: "new-password" };
  const results = await Promise.all([invitations.redeemInvitation("invite-token", input), invitations.redeemInvitation("invite-token", input)]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.equal(state.mutations.filter(([name]) => name === "auth.password").length, 1);
  assert(state.invitation.usedAt);
});

test("invitation revoked after read cannot be claimed", async () => {
  const { state, invitations } = fixture();
  state.beforeInvitationClaim = () => { state.invitation.revokedAt = new Date(NOW); };
  assert.equal((await invitations.redeemInvitation("invite-token", { fullName: "Admin", apartment: "", password: "new-password" })).ok, false);
  assert.equal(state.mutations.length, 0);
});

test("invitation Auth timeout fails closed without reopening token", async () => {
  const { state, invitations } = fixture(); state.throwAuth = true;
  const input = { fullName: "Admin", apartment: "", password: "new-password" };
  assert.equal((await invitations.redeemInvitation("invite-token", input)).ok, false);
  assert(state.invitation.usedAt);
  assert.equal((await invitations.redeemInvitation("invite-token", input)).ok, false);
  assert.equal(state.mutations.filter(([name]) => name.startsWith("auth.")).length, 1);
});

test("household stored admin role has member access everywhere", async () => {
  const { state, auth, documents } = fixture();
  state.member.email = state.user.email = "lgh-apt-1@konto.invalid";
  state.level = { currentLevel: "aal2", nextLevel: "aal2" };
  assert.equal((await auth.getCurrentUser()).role, "member");
  await redirects(() => auth.requireAdmin(), "/medlem");
  assert.equal((await documents.GET({}, { params: Promise.resolve({ id: "board-doc" }) })).status, 404);
  assert.equal(state.calls.filter(([name]) => name === "storage.sign").length, 0);
});

for (const condition of ["anonymous", "rejected", "aal1", "stale-factor", "auth-error", "aal-error"]) {
  test(`admin access fails closed for ${condition}`, async () => {
    const { state, auth, documents } = fixture();
    if (condition === "anonymous") state.user = null;
    if (condition === "rejected") state.member.status = "rejected";
    if (condition === "stale-factor") state.level = { currentLevel: "aal2", nextLevel: "aal1" };
    if (condition === "auth-error") state.getUserError = { message: "invalid session" };
    if (condition === "aal-error") { state.level = { currentLevel: "aal2", nextLevel: "aal2" }; state.levelError = { message: "unavailable" }; }
    await assert.rejects(() => auth.requireAdmin(), (error) => error instanceof Redirect);
    assert.equal((await documents.GET({}, { params: Promise.resolve({ id: "board-doc" }) })).status, 404);
    assert.equal(state.mutations.length, 0);
    assert.equal(state.calls.filter(([name]) => name === "storage.sign").length, 0);
  });
}

test("approved personal admin with AAL2 can access admin and board document", async () => {
  const { state, auth, documents } = fixture(); state.level = { currentLevel: "aal2", nextLevel: "aal2" };
  state.factors = [{ id: "verified", factor_type: "totp", status: "verified" }];
  assert.equal((await auth.requireAdmin()).id, "member-1");
  assert.equal((await documents.GET({}, { params: Promise.resolve({ id: "board-doc" }) })).status, 307);
});

test("stale AAL2 JWT without a server-confirmed factor cannot authorize admin", async () => {
  const { state, auth } = fixture();
  state.level = { currentLevel: "aal2", nextLevel: "aal2" };
  await redirects(() => auth.requireAdmin(), "/tvafaktor");
  state.factors = [{ id: "unverified", factor_type: "totp", status: "unverified" }];
  assert.equal(await auth.hasAdminMfa(), false);
  state.factors = [{ id: "verified", factor_type: "totp", status: "verified" }];
  state.factorError = { message: "Auth unavailable" };
  assert.equal(await auth.hasAdminMfa(), false);
});

test("verified support session remains independently authorized and audited", async () => {
  const { state, auth } = fixture(); state.user = null; state.cookie = "mock-cookie";
  state.support = { id: "support-1", platformAdminId: "platform-1", adminEmail: "support@example.test", adminName: "Support" };
  assert.equal((await auth.requireAdmin()).id, "support:support-1");
  assert.equal(state.mutations[0][0], "support.context");
});

for (const type of ["anonymous", "member", "rejected", "household"]) {
  test(`MFA enrollment rejects ${type} before factor APIs`, async () => {
    const { state, mfa } = fixture();
    if (type === "anonymous") state.user = null;
    if (type === "member") state.member.role = "member";
    if (type === "rejected") state.member.status = "rejected";
    if (type === "household") state.member.email = "lgh-apt-1@konto.invalid";
    await assert.rejects(() => mfa.prepareMfaAction(), (error) => error instanceof Redirect);
    assert.equal(state.mutations.length, 0);
    assert.equal(state.calls.filter(([name]) => name === "factors.read").length, 0);
  });
}

test("MFA first enrollment removes only unfinished TOTP and returns setup", async () => {
  const { state, mfa } = fixture(); state.factors = [{ id: "unfinished", factor_type: "totp", status: "unverified" }];
  const setup = await mfa.prepareMfaAction();
  assert.equal(setup.factors[0].id, "new-factor");
  assert(setup.qr && setup.secret);
  assert.deepEqual(plain(state.mutations), [["mfa.unenroll", "unfinished"], ["mfa.enroll"]]);
});

test("existing verified factor is challenged without replacement", async () => {
  const { state, mfa } = fixture(); state.factors = [{ id: "verified", factor_type: "totp", status: "verified" }];
  assert.equal((await mfa.prepareMfaAction()).factors[0].id, "verified");
  assert.equal(state.mutations.length, 0);
  await redirects(() => mfa.verifyMfaAction({}, fd({ factorId: "verified", code: "123456" })), "/admin");
});

test("MFA verification rejects foreign or unfinished factors when verified factor exists", async () => {
  const { state, mfa } = fixture();
  state.factors = [{ id: "verified", factor_type: "totp", status: "verified" }, { id: "unfinished", factor_type: "totp", status: "unverified" }];
  assert((await mfa.verifyMfaAction({}, fd({ factorId: "foreign", code: "123456" }))).error);
  assert((await mfa.verifyMfaAction({}, fd({ factorId: "unfinished", code: "123456" }))).error);
  assert.equal(state.mutations.length, 0);
});

test("MFA failure and missing AAL2 cannot enter admin; logout remains usable", async () => {
  const { state, mfa } = fixture(); state.factors = [{ id: "verified", factor_type: "totp", status: "verified" }];
  state.verifyError = { message: "wrong code" };
  assert((await mfa.verifyMfaAction({}, fd({ factorId: "verified", code: "123456" }))).error);
  state.verifyError = null; state.verifyElevates = false;
  assert((await mfa.verifyMfaAction({}, fd({ factorId: "verified", code: "123456" }))).error);
  await redirects(() => mfa.logoutMfaAction(), "/logga-in");
  assert.deepEqual(plain(state.mutations.at(-1)), ["signOut", { scope: "local" }]);
});

const rateCalls = (state) => state.calls.filter(([name]) => name.startsWith("rate"));

test("login: a blocked account stops before Auth", async () => {
  const { state, login } = fixture(); state.rate = { allowed: false };
  assert.equal((await login.loginAction({}, fd({ identifier: "admin@example.test", password: "password" }))).error, "Rate limit");
  assert.deepEqual(state.calls.map(([name]) => name), ["settings.read", "rate"]);
  assert.deepEqual(rateCalls(state), [["rate", ["login", "admin@example.test"]]]);
  assert.equal(state.mutations.length, 0);
});

test("login counts on the account and refunds only a correct password", async () => {
  const { state, login } = fixture();
  state.authFailure = { message: "Invalid login credentials" };
  assert((await login.loginAction({}, fd({ identifier: "23", password: "wrong" }))).error);
  assert.deepEqual(rateCalls(state), [["rate", ["login", "lgh-apt-1@konto.invalid"]]]);
  state.authFailure = null; state.calls = [];
  await redirects(() => login.loginAction({}, fd({ identifier: "admin@example.test", password: "right" })), "/tvafaktor");
  assert.deepEqual(rateCalls(state).map(([name]) => name), ["rate", "rate.refund"]);
});

test("MFA verify: a blocked account stops before the factor APIs", async () => {
  const { state, mfa } = fixture(); state.rate = { allowed: false };
  state.factors = [{ id: "verified", factor_type: "totp", status: "verified" }];
  assert.equal((await mfa.verifyMfaAction({}, fd({ factorId: "verified", code: "123456" }))).error, "Rate limit");
  assert.deepEqual(rateCalls(state), [["rate", ["mfa", "member-1"]]]);
  assert.equal(state.calls.filter(([name]) => name === "factors.read").length, 0);
  assert.equal(state.mutations.length, 0);
});

test("MFA counts a wrong code and refunds a right one", async () => {
  const { state, mfa } = fixture(); state.factors = [{ id: "verified", factor_type: "totp", status: "verified" }];
  state.verifyError = { message: "wrong code" };
  assert((await mfa.verifyMfaAction({}, fd({ factorId: "verified", code: "123456" }))).error);
  assert.equal(state.calls.filter(([name]) => name === "rate.refund").length, 0);
  state.verifyError = null;
  await redirects(() => mfa.verifyMfaAction({}, fd({ factorId: "verified", code: "123456" })), "/admin");
  assert.equal(state.calls.filter(([name]) => name === "rate.refund").length, 1);
});

test("MFA enrollment is not limited", async () => {
  const { state, mfa } = fixture(); state.rate = { allowed: false };
  assert((await mfa.prepareMfaAction()).qr);
  assert.equal(rateCalls(state).length, 0);
});

test("activation with the letter code or a new-password invitation is not limited", async () => {
  const { state, activation } = fixture(); state.rate = { allowed: false };
  await redirects(() => activation.activateWithCodeAction({}, fd({ code: CODE, password: "new-password", confirm: "new-password" })), "/medlem");
  await redirects(() => activation.activateAction({}, fd({ token: "invite-token", fullName: "Admin", password: "new-password", confirm: "new-password" })), "/tvafaktor");
  assert.equal(rateCalls(state).length, 0);
});

test("an invitation to an existing account limits its password check on that account", async () => {
  const { state, activation } = fixture(); state.authId = "personal-auth"; state.invitation.resetsPassword = false;
  state.rate = { allowed: false };
  assert.equal((await activation.activateAction({}, fd({ token: "invite-token", fullName: "Admin", password: "existing" }))).error, "Rate limit");
  assert.deepEqual(rateCalls(state), [["rate", ["login", "admin@example.test"]]]);
  assert.equal(state.mutations.length, 0);
  state.rate = { allowed: true }; state.calls = [];
  await redirects(() => activation.activateAction({}, fd({ token: "invite-token", fullName: "Admin", password: "existing" })), "/tvafaktor");
  assert.deepEqual(rateCalls(state).map(([name]) => name), ["rate", "rate.refund"]);
});

test("without the MFA switch an approved admin opens admin and board documents", async () => {
  const { state, auth, documents } = fixture(); state.features.adminMfa = false;
  assert.equal((await auth.requireAdmin()).id, "member-1");
  assert.equal((await documents.GET({}, { params: Promise.resolve({ id: "board-doc" }) })).status, 307);
  assert.equal(state.calls.filter(([name]) => name === "aal.read").length, 0);
});

test("without the MFA switch login, activation and the MFA actions lead straight to admin", async () => {
  const { state, login, activation, mfa } = fixture(); state.features.adminMfa = false;
  await redirects(() => login.loginAction({}, fd({ identifier: "admin@example.test", password: "password" })), "/admin");
  await redirects(() => activation.activateAction({}, fd({ token: "invite-token", fullName: "Admin", password: "new-password", confirm: "new-password" })), "/admin");
  await redirects(() => mfa.prepareMfaAction(), "/admin");
  await redirects(() => mfa.verifyMfaAction({}, fd({ factorId: "verified", code: "123456" })), "/admin");
  assert.equal(state.mutations.filter(([name]) => name.startsWith("mfa.")).length, 0);
});

test("without the MFA switch household and rejected accounts still get no admin", async () => {
  const { state, auth } = fixture(); state.features.adminMfa = false;
  state.member.email = state.user.email = "lgh-apt-1@konto.invalid";
  await redirects(() => auth.requireAdmin(), "/medlem");
  const other = fixture(); other.state.features.adminMfa = false; other.state.member.status = "rejected";
  await redirects(() => other.auth.requireAdmin(), "/medlem");
});

test("login sends personal admins to MFA and household admins to member area", async () => {
  const { state, login } = fixture();
  await redirects(() => login.loginAction({}, fd({ identifier: "admin@example.test", password: "password" })), "/tvafaktor");
  state.member.email = "lgh-apt-1@konto.invalid";
  await redirects(() => login.loginAction({}, fd({ identifier: "23", password: "password" })), "/medlem");
});
