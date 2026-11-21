"use client";

import { useId, useMemo, useState } from "react";
import type { FaqEntry, FaqGroup } from "@/lib/types";
import { searchableText, searchTerms } from "@/lib/faq";
import { cn } from "@/lib/utils";
import { FaqAnswer, Highlight } from "./faq-answer";

const ALL = "alla";

/** Så här få träffar visas med svaren uppfällda direkt – den som söker vill ha svaret. */
const AUTO_OPEN_MAX = 5;

const keyOf = (group: FaqGroup) => group.id ?? "utan-kategori";

function toggled(set: Set<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

function SearchIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </svg>
  );
}

/** Plustecken som blir ett minus när svaret fälls ut. */
function ToggleIcon({ open }: { open: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full border transition-colors duration-300",
        open
          ? "border-moss bg-moss text-white"
          : "border-border text-moss group-hover/faq:border-moss",
      )}
    >
      <span className="absolute h-[1.5px] w-3 rounded-full bg-current" />
      <span
        className={cn(
          "absolute h-3 w-[1.5px] rounded-full bg-current transition-transform duration-300 motion-reduce:transition-none",
          open && "rotate-90",
        )}
      />
    </span>
  );
}

/**
 * En fråga i dragspelet. Följer WAI-ARIA-mönstret för accordion: rubriken är
 * en knapp med aria-expanded, och svaret är inert när det är ihopfällt, så
 * att varken tabbtangenten eller en skärmläsare hamnar i det. Höjden glider
 * med grid-rows (0fr → 1fr) – utan att mäta något i JavaScript.
 *
 * Exporteras för förhandsvisningen i admin, som visar en fråga precis som här.
 */
