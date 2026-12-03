import { createHash } from "node:crypto";
import { isIP } from "node:net";

export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; reason: "limited" | "unavailable"; retryAfterSeconds: number };

type Policy = { perVisitor: number; total: number; windowMs: number };
type Environment = {
  NODE_ENV?: string;
  RATE_LIMIT_REDIS_REST_URL?: string;
  RATE_LIMIT_REDIS_REST_TOKEN?: string;
  TRUSTED_CLIENT_IP_HEADER?: string;
  RATE_LIMIT_DEV_MEMORY_FALLBACK?: string;
};

/**
 * One EVAL checks and reserves BOTH counters. No work starts on a separate
 * check-then-increment, and denied requests never create visitor keys.
 * All KEYS share a Redis Cluster hash tag. ARGV contains only fixed policy.
 */
export const RATE_LIMIT_LUA = `
local window = tonumber(ARGV[1])
local retry = 0
for i, key in ipairs(KEYS) do
  local raw = redis.call('GET', key)
  if raw then
    local count = tonumber(raw)
    local ttl = redis.call('PTTL', key)
    if not count or count < 0 or count ~= math.floor(count) or ttl < 0 then
      return {-1, 0}
    end
    if count >= tonumber(ARGV[i + 1]) then
      retry = math.max(retry, math.max(ttl, 1))
    end
  end
end
if retry > 0 then return {0, retry} end
for _, key in ipairs(KEYS) do
  local count = redis.call('INCR', key)
  if count == 1 then redis.call('PEXPIRE', key, window) end
end
return {1, 0}
`;

const unavailable = (): RateLimitResult => ({
  allowed: false,
  reason: "unavailable",
  retryAfterSeconds: 60,
});

/**
 * Opt-in only: the trusted edge must REMOVE the incoming header and SET one
 * address, and direct access to the app must be blocked. Never trust an XFF
 * chain or fall back to another client-supplied header.
 */
export function clientIdentity(
  requestHeaders: Pick<Headers, "get">,
  configuredHeader: string | undefined,
): string {
  if (!configuredHeader || !/^[a-z0-9][a-z0-9-]{0,62}$/i.test(configuredHeader)) return "unknown";
  const raw = requestHeaders.get(configuredHeader)?.trim();
  if (!raw || raw.length > 64 || raw.includes("%")) return "unknown";
  const kind = isIP(raw);
  if (kind === 4) return raw;
  if (kind !== 6) return "unknown";
  // Canonical compression prevents alternate spellings from making buckets.
  // IPv4-mapped IPv6 shares its IPv4 bucket.
  const canonical = new URL(`http://[${raw}]/`).hostname.slice(1, -1);
  const mapped = /^::ffff:([a-f0-9]{1,4}):([a-f0-9]{1,4})$/.exec(canonical);
  if (!mapped) return canonical;
  const high = Number.parseInt(mapped[1], 16);
  const low = Number.parseInt(mapped[2], 16);
  return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
}

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const devCounters = new Map<string, { count: number; expiresAt: number }>();
const MAX_DEV_KEYS = 5_000;

function reserveDevelopment(keys: string[], limits: number[], windowMs: number): RateLimitResult {
  const now = Date.now();
  for (const [key, counter] of devCounters) {
    if (counter.expiresAt <= now) devCounters.delete(key);
  }
  let retryMs = 0;
  keys.forEach((key, index) => {
    const counter = devCounters.get(key);
    if (counter && counter.count >= limits[index]) retryMs = Math.max(retryMs, counter.expiresAt - now);
  });
  if (retryMs) return { allowed: false, reason: "limited", retryAfterSeconds: Math.ceil(retryMs / 1000) };
  if (devCounters.size + keys.filter((key) => !devCounters.has(key)).length > MAX_DEV_KEYS) return unavailable();
  keys.forEach((key) => {
    const counter = devCounters.get(key) ?? { count: 0, expiresAt: now + windowMs };
    counter.count++;
    devCounters.set(key, counter);
  });
  return { allowed: true };
}

export async function reserveSharedRateLimit({
  namespace, scope, policy, requestHeaders, env, fetchImpl = fetch,
}: {
  namespace: string;
  scope: string;
  policy: Policy;
  requestHeaders: Pick<Headers, "get">;
  env: Environment;
  fetchImpl?: typeof fetch;
}): Promise<RateLimitResult> {
  // These values come from server code/configuration, never action arguments.
  if (!/^[a-z0-9][a-z0-9:_-]{0,95}$/i.test(namespace) ||
      !/^[a-z0-9][a-z0-9-]{0,47}$/.test(scope) || !policy ||
      !Number.isSafeInteger(policy.perVisitor) || policy.perVisitor < 1 ||
      !Number.isSafeInteger(policy.total) || policy.total < policy.perVisitor || policy.total > 10_000 ||
      !Number.isSafeInteger(policy.windowMs) || policy.windowMs < 1_000 || policy.windowMs > 86_400_000) {
    return unavailable();
  }
  const base = `rl:v1:{${digest(namespace)}}:${scope}`;
  const keys = [`${base}:all`, `${base}:visitor:${digest(clientIdentity(requestHeaders, env.TRUSTED_CLIENT_IP_HEADER))}`];
  const limits = [policy.total, policy.perVisitor];
  const endpoint = env.RATE_LIMIT_REDIS_REST_URL;
  const token = env.RATE_LIMIT_REDIS_REST_TOKEN;

  // Local-only opt-in. A configured but failing Redis NEVER silently switches
  // backends, even in development.
  if (!endpoint && !token && env.NODE_ENV === "development" && env.RATE_LIMIT_DEV_MEMORY_FALLBACK === "true") {
    return reserveDevelopment(keys, limits, policy.windowMs);
  }
  if (!endpoint || !token || !token.trim() || /[\r\n]/.test(token)) return unavailable();
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
      return unavailable();
    }
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["EVAL", RATE_LIMIT_LUA, keys.length, ...keys, policy.windowMs, ...limits]),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return unavailable();
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== "object" || !("result" in payload) || "error" in payload) return unavailable();
    const result = payload.result;
    if (!Array.isArray(result) || result.length !== 2 || !Number.isSafeInteger(result[1])) return unavailable();
    if (result[0] === 1 && result[1] === 0) return { allowed: true };
    if (result[0] === 0 && result[1] > 0 && result[1] <= policy.windowMs) {
      return { allowed: false, reason: "limited", retryAfterSeconds: Math.ceil(result[1] / 1000) };
    }
  } catch {
    // Fail closed; do not log IP, URL or credentials, or retry a possible slot.
  }
  return unavailable();
}
