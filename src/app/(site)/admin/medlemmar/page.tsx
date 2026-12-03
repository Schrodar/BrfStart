import Form from "next/form";
import Link from "next/link";
import { getSupportSession, requireAdmin } from "@/lib/auth";
import {
  getAdminAccounts,
  getAssociationProfile,
  searchApartments,
  type AdminAccount,
  type ApartmentHit,
} from "@/lib/data";
import { formatApartmentNumber } from "@/lib/numbering";
import { formatDate } from "@/lib/utils";
import type { AssociationKind } from "@/config/features";
import { unitName, type Terms } from "@/config/terms";
import { getSiteSettings } from "@/lib/site-settings";
import {
  Badge,
  Button,
  Card,
  CardBody,
  EmptyState,
  Field,
  Input,
  PageHeader,
} from "@/components/ui";
import { newCodeAction } from "../lagenheter/actions";
import { CodeLettersButton, type LetterSender } from "../lagenheter/code-letters";
import { revokeAdminAction } from "./actions";
import { ConfirmSubmit } from "./confirm-submit";

interface Props {
  searchParams: Promise<{ lgh?: string | string[] }>;
}

const REMOVE_CLASSES =
  "text-sm font-medium text-red-600 hover:underline disabled:opacity-60";

/**
 * Konton – för styrelsens admins och för JnM i supportläget. Överst styrelsens
 * personliga admins. Under dem en sökning på lägenhetsnummer för support.
 * Äldre hushållskonton med lagrad adminroll visas för kontrollerad övergång;
 * rollen ger inte längre adminåtkomst.
 *
 * Koderna och lägenhetsregistret sköts bara av JnM: i supportläget har varje
 * träff också Skapa kod / Ny kod och en länk till lägenhetens sida.
 */
