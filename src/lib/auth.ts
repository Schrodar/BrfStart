/**
 * =============================================================================
 * AUTENTISERING (Supabase Auth)
 * =============================================================================
 * Sessionen hanteras av Supabase Auth via @supabase/ssr (cookies refreshas i
 * src/middleware.ts). Profilen – roll och godkännandestatus – ligger i vår egen
 * Member-tabell och kopplas till auth-användaren via e-postadressen.
 *
 * getCurrentUser() cachas per request (React cache) så att den bara gör ett
 * getUser()-anrop även om flera guards körs på samma sida.
 */

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { CurrentUser } from "@/lib/types";
import { getMemberByEmail, getOwnedApartmentNumber } from "@/lib/data";
import {
  getActiveSupportSession,
  SUPPORT_COOKIE,
  type ActiveSupportSession,
} from "@/lib/data/support";
import { markSupportRequest } from "@/lib/support-log";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { effectiveRole } from "@/lib/account-policy";
import { isEnabled } from "@/lib/site-settings";

/** Inloggad användare (Supabase-session + Member-profil). Null om utloggad. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  const email = user?.email;
  if (error || !email) return null;

  const member = await getMemberByEmail(email);
  if (!member) return null;

  return {
    id: member.id,
    email: member.email,
    fullName: member.fullName,
    apartment: member.apartment,
    // Äldre hushållskonton kan fortfarande ha admin i databasen. Inga data
    // skrivs om här, men deras effektiva behörighet är alltid medlem.
    role: effectiveRole(member.email, member.role),
    status: member.status,
    canManageListing: member.canManageListing,
    apartmentNumber: await getOwnedApartmentNumber(member.id),
  };
});

/** Kräver inloggning. Omdirigerar annars till inloggningssidan. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/logga-in");
  return user;
}

/** getCurrentUser/getUser verifierar identiteten. listFactors hämtar dessutom
 * faktorerna från Auth-servern: SDK:ns nextLevel kan ärvas från en gammal JWT
 * och är därför inte i sig bevis på att en verifierad faktor finns kvar. */
export const hasAdminMfa = cache(async (): Promise<boolean> => {
  const user = await getCurrentUser();
  if (user?.role !== "admin" || user.status !== "approved") return false;
  const supabase = await createSupabaseServerClient();
  const [{ data, error }, factors] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.auth.mfa.listFactors(),
  ]);
  return !error && data?.currentLevel === "aal2" && data.nextLevel === "aal2"
    && !factors.error && Boolean(factors.data?.all.some((factor) => factor.status === "verified"));
});

/**
 * Uppfyller admin föreningens krav för adminpanelen? Med strömbrytaren
 * Tvåfaktor för styrelsen (adminMfa) krävs en verifierad andra faktor,
 * annars räcker inloggningen. Brytaren är avslagen som standard.
 */
export async function adminMfaSatisfied(): Promise<boolean> {
  if (!(await isEnabled("adminMfa"))) return true;
  return hasAdminMfa();
}

/**
 * Plattformsadmins pågående supportsession, om någon. Cachad per request, men
 * kontrollerad mot databasen varje gång – ett avslut slår därför igenom direkt,
 * även i en flik som redan står öppen.
 */
export const getSupportSession = cache(
  async (): Promise<ActiveSupportSession | null> => {
    const value = (await cookies()).get(SUPPORT_COOKIE)?.value;
    return value ? getActiveSupportSession(value) : null;
  },
);

/**
 * Den inloggade under ett supportläge. Här finns INGEN Member-rad bakom, så
 * id:t är inget medlems-id: ingen admin-action får använda user.id som främmande
 * nyckel mot Member. I dag används bara fullName, som författare i
 * felanmälningarnas historik – vilket ger rätt spårbarhet.
 */
function supportUser(session: ActiveSupportSession): CurrentUser {
  return {
    id: `support:${session.id}`,
    email: session.adminEmail,
    fullName: `${session.adminName} (support)`,
    apartment: "",
    role: "admin",
    status: "approved",
    canManageListing: false,
    apartmentNumber: null,
  };
}

/**
 * Kräver godkänd admin (styrelsen) eller ett pågående supportläge. Rollen räcker
 * inte ensam: en admin-rad som inte är godkänd – eller har spärrats – ska inte
 * öppna adminpanelen.
 */
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (user?.role === "admin" && user.status === "approved") {
    if (!(await adminMfaSatisfied())) redirect("/tvafaktor");
    return user;
  }

  const support = await getSupportSession();
  if (support) {
    // Från och med nu loggas requestens skrivningar i supportloggen.
    markSupportRequest({
      sessionId: support.id,
      platformAdminId: support.platformAdminId,
      adminEmail: support.adminEmail,
    });
    return supportUser(support);
  }

  if (!user) redirect("/logga-in?next=/admin");
  redirect("/medlem");
}

/**
 * Kräver plattformsägaren (JnM) i ett supportläge. Hus, lägenheter, koderna
 * och styrelsens konton sköts av JnM – styrelsen når inte de sidorna, och
 * varje skrivning loggas i supportloggen. Utan supportläge skickas man till
 * adminpanelens översikt, som i sin tur kräver admin.
 */
export async function requireSupport(): Promise<CurrentUser> {
  const support = await getSupportSession();
  if (!support) redirect("/admin");
  markSupportRequest({
    sessionId: support.id,
    platformAdminId: support.platformAdminId,
    adminEmail: support.adminEmail,
  });
  return supportUser(support);
}

/**
 * Kräver godkänt konto – även admins måste vara godkända. Väntande och
 * spärrade konton finns bara kvar från tiden med registrering; de skickas till
 * inloggningen, som förklarar hur man kommer in.
 */
export async function requireApprovedMember(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/logga-in?next=/medlem");
  if (user.status !== "approved") redirect("/logga-in");
  return user;
}
