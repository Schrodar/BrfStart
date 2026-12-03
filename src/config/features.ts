/**
 * =============================================================================
 * FÖRENINGSTYPER OCH STRÖMBRYTARE – katalogen.
 * =============================================================================
 * Varje förening har en typ (Association.kind) och strömbrytare
 * (Association.features). JnM ändrar dem i plattformspanelen (JohanIt), på
 * föreningens sida. Här står vad typerna och brytarna heter och vad som är
 * påslaget som standard för varje typ.
 *
 * Databasen sparar bara avvikelserna från typens standard, t.ex.
 * {"displays": false}. Saknas en nyckel gäller standarden här. En ny brytare
 * kräver alltså ingen schemaändring och inga ändrade rader.
 *
 * Ny brytare: lägg till nyckeln i FEATURES med namn, beskrivning och
 * standardvärde per typ. På sajten läses den med isEnabled()/requireFeature()
 * (src/lib/site-settings.ts) eller useFeatures() i klientkomponenter.
 *
 * Filen kopieras till JohanIt med `npm run schema:sync` där, och får därför
 * inte importera något.
 */

export const ASSOCIATION_KINDS = ["brf", "samfallighet"] as const;

/** Samma värden som enumen AssociationKind i prisma/schema.prisma. */
export type AssociationKind = (typeof ASSOCIATION_KINDS)[number];

export const ASSOCIATION_KIND_LABELS: Record<AssociationKind, string> = {
  brf: "Bostadsrättsförening",
  samfallighet: "Samfällighetsförening",
};

interface FeatureDefinition {
  /** Namnet i JnM-panelen. */
  label: string;
  /** Vad brytaren styr på sajten. */
  description: string;
  /** Påslagen som standard för typen? */
  defaults: Record<AssociationKind, boolean>;
}

export const FEATURES = {
  listings: {
    label: "Till salu",
    description: "Annonser för bostäder som säljs, och Sälja bostaden på Mina sidor.",
    defaults: { brf: true, samfallighet: false },
  },
  displays: {
    label: "Digitala trapphustavlor",
    description: "Skärmar med anslag i trapphusen, och Trapphustavlor i admin.",
    defaults: { brf: true, samfallighet: false },
  },
  floorPlans: {
    label: "Planritningar",
    description: "Planritning för varje bostad, och Min lägenhet på Mina sidor.",
    defaults: { brf: true, samfallighet: false },
  },
  brokerPage: {
    label: "För mäklare",
    description: "Sidan med fakta för mäklare och köpare.",
    defaults: { brf: true, samfallighet: false },
  },
  keyFigures: {
    label: "Nyckeltal",
    description:
      "Bostadsrätternas nyckeltal på Föreningens ekonomi och Om föreningen, och Admin → Föreningsinfo → Ekonomi.",
    defaults: { brf: true, samfallighet: false },
  },
  faq: {
    label: "Vanliga frågor",
    description: "Sidan Vanliga frågor, och Vanliga frågor i admin.",
    defaults: { brf: true, samfallighet: true },
  },
  adminMfa: {
    label: "Tvåfaktor för styrelsen",
    description:
      "Styrelsens admins anger en kod från en autentiseringsapp efter lösenordet innan adminpanelen öppnas.",
    defaults: { brf: false, samfallighet: false },
  },
} as const satisfies Record<string, FeatureDefinition>;

export type FeatureKey = keyof typeof FEATURES;

/** Alla brytare med sina värden för en förening. */
export type SiteFeatures = Record<FeatureKey, boolean>;

export const FEATURE_KEYS = Object.keys(FEATURES) as FeatureKey[];

/** Okända värden blir brf, som är standard i databasen. */
export function parseAssociationKind(value: unknown): AssociationKind {
  return ASSOCIATION_KINDS.includes(value as AssociationKind)
    ? (value as AssociationKind)
    : "brf";
}

/** Typens standard: alla brytare. */
export function featureDefaults(kind: AssociationKind): SiteFeatures {
  const result = {} as SiteFeatures;
  for (const key of FEATURE_KEYS) result[key] = FEATURES[key].defaults[kind];
  return result;
}

/**
 * Typens standard med föreningens avvikelser (Association.features). Okända
 * nycklar och annat än true/false hoppas över.
 */
export function resolveFeatures(kind: AssociationKind, overrides: unknown): SiteFeatures {
  const result = featureDefaults(kind);
  if (overrides && typeof overrides === "object" && !Array.isArray(overrides)) {
    for (const key of FEATURE_KEYS) {
      const value = (overrides as Record<string, unknown>)[key];
      if (typeof value === "boolean") result[key] = value;
    }
  }
  return result;
}

/** Det som sparas i Association.features: bara det som avviker från typens standard. */
export function featureOverrides(
  kind: AssociationKind,
  features: SiteFeatures,
): Partial<SiteFeatures> {
  const defaults = featureDefaults(kind);
  const result: Partial<SiteFeatures> = {};
  for (const key of FEATURE_KEYS) {
    if (features[key] !== defaults[key]) result[key] = features[key];
  }
  return result;
}
