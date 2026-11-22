import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";
import { parseAssociationKind } from "@/config/features";
import { TERMS, type Terms } from "@/config/terms";
import { prisma } from "@/lib/prisma";

/**
 * =============================================================================
 * SUPPORTLOGG
 * =============================================================================
 * Allt plattformsadmin ändrar under ett supportläge skrivs som en rad i
 * AuditEvent (action "support.change", target = sessionens id). Styrelsen läser
 * raderna under Admin → Supportlogg, och JohanIt-panelen visar dem i sin
 * händelselista.
 *
 * Loggningen sker i tenant-klienten (src/lib/tenant.ts), så varje skrivning
 * kommer med utan att någon action behöver komma ihåg det. Att det är support
 * som skriver vet vi från requireAdmin() och requireSupport(): de markerar
 * requesten via markSupportRequest() när de släpper in ett supportläge. Ingen
 * cookie läses här – en vanlig styrelseinloggning i samma webbläsare loggas
 * därför inte.
 *
 * Bas-`prisma` används med flit: loggraden och förhämtningen får inte gå genom
 * tenant-klienten, då skulle loggningen logga sig själv. associationId sätts
 * explicit i varje anrop.
 */

export interface SupportActor {
  sessionId: string;
  platformAdminId: string;
  adminEmail: string;
}

interface SupportRequest {
  actor: SupportActor;
  /** Redan loggade ändringar i den här requesten – samma rad loggas en gång. */
  seen: Set<string>;
}

/**
 * Supportläget per request, nycklat på Nexts arbetsenhet för requesten – samma
 * lager som cookies() och headers() läser. Objektet är detsamma genom hela
 * requesten: i en server action, i renderingen efter den och i en vanlig
 * sidrendering. Utanför en request (skripten) finns inget, och inget loggas.
 *
 * React cache() går inte att använda här. Utanför Reacts rendering, alltså i
 * varje server action, får varje anrop ett nytt tomt tillstånd. Tenant-klienten
 * såg därför aldrig aktören som guarden hade satt, och ingen ändring loggades.
 * Felet upptäcktes 21 november 2026.
 */
const supportRequests = new WeakMap<object, SupportRequest>();

/** Anropas av requireAdmin() och requireSupport() när requesten körs i ett supportläge. */
export function markSupportRequest(actor: SupportActor): void {
  const store = workUnitAsyncStorage.getStore();
  if (!store) {
    // Guarden har nyss läst supportcookien, så det finns en request. Syns den
    // ändå inte här når vi inte Nexts lager, till exempel efter en uppgradering
    // av Next. Då stoppas supportläget hellre än att det skriver utan logg.
    throw new Error("Supportloggen når inte requesten. Supportläget stoppas.");
  }
  const current = supportRequests.get(store);
  if (current) current.actor = actor;
  else supportRequests.set(store, { actor, seen: new Set() });
}

/** Requestens supportläge, annars null. Billigt – ingen databasfråga. */
function currentSupportRequest(): SupportRequest | null {
  const store = workUnitAsyncStorage.getStore();
  return (store && supportRequests.get(store)) ?? null;
}

/** Pågående supportläge i requesten, annars null. Billigt – ingen databasfråga. */
export function currentSupportActor(): SupportActor | null {
  return currentSupportRequest()?.actor ?? null;
}

/**
 * Vad en tabell heter för styrelsen, och vilket fält som namnger raden. `many`
 * är pluralen för en massåtgärd som rör flera rader på en gång.
 */
const MODELS: Record<string, { label: string; many?: string; nameField?: string }> = {
  Association: { label: "föreningens namn och kontaktuppgifter" },
  Member: { label: "medlem", nameField: "fullName" },
  MemberInvitation: { label: "inbjudan", nameField: "fullName" },
  NewsPost: { label: "nyhet", nameField: "title" },
  BoardGroup: { label: "grupp på styrelsesidan", nameField: "name" },
  BoardMember: { label: "person på styrelsesidan", nameField: "name" },
  Document: { label: "dokument", nameField: "title" },
  MaintenanceCategory: { label: "felanmälningskategori", nameField: "name" },
  MaintenanceSettings: { label: "texter på felanmälningssidan" },
  MaintenanceRequest: { label: "felanmälan", nameField: "location" },
  // Hus/område och lägenhet/fastighet följer föreningens typ – se TYPED_LABELS.
  Building: { label: "hus", nameField: "name" },
  Apartment: { label: "lägenhet", nameField: "number" },
  ApartmentPhoto: { label: "lägenhetsbild", many: "lägenhetsbilder" },
  SiteContent: { label: "sidinnehåll" },
  AssociationInfo: { label: "föreningsfakta" },
  EconomyFigures: { label: "ekonomiska nyckeltal" },
  Display: { label: "trapphustavla", nameField: "name" },
  Notice: { label: "anslag", nameField: "title" },
  DisplaySettings: { label: "tavlornas inställningar" },
  FaqCategory: { label: "kategori bland vanliga frågor", nameField: "name" },
  FaqItem: { label: "vanlig fråga", nameField: "question" },
};

