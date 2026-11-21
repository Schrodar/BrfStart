import type { Metadata } from "next";
import Link from "next/link";
import { buildNavGroups, navGroupTitle } from "@/config/site";
import { getAssociationInfo, getEconomyFigures } from "@/lib/data";
import { publishedFigures } from "@/lib/key-figures";
import { getSiteSettings, isEnabled } from "@/lib/site-settings";
import { KeyFiguresCard } from "@/components/key-figures";
import { Card, CardBody, Container, PageIntro, Section } from "@/components/ui";

/** Utan bostadsrätternas nyckeltal handlar sidan om avgiften och ekonomin. */
export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Föreningens ekonomi",
    description: (await isEnabled("keyFigures"))
      ? "Föreningens nyckeltal, avgifter och underhåll."
      : "Föreningens avgift, ekonomi och underhåll.",
  };
}

/**
 * Nyckeltalen (Admin → Ekonomi) och de ekonomirelaterade fälten ur
 * Föreningsinfo. Det som inte är ifyllt hoppas över – hellre kort än påhittad.
 * Nyckeltalen visas bara när brytaren keyFigures är påslagen.
 */
export default async function EkonomiPage() {
  const [info, economy, settings] = await Promise.all([
    getAssociationInfo(),
    getEconomyFigures(),
    getSiteSettings(),
  ]);
  const keyFigures = settings.features.keyFigures;
  const figures = keyFigures ? publishedFigures(economy) : [];
  // Sidan ligger under Köpa bostad, eller under Om föreningen när den gruppen saknas.
  const eyebrow = navGroupTitle(buildNavGroups(settings), "/ekonomi") ?? "Om föreningen";

  const blocks = [
    { title: "Avgiften", body: info.feesInfo },
    { title: "Ekonomin i korthet", body: info.economySummary },
  ].filter((b) => b.body);

  return (
    <Section>
      <Container>
        <PageIntro
          eyebrow={eyebrow}
          title="Föreningens ekonomi"
          description={
            keyFigures
              ? "Nyckeltal, avgiftsnivå, vad som ingår och planerat underhåll."
              : "Avgiften, ekonomin i korthet och planerat underhåll."
          }
        />

        <div className="mt-12 max-w-2xl space-y-8">
          {keyFigures ? (
            <KeyFiguresCard figures={figures} fiscalYear={economy.fiscalYear} />
          ) : null}

          {blocks.length === 0 && figures.length === 0 ? (
            <Card>
              <CardBody className="py-6 text-sm text-muted">
                Styrelsen har inte fyllt i uppgifter om ekonomin ännu. De
                fullständiga siffrorna finns i{" "}
                <Link
                  href="/arsredovisningar"
                  className="link-inline"
                >
                  årsredovisningarna
                </Link>
                .
              </CardBody>
            </Card>
          ) : (
            blocks.map((b) => (
              <Card key={b.title}>
                <CardBody>
                  <h2 className="title-card">{b.title}</h2>
                  <p className="mt-2 text-sm text-foreground">{b.body}</p>
                </CardBody>
              </Card>
            ))
          )}

          {info.renovationsPlanned.length > 0 ? (
            <Card>
              <CardBody>
                <h2 className="title-card">Planerat underhåll</h2>
                <ul className="mt-3 space-y-1.5 text-sm text-foreground">
                  {info.renovationsPlanned.map((item) => (
                    <li key={item} className="flex gap-2">
                      <span className="text-moss">→</span>
                      {item}
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          ) : null}

          <p className="text-sm text-muted">
            För fullständiga siffror, se de senaste{" "}
            <Link
              href="/arsredovisningar"
              className="link-inline"
            >
              årsredovisningarna
            </Link>
            .
          </p>
        </div>
      </Container>
    </Section>
  );
}