export default async function AccountsPage({ searchParams }: Props) {
  const user = await requireAdmin();
  const support = Boolean(await getSupportSession());
  const raw = (await searchParams).lgh;
  const query = (Array.isArray(raw) ? raw[0] : raw)?.trim() ?? "";

  const [admins, hits, profile, settings] = await Promise.all([
    getAdminAccounts(),
    query ? searchApartments(query) : Promise.resolve<ApartmentHit[]>([]),
    getAssociationProfile(),
    getSiteSettings(),
  ]);
  const { kind, terms } = settings;
  const withMfa = settings.features.adminMfa ? " med tvåfaktor" : "";
  const sender: LetterSender = {
    name: profile.name,
    contactEmail: profile.contactEmail,
  };

  return (
    <div className="space-y-10">
      <PageHeader
        title="Konton"
        description={
          support
            ? `Styrelsens personliga konton${withMfa} och ${terms.unitsDefinite}s engångskoder. Verifiera mottagaren innan en återställning eller ett nytt brev utfärdas.`
            : `Styrelsens admins använder personliga konton${withMfa}. Kontakta JnM för inbjudan eller återställning efter identitetskontroll. Hushållskonton får inte adminbehörighet.`
        }
      />

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
          Styrelsens admins ({admins.length})
        </h2>
        {admins.length === 0 ? (
          <EmptyState
            title="Inga admins ännu"
            description={
              settings.features.adminMfa
                ? "Kontakta JnM för en personlig inbjudan. Den nya administratören registrerar tvåfaktor före åtkomst."
                : "Kontakta JnM för en personlig inbjudan."
            }
          />
        ) : (
          <AdminTable admins={admins} currentUserId={user.id} terms={terms} />
        )}
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Sök {terms.unit}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            {support
              ? `Utfärda ett nytt engångsbrev efter kontroll av mottagaren. Flytta först äldre hushållsadmins till personliga konton.`
              : `Kontrollera ${terms.unitGenitive} konto. Personlig adminbehörighet ordnas via JnM.`}{" "}
            Sökningen gäller alla {terms.groups} och tar också{" "}
            {terms.officialNumberDefinite}.
          </p>
        </div>

        <Form action="/admin/medlemmar" className="flex max-w-md items-end gap-2">
          <Field label={terms.UnitNumber} htmlFor="lgh-search" className="flex-1">
            <Input
              id="lgh-search"
              name="lgh"
              defaultValue={query}
              placeholder={`t.ex. ${terms.unitNumberExample}`}
              autoComplete="off"
            />
          </Field>
          <Button type="submit">Sök</Button>
        </Form>

        {!query ? null : hits.length === 0 ? (
          <EmptyState
            title={`Ingen ${terms.unit} ${query}`}
            description={
              support
                ? `Kontrollera numret. ${terms.Units} läggs upp under ${terms.registerTitle}.`
                : `Kontrollera numret. ${terms.UnitsDefinite} läggs upp av JnM.`
            }
          />
        ) : (
          <ul className="space-y-4">
            {hits.map((hit) => (
              <li key={hit.id}>
                <HitCard
                  hit={hit}
                  sender={sender}
                  support={support}
                  currentUserId={user.id}
                  terms={terms}
                  kind={kind}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function AdminTable({
  admins,
  currentUserId,
  terms,
}: {
  admins: AdminAccount[];
  currentUserId: string;
  terms: Terms;
}) {
  return (
    <div className="overflow-x-auto rounded-card border border-border bg-surface">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="border-b border-border text-left text-muted">
          <tr>
            <th className="px-4 py-3 font-medium">Admin</th>
            <th className="px-4 py-3 font-medium">Konto</th>
            <th className="px-4 py-3 font-medium">Status</th>
            <th className="px-4 py-3 text-right font-medium">Åtgärd</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {admins.map((admin) => (
            <tr key={admin.memberId}>
              <td className="px-4 py-3">
                <p className="font-medium text-foreground">{admin.name}</p>
                <p className="text-xs text-muted">
                  {admin.kind === "apartment"
                    ? admin.apartment?.buildingName || `Inte placerad i något ${terms.group}`
                    : admin.email}
                </p>
              </td>
              <td className="px-4 py-3 text-muted">
                {admin.kind === "apartment" ? `${terms.UnitGenitive} konto` : "Personligt konto"}
              </td>
              <td className="px-4 py-3">
                {admin.kind === "apartment" ? (
                  <Badge tone="warning">Endast medlemsåtkomst – byt till personligt konto</Badge>
                ) : !admin.hasLogin ? (
                  <Badge tone="warning">Saknar inloggning</Badge>
                ) : !admin.approved ? (
                  <Badge tone="warning">Inte godkänd</Badge>
                ) : (
                  <Badge tone="success">Aktiv</Badge>
                )}
              </td>
              <td className="px-4 py-3 text-right">
                {admin.memberId === currentUserId ? (
                  // Ingen tar bort sin egen admin-rätt – se revokeAdminAction.
                  <span className="text-sm text-muted">Ditt konto</span>
                ) : (
                  <ConfirmSubmit
                    action={revokeAdminAction}
                    fields={{ memberId: admin.memberId }}
                    question={
                      admin.kind === "apartment"
                        ? `Vill du ta bort admin-rätten för ${admin.name}?\n\nKontot finns kvar som ${terms.unitGenitive} vanliga konto.`
                        : `Vill du ta bort admin-kontot för ${admin.name}?\n\nKontot tas bort ur föreningen och kommer inte längre åt adminpanelen.`
                    }
                    className={REMOVE_CLASSES}
                  >
                    {admin.kind === "apartment" ? "Ta bort admin-rätten" : "Ta bort"}
                  </ConfirmSubmit>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function stateText(hit: ApartmentHit, support: boolean): string {
  switch (hit.state) {
    case "ingen-kod":
      return support
        ? "Ingen kod ännu. Kontot skapas när koden används."
        : "Ingen kod ännu. JnM skapar koden, och kontot skapas när den används.";
    case "kod-skapad":
      return `Engångskod skapad ${formatDate(hit.codeCreatedAt!)}. Gäller i 14 dagar och skapar bara ett medlemskonto.`;
    case "aktiverat":
      return `Kontot aktiverades ${formatDate(hit.activatedAt!)}.`;
    case "admin":
      return `Äldre hushållskonto med lagrad adminroll, men endast medlemsåtkomst. JnM behöver bjuda in ledamoten personligen och sedan ta bort den gamla adminrollen.`;
    case "personligt":
      return "Ett personligt konto är kopplat till bostaden. JnM måste kontrollera en eventuell övergång; hushållskoden ändrar inte personliga konton.";
  }
}

/** En träff: lägenheten, kontots läge och admin-rätten – i supportläget även koden. */
function HitCard({
  hit,
  sender,
  support,
  currentUserId,
  terms,
  kind,
}: {
  hit: ApartmentHit;
  sender: LetterSender;
  support: boolean;
  currentUserId: string;
  terms: Terms;
  kind: AssociationKind;
}) {
  const where =
    [hit.buildingName, hit.buildingAddress].filter(Boolean).join(", ") ||
    `Inte placerad i något ${terms.group}`;
  const ownAccount = hit.memberId !== null && hit.memberId === currentUserId;

  return (
    <Card>
      <CardBody className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-semibold text-foreground">
              {terms.Unit} {formatApartmentNumber(kind, hit.number, hit.standardNumber)}
              {hit.state === "admin" ? (
                <Badge tone="brand" className="ml-2">
                  Äldre adminroll
                </Badge>
              ) : null}
            </p>
            <p className="text-sm text-muted">{where}</p>
          </div>
          {support ? (
            <Link
              href={`/admin/lagenheter/${hit.id}`}
              className="text-sm font-medium text-brand-700 hover:underline"
            >
              Öppna {terms.unitDefinite} →
            </Link>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-xl text-sm">{stateText(hit, support)}</p>
          {hit.state === "admin" && hit.memberId && !ownAccount ? (
            <ConfirmSubmit
              action={revokeAdminAction}
              fields={{ memberId: hit.memberId }}
              question={`Vill du ta bort admin-rätten för ${unitName(terms, hit.number)}?\n\nKontot finns kvar som ${terms.unitGenitive} vanliga konto.`}
              className={REMOVE_CLASSES}
            >
              Ta bort admin-rätten
            </ConfirmSubmit>
          ) : ownAccount ? (
            <span className="text-sm text-muted">Ditt konto</span>
          ) : null}
        </div>

        {support && hit.state !== "admin" && hit.state !== "personligt" ? (
          <div className="border-t border-border pt-4">
            <CodeLettersButton
              action={newCodeAction}
              fields={{ apartmentId: hit.id }}
              label={hit.hasCode ? "Ny kod" : "Skapa kod"}
              pendingText="Skapar kod…"
              variant="secondary"
              sender={sender}
            />
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
