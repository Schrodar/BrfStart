"use client";

import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";
import { FAQ_CATEGORY_MAX } from "@/lib/faq";
import type { FormState } from "@/lib/form";
import type { FaqCategory, FaqItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Badge, buttonClasses, EmptyState, Input, Select } from "@/components/ui";
import {
  createFaqCategoryAction,
  deleteFaqCategoryAction,
  deleteFaqItemAction,
  renameFaqCategoryAction,
  reorderFaqCategoriesAction,
  reorderFaqItemsAction,
  setFaqItemPublishedAction,
} from "./actions";
import { Toast, useToast } from "./toast";
import { useReorder } from "./use-reorder";

type Notify = (result: FormState) => void;

function DragHandleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
      <circle cx="6" cy="3" r="1.3" />
      <circle cx="10" cy="3" r="1.3" />
      <circle cx="6" cy="8" r="1.3" />
      <circle cx="10" cy="8" r="1.3" />
      <circle cx="6" cy="13" r="1.3" />
      <circle cx="10" cy="13" r="1.3" />
    </svg>
  );
}

function StepButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="rounded border border-border px-2 py-1 text-sm text-muted hover:bg-brand-50 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-30"
    >
      {children}
    </button>
  );
}

/** Svaret på en rad, för listan. Radbrytningar och listtecken behövs inte där. */
function answerPreview(answer: string): string {
  return answer.replace(/^\s*(?:[-–•*]|\d{1,3}[.)])\s+/gm, "").replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------------------
// Frågorna
// ---------------------------------------------------------------------------

