"use client";

import { useActionState } from "react";
import { updateAssociationInfoAction } from "./actions";
import type { FormState } from "@/lib/form";
import type { AssociationInfo } from "@/lib/types";
import type { Terms } from "@/config/terms";
import { useSiteSettings } from "@/components/site-settings-provider";
import {
  Field,
  FormSuccess,
  Input,
  SubmitButton,
  Textarea,
} from "@/components/ui";

/**
 * Föreningens fakta. En samfällighet har andra fält än en BRF: mark,
 * uppvärmning, tvätt, energiklass och husdjur gäller varje fastighet för sig
 * och visas inte. De skickas dolda med sina värden, så att inget som redan
 * finns skrivs över.
 */
export function InfoForm({ info }: { info: AssociationInfo }) {
  const { kind, terms } = useSiteSettings();
  const samf = kind === "samfallighet";
  const [state, action] = useActionState<FormState, FormData>(
    updateAssociationInfoAction,
    {},
  );

  return (
    <form action={action} className="space-y-6">
      {state.success ? <FormSuccess>{state.success}</FormSuccess> : null}

      {samf ? <PropertyFields info={info} terms={terms} /> : <ApartmentFields info={info} />}

      <Field
        label={samf ? "Avgiften – vad den täcker" : "Avgift – vad ingår"}
        htmlFor="feesInfo"
      >
        <Textarea
          id="feesInfo"
          name="feesInfo"
          defaultValue={info.feesInfo}
          className="min-h-20"
        />
      </Field>
      <Field label="Ekonomi (sammanfattning)" htmlFor="economySummary">
        <Textarea
          id="economySummary"
          name="economySummary"
          defaultValue={info.economySummary}
          className="min-h-20"
        />
      </Field>
      <Field
        label={samf ? "Genomfört underhåll" : "Genomförda renoveringar"}
        htmlFor="renovationsDone"
        hint="En per rad."
      >
        <Textarea
          id="renovationsDone"
          name="renovationsDone"
          defaultValue={info.renovationsDone.join("\n")}
        />
      </Field>
      <Field
        label="Planerat underhåll"
        htmlFor="renovationsPlanned"
        hint="En per rad."
      >
        <Textarea
          id="renovationsPlanned"
          name="renovationsPlanned"
          defaultValue={info.renovationsPlanned.join("\n")}
        />
      </Field>

      <SubmitButton>Spara föreningsinfo</SubmitButton>
    </form>
  );
}

/** Bostadsrättsföreningens fält. */
function ApartmentFields({ info }: { info: AssociationInfo }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Byggår" htmlFor="builtYear">
          <Input
            id="builtYear"
            name="builtYear"
            type="number"
            defaultValue={info.builtYear}
          />
        </Field>
        <Field label="Antal lägenheter" htmlFor="apartments">
          <Input
            id="apartments"
            name="apartments"
            type="number"
            defaultValue={info.apartments}
          />
        </Field>
        <Field label="Föreningsform" htmlFor="associationType">
          <Input
            id="associationType"
            name="associationType"
            defaultValue={info.associationType}
          />
        </Field>
        <Field label="Mark" htmlFor="landOwnership">
          <Input
            id="landOwnership"
            name="landOwnership"
            defaultValue={info.landOwnership}
          />
        </Field>
        <Field label="Uppvärmning" htmlFor="heating">
          <Input id="heating" name="heating" defaultValue={info.heating} />
        </Field>
        <Field label="Bredband/TV" htmlFor="broadband">
          <Input
            id="broadband"
            name="broadband"
            defaultValue={info.broadband}
          />
        </Field>
        <Field label="Parkering" htmlFor="parking">
          <Input id="parking" name="parking" defaultValue={info.parking} />
        </Field>
        <Field label="Tvätt" htmlFor="laundry">
          <Input id="laundry" name="laundry" defaultValue={info.laundry} />
        </Field>
        <Field label="Gemensamma utrymmen" htmlFor="commonAreas">
          <Input
            id="commonAreas"
            name="commonAreas"
            defaultValue={info.commonAreas}
          />
        </Field>
        <Field label="Energiklass" htmlFor="energyClass">
          <Input
            id="energyClass"
            name="energyClass"
            defaultValue={info.energyClass}
          />
        </Field>
      </div>

      <Field label="Husdjur / andrahandsuthyrning" htmlFor="pets">
        <Textarea id="pets" name="pets" defaultValue={info.pets} className="min-h-20" />
      </Field>
    </>
  );
}

/** Samfällighetens fält. Det som gäller varje fastighet för sig skickas dolt. */
function PropertyFields({ info, terms }: { info: AssociationInfo; terms: Terms }) {
  return (
    <>
      <input type="hidden" name="landOwnership" value={info.landOwnership} />
      <input type="hidden" name="heating" value={info.heating} />
      <input type="hidden" name="laundry" value={info.laundry} />
      <input type="hidden" name="energyClass" value={info.energyClass} />
      <input type="hidden" name="pets" value={info.pets} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Bildad (år)" htmlFor="builtYear">
          <Input
            id="builtYear"
            name="builtYear"
            type="number"
            defaultValue={info.builtYear}
          />
        </Field>
        <Field label={`Antal ${terms.units}`} htmlFor="apartments">
          <Input
            id="apartments"
            name="apartments"
            type="number"
            defaultValue={info.apartments}
          />
        </Field>
        <Field
          label="Föreningsform"
          htmlFor="associationType"
          hint="T.ex. Samfällighetsförening."
        >
          <Input
            id="associationType"
            name="associationType"
            defaultValue={info.associationType}
          />
        </Field>
        <Field label="Parkering" htmlFor="parking">
          <Input id="parking" name="parking" defaultValue={info.parking} />
        </Field>
        <Field label="Bredband/TV" htmlFor="broadband">
          <Input
            id="broadband"
            name="broadband"
            defaultValue={info.broadband}
          />
        </Field>
      </div>

      <Field
        label="Gemensamma anläggningar"
        htmlFor="commonAreas"
        hint="T.ex. vägar, belysning, lekplats och grönytor."
      >
        <Textarea
          id="commonAreas"
          name="commonAreas"
          defaultValue={info.commonAreas}
          className="min-h-20"
        />
      </Field>
    </>
  );
}