const VERBS: Record<string, string> = {
  create: "Skapade",
  createMany: "Skapade",
  update: "Ändrade",
  updateMany: "Ändrade",
  upsert: "Ändrade",
  delete: "Tog bort",
  deleteMany: "Tog bort",
};

/** Operationer som slår upp en rad med where – raden hämtas före skrivningen. */
const LOOKUP_OPS = new Set(["update", "updateMany", "delete", "deleteMany"]);

/**
 * Fält som skrivs i bakgrunden och inte är en ändring någon gjort: när en
 * skärm senast hörde av sig, när en medlem senast tittade på sina ärenden.
 */
const TECHNICAL_FIELDS = new Set(["lastSeenAt", "memberSeenAt"]);

type Row = Record<string, unknown> | null;

/** Ska skrivningen loggas över huvud taget? */
export function isLoggedWrite(model: string, operation: string, args: unknown): boolean {
  if (!MODELS[model] || !VERBS[operation]) return false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = (args as any)?.data;
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const keys = Object.keys(data);
    if (keys.length > 0 && keys.every((k) => TECHNICAL_FIELDS.has(k))) return false;
  }
  return true;
}

/** Raden som skrivningen gäller, hämtad före queryn – annars vet vi inte vad som togs bort. */
export async function fetchRowBefore(
  model: string,
  operation: string,
  args: unknown,
  associationId: string,
): Promise<Row> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const id = (args as any)?.where?.id;
  if (!LOOKUP_OPS.has(operation) || typeof id !== "string") return null;
  try {
    const delegate = modelDelegate(model);
    const where = model === "Association" ? { id } : { id, associationId };
    return (await delegate?.findFirst({ where })) ?? null;
  } catch {
    return null;
  }
}

/**
 * Skriver loggraden. Misslyckas den får det aldrig stoppa styrelsens sparning –
 * felet hamnar bara i serverloggen.
 */
export async function recordSupportChange(input: {
  actor: SupportActor;
  associationId: string;
  model: string;
  operation: string;
  before: Row;
  result: unknown;
}): Promise<void> {
  try {
    const { actor, associationId, model, operation, before, result } = input;
    const count = (result as { count?: unknown } | null)?.count;
    if (typeof count === "number" && count === 0) return;

    const row: Row =
      result && typeof result === "object" && "id" in result
        ? (result as Record<string, unknown>)
        : before;
    const rowId = typeof row?.id === "string" ? row.id : "";

    const verb = VERBS[operation];
    const key = `${model}:${verb}:${rowId}`;
    const seen = currentSupportRequest()?.seen;
    if (seen?.has(key)) return;
    seen?.add(key);

    const label = await typedLabel(model, associationId);
    await prisma.auditEvent.create({
      data: {
        platformAdminId: actor.platformAdminId,
        actorEmail: actor.adminEmail,
        associationId,
        action: "support.change",
        target: actor.sessionId,
        summary: describe(model, verb, row, label, typeof count === "number" ? count : undefined),
      },
    });
  } catch (error) {
    console.error("Kunde inte skriva supportloggen:", error);
  }
}

interface Label {
  one: string;
  many?: string;
}

/** Tabeller vars namn följer föreningens typ: hus/område, lägenhet/fastighet. */
const TYPED_LABELS: Record<string, (terms: Terms) => Label> = {
  Building: (terms) => ({ one: terms.group, many: terms.groups }),
  Apartment: (terms) => ({ one: terms.unit, many: terms.units }),
};

/**
 * Namnet enligt föreningens typ, eller undefined för övriga tabeller. Typen
 * hämtas med bas-`prisma` (se ovan) och bara för de här tabellerna.
 */
async function typedLabel(model: string, associationId: string): Promise<Label | undefined> {
  const label = TYPED_LABELS[model];
  if (!label) return undefined;
  const association = await prisma.association.findUnique({
    where: { id: associationId },
    select: { kind: true },
  });
  return label(TERMS[parseAssociationKind(association?.kind)]);
}

/**
 * "Ändrade nyhet ”Vårstädning”", "Skapade 5 fastigheter" – eller bara
 * "Ändrade föreningsfakta".
 */
function describe(model: string, verb: string, row: Row, typed?: Label, count?: number): string {
  const { nameField } = MODELS[model];
  // En massåtgärd (createMany, eller deleteMany på annat än id) har ingen
  // enskild rad att namnge, men antalet säger vad som hände.
  const many = typed?.many ?? MODELS[model].many;
  if (!row && many && count !== undefined && count > 1) return `${verb} ${count} ${many}`;
  const label = typed?.one ?? MODELS[model].label;
  const raw = nameField ? row?.[nameField] : undefined;
  const name = typeof raw === "string" ? raw.trim() : "";
  return name ? `${verb} ${label} ”${name}”` : `${verb} ${label}`;
}

function modelDelegate(model: string) {
  const key = model.charAt(0).toLowerCase() + model.slice(1);
  return (prisma as unknown as Record<string, { findFirst(args: unknown): Promise<Row> } | undefined>)[key];
}
