import type { Metadata } from "next";
import { getActivation } from "@/lib/data";
import type { Terms } from "@/config/terms";
import { getSiteSettings } from "@/lib/site-settings";
import { Card, CardBody, Container, Section } from "@/components/ui";
import { ActivateForm } from "./activate-form";
import { CodeForm } from "./code-form";

/**
 * Två vägar in:
 *   - utan token: lägenhetens kod från brevet i brevlådan (boende)
 *   - med token: en inbjudan från JnM-panelen (styrelsens personliga konton)
 *
 * Inbjudningslänken bär en engångstoken i adressen, så sidan skickar aldrig
 * vidare den i en referrer och ska inte indexeras.
 */
export const metadata: Metadata = {
  title: "Aktivera konto",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

function CodeActivation({ terms, adminMfa }: { terms: Terms; adminMfa: boolean }) {
  return (
    <Section>
      <Container className="max-w-md">
        <h1 className="title-page text-center text-[2.5rem] sm:text-[3rem]">
          Aktivera kontot
        </h1>
        <p className="mt-2 text-center text-sm text-muted">
          Skriv koden från brevet och välj ett lösenord. Sedan loggar du in med{" "}
          {terms.unitNumberDefinite} och lösenordet.
        </p>
        <Card className="mt-6">
          <CardBody>
            <CodeForm />
          </CardBody>
        </Card>
        <p className="mt-4 text-center text-xs text-muted">
          Koden kan användas en gång inom 14 dagar från att brevet skapades.
          Glömt lösenordet eller utgången kod? Kontakta styrelsen. JnM kontrollerar
          mottagaren och ger {terms.unitDefinite} ett nytt brev. Styrelseadmin får
          en personlig återställningslänk{adminMfa ? " och använder tvåfaktor" : ""}.
        </p>
      </Container>
    </Section>
  );
}

export default async function ActivatePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token = "" } = await searchParams;
  const { terms, features } = await getSiteSettings();
  if (!token) return <CodeActivation terms={terms} adminMfa={features.adminMfa} />;

  const activation = await getActivation(token);
  const invitation = activation?.invitation;
  const step =
    activation?.mode === "verify"
      ? "Bekräfta med lösenordet till ditt befintliga konto"
      : "Välj ett lösenord";

  return (
    <Section>
      <Container className="max-w-md">
        <h1 className="title-page text-center text-[2.5rem] sm:text-[3rem]">
          Aktivera ditt konto
        </h1>

        {activation && invitation ? (
          <>
            <p className="mt-2 text-center text-sm text-muted">
              {invitation.role === "admin"
                ? features.adminMfa
                  ? `Du har bjudits in som styrelseadmin med ett personligt konto. ${step} och bekräfta sedan tvåfaktor för att öppna adminpanelen.`
                  : `Du har bjudits in som styrelseadmin med ett personligt konto. ${step}, så kommer du direkt till adminpanelen.`
                : `Du har bjudits in som ${terms.memberSingular}. ${step}, så kommer du direkt till Mina sidor.`}
            </p>
            <Card className="mt-6">
              <CardBody>
                <ActivateForm
                  token={token}
                  email={invitation.email}
                  fullName={invitation.fullName}
                  apartment={invitation.apartment}
                  isAdmin={invitation.role === "admin"}
                  mode={activation.mode}
                />
              </CardBody>
            </Card>
          </>
        ) : (
          // Samma svar för okänd, använd, återkallad och utgången länk – då
          // avslöjar sidan inget om vilka inbjudningar som finns.
          <Card className="mt-6">
            <CardBody className="py-6 text-center text-sm text-muted">
              Länken är ogiltig eller har gått ut. Be den som bjöd in dig om en
              ny länk.
            </CardBody>
          </Card>
        )}
      </Container>
    </Section>
  );
}
