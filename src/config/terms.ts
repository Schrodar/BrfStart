/**
 * =============================================================================
 * ORDEN – det som skiljer bostadsrättsföreningen från samfälligheten i text.
 * =============================================================================
 * Föreningens typ (Association.kind, se src/config/features.ts) väljer ord.
 * BRF-orden är sajtens ursprungliga text och får inte ändras utan att BRF-
 * sajterna ändras med dem.
 *
 *   const { terms } = await getSiteSettings();   // server
 *   const terms = useTerms();                    // klientkomponent
 *
 * Gemen/versal: `unit` mitt i en mening, `Unit` först i en mening eller rubrik.
 * Ord som är lika för båda typerna hör inte hit.
 */
import type { AssociationKind } from "./features";

export interface Terms {
  /** Föreningen i bestämd form: "föreningen" / "samfälligheten". */
  association: string;
  Association: string;
  /** "föreningens hemsida" / "samfällighetens hemsida". */
  associationGenitive: string;

  /** Medlemmens enhet: lägenhet / fastighet. */
  unit: string;
  Unit: string;
  unitDefinite: string;
  UnitDefinite: string;
  units: string;
  Units: string;
  unitsDefinite: string;
  UnitsDefinite: string;
  /** "lägenhetens konto". */
  unitGenitive: string;
  UnitGenitive: string;
  /** Sammansatt: "lägenhetskonto". */
  unitAccount: string;
  /** "någon i lägenheten" / "någon på fastigheten". */
  atUnit: string;
  /** Förkortningen i registret ("12 lgh"). Tom = hela ordet. */
  unitsAbbrev: string;
  /** Numret medlemmen loggar in med – föreningens eget nummer. */
  unitNumber: string;
  UnitNumber: string;
  /** "Logga in med lägenhetsnumret". */
  unitNumberDefinite: string;
  /** Exempel i sökfältet under Konton. */
  unitNumberExample: string;

  /** Den officiella beteckningen (Apartment.standardNumber). */
  officialNumber: string;
  OfficialNumber: string;
  /** "tar också Lantmäteriets nummer" / "tar också fastighetsbeteckningen". */
  officialNumberDefinite: string;
  /** I brevets sidhuvud: "Lantmäteriets nr 1101". */
  officialNumberShort: string;

  /** Grupperingen i registret (Building): hus / område. */
  group: string;
  Group: string;
  groupDefinite: string;
  GroupDefinite: string;
  groups: string;
  Groups: string;
  /** Hjälptexter när ett hus eller område läggs upp. */
  groupHint: string;
  groupAddressHint: string;
  numberStartHint: string;
  /** Förslaget på startnummer för ett nytt hus eller område. */
  numberStartDefault: string;
  /** Registrets flik i supportläget. */
  registerTitle: string;
  /** Ingressen överst i registret. */
  registerIntro: string;
  /** Sidan /fastigheten: Fastigheten / Området. */
  areaPageTitle: string;
  /** "Fler fakta om fastigheten" / "Fler fakta om området". */
  areaDefinite: string;

  /** De som hör till föreningen: boende / medlemmar. */
  members: string;
  Members: string;
  /** "för de boende" / "för medlemmarna". */
  membersDefinite: string;
  /** "information till boende" / "information till medlemmarna". */
  membersTo: string;
  /** "Är du boende?" / "Är du medlem?". */
  memberSingular: string;
  /** Menygruppen och ögonbrynsraden: "För boende" / "För medlemmar". */
  membersGroupTitle: string;
  /** "vad den boende svarar för själv" / "vad fastighetsägaren svarar för själv". */
  ownerDefinite: string;

  /** Ingressen i sidomenyn. */
  siteDescription: string;
  /** Hjälptexten under numret på inloggningssidan. */
  loginHint: string;
  /** Felanmälans genväg på startsidan. */
  faultReportHint: string;
  /** Rubriken för enhetens uppgifter i registret, och knappen som sparar dem. */
  unitFactsTitle: string;
  unitFactsSaved: string;
}

