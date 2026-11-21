import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getFaqAdminData } from "@/lib/data";
import { buttonClasses, PageHeader } from "@/components/ui";
import { FaqAdmin } from "./faq-admin";
import { SavedNotice } from "./saved-notice";
import { requireFeature } from "@/lib/site-settings";

interface Props {
  searchParams: Promise<{ sparad?: string }>;
}

export default async function AdminFaqPage({ searchParams }: Props) {
  await requireFeature("faq");
  // Även här, inte bara i adminlayouten: en layout körs inte om vid navigering
  // mellan sidor, så sidan som hämtar utkasten kontrollerar själv.
  await requireAdmin();
  const [{ categories, items }, { sparad }] = await Promise.all([
    getFaqAdminData(),
    searchParams,
  ]);

  const saved = sparad ? items.find((i) => i.id === sparad) : undefined;
  const drafts = items.filter((i) => !i.published).length;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Vanliga frågor (FAQ)"
        description="Frågor och svar som visas på sidan Vanliga frågor. Bara publicerade frågor syns för besökarna – utkast syns bara här."
        actions={
          <>
            <Link
              href="/admin/vanliga-fragor/forhandsgranska"
              className={buttonClasses("secondary", "sm")}
            >
              Förhandsgranska
            </Link>
            <Link href="/admin/vanliga-fragor/ny" className={buttonClasses("primary", "sm")}>
              Lägg till fråga
            </Link>
          </>
        }
      />

      {saved ? (
        <SavedNotice
          message={
            saved.published
              ? `Frågan ”${saved.question}” är sparad och syns nu på webbplatsen.`
              : `Frågan ”${saved.question}” är sparad som utkast. Den syns inte för besökare förrän du publicerar den.`
          }
        />
      ) : null}

      {items.length > 0 ? (
        <p className="text-sm text-muted">
          {items.length} {items.length === 1 ? "fråga" : "frågor"} ·{" "}
          {items.length - drafts} publicerade
          {drafts > 0 ? ` · ${drafts} utkast` : ""} ·{" "}
          <a
            href="/vanliga-fragor"
            target="_blank"
            rel="noopener"
            className="font-medium text-brand-700 hover:underline"
          >
            Öppna sidan på webbplatsen ↗
          </a>
        </p>
      ) : null}

      <FaqAdmin categories={categories} items={items} />
    </div>
  );
}
