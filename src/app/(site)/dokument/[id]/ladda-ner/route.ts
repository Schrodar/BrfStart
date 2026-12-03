import { NextResponse } from "next/server";
import { adminMfaSatisfied, getCurrentUser } from "@/lib/auth";
import { getDocumentForDownload } from "@/lib/data";
import { BUCKET_DOCUMENTS, getSignedUrl } from "@/lib/storage";
import type { DocumentVisibility } from "@/lib/types";

/**
 * Nedladdning av föreningsdokument.
 *
 * Filerna ligger i en PRIVAT bucket och nås bara via en kortlivad signerad URL
 * som genereras här, efter att behörigheten kontrollerats. Signerade URL:er får
 * aldrig renderas i dokumentlistan – de går ut, och en cachad sida skulle ge
 * döda länkar. Den här routen kontrollerar istället vid varje klick.
 *
 * Uppslaget är tenant-scopat (se lib/tenant), så ett id som tillhör en annan
 * förening ger 404 utan extra kontroll här.
 *
 * Saknad behörighet ger 404 och inte 401/redirect: annars går det att räkna ut
 * vilka interna dokument som finns genom att prova id:n.
 */

export const dynamic = "force-dynamic";

function notFound() {
  return new NextResponse("Hittades inte", { status: 404 });
}

/**
 * Får den som är inloggad ladda ner dokumentet? Godkänd krävs även för admins
 * – rollen ensam räcker inte. Styrelsens dokument kräver dessutom admin, och
 * en synlighet som inte finns med här nekas.
 */
async function mayDownload(visibility: DocumentVisibility): Promise<boolean> {
  if (visibility === "public") return true;
  const user = await getCurrentUser();
  if (user?.status !== "approved") return false;
  if (visibility === "member") return true;
  if (visibility === "board") return user.role === "admin" && await adminMfaSatisfied();
  return false;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const doc = await getDocumentForDownload(id);
  if (!doc || !doc.storagePath) return notFound();
  if (!(await mayDownload(doc.visibility))) return notFound();

  const url = await getSignedUrl(BUCKET_DOCUMENTS, doc.storagePath);
  if (!url) return new NextResponse("Filen kunde inte hämtas", { status: 502 });

  return NextResponse.redirect(url);
}
