import Link from "next/link";
import { notFound } from "next/navigation";
import { getSupportSession, requireAdmin } from "@/lib/auth";
import { getApartmentAccount, getApartmentById } from "@/lib/data";
import { formatDate } from "@/lib/utils";
import { Badge, Card, CardBody, PageHeader } from "@/components/ui";
import { ListingForm } from "@/components/apartment/listing-form";
import { PhotoManager } from "@/components/apartment/photo-manager";
import {
  completeSaleAction,
  endListingAction,
  publishAction,
  removePhotoAction,
  setListingPermissionAction,
  unpublishAction,
  updateListingAction,
  uploadPhotoAction,
} from "../actions";
import { requireFeature } from "@/lib/site-settings";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function AdminListingEditPage({ params }: Props) {
  await requireFeature("listings");
  await requireAdmin();
  const { id } = await params;
  const [apartment, account, support] = await Promise.all([
    getApartmentById(id),
    getApartmentAccount(id),
    getSupportSession(),
  ]);
  if (!apartment || !apartment.forSale) notFound();

  const published = apartment.listingStatus === "published";

  return (
    <div className="space-y-8">
      <PageHeader
        title={`Annons – lägenhet ${apartment.number}`}
        description={
          [apartment.rooms, apartment.sizeSqm && `${apartment.sizeSqm} m²`]
            .filter(Boolean)
            .join(" · ") || undefined
        }
        actions={
          // Lägenhetsregistret sköts av JnM i supportläget.
          support ? (
            <Link
              href={`/admin/lagenheter/${apartment.id}`}
              className="text-sm font-medium text-brand-700 hover:underline"
            >
              Lägenhetsuppgifter →
            </Link>
          ) : undefined
        }
      />

      <Card>
        <CardBody className="flex flex-wrap items-center justify-between gap-3">
          <div className="max-w-xl">
            <h3 className="font-semibold">Lägenhetens konto</h3>
            <p className="mt-1 text-sm text-muted">
              {!account
                ? "Lägenheten har inget konto ännu, så annonsen sköts här."
                : account.canManageListing
                  ? "Kontot har annonsrätt och publicerar annonsen själv."
                  : "Kontot skickar annonsen hit, och ni publicerar den."}
            </p>
          </div>
          {account ? (
            <form action={setListingPermissionAction}>
              <input type="hidden" name="apartmentId" value={apartment.id} />
              <input
                type="hidden"
                name="value"
                value={account.canManageListing ? "0" : "1"}
              />
              <button className="text-sm font-medium text-brand-700 hover:underline">
                {account.canManageListing ? "Ta bort annonsrätten" : "Ge annonsrätt"}
              </button>
            </form>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardBody className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {published ? (
              <Badge tone="success">Publicerad</Badge>
            ) : apartment.submittedAt ? (
              <Badge tone="brand">Väntar på godkännande</Badge>
            ) : (
              <Badge tone="warning">Utkast</Badge>
            )}
            {published ? (
              <Link
                href={`/till-salu/${apartment.id}`}
                className="text-sm font-medium text-brand-700 hover:underline"
              >
                Visa publik annons →
              </Link>
            ) : apartment.submittedAt ? (
              <span className="text-sm text-muted">
                Den boende skickade annonsen {formatDate(apartment.submittedAt)}.
                Granska och publicera.
              </span>
            ) : (
              <span className="text-sm text-muted">Syns inte publikt ännu.</span>
            )}
          </div>
          <div className="flex items-center gap-3">
            {published ? (
              <form action={unpublishAction}>
                <input type="hidden" name="apartmentId" value={apartment.id} />
                <button className="rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-black/5">
                  Avpublicera
                </button>
              </form>
            ) : (
              <form action={publishAction}>
                <input type="hidden" name="apartmentId" value={apartment.id} />
                <button className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700">
                  Publicera annons
                </button>
              </form>
            )}
            {/* Avslutar försäljningen – lägenheten blir kvar i registret. */}
            <form action={endListingAction}>
              <input type="hidden" name="apartmentId" value={apartment.id} />
              <button className="text-sm font-medium text-red-600 hover:underline">
                Avsluta försäljning
              </button>
            </form>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardBody className="space-y-4">
          <h3 className="font-semibold">Annonsuppgifter</h3>
          <ListingForm apartment={apartment} action={updateListingAction} />
        </CardBody>
      </Card>

      <Card>
        <CardBody className="space-y-4">
          <h3 className="font-semibold">Foton</h3>
          <PhotoManager
            apartment={apartment}
            uploadAction={uploadPhotoAction}
            removeAction={removePhotoAction}
          />
        </CardBody>
      </Card>

      <Card className="border-red-200">
        <CardBody className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-xl">
            <h3 className="font-semibold">Försäljningen är klar</h3>
            <p className="mt-1 text-sm text-muted">
              Använd när lägenheten har bytt ägare. Lägenhetens konto raderas
              och säljaren loggas ut, annonsen och bilderna raderas och
              lägenhetens kod slutar gälla. Fakta och planritning ligger kvar.
              Köparen får en ny kod i ett brev från JnM. Går inte att ångra.
            </p>
          </div>
          <form action={completeSaleAction}>
            <input type="hidden" name="apartmentId" value={apartment.id} />
            <button className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700">
              Försäljningen är klar
            </button>
          </form>
        </CardBody>
      </Card>
    </div>
  );
}
