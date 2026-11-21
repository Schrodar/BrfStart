import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getFaqAdminData } from "@/lib/data";
import { groupFaq } from "@/lib/faq";
import { cn } from "@/lib/utils";
import { FaqPageContent } from "@/components/faq/faq-page";
import { requireFeature } from "@/lib/site-settings";

interface Props {
  /** ?utkast=nej visar bara det besökarna ser just nu. */
  searchParams: Promise<{ utkast?: string }>;
}

/**
 * Sidan Vanliga frågor som besökarna ser den – med utkasten inräknade och
 * märkta, så att styrelsen ser resultatet innan något publiceras. Samma
 * komponent som den publika sidan, i sajtens eget tema.
 */
export default async function FaqPreviewPage({ searchParams }: Props) {
  await requireFeature("faq");
  await requireAdmin();
  const [{ categories, items }, { utkast }] = await Promise.all([
    getFaqAdminData(),
    searchParams,
  ]);
  const withDrafts = utkast !== "nej";
  const groups = groupFaq(categories, items, { includeDrafts: withDrafts });
  const drafts = items.filter((i) => !i.published).length;

  const tab = (active: boolean) =>
    cn(
      "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
      active ? "bg-white text-foreground shadow-sm" : "text-muted hover:text-foreground",
    );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 rounded-card border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-semibold">Förhandsgranskning</p>
          <p className="mt-0.5 text-sm text-muted">
            {withDrafts
              ? drafts > 0
                ? `Utkasten (${drafts}) är märkta och syns inte för besökarna förrän de publiceras.`
                : "Alla frågor är publicerade – så här ser sidan ut för besökarna."
              : "Bara publicerade frågor – precis det besökarna ser just nu."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <nav aria-label="Vad som visas" className="flex rounded-lg bg-background p-1">
            <Link
              href="/admin/vanliga-fragor/forhandsgranska"
              aria-current={withDrafts ? "page" : undefined}
              className={tab(withDrafts)}
            >
              Med utkast
            </Link>
            <Link
              href="/admin/vanliga-fragor/forhandsgranska?utkast=nej"
              aria-current={withDrafts ? undefined : "page"}
              className={tab(!withDrafts)}
            >
              Som besökare
            </Link>
          </nav>
          <Link
            href="/admin/vanliga-fragor"
            className="text-sm font-medium text-brand-700 hover:underline"
          >
            ← Tillbaka till frågorna
          </Link>
        </div>
      </div>

      {/* theme-site: den publika sajtens färger och typsnitt inne i admin. */}
      <div className="theme-site overflow-hidden rounded-card border border-border bg-background">
        <FaqPageContent groups={groups} />
      </div>
    </div>
  );
}
