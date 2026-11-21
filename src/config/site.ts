/**
 * =============================================================================
 * NAVIGATION – menyns struktur (grupper och länkar).
 * =============================================================================
 * Föreningens uppgifter (namn, adress, kontakt, org.nr) ligger i databasen och
 * redigeras under Admin → Föreningsinfo; logotyp och sajtadress ligger i
 * src/config/siteConfig.ts. Här finns bara navigationens uppbyggnad.
 *
 * buildNavGroups är ENDA källan till strukturen. Lådan (nav-drawer.tsx),
 * sajtkartan i footern och Om föreningen läser alla härifrån, så att de inte
 * kan glida isär.
 *
 * Grupperna utgår från vem som frågar: boende söker nyheter och felanmälan,
 * medan stadgar och årsredovisningar efterfrågas av både boende och köpare och
 * därför ligger under "Om föreningen" snarare än bakom "Köpa bostad".
 *
 * Menyn följer föreningens typ och strömbrytare (src/config/features.ts). En
 * avstängd funktion har ingen länk. Utan Till salu och För mäklare finns ingen
 * grupp "Köpa bostad", och Föreningens ekonomi flyttar till Om föreningen.
 */
import type { SiteSettings } from "@/lib/site-settings";

export interface NavItem {
  href: string;
  label: string;
}

export interface NavGroup {
  id: string;
  title: string;
  items: NavItem[];
}

/**
 * Grupperad navigation för sidomenyn (accordion). Medlemslänken ("Mina sidor"
 * / "Admin") läggs till dynamiskt i gruppen med id "boende" av NavDrawer när
 * någon är inloggad. Logga in/ut ligger i headern (auth-button.tsx), inte här.
 */
export function buildNavGroups({
  terms,
  features,
}: Pick<SiteSettings, "terms" | "features">): NavGroup[] {
  const buy: NavItem[] = [
    ...(features.listings ? [{ href: "/till-salu", label: "Till salu" }] : []),
    ...(features.brokerPage ? [{ href: "/for-maklare", label: "För mäklare" }] : []),
  ];
  const economy: NavItem = { href: "/ekonomi", label: "Föreningens ekonomi" };

  return [
    {
      id: "boende",
      title: terms.membersGroupTitle,
      items: [
        { href: "/nyheter", label: "Nyheter" },
        { href: "/dokument", label: "Dokument" },
        { href: "/felanmalan", label: "Felanmälan" },
        ...(features.faq ? [{ href: "/vanliga-fragor", label: "Vanliga frågor" }] : []),
        { href: "/kontakt", label: "Kontakt" },
      ],
    },
    {
      id: "om",
      title: "Om föreningen",
      items: [
        { href: "/om-foreningen", label: "Om föreningen" },
        { href: "/styrelse", label: "Styrelse" },
        { href: "/stadgar", label: "Stadgar" },
        { href: "/arsredovisningar", label: "Årsredovisningar" },
        { href: "/fastigheten", label: terms.areaPageTitle },
        ...(buy.length === 0 ? [economy] : []),
      ],
    },
    ...(buy.length > 0
      ? [{ id: "kopa", title: "Köpa bostad", items: [...buy, economy] }]
      : []),
  ];
}

/** Rubriken på gruppen som har sidan – ögonbrynsraden på sidan själv. */
export function navGroupTitle(groups: NavGroup[], href: string): string | undefined {
  return groups.find((group) => group.items.some((item) => item.href === href))?.title;
}
