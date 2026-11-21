"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { submitMaintenance, type MaintenanceState } from "./actions";
import { HONEYPOT_FIELD } from "@/lib/form";
import { useCurrentMember } from "@/lib/use-current-member";
import { useTerms } from "@/components/site-settings-provider";
import {
  Button,
  Field,
  FormError,
  FormSuccess,
  Input,
  Select,
  Textarea,
} from "@/components/ui";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Skickar…" : "Skicka felanmälan"}
    </Button>
  );
}

export function MaintenanceForm({
  categories,
}: {
  categories: { id: string; name: string }[];
}) {
  const [state, action] = useActionState<MaintenanceState, FormData>(
    submitMaintenance,
    {},
  );

  // Inloggad anmälare, läst i webbläsaren (sidan är statisk). Ärendet kopplas
  // till kontot i server action:en oavsett vad som visas här.
  const { member: me } = useCurrentMember();
  const terms = useTerms();
  const signedInAs = me
    ? me.apartmentNumber
      ? `${terms.unit} ${me.apartmentNumber}`
      : me.fullName
    : null;

  if (state.success) {
    return (
      <div className="space-y-3">
        <FormSuccess>{state.success}</FormSuccess>
        {me ? (
          <p className="text-sm text-muted">
            Ärendet syns under{" "}
            <Link
              href="/medlem/felanmalningar"
              className="link-inline font-medium"
            >
              Mina sidor → Felanmälningar
            </Link>
            , där ni ser ny status och styrelsens svar.
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <form action={action} className="space-y-5">
      <FormError>{state.error}</FormError>

      {/* Honeypot mot spam: dolt för både ögon och skärmläsare, och går inte
          att tabba till. Bara för utloggade – servern släpper alltid igenom
          inloggade (se actions.ts). */}
      {me ? null : (
        <div className="sr-only" aria-hidden="true">
          <label htmlFor={HONEYPOT_FIELD}>Lämna det här fältet tomt</label>
          <input
            id={HONEYPOT_FIELD}
            name={HONEYPOT_FIELD}
            type="text"
            tabIndex={-1}
            autoComplete="off"
            defaultValue=""
          />
        </div>
      )}

      {/* Inloggad behövs varken namn eller e-post: ärendet kopplas till kontot,
          och styrelsens svar syns på Mina sidor. */}
      {me ? (
        <p className="rounded-lg bg-brand-50/70 px-3 py-2 text-sm text-brand-800">
          Du är inloggad som{" "}
          <strong className="font-medium">{signedInAs}</strong>. Ärendet kopplas
          till kontot – ni följer det och läser styrelsens svar under Mina sidor.
        </p>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            label="E-post"
            htmlFor="email"
            required
            hint="Styrelsen svarar dig hit om ärendet."
          >
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
            />
          </Field>
          <Field label="Namn" htmlFor="name" hint="Valfritt.">
            <Input id="name" name="name" autoComplete="name" />
          </Field>
        </div>
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Kategori" htmlFor="categoryId" required>
          <Select id="categoryId" name="categoryId" defaultValue="" required>
            <option value="" disabled>
              Välj kategori…
            </option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Var finns felet?" htmlFor="location" required hint="T.ex. tvättstuga plan 1, trapphus B.">
          <Input id="location" name="location" required />
        </Field>
      </div>

      <Field label="Beskrivning" htmlFor="description" required>
        <Textarea
          id="description"
          name="description"
          required
          placeholder="Beskriv felet så tydligt du kan."
        />
      </Field>

      <SubmitButton />
    </form>
  );
}
