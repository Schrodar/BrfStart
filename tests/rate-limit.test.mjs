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
// Inslaget i en funktion, så att samma kontext kan ladda modulen flera gånger.
const wrapped = `(function (exports, require) {\n${compiled}\n})`;
const imports = { "node:crypto": { createHash }, "node:net": { isIP } };
const fakeRequire = (name) => { assert.ok(name in imports, `Unexpected import: ${name}`); return imports[name]; };

/** En ny kontext är en ny process med eget minne. Samma kontext = samma process.
 * Klockan står still om testet inte flyttar den, så att inget går ut av sig självt. */
function loadCore({ now = () => 1_000_000, context } = {}) {
  const ctx = context ?? vm.createContext({
    URL,
    Date: { now },
    fetch: () => { throw new Error("No network permitted in tests"); },
  });
  const exports = {};
  vm.runInContext(wrapped, ctx)(exports, fakeRequire);
  return { ...exports, context: ctx };
}

const storeOf = (core) =>
  vm.runInContext('globalThis[Symbol.for("brfstart.attempt-counters")] ?? new Map()', core.context);
const sha = (value) => createHash("sha256").update(value).digest("hex");
const policy = { perAccount: 3, perVisitor: 5, windowMs: 1000 };
const attempt = (core, account, visitor = "unknown") =>
  core.reserveAttempt({ scope: "login", account, visitor, policy });
const headers = (ip = "192.0.2.1") => new Headers({ "x-verified-client-ip": ip });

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

test("failures are limited per account; other accounts and spellings of the same one are handled", () => {
  const core = loadCore();
  for (let i = 0; i < 3; i++) assert.equal(attempt(core, "styrelsen@example.test").allowed, true);
  const denied = attempt(core, "styrelsen@example.test");
  assert.equal(denied.allowed, false);
  assert.equal(denied.retryAfterSeconds, 1);
  assert.equal(attempt(core, "  Styrelsen@Example.TEST ").allowed, false);
  assert.equal(attempt(core, "granne@example.test").allowed, true);
});

test("successful attempts are refunded, so many logins never block the association", () => {
  const core = loadCore();
  for (let i = 0; i < 50; i++) {
    const result = attempt(core, `lgh-${i}@konto.invalid`);
    assert.equal(result.allowed, true);
    core.refundAttempt(result.keys);
  }
  for (let i = 0; i < 20; i++) {
    const result = attempt(core, "admin@example.test");
    assert.equal(result.allowed, true);
    core.refundAttempt(result.keys);
  }
  assert.equal(storeOf(core).size, 0);
});

test("only failures remain after a success", () => {
  const core = loadCore();
  attempt(core, "admin@example.test");
  attempt(core, "admin@example.test");
  const success = attempt(core, "admin@example.test");
  core.refundAttempt(success.keys);
  assert.equal(attempt(core, "admin@example.test").allowed, true);
  assert.equal(attempt(core, "admin@example.test").allowed, false);
});

test("visitors without a trusted address never share one bucket", () => {
  const core = loadCore();
  for (let i = 0; i < 20; i++) assert.equal(attempt(core, `lgh-${i}@konto.invalid`).allowed, true);
  assert.equal(storeOf(core).size, 20);
  assert.ok([...storeOf(core).keys()].every((key) => key.includes(":account:")));
  // Utan konto och utan betrodd adress finns inget att räkna på.
  assert.deepEqual([...attempt(core, null).keys], []);
});

test("a trusted visitor address stops one visitor trying many accounts", () => {
  const core = loadCore();
  for (let i = 0; i < 5; i++) assert.equal(attempt(core, `lgh-${i}@konto.invalid`, "192.0.2.1").allowed, true);
  assert.equal(attempt(core, "lgh-99@konto.invalid", "192.0.2.1").allowed, false);
  assert.equal(attempt(core, null, "192.0.2.1").allowed, false);
  // Den nekade skapade ingen räknare för kontot.
  assert.ok(![...storeOf(core).keys()].some((key) => key.endsWith(sha("lgh-99@konto.invalid"))));
  assert.equal(attempt(core, "lgh-99@konto.invalid", "192.0.2.2").allowed, true);
});

test("the window is fixed from the first failure and denied attempts do not extend it", () => {
  let now = 10_000;
  const core = loadCore({ now: () => now });
  for (let i = 0; i < 3; i++) attempt(core, "admin@example.test");
  now = 10_999;
  const denied = attempt(core, "admin@example.test");
  assert.equal(denied.allowed, false);
  assert.equal(denied.retryAfterSeconds, 1);
  now = 11_000;
  assert.equal(attempt(core, "admin@example.test").allowed, true);
});

test("concurrent attempts never pass the limit", async () => {
  const core = loadCore();
  const results = await Promise.all(Array.from({ length: 40 }, async () => attempt(core, "admin@example.test")));
  assert.equal(results.filter((result) => result.allowed).length, 3);
});

test("two copies of the module in one process share the counters", () => {
  const first = loadCore();
  const second = loadCore({ context: first.context });
  for (let i = 0; i < 3; i++) assert.equal(attempt(i % 2 ? first : second, "admin@example.test").allowed, true);
  assert.equal(attempt(first, "admin@example.test").allowed, false);
  assert.equal(attempt(second, "admin@example.test").allowed, false);
});

test("keys hold hashes, never the email or the IP address", () => {
  const core = loadCore();
  const result = attempt(core, "admin@example.test", "192.0.2.1");
  assert.equal(result.keys.length, 2);
  for (const key of result.keys) {
    assert.ok(!key.includes("admin@"));
    assert.ok(!key.includes("192.0.2.1"));
  }
});

test("filling the memory with made-up accounts keeps the counter of an account under attack", () => {
  const core = loadCore();
  for (let i = 0; i < 3; i++) attempt(core, "target@example.test");
  for (let i = 0; i < core.MAX_COUNTERS + 10; i++) attempt(core, `fake-${i}@example.test`);
  assert.ok(storeOf(core).size <= core.MAX_COUNTERS);
  assert.equal(attempt(core, "target@example.test").allowed, false);
});

test("a refund after the window ended removes the counter", () => {
  let now = 0;
  const core = loadCore({ now: () => now });
  const result = attempt(core, "admin@example.test");
  now = 5_000;
  core.refundAttempt(result.keys);
  assert.equal(storeOf(core).size, 0);
});

test("invalid scope or policy throws instead of guessing", () => {
  const core = loadCore();
  const base = { scope: "login", account: "a@example.test", visitor: "unknown", policy };
  for (const bad of [
    { scope: "login:*" },
    { policy: { ...policy, perAccount: 0 } },
    { policy: { ...policy, perVisitor: 1.5 } },
    { policy: { ...policy, windowMs: 999 } },
    { policy: { ...policy, windowMs: 86_400_001 } },
  ]) {
    assert.throws(() => core.reserveAttempt({ ...base, ...bad }));
  }
});
