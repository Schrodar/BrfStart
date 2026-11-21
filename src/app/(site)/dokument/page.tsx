import type { Metadata } from "next";
import Link from "next/link";
import { getPublicDocuments } from "@/lib/data";
import { Container, PageIntro, Section } from "@/components/ui";
import { GroupedDocumentList } from "@/components/document-list";
import { GuestOnly } from "@/components/guest-only";
import { getSiteSettings } from "@/lib/site-settings";

export const metadata: Metadata = {
  title: "Dokument",
};

export default async function DocumentsPage() {
  const [documents, { terms }] = await Promise.all([
    getPublicDocuments(),
    getSiteSettings(),
  ]);

  return (
    <Section>
      <Container>
        <PageIntro
          eyebrow={terms.membersGroupTitle}
          title="Dokument"
          description="Föreningens offentliga dokument. Interna dokument som styrelseprotokoll finns på medlemssidorna."
        />

        <div className="mt-12">
          <GroupedDocumentList documents={documents} pageLinks />
        </div>

        {/* Uppmaningen att logga in säger inget till den som redan är det.
            Sidan är statisk, så det avgörs i webbläsaren. */}
        <GuestOnly>
          <p className="mt-6 text-sm text-muted">
            Är du {terms.memberSingular}? Fler dokument finns när du är{" "}
            <Link href="/logga-in" className="link-inline">
              inloggad
            </Link>
            .
          </p>
        </GuestOnly>
      </Container>
    </Section>
  );
}
