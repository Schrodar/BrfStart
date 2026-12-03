import { createHash, randomInt } from "node:crypto";
import { Prisma } from "@prisma/client";
import { getTenantDb } from "@/lib/tenant";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { compareApartmentNumbers } from "@/lib/numbering";
import { unitName } from "@/config/terms";
import { getSiteSettings } from "@/lib/site-settings";
import { releaseApartment } from "./apartments";
import { findAuthUserId } from "./auth-users";
import { ACCESS_CODE_VALID_DAYS, APARTMENT_ACCOUNT_DOMAIN, isApartmentAccountEmail } from "@/lib/account-policy";
export { APARTMENT_ACCOUNT_DOMAIN, isApartmentAccountEmail } from "@/lib/account-policy";

/**
 * =============================================================================
 * LÄGENHETENS KOD OCH KONTO
 * =============================================================================
 * Varje lägenhet har ETT konto, utan namn och utan e-post. Kontot skapas med
 * en tidsbegränsad engångskod i ett brev. Återställning kräver att support
 * kontrollerar mottagaren och utfärdar ett nytt brev. Hushållskoden får aldrig
 * återställa ett konto med lagrad adminroll. Personliga admins återställs
 * genom en personlig inbjudan och behåller sitt MFA-skydd.
 *
 * Koden sparas bara som sha256, precis som inbjudningslänkarna. Den finns i
 * klartext en enda gång – i breven när den skapas.
 *
 * Flera föreningar delar databasen och Supabase Auth:
 *   - koden slås upp via den tenant-scopade klienten och gäller bara i sin förening
 *   - lägenhetens interna adress bygger på lägenhetens id, som är unikt i hela
 *     databasen, och sparas på Member-raden
 */

/** 31 tecken utan förväxlingsbara: inga 0/O och inga 1/I/L. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 12;
const GROUP_SIZE = 4;

export function apartmentAccountEmail(apartmentId: string): string {
  return `lgh-${apartmentId}@${APARTMENT_ACCOUNT_DOMAIN}`;
}

const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");

/** Det som skrivs in jämförs utan mellanslag, bindestreck och skiftläge. */
export function normalizeAccessCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** "K7QFM2XP9CRT" → "K7QF-M2XP-9CRT", som i brevet. */
export function formatAccessCode(code: string): string {
  const parts = normalizeAccessCode(code).match(new RegExp(`.{1,${GROUP_SIZE}}`, "g"));
  return parts?.join("-") ?? "";
}

function generateCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += ALPHABET[randomInt(ALPHABET.length)];
  }
  return code;
}

type TenantDb = Awaited<ReturnType<typeof getTenantDb>>["db"];

/**
 * Sparar en ny kod på lägenheten och returnerar den i klartext. Den gamla koden
 * slutar gälla direkt. Två lika koder i samma förening är i praktiken omöjligt,
 * men det unika indexet stoppar det ändå – då dras en ny.
 */
async function storeNewCode(db: TenantDb, apartmentId: string): Promise<{ code: string; expiresAt: string }> {
  for (let attempt = 0; ; attempt++) {
    const code = generateCode();
    try {
      const createdAt = new Date();
      const stored = await db.apartment.updateMany({
        where: { id: apartmentId },
        data: { accessCodeHash: digest(code), accessCodeCreatedAt: createdAt },
      });
      if (stored.count !== 1) throw new Error("Lägenheten kunde inte få en ny kod.");
      return {
        code,
        expiresAt: new Date(createdAt.getTime() + ACCESS_CODE_VALID_DAYS * 86_400_000).toISOString(),
      };
    } catch (error) {
      const clash =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002";
      if (!clash || attempt >= 4) throw error;
    }
  }
}

/** Ett brev till en brevlåda. */
export interface AccessLetter {
  apartmentId: string;
  number: string;
  standardNumber: string;
  floor: string;
  buildingName: string;
  buildingAddress: string;
  /** Koden i klartext, formaterad. Finns bara i det här svaret – sparas aldrig. */
  code: string;
  /** Sista giltighetstid för den engångskod som står i just detta brev. */
  expiresAt: string;
}

