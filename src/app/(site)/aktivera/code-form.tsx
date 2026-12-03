"use client";

import { useActionState } from "react";
import { Field, FormError, Input, SubmitButton } from "@/components/ui";
import { useTerms } from "@/components/site-settings-provider";
import { activateWithCodeAction, type ActivateState } from "./actions";

/** En tidsbegränsad engångskod för hushållets medlemskonto. */
export function CodeForm() {
  const terms = useTerms();
  const [state, action] = useActionState<ActivateState, FormData>(
    activateWithCodeAction,
    {},
  );

  return (
    <form action={action} className="space-y-5">
      <FormError>{state.error}</FormError>

      <Field
        label="Kod"
        htmlFor="code"
        required
        hint="Engångskoden står i brevet, till exempel K7QF-M2XP-9CRT. Den gäller i 14 dagar."
      >
        <Input
          id="code"
          name="code"
          required
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="font-mono uppercase tracking-wider"
        />
      </Field>

      <Field
        label="Välj lösenord"
        htmlFor="password"
        required
        hint={`8–128 tecken. En ny kod från JnM kan återställa ${terms.unitGenitive} vanliga medlemskonto. Styrelseadmin återställs separat.`}
      >
        <Input
          id="password"
          name="password"
          type="password"
          required
          minLength={8}
          maxLength={128}
          autoComplete="new-password"
        />
      </Field>

      <Field label="Upprepa lösenordet" htmlFor="confirm" required>
        <Input
          id="confirm"
          name="confirm"
          type="password"
          required
          minLength={8}
          maxLength={128}
          autoComplete="new-password"
        />
      </Field>

      <SubmitButton pendingText="Aktiverar…" className="w-full">
        Aktivera kontot
      </SubmitButton>
    </form>
  );
}