const BRF: Terms = {
  association: "föreningen",
  Association: "Föreningen",
  associationGenitive: "föreningens",

  unit: "lägenhet",
  Unit: "Lägenhet",
  unitDefinite: "lägenheten",
  UnitDefinite: "Lägenheten",
  units: "lägenheter",
  Units: "Lägenheter",
  unitsDefinite: "lägenheterna",
  UnitsDefinite: "Lägenheterna",
  unitGenitive: "lägenhetens",
  UnitGenitive: "Lägenhetens",
  unitAccount: "lägenhetskonto",
  atUnit: "i lägenheten",
  unitsAbbrev: "lgh",
  unitNumber: "lägenhetsnummer",
  UnitNumber: "Lägenhetsnummer",
  unitNumberDefinite: "lägenhetsnumret",
  unitNumberExample: "31",

  officialNumber: "Lantmäteriets nummer",
  OfficialNumber: "Lantmäteriets nummer",
  officialNumberDefinite: "Lantmäteriets nummer",
  officialNumberShort: "Lantmäteriets nr",

  group: "hus",
  Group: "Hus",
  groupDefinite: "huset",
  GroupDefinite: "Huset",
  groups: "hus",
  Groups: "Hus",
  groupHint: "T.ex. Hus 43, Trapphus B.",
  groupAddressHint: "Valfri, t.ex. Solvägen 43.",
  numberStartHint: "Första lägenhetsnumret. Nollor behålls: 0312 ger fyrsiffriga nummer.",
  numberStartDefault: "0101",
  registerTitle: "Hus och lägenheter",
  registerIntro: "Föreningens fastighet, hus för hus.",
  areaPageTitle: "Fastigheten",
  areaDefinite: "fastigheten",

  members: "boende",
  Members: "Boende",
  membersDefinite: "de boende",
  membersTo: "boende",
  memberSingular: "boende",
  membersGroupTitle: "För boende",
  ownerDefinite: "den boende",

  siteDescription: "Information för boende, besökare och blivande medlemmar.",
  loginHint: "Står i brevet från föreningen. Styrelsen loggar in med sin e-post.",
  faultReportHint: "Anmäl fel i fastigheten eller gemensamma utrymmen.",
  unitFactsTitle: "Lägenhetsfakta",
  unitFactsSaved: "Lägenhetsfakta sparad.",
};

const SAMFALLIGHET: Terms = {
  association: "samfälligheten",
  Association: "Samfälligheten",
  associationGenitive: "samfällighetens",

  unit: "fastighet",
  Unit: "Fastighet",
  unitDefinite: "fastigheten",
  UnitDefinite: "Fastigheten",
  units: "fastigheter",
  Units: "Fastigheter",
  unitsDefinite: "fastigheterna",
  UnitsDefinite: "Fastigheterna",
  unitGenitive: "fastighetens",
  UnitGenitive: "Fastighetens",
  unitAccount: "fastighetskonto",
  atUnit: "på fastigheten",
  unitsAbbrev: "",
  unitNumber: "fastighetsnummer",
  UnitNumber: "Fastighetsnummer",
  unitNumberDefinite: "fastighetsnumret",
  unitNumberExample: "23",

  officialNumber: "fastighetsbeteckning",
  OfficialNumber: "Fastighetsbeteckning",
  officialNumberDefinite: "fastighetsbeteckningen",
  officialNumberShort: "Fastighetsbeteckning",

  group: "område",
  Group: "Område",
  groupDefinite: "området",
  GroupDefinite: "Området",
  groups: "områden",
  Groups: "Områden",
  groupHint: "T.ex. en gata eller en radhuslänga.",
  groupAddressHint: "Valfri.",
  numberStartHint:
    "Första fastighetsnumret i området. Nollor behålls: 001 ger tresiffriga nummer.",
  numberStartDefault: "1",
  registerTitle: "Fastigheter",
  registerIntro: "Samfällighetens fastigheter, område för område.",
  areaPageTitle: "Området",
  areaDefinite: "området",

  members: "medlemmar",
  Members: "Medlemmar",
  membersDefinite: "medlemmarna",
  membersTo: "medlemmarna",
  memberSingular: "medlem",
  membersGroupTitle: "För medlemmar",
  ownerDefinite: "fastighetsägaren",

  siteDescription: "Information för medlemmar och besökare.",
  loginHint:
    "Står i brevet från föreningen. Den som har ett personligt konto loggar in med sin e-post.",
  faultReportHint: "Anmäl fel på vägar, belysning och andra gemensamma anläggningar.",
  unitFactsTitle: "Uppgifter",
  unitFactsSaved: "Fastighetens uppgifter sparades.",
};

export const TERMS: Record<AssociationKind, Terms> = {
  brf: BRF,
  samfallighet: SAMFALLIGHET,
};

/** "Lägenhet 23" / "Fastighet 23" – så heter enhetens konto, och ärendena det gör. */
export function unitName(terms: Terms, number: string): string {
  return `${terms.Unit} ${number}`;
}

/** "1 lägenhet", "3 fastigheter". */
export function unitCount(terms: Terms, count: number): string {
  return `${count} ${count === 1 ? terms.unit : terms.units}`;
}