/**
 * Skapar nya koder för lägenheterna och returnerar ett brev per lägenhet, i
 * nummerordning. Kontona påverkas inte: ett befintligt konto får en ny
 * inloggning först när någon använder den nya koden.
 */
export async function createAccessCodes(
  apartmentIds: string[],
): Promise<AccessLetter[]> {
  if (apartmentIds.length === 0) return [];
  const { db } = await getTenantDb();
  const apartments = await db.apartment.findMany({
    where: {
      id: { in: apartmentIds },
      OR: [
        { owner: null },
        { owner: { role: "member", status: "approved", email: { endsWith: `@${APARTMENT_ACCOUNT_DOMAIN}`, mode: "insensitive" } } },
      ],
    },
    select: {
      id: true,
      number: true,
      standardNumber: true,
      floor: true,
      building: { select: { name: true, address: true } },
    },
  });
  apartments.sort((x, y) => compareApartmentNumbers(x.number, y.number));

  const letters: AccessLetter[] = [];
  for (const a of apartments) {
    const { code, expiresAt } = await storeNewCode(db, a.id);
    letters.push({
      apartmentId: a.id,
      number: a.number,
      standardNumber: a.standardNumber,
      floor: a.floor,
      buildingName: a.building?.name ?? "",
      buildingAddress: a.building?.address ?? "",
      code: formatAccessCode(code),
      expiresAt,
    });
  }
  return letters;
}

export type RedeemCodeResult =
  | { ok: true; email: string }
  | { ok: false; error: string; wrongCode: boolean };

const WRONG_CODE =
  "Koden är ogiltig, använd eller äldre än 14 dagar. Be styrelsen kontakta JnM om ett nytt brev.";
const FAILED = "Aktiveringen kunde inte slutföras. Koden är förbrukad av säkerhetsskäl. Kontakta styrelsen så att JnM kan kontrollera kontot och utfärda ett nytt brev.";
const ADMIN_RECOVERY = "Kontot måste återställas av JnM efter identitetskontroll. Styrelseadmin använder ett personligt konto med tvåfaktor, inte hushållets kod.";

/**
 * Löser in lägenhetens kod: skapar lägenhetens konto, eller ger det en ny
 * inloggning om det redan finns. Returnerar adressen att logga in med.
 */
