import "server-only";
import { headers } from "next/headers";
import { reserveSharedRateLimit, type RateLimitResult } from "./security/rate-limit-core";

const QUARTER_HOUR = 15 * 60_000;
const POLICIES = {
  login: { perVisitor: 10, total: 200, windowMs: QUARTER_HOUR },
  "activation-code": { perVisitor: 10, total: 100, windowMs: QUARTER_HOUR },
  "activation-invitation": { perVisitor: 10, total: 100, windowMs: QUARTER_HOUR },
  mfa: { perVisitor: 10, total: 100, windowMs: QUARTER_HOUR },
} as const;

/** Reserverar ett försök före DB/auth-arbete. Alla försök räknas, även lyckade. */
export async function reserveRateLimit(scope: keyof typeof POLICIES): Promise<RateLimitResult> {
  return reserveSharedRateLimit({
    namespace: process.env.RATE_LIMIT_NAMESPACE ?? "",
    scope,
    policy: POLICIES[scope],
    requestHeaders: await headers(),
    env: process.env,
  });
}

export function rateLimitMessage(result: Extract<RateLimitResult, { allowed: false }>): string {
  return result.reason === "limited"
    ? "För många försök. Vänta en kvart och försök igen."
    : "Det går inte att fortsätta just nu. Försök igen senare.";
}
