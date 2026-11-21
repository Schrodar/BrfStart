import { DisplayBoard } from "@/components/display/display-board";
import { requireFeature } from "@/lib/site-settings";

/**
 * Skärmens sida. Den läser ingenting på servern – skärmen hämtar sitt innehåll
 * själv från /api/tavla – så att samma skal kan serveras ur service workerns
 * cache när nätet ligger nere.
 */
export default async function BoardPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  await requireFeature("displays");
  const { token } = await params;
  return <DisplayBoard token={token} />;
}