export async function redeemAccessCode(
  code: string,
  password: string,
): Promise<RedeemCodeResult> {
  const normalized = normalizeAccessCode(code);
  if (normalized.length !== CODE_LENGTH) {
    return { ok: false, error: WRONG_CODE, wrongCode: true };
  }

  const { db, associationId } = await getTenantDb();
  const now = new Date();
  const validCode = {
    accessCodeHash: digest(normalized),
    accessCodeCreatedAt: {
      gt: new Date(now.getTime() - ACCESS_CODE_VALID_DAYS * 86_400_000),
      lte: now,
    },
  };
  const apartment = await db.apartment.findFirst({
    where: validCode,
    select: {
      id: true,
      number: true,
      owner: { select: { id: true, role: true, email: true } },
    },
  });
  if (!apartment) return { ok: false, error: WRONG_CODE, wrongCode: true };

  const email = apartmentAccountEmail(apartment.id);
  let member = await db.member.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true, role: true, status: true },
  });
  if (apartment.owner?.role === "admin" || member?.role === "admin") {
    return { ok: false, error: ADMIN_RECOVERY, wrongCode: false };
  }
  if (apartment.owner && apartment.owner.id !== member?.id) {
    return { ok: false, error: "Lägenheten har redan ett annat konto. Kontakta JnM för kontrollerad övergång; personliga konton ändras inte med en hushållskod.", wrongCode: false };
  }
  if (member && member.status !== "approved") {
    return { ok: false, error: "Kontot är spärrat. Kontakta styrelsen.", wrongCode: false };
  }

  // Compare-and-swap: bara en request kan förbruka exakt denna, ännu giltiga
  // kod. Ett samtidigt byte av kod, ägarbyte eller förbrukning ger count=0.
  // Återställ aldrig hash efter ett Auth-fel: utfallet kan vara okänt (timeout).
  const claimed = await db.apartment.updateMany({
    where: {
      id: apartment.id,
      ...validCode,
      accessCodeCreatedAt: {
        gt: new Date(Date.now() - ACCESS_CODE_VALID_DAYS * 86_400_000),
        lte: new Date(),
      },
      ownerMemberId: apartment.owner?.id ?? null,
      OR: [{ owner: null }, { owner: { role: { not: "admin" } } }],
    },
    data: { accessCodeHash: null, accessCodeCreatedAt: null },
  });
  if (claimed.count !== 1) return { ok: false, error: WRONG_CODE, wrongCode: true };

  try {
    const admin = createSupabaseAdminClient();
    const oldAuthId = await findAuthUserId(email);
    // Uppdatera i stället för att radera en fungerande identitet innan nästa
    // nätverksanrop. Vid fel lämnas medlemsdata och befintligt konto kvar.
    // Supabase Auths admin-lösenordsbyte återkallar sessionerna; redan utfärdade
    // JWT kan leva till exp. MFA-faktorer och identitet raderas inte.
    const { error } = oldAuthId
      ? await admin.auth.admin.updateUserById(oldAuthId, { password })
      : await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) return { ok: false, error: FAILED, wrongCode: false };

    if (!member) {
      const { terms } = await getSiteSettings();
      member = await db.member.create({
        data: {
          associationId,
          email,
          fullName: unitName(terms, apartment.number),
          apartment: apartment.number,
          role: "member",
          status: "approved",
        },
        select: { id: true, role: true, status: true },
      });
    }

    if (!apartment.owner) {
      const linked = await db.apartment.updateMany({
        where: { id: apartment.id, ownerMemberId: null },
        data: { ownerMemberId: member.id },
      });
      if (linked.count !== 1) return { ok: false, error: FAILED, wrongCode: false };
    }

    return { ok: true, email };
  } catch {
    // Inga hemligheter eller detaljer från Auth/databasen får lämna servern.
    return { ok: false, error: FAILED, wrongCode: false };
  }
}

/**
 * Adressen att logga in med för ett lägenhetsnummer, eller null om lägenheten
 * saknar eget konto. Bara föreningens egna lägenheter söks, så samma nummer i
 * en annan förening krockar aldrig.
 */
export async function getLoginEmailForApartment(
  number: string,
): Promise<string | null> {
  const value = number.trim();
  if (!value) return null;
  const { db } = await getTenantDb();
  const apartment = await db.apartment.findFirst({
    where: { number: { equals: value, mode: "insensitive" } },
    select: { owner: { select: { email: true } } },
  });
  const email = apartment?.owner?.email;
  // Personliga konton (styrelsen, och boende från tiden med registrering)
  // loggar in med sin e-post – aldrig med lägenhetsnumret.
  return email && isApartmentAccountEmail(email) ? email : null;
}

// ---------------------------------------------------------------------------
// Kontot på lägenheten (adminpanelen)
// ---------------------------------------------------------------------------

export interface ApartmentAccount {
  memberId: string;
  /**
   * apartment = lägenhetens eget konto (skapat med koden).
   * personal  = ett personligt konto: en boende från tiden med registrering,
   *             eller en ledamot som kopplats till lägenheten.
   */
  kind: "apartment" | "personal";
  /** När kontot skapades – för lägenhetens konto när koden användes första gången. */
  activatedAt: string;
  canManageListing: boolean;
  /** Kontot har admin-rätt – någon i lägenheten sitter i styrelsen. */
  isAdmin: boolean;
}

