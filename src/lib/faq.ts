/**
 * =============================================================================
 * VANLIGA FRÅGOR – regler som delas av admin, datalagret och den publika sidan
 * =============================================================================
 * Rena funktioner utan databas, så att samma regler gäller på servern
 * (valideringen i admin-actions) och i webbläsaren (sökningen och
 * förhandsvisningen).
 *
 * Säkerhet: frågor och svar sparas och visas som vanlig text. Servern tar inte
 * emot HTML-taggar (containsHtml), och sidan bygger svaren som React-element
 * (components/faq/faq-answer.tsx) – aldrig med innerHTML. Länkar skapas bara
 * av webbadresser och e-postadresser som känns igen här, och bara med
 * http(s)- eller mailto-adresser.
 */

import type { FaqCategory, FaqEntry, FaqGroup, FaqItem } from "@/lib/types";

export const FAQ_QUESTION_MIN = 3;
export const FAQ_QUESTION_MAX = 250;
export const FAQ_ANSWER_MIN = 2;
export const FAQ_ANSWER_MAX = 5000;
export const FAQ_CATEGORY_MAX = 60;

/** Rubriken för frågorna utan kategori, när det också finns kategorier. */
export const FAQ_UNCATEGORIZED = "Övriga frågor";

/** Värdet i formulärets kategorival som skapar en ny kategori med namnet i fältet bredvid. */
export const FAQ_NEW_CATEGORY = "ny";

export const FAQ_HTML_ERROR =
  "Texten får inte innehålla HTML-kod som <b> eller <a>. Skriv vanlig text – en tom rad ger ett nytt stycke och ett bindestreck först på raden ger en punktlista.";

// ---------------------------------------------------------------------------
// Indata
// ---------------------------------------------------------------------------

/**
 * Tecken som aldrig hör hemma i en fråga eller ett svar: styrtecken (utom
 * tabb och radbrytning) och tecken som vänder textens riktning – de kan få en
 * text att se ut att säga något annat än den gör. Svenska tecken och emojis
 * berörs inte.
 */
