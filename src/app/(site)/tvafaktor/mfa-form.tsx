"use client";

import { useActionState } from "react";
import { Field, FormError, Input, SubmitButton } from "@/components/ui";
import { prepareMfaAction, verifyMfaAction, logoutMfaAction, type MfaSetupState, type MfaState } from "./actions";

export function MfaForm() {
  const [setup, prepare] = useActionState<MfaSetupState, FormData>(prepareMfaAction, {});
  const [verification, verify] = useActionState<MfaState, FormData>(verifyMfaAction, {});
  const [logout, signOut] = useActionState<MfaState, FormData>(logoutMfaAction, {});

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">
        Styrelsens personliga konton kräver en kod från en autentiseringsapp.
        Första gången kopplar du appen till kontot och bekräftar med en kod.
      </p>
      <form action={prepare} className="space-y-3">
        <FormError>{setup.error}</FormError>
        <SubmitButton pendingText="Förbereder…" variant="secondary">
          {setup.factors ? "Förbered tvåfaktor igen" : "Fortsätt med tvåfaktor"}
        </SubmitButton>
      </form>
      {setup.factors?.length ? (
        <>
          {setup.qr ? (
            <div className="space-y-3">
              <p className="text-sm">Skanna QR-koden med din autentiseringsapp.</p>
              {/* Supabases QR visas som en bild, aldrig som osanerad inline-HTML. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={setup.qr} alt="QR-kod för registrering av tvåfaktor" width={200} height={200} className="bg-white p-2" />
              <p className="break-all text-sm">Kan du inte skanna? Ange nyckeln manuellt: <code>{setup.secret}</code></p>
              <p className="text-xs text-muted">Håll QR-koden och nyckeln privata. Spara appens säkerhetskopia på en säker plats.</p>
            </div>
          ) : null}
          <form action={verify} className="space-y-4">
            <FormError>{verification.error}</FormError>
            {setup.factors.length === 1 ? (
              <input type="hidden" name="factorId" value={setup.factors[0].id} />
            ) : (
              <Field htmlFor="factorId" label="Autentiseringsapp">
                <select id="factorId" name="factorId" className="w-full rounded-lg border border-border p-3">
                  {setup.factors.map((factor) => <option key={factor.id} value={factor.id}>{factor.name}</option>)}
                </select>
              </Field>
            )}
            <Field label="Sexsiffrig kod" htmlFor="code" required>
              <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} required />
            </Field>
            <SubmitButton pendingText="Kontrollerar…">Bekräfta och öppna adminpanelen</SubmitButton>
          </form>
        </>
      ) : null}
      <p className="text-sm text-muted">
        Borttappad autentiseringsapp? Kontakta JnM via styrelsens kända kontaktväg.
        Återställning kräver identitetskontroll. Ett nytt lösenord eller hushållets kod tar inte bort tvåfaktor.
      </p>
      <form action={signOut} className="space-y-2">
        <FormError>{logout.error}</FormError>
        <SubmitButton variant="ghost" pendingText="Loggar ut…">Avbryt och logga ut</SubmitButton>
      </form>
    </div>
  );
}
