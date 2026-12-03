import { createHash } from "node:crypto";
import { isIP } from "node:net";

/**
 * Spärr mot gissade lösenord och tvåfaktorkoder.
 *
 * Räknarna ligger i appens minne. Det räcker eftersom varje förenings sajt
 * körs som en enda container. En omstart nollställer räknarna, och det kan en
 * angripare inte styra. Körs en sajt någon gång i flera containrar samtidigt
 * behövs ett delat lager i stället, se docs/rate-limiting.md.
 *
 * Ett försök reserveras innan lösenordet eller koden prövas, så att samtidiga
 * anrop inte kan slinka förbi gränsen. Lyckas försöket lämnas det tillbaka
 * (refundAttempt). Kvar blir bara de misslyckade.
 */

export interface AttemptPolicy {
  /** Misslyckade försök per konto inom fönstret. */
  perAccount: number;
  /** Misslyckade försök per besökare inom fönstret. Gäller bara med betrodd IP-header. */
  perVisitor: number;
  /** Fönstret börjar vid räknarens första försök och flyttas inte av nekade försök. */
  windowMs: number;
}

export type ReserveResult =
  | { allowed: true; keys: string[] }
  | { allowed: false; retryAfterSeconds: number };

type Counter = { count: number; expiresAt: number };

/** Taket för antalet räknare i minnet. Normalt finns bara några få. */
export const MAX_COUNTERS = 10_000;

/**
 * Räknarna hänger på globalThis, så att alla kopior av modulen i processen
 * delar dem – även om Next skulle ladda modulen mer än en gång.
 */
const STORE = Symbol.for("brfstart.attempt-counters");

function counters(): Map<string, Counter> {
  const holder = globalThis as unknown as Record<symbol, Map<string, Counter> | undefined>;
  return (holder[STORE] ??= new Map());
}

/**
 * Valfritt: en betrodd proxy RADERAR besökarens inkommande header och SÄTTER en
 * enda adress, och direkt åtkomst till appen är blockerad. Lita aldrig på en
 * XFF-kedja och fall aldrig tillbaka på en annan header från klienten.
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
  // Kanonisk form, så att olika stavningar inte blir olika räknare.
  // IPv4-mappad IPv6 delar räknare med sin IPv4-adress.
  const canonical = new URL(`http://[${raw}]/`).hostname.slice(1, -1);
  const mapped = /^::ffff:([a-f0-9]{1,4}):([a-f0-9]{1,4})$/.exec(canonical);
  if (!mapped) return canonical;
  const high = Number.parseInt(mapped[1], 16);
  const low = Number.parseInt(mapped[2], 16);
  return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
}

const digest = (value: string) => createHash("sha256").update(value).digest("hex");

function validPolicy(scope: string, policy: AttemptPolicy): boolean {
  return /^[a-z0-9][a-z0-9-]{0,47}$/.test(scope) && Boolean(policy)
    && Number.isSafeInteger(policy.perAccount) && policy.perAccount >= 1
    && Number.isSafeInteger(policy.perVisitor) && policy.perVisitor >= 1
    && Number.isSafeInteger(policy.windowMs) && policy.windowMs >= 1_000 && policy.windowMs <= 86_400_000;
}

/**
 * Fullt även efter att utgångna räknare rensats: någon fyller minnet med
 * påhittade konton. Då slängs de räknare som har minst försök, så att ett
 * konto som verkligen angrips behåller sin räknare.
 */
function makeRoom(store: Map<string, Counter>, needed: number, now: number): void {
  if (store.size + needed <= MAX_COUNTERS) return;
  for (const [key, counter] of store) if (counter.expiresAt <= now) store.delete(key);
  if (store.size + needed <= MAX_COUNTERS) return;
  const keep = Math.floor(MAX_COUNTERS * 0.75);
  const lowestFirst = [...store].sort(([, a], [, b]) => a.count - b.count || a.expiresAt - b.expiresAt);
  for (const [key] of lowestFirst.slice(0, Math.max(0, store.size - keep))) store.delete(key);
}

/**
 * Reserverar ett försök. account är kontot som prövas (e-post eller id), null
 * när inget konto hittades. visitor kommer från clientIdentity(). En okänd
 * besökare får ingen egen räknare – annars skulle alla besökare dela en.
 * Nycklarna innehåller bara hashar, aldrig e-post eller IP i klartext.
 */
export function reserveAttempt({ scope, account, visitor, policy }: {
  scope: string;
  account: string | null;
  visitor: string;
  policy: AttemptPolicy;
}): ReserveResult {
  // Värdena kommer från serverns kod, aldrig från formuläret.
  if (!validPolicy(scope, policy)) throw new Error("Ogiltig spärrpolicy.");

  const subjects: [key: string, limit: number][] = [];
  const normalized = account?.trim().toLowerCase();
  if (normalized) subjects.push([`${scope}:account:${digest(normalized)}`, policy.perAccount]);
  if (visitor !== "unknown") subjects.push([`${scope}:visitor:${digest(visitor)}`, policy.perVisitor]);

  const store = counters();
  const now = Date.now();
  let retryMs = 0;
  for (const [key, limit] of subjects) {
    const counter = store.get(key);
    if (!counter) continue;
    if (counter.expiresAt <= now) {
      store.delete(key);
      continue;
    }
    if (counter.count >= limit) retryMs = Math.max(retryMs, counter.expiresAt - now);
  }
  // Nekade försök räknas inte och flyttar inte fönstret.
  if (retryMs > 0) return { allowed: false, retryAfterSeconds: Math.ceil(retryMs / 1000) };

  makeRoom(store, subjects.filter(([key]) => !store.has(key)).length, now);
  for (const [key] of subjects) {
    const counter = store.get(key);
    if (counter) counter.count++;
    else store.set(key, { count: 1, expiresAt: now + policy.windowMs });
  }
  return { allowed: true, keys: subjects.map(([key]) => key) };
}

/** Lämnar tillbaka ett reserverat försök som lyckades. */
export function refundAttempt(keys: readonly string[]): void {
  const store = counters();
  const now = Date.now();
  for (const key of keys) {
    const counter = store.get(key);
    if (!counter) continue;
    if (counter.expiresAt <= now || counter.count <= 1) store.delete(key);
    else counter.count--;
  }
}
