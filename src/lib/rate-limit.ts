import "server-only";
import { headers } from "next/headers";
import {
  clientIdentity,
  refundAttempt,
  reserveAttempt as reserve,
  type AttemptPolicy,
} from "./security/rate-limit-core";

const QUARTER_HOUR = 15 * 60_000;

/**
 * Misslyckade försök som tillåts per kvart. Lyckade försök räknas inte, så
 * en förening där många loggar in samtidigt spärras aldrig. Per besökare
 * gäller bara när TRUSTED_CLIENT_IP_HEADER är satt; då delar alla konton på
 * besökarens gräns, vilket stoppar den som provar ett lösenord mot många
 * lägenheter.
 */
const POLICIES = {
  login: { perAccount: 10, perVisitor: 30, windowMs: QUARTER_HOUR },
  mfa: { perAccount: 5, perVisitor: 30, windowMs: QUARTER_HOUR },
} as const satisfies Record<string, AttemptPolicy>;

export type AttemptScope = keyof typeof POLICIES;

export type Attempt =
  | { allowed: true; refund: () => void }
  | { allowed: false; message: string };

/**
 * Reserverar ett försök innan lösenordet eller koden prövas. Anropa refund()
 * när försöket lyckades eller när inget prövades – då räknas det inte.
 *
 * account är kontot som prövas: e-post vid inloggning, användarens id vid
 * tvåfaktor. null när inget konto hittades; då räknas försöket bara på
 * besökaren, om IP-headern är betrodd.
 */
export async function reserveAttempt(
  scope: AttemptScope,
  account: string | null,
): Promise<Attempt> {
  const visitor = clientIdentity(await headers(), process.env.TRUSTED_CLIENT_IP_HEADER);
  const result = reserve({ scope, account, visitor, policy: POLICIES[scope] });
  if (!result.allowed) {
    const minutes = Math.max(1, Math.ceil(result.retryAfterSeconds / 60));
    return {
      allowed: false,
      message: `För många misslyckade försök. Försök igen om ${minutes} ${minutes === 1 ? "minut" : "minuter"}.`,
    };
  }
  return { allowed: true, refund: () => refundAttempt(result.keys) };
}
