import { createHash } from "node:crypto";
import { getTenantDb } from "@/lib/tenant";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { knowsPassword } from "@/lib/supabase/password-check";
import type { Role } from "@/lib/types";
import { findAuthUserId } from "./auth-users";
import { isApartmentAccountEmail } from "@/lib/account-policy";

/**
 * Personliga inbjudningar till föreningen med e-post. Alla styrelseadmins
 * använder ett eget konto med MFA, aldrig hushållets konto.
 * Inbjudningarna skapas efter identitetskontroll i JnM-panelen eller med
 * `npm run admin:invite` och löses in här, på /aktivera.
 *
 * En inbjudan ger ingen åtkomst i sig. Member-raden skapas först vid inlösen,
 * när personen har valt eller bekräftat sitt lösenord – annars skulle en i
 * förväg skapad admin-rad kunna tas över av den som först registrerar adressen.
 *
 * Uppslagen går via den tenant-scopade klienten, så en token som hör till en
 * annan förening ger ingen träff. Allt avvikande behandlas likadant: null.
 */

const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");

/** Villkoren för en länk som fortfarande går att lösa in. */
function openWhere(token: string) {
  return {
    tokenHash: digest(token),
    usedAt: null,
    revokedAt: null,
    expiresAt: { gt: new Date() },
  };
}

// ---------------------------------------------------------------------------
// Inlösen (/aktivera)
// ---------------------------------------------------------------------------

/**
 * Hur aktiveringen går till:
 *   new    – inget konto finns: personen väljer lösenord
 *   reset  – konto finns, plattformsägarens inbjudan: personen väljer nytt lösenord
 *   verify – konto finns, styrelsens inbjudan: personen skriver sitt befintliga.
 *            Styrelsen bjuder inte längre in, men äldre länkar kan finnas kvar.
 */
export type ActivationMode = "new" | "reset" | "verify";

export interface OpenInvitation {
  email: string;
  fullName: string;
  apartment: string;
  role: Role;
}

export async function getActivation(
  token: string,
): Promise<{ invitation: OpenInvitation; mode: ActivationMode } | null> {
  if (!token) return null;
  const { db } = await getTenantDb();
  const row = await db.memberInvitation.findFirst({
    where: openWhere(token),
    select: {
      email: true,
      fullName: true,
      apartment: true,
      role: true,
      resetsPassword: true,
    },
  });
  if (!row || isApartmentAccountEmail(row.email)) return null;

  const { resetsPassword, ...invitation } = row;
  const accountId = await findAuthUserId(row.email);
  const mode: ActivationMode = !accountId ? "new" : resetsPassword ? "reset" : "verify";
  return { invitation, mode };
}

export type RedeemResult =
  | { ok: true; email: string; role: Role }
  | { ok: false; error: string };

const INVALID = "Länken är ogiltig eller har gått ut. Be om en ny inbjudan.";

/**
 * Löser in inbjudan och skapar eller uppdaterar medlemmen i föreningen.
 *
 * Finns inget konto skapas det med det valda lösenordet. Finns kontot redan:
 *   - plattformsägarens inbjudan byter lösenordet. Konton är globala och
 *     självregistreringen bekräftar inte e-posten, så någon annan kan ha skapat
 *     kontot i förväg – den som fått länken från plattformsägaren tar över det.
 *   - styrelsens inbjudan kräver kontots befintliga lösenord. Annars kunde en
 *     styrelse bjuda in vilken adress som helst och byta lösenordet själv.
 */
export async function redeemInvitation(
  token: string,
  input: { fullName: string; apartment: string; password: string },
): Promise<RedeemResult> {
  if (!token) return { ok: false, error: INVALID };
  const { db, associationId } = await getTenantDb();

  const invitation = await db.memberInvitation.findFirst({
    where: openWhere(token),
  });
  if (!invitation || isApartmentAccountEmail(invitation.email)) return { ok: false, error: INVALID };

  const email = invitation.email;
  const accountId = await findAuthUserId(email);
  // Fel lösenord ska inte bränna en äldre verifieringsinbjudan. Kontrollera
  // före förbrukningen, men utför inga kontoändringar förrän den lyckats.
  if (accountId && !invitation.resetsPassword && !(await knowsPassword(email, input.password))) {
    return { ok: false, error: "Fel lösenord för ditt befintliga konto. Be JnM om en ny personlig inbjudan om du behöver återställning." };
  }

  // Villkoret usedAt: null gör inlösen till en engångshändelse även om två
  // requests kommer samtidigt – bara den ena uppdaterar raden.
  const claimed = await db.memberInvitation.updateMany({
    where: { id: invitation.id, ...openWhere(token) },
    data: { usedAt: new Date() },
  });
  if (claimed.count !== 1) return { ok: false, error: INVALID };

  // En timeout kan inträffa EFTER att Auth ändrat kontot. Återöppna aldrig
  // länken efter förbrukningen; support måste först kontrollera utfallet.
  const failure: RedeemResult = { ok: false, error: "Aktiveringen kunde inte slutföras och länken är förbrukad. Kontakta JnM för kontroll och en ny personlig inbjudan." };
  try {
    const admin = createSupabaseAdminClient();

    if (!accountId) {
      const { error } = await admin.auth.admin.createUser({
        email,
        password: input.password,
        email_confirm: true,
      });
      if (error) return failure;
    } else if (invitation.resetsPassword) {
      const { error } = await admin.auth.admin.updateUserById(accountId, {
        password: input.password,
        email_confirm: true,
      });
      if (error) return failure;
    }

    // Styrelsens admins anger ofta ingen lägenhet. Ett tomt fält ska inte sudda
    // ut en lägenhet som en befintlig medlem redan har.
    const apartment = input.apartment.trim() || invitation.apartment;
    const member = {
      fullName: input.fullName.trim() || invitation.fullName,
      ...(apartment ? { apartment } : {}),
      role: invitation.role,
      status: "approved" as const,
      canManageListing: invitation.canManageListing,
    };
    // E-post jämförs utan skiftläge, precis som vid inloggningen – annars kunde
    // en tidigare registrering med versaler ge två medlemsrader.
    const existing = await db.member.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true },
    });
    if (existing) {
      await db.member.update({ where: { id: existing.id }, data: member });
    } else {
      await db.member.create({ data: { associationId, email, ...member } });
    }

    return { ok: true, email, role: invitation.role };
  } catch {
    return failure;
  }
}
