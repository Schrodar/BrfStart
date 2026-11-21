"use client";

import { useActionState } from "react";
import type { FormState } from "@/lib/form";
import type { Apartment } from "@/lib/types";
import { useSiteSettings, useTerms } from "@/components/site-settings-provider";
import {
  Field,
  FormError,
  FormSuccess,
  Input,
  SubmitButton,
  Textarea,
} from "@/components/ui";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

interface FactsFormProps {
  apartment: Apartment;
  action: Action;
  /**
   * Får numren ändras? Lägenhetsnumret är de boendes inloggning, så bara JnM
   * ändrar numren (i supportläget). De boende ser dem men kan inte ändra dem.
   */
  editNumbers?: boolean;
}

/** Lägenhetsfakta i en BRF, fastighetens uppgifter i en samfällighet. */
export function FactsForm(props: FactsFormProps) {
  const { kind } = useSiteSettings();
  return kind === "samfallighet" ? (
    <PropertyFactsForm {...props} />
  ) : (
    <ApartmentFactsForm {...props} />
  );
}

function ApartmentFactsForm({ apartment, action, editNumbers = true }: FactsFormProps) {
  const [state, formAction] = useActionState<FormState, FormData>(action, {});

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="apartmentId" value={apartment.id} />
      {state.error ? <FormError>{state.error}</FormError> : null}
      {state.success ? <FormSuccess>{state.success}</FormSuccess> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        {editNumbers ? (
          <>
            <Field
              label="Lägenhetsnummer"
              htmlFor="number"
              required
              hint="Föreningens eget nummer. Unikt i föreningen – och de boendes inloggning."
            >
              <Input
                id="number"
                name="number"
                defaultValue={apartment.number}
                required
              />
            </Field>
            <Field
              label="Lantmäteriets nummer"
              htmlFor="standardNumber"
              hint="T.ex. 1101 – våningsplan (entré = 10) + lägenhet på planet."
            >
              <Input
                id="standardNumber"
                name="standardNumber"
                defaultValue={apartment.standardNumber}
                inputMode="numeric"
              />
            </Field>
          </>
        ) : null}
        <Field label="Våning" htmlFor="floor">
          <Input id="floor" name="floor" defaultValue={apartment.floor} />
        </Field>
        <Field label="Antal rum" htmlFor="rooms">
          <Input
            id="rooms"
            name="rooms"
            defaultValue={apartment.rooms}
            placeholder="t.ex. 3 rok"
          />
        </Field>
        <Field label="Storlek (m²)" htmlFor="sizeSqm">
          <Input
            id="sizeSqm"
            name="sizeSqm"
            defaultValue={apartment.sizeSqm}
            placeholder="t.ex. 72"
          />
        </Field>
      </div>
      <Field label="Beskrivning" htmlFor="description">
        <Textarea
          id="description"
          name="description"
          defaultValue={apartment.description}
        />
      </Field>

      <SubmitButton>Spara lägenhetsfakta</SubmitButton>
    </form>
  );
}

/**
 * Fastighetens uppgifter – numret, fastighetsbeteckningen och en beskrivning.
 * Fastigheter har varken våning, rum eller yta; fälten skickas dolda med sina
 * värden, så att inget som redan finns skrivs över.
 */
function PropertyFactsForm({ apartment, action, editNumbers = true }: FactsFormProps) {
  const terms = useTerms();
  const [state, formAction] = useActionState<FormState, FormData>(action, {});

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="apartmentId" value={apartment.id} />
      <input type="hidden" name="floor" value={apartment.floor} />
      <input type="hidden" name="rooms" value={apartment.rooms} />
      <input type="hidden" name="sizeSqm" value={apartment.sizeSqm} />
      {state.error ? <FormError>{state.error}</FormError> : null}
      {state.success ? <FormSuccess>{state.success}</FormSuccess> : null}

      {editNumbers ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={terms.UnitNumber}
            htmlFor="number"
            required
            hint={`Föreningens eget nummer. Unikt i föreningen – och ${terms.unitGenitive} inloggning.`}
          >
            <Input
              id="number"
              name="number"
              defaultValue={apartment.number}
              required
            />
          </Field>
          <Field
            label={terms.OfficialNumber}
            htmlFor="standardNumber"
            hint="Lantmäteriets beteckning, t.ex. Ekoby 1:23. Valfri."
          >
            <Input
              id="standardNumber"
              name="standardNumber"
              defaultValue={apartment.standardNumber}
            />
          </Field>
        </div>
      ) : (
        <>
          <input type="hidden" name="number" value={apartment.number} />
          <input type="hidden" name="standardNumber" value={apartment.standardNumber} />
        </>
      )}
      <Field
        label="Beskrivning"
        htmlFor="description"
        hint="T.ex. gatuadress eller annat som hjälper styrelsen."
      >
        <Textarea
          id="description"
          name="description"
          defaultValue={apartment.description}
        />
      </Field>

      <SubmitButton>Spara uppgifterna</SubmitButton>
    </form>
  );
}
