import type { Metadata } from "next";
import { getPublishedFaqGroups } from "@/lib/data";
import { FaqPageContent } from "@/components/faq/faq-page";

export const metadata: Metadata = {
  title: "Vanliga frågor",
  description:
    "Svar på vanliga frågor från boende och blivande medlemmar – sök eller bläddra bland kategorierna.",
};

/**
 * Bara publicerade frågor hämtas. Sidan byggs om när styrelsen ändrar något
 * (revalidatePath i admin/vanliga-fragor/actions.ts).
 */
export default async function FaqPage() {
  const groups = await getPublishedFaqGroups();
  return <FaqPageContent groups={groups} />;
}