function isUnwanted(code: number): boolean {
  return (
    (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
    (code >= 0x7f && code <= 0x9f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069) ||
    code === 0xfeff
  );
}

function stripUnwanted(input: string): string {
  let out = "";
  for (const ch of input) {
    if (!isUnwanted(ch.codePointAt(0) ?? 0)) out += ch;
  }
  return out;
}

/** En rad – frågan och kategorinamnet. Radbrytningar och dubbla mellanslag blir ett mellanslag. */
export function cleanLine(input: string): string {
  return stripUnwanted(input).replace(/\s+/g, " ").trim();
}

/** Flera rader – svaret. Högst en tom rad i följd och inga blanksteg sist på raderna. */
export function cleanText(input: string): string {
  return stripUnwanted(input.replace(/\r\n?/g, "\n"))
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Ser texten ut att innehålla en HTML-tagg, t.ex. <b>, </p>, <a href=…> eller
 * <!-- …? "Avgiften är <5000 kr" och "a < b" räknas inte – efter < måste det
 * komma en bokstav, ett snedstreck, ! eller ?.
 */
export function containsHtml(input: string): boolean {
  return /<\/?[a-z!?][^<>]*>/i.test(input);
}

// ---------------------------------------------------------------------------
// Gruppering
// ---------------------------------------------------------------------------

function byItemOrder(a: FaqItem, b: FaqItem): number {
  return a.order - b.order || a.createdAt.localeCompare(b.createdAt);
}

function byCategoryOrder(a: FaqCategory, b: FaqCategory): number {
  return a.order - b.order || a.name.localeCompare(b.name, "sv");
}

function toEntry(item: FaqItem): FaqEntry {
  return item.published
    ? { id: item.id, question: item.question, answer: item.answer }
    : { id: item.id, question: item.question, answer: item.answer, draft: true };
}

/**
 * Frågorna i sidans ordning: kategorierna i sin ordning, frågorna i sin
 * ordning inom kategorin och frågorna utan kategori sist. Tomma grupper tas
 * bort. Utan includeDrafts (den publika sidan) följer bara publicerade frågor
 * med; förhandsgranskningen tar med utkasten.
 *
 * Gruppen utan kategori saknar rubrik när den är ensam – en förening som inte
 * använder kategorier får en enda lista.
 */
export function groupFaq(
  categories: FaqCategory[],
  items: FaqItem[],
  options: { includeDrafts?: boolean } = {},
): FaqGroup[] {
  const known = new Set(categories.map((c) => c.id));
  const byCategory = new Map<string | null, FaqItem[]>();
  for (const item of items) {
    if (!item.published && !options.includeDrafts) continue;
    const key = item.categoryId && known.has(item.categoryId) ? item.categoryId : null;
    byCategory.set(key, [...(byCategory.get(key) ?? []), item]);
  }

  const groups: FaqGroup[] = [];
  for (const category of [...categories].sort(byCategoryOrder)) {
    const list = byCategory.get(category.id);
    if (list?.length) {
      groups.push({
        id: category.id,
        name: category.name,
        items: list.sort(byItemOrder).map(toEntry),
      });
    }
  }
  const rest = byCategory.get(null);
  if (rest?.length) {
    groups.push({
      id: null,
      name: groups.length > 0 ? FAQ_UNCATEGORIZED : "",
      items: rest.sort(byItemOrder).map(toEntry),
    });
  }
  return groups;
}

// ---------------------------------------------------------------------------
// Sökning
// ---------------------------------------------------------------------------

/**
 * Gemener utan accenter: "tvatt" hittar "Tvätt" och "cafe" hittar "café".
 * Hellre en träff för mycket än att den som saknar å, ä och ö på tangentbordet
 * inte hittar något.
 */
export function foldText(input: string): string {
  return input.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Sökorden i en sökning, vikta och utan dubbletter. Alla måste finnas med för en träff. */
export function searchTerms(query: string): string[] {
  return [...new Set(foldText(query).split(/\s+/).filter(Boolean))];
}

/** Hela texten en fråga söks i: frågan, svaret och kategorin. */
export function searchableText(entry: FaqEntry, groupName: string): string {
  return foldText(`${entry.question}\n${entry.answer}\n${groupName}`);
}

/** Vikt text tecken för tecken, med index tillbaka till originaltexten. */
function foldWithMap(text: string): { folded: string; map: number[] } {
  let folded = "";
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const part = foldText(text[i]);
    for (let k = 0; k < part.length; k++) {
      folded += part[k];
      map.push(i);
    }
  }
  map.push(text.length);
  return { folded, map };
}

/**
 * Var sökorden finns i texten, som [start, slut) i originaltexten – för att
 * markera träffarna. Träffar som överlappar slås ihop.
 */
export function findMatches(text: string, terms: string[]): [number, number][] {
  if (terms.length === 0 || !text) return [];
  const { folded, map } = foldWithMap(text);
  const ranges: [number, number][] = [];
  for (const term of terms) {
    let from = 0;
    for (;;) {
      const at = folded.indexOf(term, from);
      if (at === -1) break;
      ranges.push([map[at], map[at + term.length]]);
      from = at + term.length;
    }
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [];
  for (const [start, end] of ranges) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

// ---------------------------------------------------------------------------
// Svarstexten
// ---------------------------------------------------------------------------

export type FaqBlock =
  | { type: "paragraph"; lines: string[] }
  | { type: "list"; ordered: boolean; items: string[] };

const BULLET = /^[-–•*]\s+/;
const NUMBERED = /^\d{1,3}[.)]\s+/;

/**
 * Svaret som stycken och listor. En tom rad ger ett nytt stycke. Rader som
 * börjar med "- " (eller –, • och *) blir en punktlista och rader som börjar
 * med "1. " en numrerad lista – även utan tom rad före, som man skriver.
 */
export function parseAnswer(text: string): FaqBlock[] {
  const blocks: FaqBlock[] = [];
  for (const chunk of text.replace(/\r\n?/g, "\n").split(/\n\s*\n/)) {
    let current: FaqBlock | null = null;
    for (const raw of chunk.split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      const marker = BULLET.exec(line) ?? NUMBERED.exec(line);
      if (marker) {
        const ordered = !BULLET.test(line);
        const item = line.slice(marker[0].length);
        if (current?.type === "list" && current.ordered === ordered) {
          current.items.push(item);
        } else {
          current = { type: "list", ordered, items: [item] };
          blocks.push(current);
        }
      } else if (current?.type === "paragraph") {
        current.lines.push(line);
      } else {
        current = { type: "paragraph", lines: [line] };
        blocks.push(current);
      }
    }
  }
  return blocks;
}

export type FaqInline =
  | { type: "text"; text: string }
  | { type: "link"; text: string; href: string; external: boolean };

/** Webbadresser (http(s):// eller www.) och e-postadresser. */
const LINK =
  /\b(?:https?:\/\/|www\.)[^\s<>"]+|[\w.%+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi;

/**
 * Skiljetecken sist hör till meningen och inte till adressen: "Läs mer på
 * www.exempel.se." En avslutande parentes följer bara med när adressen själv
 * öppnade en, som i en Wikipedia-länk.
 */
function trimTrailing(url: string): string {
  let end = url.length;
  while (end > 0) {
    const ch = url[end - 1];
    if (".,;:!?'\"»”’".includes(ch)) {
      end--;
      continue;
    }
    if (ch === ")") {
      const head = url.slice(0, end);
      const open = head.split("(").length - 1;
      const close = head.split(")").length - 1;
      if (close > open) {
        end--;
        continue;
      }
    }
    break;
  }
  return url.slice(0, end);
}

/** Adressen länken går till, eller null om den inte är en säker http(s)- eller mailto-adress. */
function linkTarget(raw: string): { href: string; external: boolean } | null {
  const isWeb = /^(?:https?:\/\/|www\.)/i.test(raw);
  const href = isWeb
    ? /^www\./i.test(raw)
      ? `https://${raw}`
      : raw
    : `mailto:${raw}`;
  try {
    const url = new URL(href);
    if (url.protocol === "http:" || url.protocol === "https:") {
      return { href: url.href, external: true };
    }
    if (url.protocol === "mailto:") return { href, external: false };
  } catch {
    // Ingen giltig adress – texten visas som den är.
  }
  return null;
}

/** En rad text uppdelad i vanlig text och länkar. */
export function linkify(text: string): FaqInline[] {
  const parts: FaqInline[] = [];
  let last = 0;
  for (const match of text.matchAll(LINK)) {
    const raw = trimTrailing(match[0]);
    const start = match.index ?? 0;
    const target = raw ? linkTarget(raw) : null;
    if (!target) continue;
    if (start > last) parts.push({ type: "text", text: text.slice(last, start) });
    parts.push({ type: "link", text: raw, ...target });
    last = start + raw.length;
  }
  if (last < text.length) parts.push({ type: "text", text: text.slice(last) });
  return parts;
}
