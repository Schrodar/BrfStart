import { Container } from "@/components/ui";
import { SubNav, type SubNavItem } from "@/components/layout/sub-nav";
import { getSupportSession, requireAdmin } from "@/lib/auth";
import { getSiteSettings, type SiteSettings } from "@/lib/site-settings";
import { formatDateTime } from "@/lib/utils";
import { endSupportAction } from "./support/actions";

/**
 * Fastighetsfliken. Registret (hus och lägenheter, eller områden och
 * fastigheter) och koderna sköts av plattformsägaren (JnM) i supportläget. Till
 * salu och Trapphustavlor finns bara när brytarna är påslagna. Utan innehåll
 * ingen flik, och med ett enda innehåll ingen undermeny.
 */
function propertyNav(
  support: boolean,
  { terms, features }: SiteSettings,
): SubNavItem | null {
  const items: SubNavItem[] = [
    ...(support ? [{ href: "/admin/lagenheter", label: terms.registerTitle }] : []),
    ...(features.listings ? [{ href: "/admin/till-salu", label: "Till salu" }] : []),
    ...(features.displays ? [{ href: "/admin/tavlor", label: "Trapphustavlor" }] : []),
  ];
  if (items.length === 0) return null;
  if (items.length === 1) return items[0];
  return { href: items[0].href, label: "Fastigheten", children: items };
}

/**
 * Menyn. Registret och koderna sköts av plattformsägaren (JnM) i ett
 * supportläge – styrelsen ser varken fliken eller sidorna, som själva kräver
 * requireSupport(). Konton, där personliga admins och äldre hushållsroller visas, ser både
 * styrelsen och JnM. Funktioner som är avstängda för föreningen har ingen flik.
 */
function adminNav(support: boolean, settings: SiteSettings): SubNavItem[] {
  const { features } = settings;
  const property = propertyNav(support, settings);
  return [
    { href: "/admin", label: "Översikt" },
    { href: "/admin/nyheter", label: "Nyheter" },
    { href: "/admin/dokument", label: "Dokument" },
    ...(features.faq ? [{ href: "/admin/vanliga-fragor", label: "Vanliga frågor" }] : []),
    {
      href: "/admin/styrelse",
      label: "Styrelse",
      children: [
        { href: "/admin/styrelse", label: "Styrelse och grupper" },
        { href: "/admin/medlemmar", label: "Konton" },
      ],
    },
    {
      href: "/admin/foreningsinfo",
      label: "Föreningsinfo",
      children: [
        { href: "/admin/foreningsinfo", label: "Fakta" },
        { href: "/admin/foreningsinfo/kontakt", label: "Namn och kontakt" },
        ...(features.keyFigures
          ? [{ href: "/admin/foreningsinfo/ekonomi", label: "Ekonomi" }]
          : []),
        { href: "/admin/innehall", label: "Innehåll" },
      ],
    },
    {
      href: "/admin/felanmalningar",
      label: "Felanmälningar",
      children: [
        { href: "/admin/felanmalningar", label: "Ärenden" },
        { href: "/admin/felanmalningar/mote", label: "Mötesläge" },
      ],
    },
    ...(property ? [property] : []),
    { href: "/admin/supportlogg", label: "Supportlogg" },
  ];
}

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireAdmin();
  const support = await getSupportSession();
  const settings = await getSiteSettings();

  return (
    // theme-admin återställer adminpanelens neutrala färger, kanter, skuggor och
    // typsnitt – den publika sajtens varma tema (theme-site på <body>) gäller
    // inte här. Se DESIGNSPRÅK i globals.css.
    <div className="theme-admin min-h-screen">
      {/* Supportläget ska aldrig vara osynligt: styrelsen ser bannern om de är
          inloggade samtidigt, och den som hjälper till ser när tiden går ut. */}
      {support ? (
        <div className="border-b border-amber-200 bg-amber-50">
          <Container className="flex flex-wrap items-center justify-between gap-3 py-3">
            <p className="text-sm text-amber-900">
              <strong>Supportläge.</strong> {support.adminName} från plattformen
              är inloggad som styrelsen. Åtkomsten upphör{" "}
              {formatDateTime(support.expiresAt)}.
            </p>
            <form action={endSupportAction}>
              <button className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm font-medium text-amber-900 hover:bg-amber-100">
                Avsluta supportläge
              </button>
            </form>
          </Container>
        </div>
      ) : null}

      <div className="border-b border-border bg-surface">
        <Container className="pt-6">
          <p className="text-xs font-medium uppercase tracking-wide text-brand-600">
            Adminpanel · Styrelsen
          </p>
          <h1 className="mt-1 text-xl font-bold tracking-tight">
            {user.fullName}
          </h1>
          <div className="mt-4">
            <SubNav items={adminNav(Boolean(support), settings)} label="Adminmeny" />
          </div>
        </Container>
      </div>
      <Container className="py-8">{children}</Container>
    </div>
  );
}
