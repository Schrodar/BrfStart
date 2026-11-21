import { cache } from "react";
import { notFound } from "next/navigation";
import {
  FEATURES,
  parseAssociationKind,
  resolveFeatures,
  type AssociationKind,
  type FeatureKey,
  type SiteFeatures,
} from "@/config/features";
import { TERMS, type Terms } from "@/config/terms";
import { getCurrentAssociation } from "@/lib/tenant";

/**
 * Föreningens typ, orden som hör till typen och strömbrytarna. Typen och
 * brytarna ligger på föreningsraden och ändras av JnM i plattformspanelen.
 *
 * Klientkomponenter får samma värden från SiteSettingsProvider i
 * root-layouten (useTerms, useFeatures).
 */
export interface SiteSettings {
  kind: AssociationKind;
  terms: Terms;
  features: SiteFeatures;
}

/** Läses ur föreningsraden som getCurrentAssociation() redan hämtat. */
export const getSiteSettings = cache(async (): Promise<SiteSettings> => {
  const association = await getCurrentAssociation();
  const kind = parseAssociationKind(association.kind);
  return {
    kind,
    terms: TERMS[kind],
    features: resolveFeatures(kind, association.features),
  };
});

/** Är funktionen påslagen för föreningen? */
export async function isEnabled(feature: FeatureKey): Promise<boolean> {
  return (await getSiteSettings()).features[feature];
}

/**
 * Överst i varje sida som hör till en funktion: 404 när funktionen är
 * avstängd. Sidan kontrollerar själv, inte bara layouten – en RSC-begäran kan
 * rendera sidan utan att layouten körs (se commit 3b70ed7). Menyerna döljer
 * länkarna för sig.
 */
export async function requireFeature(feature: FeatureKey): Promise<void> {
  if (!(await isEnabled(feature))) notFound();
}

/**
 * Överst i varje server action som hör till en funktion. Formulären syns inte
 * när funktionen är avstängd, så det här stoppar bara anrop som kommer ändå.
 */
export async function assertFeature(feature: FeatureKey): Promise<void> {
  if (!(await isEnabled(feature))) {
    throw new Error(`${FEATURES[feature].label} är avstängd för föreningen.`);
  }
}