function QuestionRow({
  item,
  position,
  count,
  reorder,
  notify,
}: {
  item: FaqItem;
  position: number;
  count: number;
  reorder: ReturnType<typeof useReorder<FaqItem>>;
  notify: Notify;
}) {
  const [pending, startTransition] = useTransition();
  const busy = pending || reorder.pending;

  function togglePublished() {
    startTransition(async () => {
      notify(await setFaqItemPublishedAction(item.id, !item.published));
    });
  }

  function remove() {
    const ok = window.confirm(
      `Ta bort frågan "${item.question}"?\n\nDen försvinner från webbplatsen direkt. Det går inte att ångra.`,
    );
    if (!ok) return;
    startTransition(async () => {
      notify(await deleteFaqItemAction(item.id));
    });
  }

  return (
    <li
      {...reorder.dragProps(item.id)}
      className={cn(
        "flex flex-col gap-3 px-4 py-3.5 transition-[background-color,opacity] sm:flex-row sm:items-center sm:gap-4",
        !item.published && "bg-amber-50/50",
        pending && "opacity-50",
        reorder.isDragging(item.id) && "opacity-40",
        reorder.isOver(item.id) && "bg-brand-50/70 ring-1 ring-inset ring-brand-500",
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span
          className="mt-0.5 hidden w-4 shrink-0 cursor-grab text-muted active:cursor-grabbing sm:block"
          aria-hidden="true"
          title="Dra för att flytta"
        >
          <DragHandleIcon />
        </span>
        <span className="mt-px w-5 shrink-0 text-sm tabular-nums text-muted">{position}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <Link
              href={`/admin/vanliga-fragor/${item.id}`}
              className="font-medium text-foreground hover:text-brand-700 hover:underline"
            >
              {item.question}
            </Link>
            {item.published ? (
              <Badge tone="success">Publicerad</Badge>
            ) : (
              <Badge tone="warning">Utkast</Badge>
            )}
          </div>
          <p className="mt-0.5 line-clamp-1 text-sm text-muted">{answerPreview(item.answer)}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pl-8 sm:shrink-0 sm:pl-0">
        <Link
          href={`/admin/vanliga-fragor/${item.id}`}
          className={buttonClasses("secondary", "sm", "py-1")}
        >
          Redigera
        </Link>
        <button
          type="button"
          onClick={togglePublished}
          disabled={busy}
          className={cn(
            buttonClasses(item.published ? "secondary" : "primary", "sm", "py-1"),
            item.published && "text-muted",
          )}
        >
          {item.published ? "Gör till utkast" : "Publicera"}
        </button>
        <StepButton
          label={`Flytta "${item.question}" uppåt`}
          disabled={position === 1 || busy}
          onClick={() => reorder.step(item.id, -1)}
        >
          ↑
        </StepButton>
        <StepButton
          label={`Flytta "${item.question}" nedåt`}
          disabled={position === count || busy}
          onClick={() => reorder.step(item.id, 1)}
        >
          ↓
        </StepButton>
        <button
          type="button"
          onClick={remove}
          disabled={busy}
          className="rounded px-2 py-1 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-40"
        >
          Ta bort
        </button>
      </div>
    </li>
  );
}

function QuestionGroup({
  title,
  categoryId,
  items,
  notify,
}: {
  title: string;
  /** null = frågorna utan kategori. */
  categoryId: string | null;
  items: FaqItem[];
  notify: Notify;
}) {
  const reorder = useReorder(
    items,
    (ids) => reorderFaqItemsAction(categoryId, ids),
    notify,
  );
  const published = items.filter((i) => i.published).length;

  return (
    <div className="overflow-hidden rounded-card border border-border bg-surface">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border bg-background/70 px-4 py-3">
        <h3 className="font-semibold text-foreground">{title}</h3>
        <span className="text-sm text-muted">
          {items.length === 0
            ? "Inga frågor"
            : `${items.length} ${items.length === 1 ? "fråga" : "frågor"}${
                published < items.length ? ` · ${items.length - published} utkast` : ""
              }`}
        </span>
      </div>

      {items.length === 0 ? (
        <p className="px-4 py-5 text-sm text-muted">
          Inga frågor i den här kategorin ännu.{" "}
          <Link
            href={`/admin/vanliga-fragor/ny${categoryId ? `?kategori=${categoryId}` : ""}`}
            className="font-medium text-brand-700 hover:underline"
          >
            Lägg till en fråga här
          </Link>
        </p>
      ) : (
        <ul className={cn("divide-y divide-border transition-opacity", reorder.pending && "opacity-60")}>
          {reorder.items.map((item, i) => (
            <QuestionRow
              key={item.id}
              item={item}
              position={i + 1}
              count={reorder.items.length}
              reorder={reorder}
              notify={notify}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Kategorierna
// ---------------------------------------------------------------------------

function RenameCategory({ category, notify }: { category: FaqCategory; notify: Notify }) {
  const [name, setName] = useState(category.name);
  const [pending, startTransition] = useTransition();
  const changed = name.trim() !== category.name;

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(async () => {
      notify(await renameFaqCategoryAction({}, formData));
    });
  }

  return (
    <form onSubmit={save} className="flex min-w-0 flex-1 items-center gap-2">
      <input type="hidden" name="id" value={category.id} />
      <Input
        name="name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-label={`Namn på kategorin ${category.name}`}
        required
        maxLength={FAQ_CATEGORY_MAX}
        className="min-w-0 max-w-xs"
      />
      {changed ? (
        <button
          type="submit"
          disabled={pending}
          className="shrink-0 text-sm font-medium text-brand-700 hover:underline disabled:opacity-50"
        >
          {pending ? "Sparar…" : "Spara namnet"}
        </button>
      ) : null}
    </form>
  );
}

function DeleteCategory({
  category,
  count,
  others,
  notify,
}: {
  category: FaqCategory;
  count: number;
  others: FaqCategory[];
  notify: Notify;
}) {
  const [asking, setAsking] = useState(false);
  const [moveTo, setMoveTo] = useState("");
  const [pending, startTransition] = useTransition();

  function run() {
    const formData = new FormData();
    formData.set("id", category.id);
    formData.set("moveTo", moveTo);
    startTransition(async () => {
      const result = await deleteFaqCategoryAction({}, formData);
      notify(result);
      if (result.success) setAsking(false);
    });
  }

  function start() {
    if (count > 0) {
      setAsking(true);
      return;
    }
    if (window.confirm(`Ta bort kategorin "${category.name}"?`)) run();
  }

  return (
    <>
      <button
        type="button"
        onClick={start}
        disabled={pending}
        className="rounded px-2 py-1 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-40"
      >
        Ta bort
      </button>

      {asking ? (
        <div className="basis-full rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <p>
            <strong>
              ”{category.name}” har {count} {count === 1 ? "fråga" : "frågor"}.
            </strong>{" "}
            {count === 1 ? "Den tas inte bort" : "De tas inte bort"} – välj var{" "}
            {count === 1 ? "den" : "de"} ska hamna:
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label htmlFor={`move-${category.id}`} className="sr-only">
              Flytta frågorna till
            </label>
            <Select
              id={`move-${category.id}`}
              value={moveTo}
              onChange={(e) => setMoveTo(e.target.value)}
              className="w-auto min-w-48 bg-white"
            >
              <option value="">Utan kategori</option>
              {others.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            <button
              type="button"
              onClick={run}
              disabled={pending}
              className={buttonClasses("danger", "sm")}
            >
              {pending ? "Tar bort…" : "Flytta frågorna och ta bort kategorin"}
            </button>
            <button
              type="button"
              onClick={() => setAsking(false)}
              disabled={pending}
              className="px-2 py-1 font-medium text-amber-900 hover:underline"
            >
              Avbryt
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function NewCategory({ notify }: { notify: Notify }) {
  const [name, setName] = useState("");
  const [pending, startTransition] = useTransition();

  function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await createFaqCategoryAction({}, formData);
      notify(result);
      if (result.success) setName("");
    });
  }

  return (
    <form
      onSubmit={create}
      className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4 sm:flex-row sm:items-end"
    >
      <div className="flex flex-1 flex-col gap-1.5">
        <label htmlFor="new-faq-category" className="text-sm font-medium text-foreground">
          Ny kategori
        </label>
        <Input
          id="new-faq-category"
          name="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={FAQ_CATEGORY_MAX}
          placeholder="T.ex. Tvättstuga, Ekonomi eller Parkering"
          className="max-w-sm"
        />
      </div>
      <button
        type="submit"
        disabled={pending}
        className={buttonClasses("secondary", "md", "shrink-0")}
      >
        {pending ? "Lägger till…" : "Lägg till kategori"}
      </button>
    </form>
  );
}

function CategoryManager({
  categories,
  counts,
  notify,
}: {
  categories: FaqCategory[];
  counts: Map<string, number>;
  notify: Notify;
}) {
  const reorder = useReorder(categories, reorderFaqCategoriesAction, notify);

  return (
    <div className="space-y-4">
      {reorder.items.length > 0 ? (
        <ul
          className={cn(
            "divide-y divide-border overflow-hidden rounded-card border border-border bg-surface transition-opacity",
            reorder.pending && "opacity-60",
          )}
        >
          {reorder.items.map((category, i) => (
            <li
              key={category.id}
              {...reorder.dragProps(category.id)}
              className={cn(
                "flex flex-wrap items-center gap-3 px-4 py-3",
                reorder.isDragging(category.id) && "opacity-40",
                reorder.isOver(category.id) && "bg-brand-50/70 ring-1 ring-inset ring-brand-500",
              )}
            >
              <span
                className="hidden w-4 cursor-grab text-muted active:cursor-grabbing sm:block"
                aria-hidden="true"
                title="Dra för att flytta"
              >
                <DragHandleIcon />
              </span>
              <span className="w-5 text-sm tabular-nums text-muted">{i + 1}</span>
              {/* key: ett nytt namn från servern ersätter det som stod i fältet. */}
              <RenameCategory key={category.name} category={category} notify={notify} />
              <span className="text-sm text-muted">
                {counts.get(category.id) ?? 0}{" "}
                {(counts.get(category.id) ?? 0) === 1 ? "fråga" : "frågor"}
              </span>
              <div className="ml-auto flex items-center gap-1">
                <StepButton
                  label={`Flytta ${category.name} uppåt`}
                  disabled={i === 0 || reorder.pending}
                  onClick={() => reorder.step(category.id, -1)}
                >
                  ↑
                </StepButton>
                <StepButton
                  label={`Flytta ${category.name} nedåt`}
                  disabled={i === reorder.items.length - 1 || reorder.pending}
                  onClick={() => reorder.step(category.id, 1)}
                >
                  ↓
                </StepButton>
              </div>
              <DeleteCategory
                category={category}
                count={counts.get(category.id) ?? 0}
                others={categories.filter((c) => c.id !== category.id)}
                notify={notify}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-card border border-dashed border-border bg-surface/50 px-4 py-5 text-sm text-muted">
          Inga kategorier ännu. Kategorier är frivilliga – utan dem visas alla
          frågor i en enda lista. Med kategorier kan besökarna välja ämne, t.ex.
          Tvättstuga eller Ekonomi.
        </p>
      )}

      <NewCategory notify={notify} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hela sidan
// ---------------------------------------------------------------------------

/**
 * Listan över frågorna, grupperad per kategori i sidans ordning, och
 * kategorierna under den. Allt som går att göra direkt i listan – publicera,
 * flytta, ta bort – kvitteras i en ruta nederst på skärmen.
 */
export function FaqAdmin({
  categories,
  items,
}: {
  categories: FaqCategory[];
  items: FaqItem[];
}) {
  const { toast, notify, dismiss } = useToast();

  const known = new Set(categories.map((c) => c.id));
  const byCategory = new Map<string | null, FaqItem[]>();
  for (const item of items) {
    const key = item.categoryId && known.has(item.categoryId) ? item.categoryId : null;
    byCategory.set(key, [...(byCategory.get(key) ?? []), item]);
  }
  const counts = new Map(categories.map((c) => [c.id, byCategory.get(c.id)?.length ?? 0]));
  const uncategorized = byCategory.get(null) ?? [];

  return (
    <>
      <section aria-labelledby="faq-questions" className="space-y-4">
        <h2 id="faq-questions" className="sr-only">
          Frågorna
        </h2>
        {items.length === 0 ? (
          <EmptyState
            title="Inga frågor ännu"
            description="Lägg till de frågor som boende och blivande medlemmar oftast ställer – till exempel om tvättstugan, andrahandsuthyrning eller avgiften."
            action={
              <Link href="/admin/vanliga-fragor/ny" className={buttonClasses("primary")}>
                Lägg till den första frågan
              </Link>
            }
          />
        ) : null}
        {items.length > 0 && categories.map((category) => (
          <QuestionGroup
            key={category.id}
            title={category.name}
            categoryId={category.id}
            items={byCategory.get(category.id) ?? []}
            notify={notify}
          />
        ))}
        {uncategorized.length > 0 ? (
          <QuestionGroup
            title={categories.length > 0 ? "Utan kategori" : "Frågor"}
            categoryId={null}
            items={uncategorized}
            notify={notify}
          />
        ) : null}
        {items.length > 1 ? (
          <p className="text-xs text-muted">
            Dra raderna för att ändra ordningen, eller använd pilknapparna.
            Ordningen sparas direkt och är den som besökarna ser.
          </p>
        ) : null}
      </section>

      <section aria-labelledby="faq-categories" className="space-y-4">
        <div>
          <h2 id="faq-categories" className="text-lg font-semibold">
            Kategorier
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Kategorierna visas i den här ordningen på sidan. En kategori som
            tas bort tar aldrig med sig frågorna – du väljer var de ska hamna.
          </p>
        </div>
        <CategoryManager categories={categories} counts={counts} notify={notify} />
      </section>

      <Toast toast={toast} onDismiss={dismiss} />
    </>
  );
}
