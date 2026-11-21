import { requireAdmin } from "@/lib/auth";
import { getFaqCategories } from "@/lib/data";
import { PageHeader } from "@/components/ui";
import { createFaqItemAction } from "../actions";
import { FaqForm } from "../faq-form";
import { requireFeature } from "@/lib/site-settings";

interface Props {
  /** ?kategori=<id> väljer kategorin i förväg – från länken i en tom kategori. */
  searchParams: Promise<{ kategori?: string }>;
}

export default async function NewFaqPage({ searchParams }: Props) {
  await requireFeature("faq");
  await requireAdmin();
  const [categories, { kategori }] = await Promise.all([getFaqCategories(), searchParams]);
  const preselected = categories.some((c) => c.id === kategori) ? kategori : "";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Lägg till fråga"
        description="Skriv frågan som besökaren skulle ställa den, och ett svar som går att förstå utan förkunskaper."
      />
      <FaqForm
        action={createFaqItemAction}
        categories={categories}
        defaultCategoryId={preselected}
      />
    </div>
  );
}
