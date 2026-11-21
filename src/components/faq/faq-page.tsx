import Link from "next/link";
import { siteConfig } from "@/config/siteConfig";
import type { FaqGroup } from "@/lib/types";
import { buttonClasses, Container, PageIntro, Section } from "@/components/ui";
import { FaqBrowser } from "./faq-browser";

function QuestionIcon() {
  return (
    <svg
      width="26"
      height="26"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9.25" />
      <path d="M9.6 9.3a2.5 2.5 0 0 1 4.85.85c0 1.65-2.45 2.2-2.45 3.6" />
      <path d="M12 16.9h.01" />
    </svg>
  );
}

/** Inga publicerade frågor än: säg det rakt och visa vart man vänder sig under tiden. */
function EmptyFaq() {
  return (
    <div className="rounded-card border border-border bg-surface px-6 py-14 text-center shadow-[var(--card-shadow)] sm:px-10 sm:py-16">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-sand/60 text-moss">
        <QuestionIcon />
      </span>
      <h2 className="title-card mt-5">Här kommer svar på vanliga frågor</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
        Styrelsen samlar svar på det som boende och blivande medlemmar ofta
        undrar över. Tills dess svarar vi gärna direkt.
      </p>
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <Link href={siteConfig.links.contact} className={buttonClasses("primary")}>
          Kontakta styrelsen
        </Link>
        <Link href={siteConfig.links.faultReport} className={buttonClasses("secondary")}>
          Felanmälan
        </Link>
      </div>
    </div>
  );
}

/**
 * Sidan Vanliga frågor: rubrik, sök och kategorier, och en väg vidare för den
 * som inte hittade svaret. Används av den publika sidan och av
 * förhandsgranskningen i admin, så att de alltid ser likadana ut.
 */
export function FaqPageContent({ groups }: { groups: FaqGroup[] }) {
  // Hänvisa bara till det som faktiskt finns på sidan.
  const howTo =
    groups.length > 1
      ? " Sök efter ett ord eller välj en kategori."
      : groups.length === 1
        ? " Sök efter ett ord för att hitta svaret direkt."
        : "";

  return (
    <Section>
      <Container>
        <PageIntro
          eyebrow="För boende"
          title="Vanliga frågor"
          description={`Svar på det som boende och blivande medlemmar oftast undrar över.${howTo}`}
        />

        <div className="mt-10 sm:mt-12">
          {groups.length === 0 ? <EmptyFaq /> : <FaqBrowser groups={groups} />}
        </div>

        {groups.length > 0 ? (
          <aside className="mt-14 flex flex-col gap-6 rounded-card border border-border bg-sand/30 px-6 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <div>
              <h2 className="title-card">Hittade du inte svaret?</h2>
              <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">
                Hör av dig till styrelsen. Gäller det något som behöver lagas
                i huset, gör en felanmälan.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3">
              <Link href={siteConfig.links.contact} className={buttonClasses("primary")}>
                Kontakta styrelsen
              </Link>
              <Link href={siteConfig.links.faultReport} className={buttonClasses("secondary")}>
                Felanmälan
              </Link>
            </div>
          </aside>
        ) : null}
      </Container>
    </Section>
  );
}
