"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import {
  addPhoto,
  endApartmentOwnership,
  endListing,
  getApartmentAccount,
  getApartmentPhotoUploadPrefix,
  publishListing,
  removePhoto,
  setMemberCanManageListing,
  startListing,
  unpublishListing,
  updateListing,
} from "@/lib/data";
import {
  BUCKET_PHOTOS,
  IMAGE_TYPES,
  removeFile,
  uploadFile,
  validateFile,
} from "@/lib/storage";
import type { FormState } from "@/lib/form";
import { assertFeature } from "@/lib/site-settings";

const str = (fd: FormData, key: string) => String(fd.get(key) ?? "");
const aptId = (fd: FormData) => String(fd.get("apartmentId") ?? "");

function revalidate(id?: string) {
  revalidatePath("/admin");
  revalidatePath("/admin/till-salu");
  revalidatePath("/admin/lagenheter");
  revalidatePath("/medlem/min-lagenhet");
  revalidatePath("/medlem/salja");
  if (id) {
    revalidatePath(`/admin/till-salu/${id}`);
    revalidatePath(`/admin/lagenheter/${id}`);
  }
  revalidatePath("/till-salu");
  revalidatePath("/till-salu/[id]", "page");
  revalidatePath("/");
}

/** Påbörjar en annons och går direkt vidare till den. */
export async function startListingAction(fd: FormData): Promise<void> {
  await requireAdmin();
  await assertFeature("listings");
  const id = aptId(fd);
  await startListing(id);
  revalidate(id);
  redirect(`/admin/till-salu/${id}`);
}

export async function updateListingAction(
  _prev: FormState,
  fd: FormData,
): Promise<FormState> {
  await requireAdmin();
  await assertFeature("listings");
  const id = aptId(fd);
  await updateListing(id, {
    price: str(fd, "price"),
    monthlyFee: str(fd, "monthlyFee"),
    viewingInfo: str(fd, "viewingInfo"),
    saleDescription: str(fd, "saleDescription"),
    brokerName: str(fd, "brokerName"),
    brokerPhone: str(fd, "brokerPhone"),
    brokerEmail: str(fd, "brokerEmail"),
    hemnetUrl: str(fd, "hemnetUrl"),
    showFloorPlanPublicly: fd.get("showFloorPlanPublicly") === "on",
  });
  revalidate(id);
  return { success: "Annonsen sparad." };
}

export async function publishAction(fd: FormData): Promise<void> {
  await requireAdmin();
  await assertFeature("listings");
  const id = aptId(fd);
  await publishListing(id);
  revalidate(id);
}

export async function unpublishAction(fd: FormData): Promise<void> {
  await requireAdmin();
  await assertFeature("listings");
  const id = aptId(fd);
  await unpublishListing(id);
  revalidate(id);
}

/** Avslutar försäljningen. Lägenheten och dess foton finns kvar i registret. */
export async function endListingAction(fd: FormData): Promise<void> {
  await requireAdmin();
  await assertFeature("listings");
  const id = aptId(fd);
  await endListing(id);
  revalidate(id);
  redirect("/admin/till-salu");
}

export async function uploadPhotoAction(
  _prev: FormState,
  fd: FormData,
): Promise<FormState> {
  await requireAdmin();
  await assertFeature("listings");
  const id = aptId(fd);
  const file = fd.get("file") as File | null;
  const err = validateFile(file, IMAGE_TYPES);
  if (err) return { error: err };
  const prefix = await getApartmentPhotoUploadPrefix(id);
  if (!prefix) return { error: "Lägenheten finns inte i föreningen." };
  const up = await uploadFile(BUCKET_PHOTOS, prefix, file!);
  if (!up.ok) return { error: up.error };
  try {
    await addPhoto(id, up.path);
  } catch {
    await removeFile(BUCKET_PHOTOS, up.path);
    return { error: "Fotot kunde inte sparas. Försök igen." };
  }
  revalidate(id);
  return { success: "Foto uppladdat." };
}

export async function removePhotoAction(fd: FormData): Promise<void> {
  await requireAdmin();
  await assertFeature("listings");
  const id = aptId(fd);
  const path = await removePhoto(String(fd.get("photoId") ?? ""), id);
  if (path) await removeFile(BUCKET_PHOTOS, path);
  revalidate(id);
}

/**
 * Försäljningen är klar: lägenhetens konto raderas så att säljaren loggas ut,
 * annonsen och bilderna raderas och lägenhetens kod slutar gälla. Fakta och
 * planritning ligger kvar. Köparen får en ny kod i ett brev från JnM.
 */
export async function completeSaleAction(fd: FormData): Promise<void> {
  await requireAdmin();
  await assertFeature("listings");
  const id = aptId(fd);
  await endApartmentOwnership(id);
  revalidate(id);
  redirect("/admin/till-salu");
}

/**
 * Annonsrätt: får lägenhetens konto publicera annonsen själv, eller skickas den
 * till styrelsen? Sätts på lägenheten – kontot slås upp härifrån.
 */
export async function setListingPermissionAction(fd: FormData): Promise<void> {
  await requireAdmin();
  await assertFeature("listings");
  const id = aptId(fd);
  const account = await getApartmentAccount(id);
  if (!account) return;
  await setMemberCanManageListing(account.memberId, fd.get("value") === "1");
  revalidate(id);
}