/** Kontot som hör till lägenheten, eller null om ingen har aktiverat det. */
export async function getApartmentAccount(
  apartmentId: string,
): Promise<ApartmentAccount | null> {
  const { db } = await getTenantDb();
  const apartment = await db.apartment.findFirst({
    where: { id: apartmentId },
    select: {
      owner: {
        select: {
          id: true,
          email: true,
          createdAt: true,
          canManageListing: true,
          role: true,
        },
      },
    },
  });
  const owner = apartment?.owner;
  if (!owner) return null;
  return {
    memberId: owner.id,
    kind: isApartmentAccountEmail(owner.email) ? "apartment" : "personal",
    activatedAt: owner.createdAt.toISOString(),
    canManageListing: owner.canManageListing,
    isAdmin: owner.role === "admin",
  };
}

/**
 * Raderar lägenhetens konto: inloggningen i Supabase och Member-raden.
 * Felanmälningarna finns kvar för styrelsen men kopplas bort från kontot.
 *
 * Lägenhetens eget konto raderas alltid – även när det har admin-rätt. Annars
 * behöll säljaren sin inloggning efter ett ägarbyte, och köparen ärvde samma
 * Member-rad (med admin-rätten och historiken), eftersom lägenhetens interna
 * adress är densamma för varje ägare.
 *
 * Styrelsens personliga konton raderas aldrig här – de kopplas bara bort från
 * lägenheten. Ett personligt boendekonto från tiden med registrering tas bort
 * ur föreningen; dess inloggning kan höra till fler föreningar och städas av
 * `npm run users:prune`.
 */
export async function deleteApartmentAccount(apartmentId: string): Promise<void> {
  const { db } = await getTenantDb();
  const apartment = await db.apartment.findFirst({
    where: { id: apartmentId },
    select: { owner: { select: { id: true, email: true, role: true } } },
  });
  const owner = apartment?.owner;
  if (!owner) return;

  if (isApartmentAccountEmail(owner.email)) {
    const authId = await findAuthUserId(owner.email);
    if (authId) {
      const { error } = await createSupabaseAdminClient().auth.admin.deleteUser(authId);
      if (error) throw new Error(`Inloggningen kunde inte raderas: ${error.message}`);
    }
    await db.member.deleteMany({ where: { id: owner.id } });
    return;
  }

  if (owner.role === "admin") {
    await db.apartment.updateMany({
      where: { id: apartmentId },
      data: { ownerMemberId: null },
    });
    return;
  }

  await db.member.deleteMany({ where: { id: owner.id } });
}

/** Tar bort lägenhetens kod. Den slutar gälla direkt. */
export async function clearAccessCode(apartmentId: string): Promise<void> {
  const { db } = await getTenantDb();
  await db.apartment.updateMany({
    where: { id: apartmentId },
    data: { accessCodeHash: null, accessCodeCreatedAt: null },
  });
}

/**
 * Ägarbyte: lägenhetens konto raderas så att säljaren loggas ut, annonsen och
 * bilderna rensas och koden slutar gälla. Fakta och planritning ligger kvar
 * till nästa ägare, som får en ny kod i ett nytt brev.
 */
export async function endApartmentOwnership(apartmentId: string): Promise<void> {
  await deleteApartmentAccount(apartmentId);
  await releaseApartment(apartmentId);
  await clearAccessCode(apartmentId);
}

/**
 * Håller lägenhetskontots namn i takt med lägenhetsnumret, när numret ändras i
 * registret. Personliga konton rörs inte.
 */
export async function syncApartmentAccountName(apartmentId: string): Promise<void> {
  const { db } = await getTenantDb();
  const apartment = await db.apartment.findFirst({
    where: { id: apartmentId },
    select: { number: true, owner: { select: { id: true, email: true } } },
  });
  const owner = apartment?.owner;
  if (!apartment || !owner || !isApartmentAccountEmail(owner.email)) return;
  const { terms } = await getSiteSettings();
  await db.member.updateMany({
    where: { id: owner.id },
    data: { fullName: unitName(terms, apartment.number), apartment: apartment.number },
  });
}
