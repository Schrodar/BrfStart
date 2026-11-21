import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSupport } from "@/lib/auth";
import {
  getApartmentsByBuilding,
  getAssociationProfile,
  getBuildingById,
  getBuildings,
  getUnassignedApartments,
} from "@/lib/data";
import type { Apartment } from "@/lib/types";
import { floorLabel, formatApartmentNumber } from "@/lib/numbering";
import { getSiteSettings, type SiteSettings } from "@/lib/site-settings";
import { Badge, Card, CardBody, EmptyState, PageHeader } from "@/components/ui";
import { BulkAddForm } from "../../bulk-add-form";
import { BulkAddPropertiesForm } from "../../bulk-add-properties-form";
import { CodeSection } from "../../code-section";
import { MoveApartmentForm } from "../../move-apartment-form";

interface Props {
  params: Promise<{ id: string }>;
}

/** Samlingsvyn för lägenheter som saknar hus använder samma sida. */
const UNASSIGNED = "ej-placerade";

/**
 * Lägenheterna i ett hus, eller fastigheterna i ett område. Fastigheter har
 * varken våningar, rum eller yta, så Fakta visas bara i en BRF. Planritning
 * och Till salu visas bara när brytarna är påslagna.
 */
function ApartmentTable({
  apartments,
  buildings,
  currentBuildingId,
  settings,
}: {
  apartments: Apartment[];
  buildings: { id: string; name: string }[];
  currentBuildingId: string | null;
  settings: SiteSettings;
}) {
  const { kind, terms, features } = settings;
  const facts = kind === "brf";
  return (
    <div className="overflow-x-auto rounded-card border border-border bg-surface">
      <table className={`w-full text-sm ${facts ? "min-w-[720px]" : "min-w-[560px]"}`}>
        <thead className="border-b border-border text-left text-muted">
          <tr>
            <th className="px-4 py-3 font-medium">{terms.Unit}</th>
            {facts ? <th className="px-4 py-3 font-medium">Fakta</th> : null}
            {features.floorPlans ? (
              <th className="px-4 py-3 font-medium">Planritning</th>
            ) : null}
            <th className="px-4 py-3 font-medium">Konto</th>
            <th className="px-4 py-3 font-medium">Flytta till</th>
            <th className="px-4 py-3 text-right font-medium">Åtgärd</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {apartments.map((a) => (
            <tr key={a.id}>
              <td className="px-4 py-3">
                <span className="font-medium text-foreground">
                  {formatApartmentNumber(kind, a.number, a.standardNumber)}
                </span>
                {features.listings && a.forSale ? (
                  <Badge tone="brand" className="ml-2">
                    Till salu
                  </Badge>
                ) : null}
              </td>
              {facts ? (
                <td className="px-4 py-3 text-muted">
                  {[a.floor !== "" && floorLabel(Number(a.floor)), a.rooms, a.sizeSqm && `${a.sizeSqm} m²`]
                    .filter(Boolean)
                    .join(" · ") || "–"}
                </td>
              ) : null}
              {features.floorPlans ? (
                <td className="px-4 py-3 text-muted">
                  {a.floorPlanPath ? "Uppladdad" : "–"}
                </td>
              ) : null}
              <td className="px-4 py-3 text-muted">
                {a.ownerMemberId
                  ? "Aktiverat"
                  : a.accessCodeCreatedAt
                    ? "Kod skapad"
                    : "Ingen kod"}
              </td>
              <td className="px-4 py-3">
                <MoveApartmentForm
                  apartmentId={a.id}
                  currentBuildingId={currentBuildingId}
                  buildings={buildings}
                />
              </td>
              <td className="px-4 py-3 text-right">
                <Link
                  href={`/admin/lagenheter/${a.id}`}
                  className="font-medium text-brand-700 hover:underline"
                >
                  Redigera
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function BuildingPage({ params }: Props) {
  await requireSupport();
  const { id } = await params;
  const unassignedView = id === UNASSIGNED;

  const [building, buildings, profile, settings] = await Promise.all([
    unassignedView ? Promise.resolve(null) : getBuildingById(id),
    getBuildings(),
    getAssociationProfile(),
    getSiteSettings(),
  ]);
  if (!unassignedView && !building) notFound();
  const { kind, terms } = settings;

  const apartments = unassignedView
    ? await getUnassignedApartments()
    : await getApartmentsByBuilding(id);

  return (
    <div className="space-y-8">
      <PageHeader
        title={unassignedView ? "Ej placerade" : building!.name}
        description={
          unassignedView
            ? `${terms.Units} som inte hör till något ${terms.group} ännu. Placera dem för att få med dem i översikten.`
            : building!.address || undefined
        }
        actions={
          <Link
            href="/admin/lagenheter"
            className="text-sm font-medium text-brand-700 hover:underline"
          >
            ← Alla {terms.groups}
          </Link>
        }
      />

      {apartments.length === 0 ? (
        <EmptyState
          title={
            unassignedView
              ? `Alla ${terms.units} är placerade`
              : `Inga ${terms.units} i ${terms.groupDefinite} ännu`
          }
        />
      ) : (
        <ApartmentTable
          apartments={apartments}
          buildings={buildings}
          currentBuildingId={unassignedView ? null : id}
          settings={settings}
        />
      )}

      {apartments.length > 0 ? (
        <CodeSection
          apartments={apartments}
          scope={id}
          sender={{ name: profile.name, contactEmail: profile.contactEmail }}
          title={unassignedView ? "Koder och brev" : `Koder och brev för ${terms.groupDefinite}`}
        />
      ) : null}

      {!unassignedView && kind === "brf" ? (
        <Card>
          <CardBody className="space-y-4">
            <div>
              <h3 className="font-semibold">Lägg till flera lägenheter</h3>
              <p className="text-sm text-muted">
                Numren löper från husets startnummer ({building!.numberStart})
                och fortsätter mellan våningarna. Nummer som redan finns hoppas
                över, och varje nummer går att ändra i efterhand.
              </p>
            </div>
            <BulkAddForm
              buildingId={id}
              numberStart={building!.numberStart}
              numberTopDown={building!.numberTopDown}
            />
          </CardBody>
        </Card>
      ) : null}

      {/* Samfällighet: fastigheter i följd, utan våningar och lantmäterinummer. */}
      {!unassignedView && kind === "samfallighet" ? (
        <Card>
          <CardBody className="space-y-4">
            <div>
              <h3 className="font-semibold">Lägg till {terms.units}</h3>
              <p className="text-sm text-muted">
                Numren löper i följd från {terms.groupDefinite}s startnummer (
                {building!.numberStart}). Nummer som redan finns hoppas över,
                och varje {terms.unit} går att ändra i efterhand – där skriver du
                också in {terms.officialNumberDefinite}.
              </p>
            </div>
            <BulkAddPropertiesForm buildingId={id} numberStart={building!.numberStart} />
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
