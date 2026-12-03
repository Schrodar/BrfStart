"use server";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { reserveAttempt } from "@/lib/rate-limit";
import { isEnabled } from "@/lib/site-settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface MfaSetupState {
  error?: string;
  factors?: { id: string; name: string }[];
  qr?: string;
  secret?: string;
}
export interface MfaState { error?: string }

/** Varje Server Action kontrollerar identitet och effektiv roll på nytt.
 * Sessionen behöver ännu inte ha AAL2 för att få slutföra sin andra faktor.
 * Utan strömbrytaren Tvåfaktor för styrelsen finns inget att slutföra här. */
async function requireMfaCandidate() {
  const user = await getCurrentUser();
  if (!user) redirect("/logga-in");
  if (user.role !== "admin" || user.status !== "approved") redirect("/medlem");
  if (!(await isEnabled("adminMfa"))) redirect("/admin");
  return user;
}

export async function prepareMfaAction(): Promise<MfaSetupState> {
  await requireMfaCandidate();
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error || !data) return { error: "Kunde inte läsa tvåfaktor. Försök igen." };
    const verified = data.all.filter((factor) => factor.status === "verified");
    if (verified.length) {
      const totp = verified.filter((factor) => factor.factor_type === "totp");
      if (!totp.length) return { error: "Kontot använder en annan typ av tvåfaktor. Kontakta JnM för hjälp; faktorn ändras inte här." };
      return { factors: totp.map((factor) => ({ id: factor.id, name: factor.friendly_name || "Autentiseringsapp" })) };
    }
    // Rensa endast ofullständiga TOTP-registreringar. En verifierad faktor
    // får aldrig tas bort eller ersättas efter bara lösenordsinloggning.
    for (const factor of data.all) {
      if (factor.factor_type === "totp" && factor.status === "unverified") {
        const { error: removeError } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
        if (removeError) return { error: "Kunde inte förbereda tvåfaktor. Försök igen." };
      }
    }
    const { data: enrolled, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "Styrelsens personliga konto",
    });
    if (enrollError || !enrolled) return { error: "Kunde inte registrera tvåfaktor. Kontakta JnM om felet kvarstår." };
    return {
      factors: [{ id: enrolled.id, name: "Autentiseringsapp" }],
      qr: enrolled.totp.qr_code,
      secret: enrolled.totp.secret,
    };
  } catch {
    return { error: "Tvåfaktortjänsten kunde inte nås. Försök igen." };
  }
}

export async function verifyMfaAction(_prev: MfaState, formData: FormData): Promise<MfaState> {
  const factorId = String(formData.get("factorId") ?? "");
  const code = String(formData.get("code") ?? "").replace(/\s/g, "");
  if (!factorId || factorId.length > 128 || !/^\d{6}$/.test(code)) {
    return { error: "Välj faktor och skriv den sexsiffriga koden." };
  }
  const user = await requireMfaCandidate();
  // Räknas på kontot. Bara en kod som prövats och var fel får räknas – annars
  // lämnas försöket tillbaka.
  const attempt = await reserveAttempt("mfa", user.id);
  if (!attempt.allowed) return { error: attempt.message };
  try {
    const supabase = await createSupabaseServerClient();
    const { data: factors, error: factorError } = await supabase.auth.mfa.listFactors();
    if (factorError || !factors) {
      attempt.refund();
      return { error: "Kunde inte kontrollera kontots faktorer." };
    }
    const selected = factors.all.find((factor) => factor.id === factorId && factor.factor_type === "totp");
    const hasVerifiedFactor = factors.all.some((factor) => factor.status === "verified");
    if (!selected || (hasVerifiedFactor && selected.status !== "verified")) {
      attempt.refund();
      return { error: "Faktorn är inte tillgänglig. Förbered tvåfaktor igen." };
    }
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (error) return { error: "Koden kunde inte verifieras. Kontrollera koden och försök igen." };
    attempt.refund();
    // Kontrollera den NYA sessionen, inte en cachad nivå från sidvisningen.
    const { data: level, error: levelError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (levelError || level?.currentLevel !== "aal2" || level.nextLevel !== "aal2") {
      return { error: "Tvåfaktor är inte slutförd. Försök igen." };
    }
  } catch {
    // Oklart om koden hann prövas, så försöket räknas.
    return { error: "Tvåfaktortjänsten kunde inte nås. Försök igen." };
  }
  redirect("/admin");
}

/** Tillgänglig även vid avbruten registrering eller blockerad administratör. */
export async function logoutMfaAction(): Promise<MfaState> {
  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) return { error: "Kunde inte logga ut. Försök igen." };
  } catch {
    return { error: "Kunde inte logga ut. Kontrollera anslutningen och försök igen." };
  }
  redirect("/logga-in");
}
