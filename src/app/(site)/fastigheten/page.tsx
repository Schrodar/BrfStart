import type { Metadata } from "next";
import { getAssociationInfo } from "@/lib/data";
import { getSiteSettings, type SiteSettings } from "@/lib/site-settings";
import type { AssociationInfo } from "@/lib/types";
import { Card, CardBody, Container, PageIntro, Section } from "@/components/ui";

/** Rubrik och ingress: Fastigheten i en BRF, Området i en samfällighet. */
function intro({ kind, terms }: SiteSettings): { title: string; description: string } {
  return kind === "samfallighet"
    ? {
        title: terms.areaPageTitle,
        description: `Om ${terms.groupDefinite} och ${terms.associationGenitive} gemensamma anläggningar.`,
      }
    : {
        title: terms.areaPageTitle,
        description: "Om huset, gemensamma utrymmen och vad som ingår i boendet.",
      };
}

export async function generateMetadata(): Promise<Metadata> {
  return intro(await getSiteSettings());
}

/**
 * Fakta för samfälligheten. Uppvärmning, tvätt, energiklass och mark gäller
 * varje fastighet för sig och visas inte.
 */
function propertyFacts(info: AssociationInfo, settings: SiteSettings) {
  return [
    { label: "Bildad", value: info.builtYear ? String(info.builtYear) : "" },
    {
      label: `Antal ${settings.terms.units}`,
      value: info.apartments ? String(info.apartments) : "",
    },
    { label: "Gemensamma anläggningar", value: info.commonAreas },
    { label: "Parkering", value: info.parking },
    { label: "Bredband och TV", value: info.broadband },
  ];
}

function apartmentFacts(info: AssociationInfo) {
  return [
    { label: "Byggår", value: info.builtYear ? String(info.builtYear) : "" },
    {
      label: "Antal lägenheter",
      value: info.apartments ? String(info.apartments) : "",
    },
    { label: "Uppvärmning", value: info.heating },
    { label: "Bredband och TV", value: info.broadband },
    { label: "Parkering", value: info.parking },
    { label: "Tvätt", value: info.laundry },
    { label: "Gemensamma utrymmen", value: info.commonAreas },
    { label: "Energiklass", value: info.energyClass },
  ];
}

/**
 * Sidan var tidigare ett tomt skal med en text om att innehållet "fylls på av
 * styrelsen". Den visar nu fastighetsfälten ur Föreningsinfo och hoppar över
 * det som inte är ifyllt. I en samfällighet handlar sidan om området.
 */
export default async function FastighetenPage() {
  const [info, settings] = await Promise.all([getAssociationInfo(), getSiteSettings()]);
  const samf = settings.kind === "samfallighet";
  const { title, description } = intro(settings);

  const facts = (samf ? propertyFacts(info, settings) : apartmentFacts(info)).filter(
    (f) => f.value,
  );

  return (
    <Section>
      <Container>
        <PageIntro eyebrow="Om föreningen" title={title} description={description} />

        <div className="mt-12 max-w-2xl space-y-8">
          {facts.length === 0 ? (
            <Card>
              <CardBody className="py-6 text-sm text-muted">
                Styrelsen har inte fyllt i uppgifter om {settings.terms.areaDefinite} ännu.
              </CardBody>
            </Card>
          ) : (
            <Card>
              <CardBody>
                <dl className="divide-y divide-border">
                  {facts.map((f) => (
                    <div
                      key={f.label}
                      className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-3 sm:gap-4"
                    >
                      <dt className="text-sm font-medium text-muted">
                        {f.label}
                      </dt>
                      <dd className="text-sm text-foreground sm:col-span-2">
                        {f.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </CardBody>
            </Card>
          )}

          {info.renovationsDone.length > 0 ? (
            <Card>
              <CardBody>
                <h2 className="title-card">
                  {samf ? "Genomfört underhåll" : "Genomförda renoveringar"}
                </h2>
                <ul className="mt-3 space-y-1.5 text-sm text-foreground">
                  {info.renovationsDone.map((item) => (
                    <li key={item} className="flex gap-2">
                      <span className="text-moss">✓</span>
                      {item}
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </Container>
    </Section>
  );
}
