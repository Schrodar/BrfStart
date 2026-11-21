"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import {
  FAQ_ANSWER_MAX,
  FAQ_CATEGORY_MAX,
  FAQ_NEW_CATEGORY,
  FAQ_QUESTION_MAX,
  FAQ_QUESTION_MIN,
} from "@/lib/faq";
import type { FormState } from "@/lib/form";
import type { FaqCategory, FaqItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  Field,
  FormError,
  Input,
  Select,
  SubmitButton,
  Textarea,
} from "@/components/ui";
import { FaqRow } from "@/components/faq/faq-browser";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;
type Status = "published" | "draft";

/** "42 av 250 tecken", som varnar när det börjar bli trångt. */
function Counter({ value, max }: { value: string; max: number }) {
  const used = value.length;
  return (
    <span className={cn("tabular-nums", used > max * 0.9 && "font-medium text-amber-700")}>
      {used} av {max} tecken
    </span>
  );
}

function StatusOption({
  value,
  current,
  onChange,
  title,
  description,
}: {
  value: Status;
  current: Status;
  onChange: (value: Status) => void;
  title: string;
  description: string;
}) {
  const checked = value === current;
  return (
    <label
      className={cn(
        "flex cursor-pointer gap-3 rounded-lg border p-3.5 transition-colors",
        checked
          ? value === "published"
            ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600"
            : "border-amber-500 bg-amber-50 ring-1 ring-amber-500"
          : "border-border bg-white hover:bg-black/[0.02]",
      )}
    >
      <input
        type="radio"
        name="status"
        value={value}
        checked={checked}
        onChange={() => onChange(value)}
        className="mt-0.5 h-4 w-4 accent-brand-600"
      />
      <span>
        <span className="block text-sm font-semibold text-foreground">{title}</span>
        <span className="mt-0.5 block text-sm text-muted">{description}</span>
      </span>
    </label>
  );
}

/**
 * Formuläret för en fråga, med en förhandsvisning bredvid som visar frågan
 * precis som på webbplatsen. Fälten är kontrollerade, så att inget som skrivits
 * försvinner om servern säger nej.
 */
export function FaqForm({
  action,
  categories,
  item,
  defaultCategoryId = "",
}: {
  action: Action;
  categories: FaqCategory[];
  /** Frågan som redigeras. Saknas den skapas en ny. */
  item?: FaqItem;
  defaultCategoryId?: string;
}) {
  const [state, formAction] = useActionState<FormState, FormData>(action, {});
  const [question, setQuestion] = useState(item?.question ?? "");
  const [answer, setAnswer] = useState(item?.answer ?? "");
  const [categoryId, setCategoryId] = useState(item ? (item.categoryId ?? "") : defaultCategoryId);
  const [newCategory, setNewCategory] = useState("");
  const [status, setStatus] = useState<Status>(item && !item.published ? "draft" : "published");
  const [previewOpen, setPreviewOpen] = useState(true);

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
      <form action={formAction} className="space-y-6">
        {state.error ? <FormError>{state.error}</FormError> : null}
        {item ? <input type="hidden" name="id" value={item.id} /> : null}

        <Field
          label="Fråga"
          htmlFor="faq-question"
          required
          hint={<Counter value={question} max={FAQ_QUESTION_MAX} />}
        >
          <Input
            id="faq-question"
            name="question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            required
            minLength={FAQ_QUESTION_MIN}
            maxLength={FAQ_QUESTION_MAX}
            placeholder="T.ex. Hur bokar jag tvättstugan?"
            autoFocus={!item}
          />
        </Field>

        <Field
          label="Svar"
          htmlFor="faq-answer"
          required
          hint={
            <>
              Skriv vanlig text. En tom rad ger ett nytt stycke. Börja en rad med
              {" "}<strong>-</strong> för en punktlista eller <strong>1.</strong> för
              en numrerad lista. Webbadresser och e-postadresser blir länkar av sig
              själva. <Counter value={answer} max={FAQ_ANSWER_MAX} />
            </>
          }
        >
          <Textarea
            id="faq-answer"
            name="answer"
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            required
            maxLength={FAQ_ANSWER_MAX}
            className="min-h-56"
          />
        </Field>

        <Field
          label="Kategori"
          htmlFor="faq-category"
          hint="Kategorierna skapas, byter namn och sorteras längst ned på sidan Vanliga frågor."
        >
          <Select
            id="faq-category"
            name="categoryId"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
          >
            <option value="">Utan kategori</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value={FAQ_NEW_CATEGORY}>+ Ny kategori …</option>
          </Select>
          {categoryId === FAQ_NEW_CATEGORY ? (
            <Input
              name="newCategory"
              aria-label="Namn på den nya kategorin"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              required
              maxLength={FAQ_CATEGORY_MAX}
              placeholder="Namn på den nya kategorin, t.ex. Parkering"
              autoFocus
              className="mt-2"
            />
          ) : null}
        </Field>

        <fieldset>
          <legend className="text-sm font-medium text-foreground">Status</legend>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <StatusOption
              value="published"
              current={status}
              onChange={setStatus}
              title="Publicerad"
              description="Syns på webbplatsen så fort du sparar."
            />
            <StatusOption
              value="draft"
              current={status}
              onChange={setStatus}
              title="Utkast"
              description="Sparas här i admin men syns inte för besökare."
            />
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center gap-4 border-t border-border pt-6">
          <SubmitButton>
            {item ? "Spara ändringar" : status === "published" ? "Lägg till och publicera" : "Spara som utkast"}
          </SubmitButton>
          <Link
            href="/admin/vanliga-fragor"
            className="text-sm font-medium text-muted hover:text-foreground"
          >
            Avbryt
          </Link>
        </div>
      </form>

      <aside aria-label="Förhandsvisning" className="lg:sticky lg:top-8">
        <p className="text-sm font-medium text-foreground">Förhandsvisning</p>
        <p className="mt-0.5 text-xs text-muted">
          Så här ser frågan ut för besökarna. Klicka på frågan för att fälla
          ihop och ut svaret.
        </p>
        {/* theme-site: samma färger och typsnitt som den publika sidan. */}
        <div className="theme-site mt-3 rounded-card border border-border bg-background p-3 sm:p-4">
          <ul className="overflow-hidden rounded-card border border-border bg-surface shadow-[var(--card-shadow)]">
            <FaqRow
              entry={{
                id: "forhandsvisning",
                question: question.trim() || "Frågan visas här",
                answer: answer.trim() || "Svaret visas här när du skriver det.",
                draft: status === "draft",
              }}
              open={previewOpen}
              onToggle={() => setPreviewOpen((open) => !open)}
              terms={[]}
            />
          </ul>
        </div>
      </aside>
    </div>
  );
}
