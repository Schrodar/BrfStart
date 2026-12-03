"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { Terms } from "@/config/terms";
import { getLoginEmailForApartment, getMemberByEmail } from "@/lib/data";
import { getSiteSettings } from "@/lib/site-settings";
import { safeNextPath } from "@/lib/utils";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { effectiveRole } from "@/lib/account-policy";
import { reserveAttempt } from "@/lib/rate-limit";

export interface AuthState {
  error?: string;
  success?: string;
}

const loginSchema = (terms: Terms) =>
  z.object({
    identifier: z.string().trim().min(1, `Ange ${terms.unitNumber} eller e-post.`).max(254),
    password: z.string().min(1, "Ange ditt lösenord.").max(1024),
  });

/** Samma svar oavsett vad som var fel – annars går det att pröva fram vilka lägenheter som har konto. */
const wrongLogin = (terms: Terms) => `Fel ${terms.unitNumber}, e-post eller lösenord.`;
const noAccountHelp = (terms: Terms) =>
  `Aktivera ${terms.unitGenitive} konto med koden i brevet, eller kontakta styrelsen.`;

/**
 * Boende loggar in med lägenhetsnummer – lägenhetens konto har en intern
 * adress som slås upp här. Styrelsen loggar in med sin e-post. I en
 * samfällighet är det fastighetsnumret (src/config/terms.ts).
 *
 * Det finns ingen registrering: lägenhetens konto skapas med koden i brevet
 * (/aktivera), och styrelsens konton bjuds in av JnM.
 */
export async function loginAction(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const { terms, features } = await getSiteSettings();
  const WRONG_LOGIN = wrongLogin(terms);
  const parsed = loginSchema(terms).safeParse({
    identifier: formData.get("identifier"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ogiltiga uppgifter." };
  }

  const { identifier, password } = parsed.data;
  const email = identifier.includes("@")
    ? identifier
    : await getLoginEmailForApartment(identifier);

  // Försöket räknas på kontot innan lösenordet prövas och lämnas tillbaka om
  // det lyckas. Finns inget konto räknas det bara på besökaren.
  const attempt = await reserveAttempt("login", email);
  if (!attempt.allowed) return { error: attempt.message };
  if (!email) return { error: WRONG_LOGIN };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.message.toLowerCase().includes("not confirmed")) {
      return { error: "E-postadressen är inte bekräftad ännu." };
    }
    return { error: WRONG_LOGIN };
  }
  attempt.refund();

  // Inloggningen är gemensam för alla föreningar i databasen, men profilen hör
  // till EN förening. Den som hamnat på fel förenings sida ska få veta det.
  const member = await getMemberByEmail(email);
  if (!member) {
    await supabase.auth.signOut();
    return {
      error: `Det finns inget konto för den här föreningen. ${noAccountHelp(terms)}`,
    };
  }
  // Väntande och spärrade konton finns bara kvar från tiden med registrering.
  if (member.status !== "approved") {
    await supabase.auth.signOut();
    return {
      error: `Kontot är inte aktivt. ${noAccountHelp(terms)}`,
    };
  }

  // Den som skickats hit från en skyddad sida ska tillbaka dit efter inloggningen.
  const next = safeNextPath(String(formData.get("next") ?? ""));
  if (effectiveRole(member.email, member.role) === "admin") {
    // Med strömbrytaren Tvåfaktor för styrelsen kommer koden från appen först.
    redirect(features.adminMfa ? "/tvafaktor" : next ?? "/admin");
  }
  redirect(next ?? "/medlem");
}