export function FaqRow({
  entry,
  open,
  onToggle,
  terms,
}: {
  entry: FaqEntry;
  open: boolean;
  onToggle: () => void;
  terms: string[];
}) {
  const id = useId();
  const buttonId = `${id}-fraga`;
  const panelId = `${id}-svar`;

  return (
    <li className="group/faq">
      <h3>
        <button
          id={buttonId}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="flex w-full items-start gap-5 px-5 py-5 text-left transition-colors duration-200 hover:bg-bone/50 focus-visible:-outline-offset-2 sm:px-7 sm:py-6"
        >
          <span className="flex-1 font-display text-lg leading-snug text-ink sm:text-xl">
            <Highlight text={entry.question} terms={terms} />
            {entry.draft ? (
              <span className="ml-2.5 inline-flex translate-y-[-2px] items-center rounded-full bg-amber-100 px-2.5 py-0.5 align-middle font-body text-xs font-medium text-amber-800">
                Utkast
              </span>
            ) : null}
          </span>
          <ToggleIcon open={open} />
        </button>
      </h3>
      <div
        id={panelId}
        inert={!open}
        className={cn(
          "grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <FaqAnswer
            text={entry.answer}
            terms={terms}
            className={cn(
              "px-5 pb-6 text-ink/80 transition-opacity duration-300 motion-reduce:transition-none sm:px-7 sm:pb-7 sm:pr-20",
              open ? "opacity-100" : "opacity-0",
            )}
          />
        </div>
      </div>
    </li>
  );
}

/**
 * Vanliga frågor för besökaren: sökruta, kategorier och frågorna som ett
 * dragspel. Allt filtreras i webbläsaren – frågorna är redan på sidan, så en
 * sökning kostar ingen begäran till servern.
 *
 * Sökningen hittar ord i frågan, svaret och kategorins namn, utan hänsyn till
 * versaler och accenter, och alla ord måste finnas med. Ger den få träffar
 * fälls svaren ut direkt.
 */
export function FaqBrowser({ groups }: { groups: FaqGroup[] }) {
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState(ALL);
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
  // Svar som besökaren själv fällt ihop bland uppfällda sökträffar. Nollställs
  // vid varje ny sökning.
  const [closedInSearch, setClosedInSearch] = useState<Set<string>>(() => new Set());

  const index = useMemo(
    () =>
      new Map(
        groups.flatMap((g) => g.items.map((item) => [item.id, searchableText(item, g.name)] as const)),
      ),
    [groups],
  );
  const terms = useMemo(() => searchTerms(query), [query]);
  const searching = terms.length > 0;

  const matching = useMemo(
    () =>
      groups.map((g) => ({
        ...g,
        items: g.items.filter((item) => {
          const haystack = index.get(item.id) ?? "";
          return terms.every((term) => haystack.includes(term));
        }),
      })),
    [groups, index, terms],
  );

  const visible = matching.filter(
    (g) => g.items.length > 0 && (category === ALL || keyOf(g) === category),
  );
  const resultCount = visible.reduce((sum, g) => sum + g.items.length, 0);
  const autoOpen = searching && resultCount <= AUTO_OPEN_MAX;
  const showNav = groups.length > 1;
  const activeName = groups.find((g) => keyOf(g) === category)?.name;

  // Under en sökning visar kategorierna antalet träffar, annars antalet frågor.
  const counted = searching ? matching : groups;
  const options = [
    {
      key: ALL,
      name: "Alla frågor",
      count: counted.reduce((sum, g) => sum + g.items.length, 0),
    },
    ...counted.map((g) => ({ key: keyOf(g), name: g.name, count: g.items.length })),
  ];

  function search(value: string) {
    setQuery(value);
    setClosedInSearch(new Set());
  }

  function isOpen(id: string) {
    return autoOpen ? !closedInSearch.has(id) : openIds.has(id);
  }

  function toggle(id: string) {
    if (autoOpen) setClosedInSearch((set) => toggled(set, id));
    else setOpenIds((set) => toggled(set, id));
  }

  const status = searching
    ? resultCount === 0
      ? `Ingen fråga matchar ”${query.trim()}”${category !== ALL ? ` i ${activeName}` : ""}.`
      : `${resultCount} ${resultCount === 1 ? "fråga matchar" : "frågor matchar"} ”${query.trim()}”${
          category !== ALL ? ` i ${activeName}` : ""
        }.`
    : "";

  const pill = (active: boolean) =>
    cn(
      "inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 py-2 text-sm font-medium transition-colors duration-200",
      "lg:flex lg:w-full lg:justify-between lg:rounded-lg lg:border-transparent lg:px-3.5 lg:py-2.5 lg:text-left",
      active
        ? "border-moss bg-moss text-white lg:bg-moss"
        : "border-border bg-surface text-ink hover:border-moss/50 lg:bg-transparent lg:hover:bg-sand/50",
    );

  return (
    // grid-cols-1 (minmax(0, 1fr)): annars växer kolumnen med kategoriraden
    // på mobilen och hela sidan blir bredare än skärmen.
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-x-12">
      {/* Sökrutan först i koden: på mobilen står den överst, före kategorierna. */}
      <div className="lg:col-start-2 lg:row-start-1">
        <label htmlFor={searchId} className="sr-only">
          Sök bland frågor och svar
        </label>
        <div className="relative">
          <span className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-muted">
            <SearchIcon />
          </span>
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.preventDefault();
                search("");
              }
            }}
            placeholder="Sök bland frågor och svar"
            autoComplete="off"
            enterKeyHint="search"
            className="w-full rounded-full border border-border bg-surface py-3.5 pl-14 pr-14 text-base text-ink shadow-[var(--card-shadow)] transition-colors placeholder:text-muted/80 focus:border-moss focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-moss/25 [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              onClick={() => search("")}
              aria-label="Rensa sökningen"
              className="absolute right-3 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-xl leading-none text-muted transition-colors hover:bg-sand/60 hover:text-ink"
            >
              <span aria-hidden="true">×</span>
            </button>
          ) : null}
        </div>
        <p aria-live="polite" className="mt-3 min-h-5 px-1 text-sm text-muted">
          {status}
        </p>
      </div>

      {showNav ? (
        <nav
          aria-label="Kategorier"
          className="min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-1"
        >
          <p className="eyebrow mb-4 hidden lg:block">Kategorier</p>
          <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 lg:sticky lg:top-8 lg:flex-col lg:gap-1">
            {options.map((option) => (
              <li key={option.key} className="lg:w-full">
                <button
                  type="button"
                  aria-pressed={category === option.key}
                  onClick={() => setCategory(option.key)}
                  className={pill(category === option.key)}
                >
                  <span>{option.name}</span>
                  <span className="text-xs tabular-nums opacity-70">{option.count}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}

      <div className="min-w-0 lg:col-start-2">
        {visible.length === 0 ? (
          <div className="rounded-card border border-dashed border-border bg-surface/60 px-6 py-12 text-center">
            <p className="title-card">Ingen fråga matchar din sökning</p>
            <p className="mx-auto mt-2 max-w-sm text-sm text-muted">
              Prova med ett annat ord
              {category !== ALL ? " eller sök bland alla kategorier" : ""}.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              {category !== ALL ? (
                <button
                  type="button"
                  onClick={() => setCategory(ALL)}
                  className="rounded-full bg-moss px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-ink"
                >
                  Sök i alla kategorier
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => search("")}
                className="rounded-full border border-border bg-surface px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:border-moss/50"
              >
                Rensa sökningen
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-10">
            {visible.map((group) => (
              <div key={keyOf(group)}>
                {group.name ? (
                  <h2 className="mb-4 font-display text-2xl font-normal tracking-tight text-ink">
                    {group.name}
                  </h2>
                ) : null}
                <ul className="divide-y divide-border overflow-hidden rounded-card border border-border bg-surface shadow-[var(--card-shadow)]">
                  {group.items.map((entry) => (
                    <FaqRow
                      key={entry.id}
                      entry={entry}
                      open={isOpen(entry.id)}
                      onToggle={() => toggle(entry.id)}
                      terms={terms}
                    />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
