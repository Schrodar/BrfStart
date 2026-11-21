import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { getFaqCategories, getFaqItemById } from "@/lib/data";
import { formatDateTime } from "@/lib/utils";
import { PageHeader } from "@/components/ui";
import { updateFaqItemAction } from "../actions";
import { FaqForm } from "../faq-form";
import { requireFeature } from "@/lib/site-settings";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function EditFaqPage({ params }: Props) {
  await requireFeature("faq");
  await requireAdmin();
  const { id } = await params;
  const [item, categories] = await Promise.all([getFaqItemById(id), getFaqCategories()]);
  if (!item) notFound();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Redigera fråga"
        description={`Skapad ${formatDateTime(item.createdAt)} · senast ändrad ${formatDateTime(item.updatedAt)}`}
      />
      <FaqForm action={updateFaqItemAction} categories={categories} item={item} />
    </div>
  );
}
