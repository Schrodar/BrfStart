import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../src/lib/security/rate-limit-core.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function loadCore({ now = () => Date.now(), abortSignal = AbortSignal } = {}) {
  const exports = {};
  const imports = { "node:crypto": { createHash }, "node:net": { isIP } };
  vm.runInNewContext(compiled, {
    exports,
    require: (name) => { assert.ok(name in imports, `Unexpected import: ${name}`); return imports[name]; },
    URL,
    Date: { now },
    AbortSignal: abortSignal,
    fetch: () => { throw new Error("No network permitted in tests"); },
  });
  return exports;
}

const env = {
  NODE_ENV: "production",
  RATE_LIMIT_REDIS_REST_URL: "https://redis.example.invalid",
  RATE_LIMIT_REDIS_REST_TOKEN: "test-only-token",
  TRUSTED_CLIENT_IP_HEADER: "x-verified-client-ip",
};
const headers = (ip = "192.0.2.1") => new Headers({ "x-verified-client-ip": ip });
const options = (overrides = {}) => ({
  namespace: "brf-test-production", scope: "login", policy: { perVisitor: 2, total: 4, windowMs: 1000 },
  requestHeaders: headers(), env, ...overrides,
});
const reply = (result) => ({ ok: true, json: async () => ({ result }) });

// Models the remote atomic EVAL contract, NOT an execution of Lua/Redis.
// Two independently loaded modules share this fake service, just as replicas
// share Redis. Real Redis/proxy/deployment validation remains a runbook step.
function fakeRedis(script, now = () => Date.now()) {
  const counters = new Map();
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, init });
    await new Promise((resolve) => setImmediate(resolve));
    const [command, code, keyCount, ...args] = JSON.parse(init.body);
    assert.equal(command, "EVAL"); assert.equal(code, script); assert.equal(keyCount, 2);
    const keys = args.slice(0, keyCount);
    const [windowMs, ...limits] = args.slice(keyCount);
    assert.equal(keys[0].match(/\{[^}]+\}/)[0], keys[1].match(/\{[^}]+\}/)[0]);
    for (const [key, value] of counters) if (value.expiresAt <= now()) counters.delete(key);
    let retry = 0;
    keys.forEach((key, index) => {
      const current = counters.get(key);
      if (current && current.count >= limits[index]) retry = Math.max(retry, current.expiresAt - now());
    });
    if (retry) return reply([0, retry]);
    for (const key of keys) {
      const current = counters.get(key) ?? { count: 0, expiresAt: now() + windowMs };
      current.count++;
      counters.set(key, current);
    }
    return reply([1, 0]);
  };
  return { counters, requests, fetchImpl };
}

test("headers are opt-in, single-address only, canonical and never implicitly XFF", () => {
  const { clientIdentity } = loadCore();
  assert.equal(clientIdentity(new Headers({ "x-forwarded-for": "192.0.2.1", "x-real-ip": "192.0.2.2" })), "unknown");
  assert.equal(clientIdentity(new Headers({ "x-forwarded-for": "192.0.2.1" }), "x-verified-client-ip"), "unknown");
  for (const ip of ["192.0.2.1, 192.0.2.2", "garbage", "192.0.2.1:1234", "fe80::1%eth0", "[2001:db8::1]"]) {
    assert.equal(clientIdentity(headers(ip), "x-verified-client-ip"), "unknown");
  }
  assert.equal(clientIdentity(headers(), "invalid header"), "unknown");
  assert.equal(clientIdentity(headers(), "X-Verified-Client-IP"), "192.0.2.1");
  assert.equal(clientIdentity(headers("2001:0DB8:0000:0000:0000:0000:0000:0001"), "x-verified-client-ip"), "2001:db8::1");
  assert.equal(clientIdentity(headers("::ffff:192.0.2.1"), "x-verified-client-ip"), "192.0.2.1");
});

test("concurrent requests across replicas reserve at most the visitor limit", async () => {
  const a = loadCore(), b = loadCore();
  const redis = fakeRedis(a.RATE_LIMIT_LUA);
  const results = await Promise.all(Array.from({ length: 40 }, (_, i) => (i % 2 ? a : b).reserveSharedRateLimit(options({ fetchImpl: redis.fetchImpl }))));
  assert.equal(results.filter((result) => result.allowed).length, 2);
  assert.equal(results.filter((result) => !result.allowed && result.reason === "limited").length, 38);
  assert.equal(redis.counters.size, 2);
  for (const value of redis.counters.values()) assert.equal(value.count, 2);
});

test("global cap bounds new visitor buckets; rejected reservations do not spend other counters", async () => {
  const core = loadCore(), redis = fakeRedis(core.RATE_LIMIT_LUA);
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) => core.reserveSharedRateLimit(options({ requestHeaders: headers(`192.0.2.${i + 1}`), fetchImpl: redis.fetchImpl }))));
  assert.equal(results.filter((result) => result.allowed).length, 4);
  assert.equal(redis.counters.size, 5);
});

test("namespace and scope isolate budgets while replicas with one namespace share them", async () => {
  const core = loadCore(), redis = fakeRedis(core.RATE_LIMIT_LUA);
  for (let i = 0; i < 2; i++) assert.equal((await core.reserveSharedRateLimit(options({ fetchImpl: redis.fetchImpl }))).allowed, true);
  assert.equal((await core.reserveSharedRateLimit(options({ fetchImpl: redis.fetchImpl }))).allowed, false);
  assert.equal((await core.reserveSharedRateLimit(options({ namespace: "other-tenant", fetchImpl: redis.fetchImpl }))).allowed, true);
  assert.equal((await core.reserveSharedRateLimit(options({ scope: "activation-code", fetchImpl: redis.fetchImpl }))).allowed, true);
});

