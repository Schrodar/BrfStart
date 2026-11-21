import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getEconomyFigures } from "@/lib/data";
import { formatDateTime } from "@/lib/utils";
import { StaleFiguresNotice } from "@/components/key-figures";
import { PageHeader } from "@/components/ui";
import { KeyFiguresForm } from "./key-figures-form";
import { requireFeature } from "@/lib/site-settings";

export default async function AdminEconomyPage() {
  await requireFeature("keyFigures");
  await requireAdmin();
  const figures = await getEconomyFigures();

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title="Ekonomi"
        description={
          <>
            Räkna ut föreningens nyckeltal med siffrorna från årsredovisningen.
            Det du sparar visas på sidan{" "}
            <Link href="/ekonomi" className="text-brand-700 hover:underline">
              Föreningens ekonomi
            </Link>
            .
          </>
        }
      />
      <StaleFiguresNotice figures={figures} />
      <KeyFiguresForm
        initial={figures}
        savedAtLabel={figures.updatedAt ? formatDateTime(figures.updatedAt) : null}
      />
    </div>
  );
}
