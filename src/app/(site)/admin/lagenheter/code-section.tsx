import type { Apartment } from "@/lib/types";
import { unitCount } from "@/config/terms";
import { getSiteSettings } from "@/lib/site-settings";
import { Card, CardBody } from "@/components/ui";
import { createCodesAction } from "./actions";
import { CodeLettersButton, type LetterSender } from "./code-letters";

/**
 * Koder och brev för en samling lägenheter – hela föreningen eller ett hus.
 * scope följer createCodesAction: "" = alla, annars hus-id eller "ej-placerade".
 * I en samfällighet är det fastigheter och områden (src/config/terms.ts).
 */
export async function CodeSection({
  apartments,
  scope,
  sender,
  title,
}: {
  apartments: Apartment[];
  scope: string;
  sender: LetterSender;
  title: string;
}) {
  const { terms } = await getSiteSettings();
  const total = apartments.length;
  const withCode = apartments.filter((a) => a.accessCodeCreatedAt).length;
  const activated = apartments.filter((a) => a.ownerMemberId).length;
  const missing = total - withCode;

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Varje {terms.unit} får en kod i ett brev till brevlådan. Koden skapar{" "}
          {terms.unitGenitive} konto på /aktivera. {withCode} av {unitCount(terms, total)}{" "}
          har kod, och {activated} har ett aktiverat konto.
        </p>
      </div>
      <Card>
        <CardBody className="space-y-5">
          {/* Knapparna renderas alltid och döljs med available – annars
              försvinner breven när sidan ritas om efter att koderna skapats. */}
          <CodeLettersButton
            action={createCodesAction}
            fields={{ scope, onlyMissing: "1" }}
            label={`Skapa koder för ${unitCount(terms, missing)} utan kod`}
            sender={sender}
            available={missing > 0}
          />
          <CodeLettersButton
            action={createCodesAction}
            fields={{ scope, onlyMissing: "0" }}
            label="Nya koder för hushållskonton"
            variant="secondary"
            confirmText={`Kontrollera mottagarna först. Berättigade hushåll får nya engångskoder som gäller i 14 dagar. Personliga konton, spärrade konton och äldre hushållsadmins hoppas över. Gamla koder ersätts; befintliga lösenord ändras först när en ny kod används.`}
            sender={sender}
            available={withCode > 0}
          />
          {total === 0 ? (
            <p className="text-sm text-muted">Lägg till {terms.units} först.</p>
          ) : null}
        </CardBody>
      </Card>
    </section>
  );
}