test("fixed TTL expires at its boundary and rejected requests do not extend it", async () => {
  let now = 10000;
  const core = loadCore(), redis = fakeRedis(core.RATE_LIMIT_LUA, () => now);
  const request = () => core.reserveSharedRateLimit(options({ fetchImpl: redis.fetchImpl }));
  await request(); await request(); now = 10999;
  const denied = await request(); assert.equal(denied.allowed, false); assert.equal(denied.retryAfterSeconds, 1);
  now = 11000; assert.equal((await request()).allowed, true);
});

test("missing/untrusted identities share one safe bucket even with forged XFF values", async () => {
  const core = loadCore(), redis = fakeRedis(core.RATE_LIMIT_LUA);
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => core.reserveSharedRateLimit(options({ requestHeaders: new Headers({ "x-forwarded-for": `192.0.2.${i + 1}` }), fetchImpl: redis.fetchImpl }))));
  assert.equal(results.filter((result) => result.allowed).length, 2);
});

test("Redis request is POST EVAL, uncached, without redirects or raw IP in keys", async () => {
  const core = loadCore();
  let calls = 0;
  const result = await core.reserveSharedRateLimit(options({ fetchImpl: async (url, init) => {
    calls++; assert.equal(String(url), "https://redis.example.invalid/");
    assert.equal(init.method, "POST"); assert.equal(init.cache, "no-store"); assert.equal(init.redirect, "error");
    assert.equal(init.headers.Authorization, "Bearer test-only-token"); assert.ok(init.signal);
    assert.ok(!init.body.includes("192.0.2.1")); assert.ok(!init.body.includes("test-only-token"));
    return reply([1, 0]);
  } }));
  assert.equal(result.allowed, true); assert.equal(calls, 1);
});

test("production fails closed without config even when local fallback flag is present", async () => {
  const core = loadCore();
  for (const config of [{ NODE_ENV: "production" }, { NODE_ENV: "production", RATE_LIMIT_DEV_MEMORY_FALLBACK: "true" }, { NODE_ENV: "test", RATE_LIMIT_DEV_MEMORY_FALLBACK: "true" }]) {
    const result = await core.reserveSharedRateLimit(options({ env: config }));
    assert.equal(result.allowed, false); assert.equal(result.reason, "unavailable");
  }
});

test("invalid namespace/policy/endpoint fail closed before any network call", async () => {
  const core = loadCore();
  const bad = [
    { namespace: "" }, { namespace: "tenant/{evil}" }, { scope: "login:*" },
    { policy: { perVisitor: 0, total: 4, windowMs: 1000 } },
    { policy: { perVisitor: 2, total: 10001, windowMs: 1000 } },
    { policy: { perVisitor: 2, total: 4, windowMs: 86400001 } },
    ...["http://redis.example.invalid", "https://user:pass@redis.example.invalid", "https://redis.example.invalid/set", "https://redis.example.invalid/?token=x"].map((url) => ({ env: { ...env, RATE_LIMIT_REDIS_REST_URL: url } })),
  ];
  for (const override of bad) assert.equal((await core.reserveSharedRateLimit(options({ ...override, fetchImpl: () => assert.fail("Unexpected network") }))).reason, "unavailable");
});

test("malformed Redis replies, HTTP errors, exceptions and invalid JSON fail closed", async () => {
  const core = loadCore();
  const payloads = [null, {}, { error: "private error", result: [1, 0] }, { result: [1] }, { result: [1, 1] }, { result: ["1", 0] }, { result: [0, -1] }, { result: [-1, 0] }, { result: [0, 1001] }];
  for (const payload of payloads) {
    const result = await core.reserveSharedRateLimit(options({ fetchImpl: async () => ({ ok: true, json: async () => payload }) }));
    assert.equal(result.reason, "unavailable");
  }
  for (const fetchImpl of [async () => ({ ok: false }), async () => { throw Error("private network details"); }, async () => ({ ok: true, json: async () => { throw Error("bad JSON"); } })]) {
    assert.equal((await core.reserveSharedRateLimit(options({ fetchImpl }))).reason, "unavailable");
  }
});

test("timeout aborts and never retries a potentially reserved request", async () => {
  let calls = 0;
  const core = loadCore({ abortSignal: { timeout: (ms) => { assert.equal(ms, 2000); return AbortSignal.timeout(10); } } });
  const result = await core.reserveSharedRateLimit(options({ fetchImpl: (_url, init) => new Promise((_resolve, reject) => {
    calls++;
    const hold = setTimeout(() => reject(Error("timeout did not abort")), 100);
    init.signal.addEventListener("abort", () => { clearTimeout(hold); reject(init.signal.reason); }, { once: true });
  }) }));
  assert.equal(result.reason, "unavailable"); assert.equal(calls, 1);
});

test("development memory needs explicit opt-in, expires, and never replaces failed Redis", async () => {
  let now = 5000;
  const core = loadCore({ now: () => now });
  const development = { NODE_ENV: "development", RATE_LIMIT_DEV_MEMORY_FALLBACK: "true" };
  assert.equal((await core.reserveSharedRateLimit(options({ env: { NODE_ENV: "development" } }))).reason, "unavailable");
  assert.equal((await core.reserveSharedRateLimit(options({ env: development }))).allowed, true);
  assert.equal((await core.reserveSharedRateLimit(options({ env: development }))).allowed, true);
  assert.equal((await core.reserveSharedRateLimit(options({ env: development }))).reason, "limited");
  now += 1000;
  assert.equal((await core.reserveSharedRateLimit(options({ env: development }))).allowed, true);
  assert.equal((await core.reserveSharedRateLimit(options({ env: { ...env, ...development }, fetchImpl: async () => { throw Error("offline"); } }))).reason, "unavailable");
});
