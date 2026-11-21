"use client";

import { createContext, useContext } from "react";
import type { SiteFeatures } from "@/config/features";
import type { Terms } from "@/config/terms";
import type { SiteSettings } from "@/lib/site-settings";

const SiteSettingsContext = createContext<SiteSettings | null>(null);

/**
 * Föreningens typ, ord och strömbrytare för klientkomponenterna. Root-layouten
 * läser dem med getSiteSettings() och lägger dem här.
 */
export function SiteSettingsProvider({
  settings,
  children,
}: {
  settings: SiteSettings;
  children: React.ReactNode;
}) {
  return <SiteSettingsContext value={settings}>{children}</SiteSettingsContext>;
}

export function useSiteSettings(): SiteSettings {
  const settings = useContext(SiteSettingsContext);
  if (!settings) {
    throw new Error("SiteSettingsProvider saknas – den ligger i src/app/layout.tsx.");
  }
  return settings;
}

export function useTerms(): Terms {
  return useSiteSettings().terms;
}

export function useFeatures(): SiteFeatures {
  return useSiteSettings().features;
}
