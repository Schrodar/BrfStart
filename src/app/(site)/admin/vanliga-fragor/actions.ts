"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import {
  createFaqCategory,
  createFaqItem,
  deleteFaqCategory,
  deleteFaqItem,
  renameFaqCategory,
  reorderFaqCategories,
  reorderFaqItems,
  setFaqItemPublished,
  updateFaqItem,
} from "@/lib/data";
import {
  cleanLine,
  cleanText,
  containsHtml,
  FAQ_ANSWER_MAX,
  FAQ_ANSWER_MIN,
  FAQ_CATEGORY_MAX,
  FAQ_HTML_ERROR,
  FAQ_NEW_CATEGORY,
  FAQ_QUESTION_MAX,
  FAQ_QUESTION_MIN,
} from "@/lib/faq";
import type { FormState } from "@/lib/form";
import { assertFeature } from "@/lib/site-settings";

/**
 * Vanliga frågor i admin. Varje action kräver godkänd admin (eller supportläge)
 * och kontrollerar all indata här på servern – formulärets egna kontroller är
 * bara en hjälp på vägen och går att kringgå.
 *
 * Texterna rensas från osynliga styrtecken och får inte innehålla HTML.
 * Sidan visar dem dessutom alltid som text, aldrig som HTML.
 */

const id = z.uuid("Ogiltigt id.");

const categoryName = z
  .string()
  .min(1, "Ange ett namn på kategorin.")
  .max(FAQ_CATEGORY_MAX, `Kategorins namn får vara högst ${FAQ_CATEGORY_MAX} tecken.`)
  .refine((v) => !containsHtml(v), FAQ_HTML_ERROR);

const itemSchema = z.object({
  question: z
    .string()
    .min(FAQ_QUESTION_MIN, "Skriv frågan – minst tre tecken.")
    .max(FAQ_QUESTION_MAX, `Frågan får vara högst ${FAQ_QUESTION_MAX} tecken.`)
    .refine((v) => !containsHtml(v), FAQ_HTML_ERROR),
  answer: z
    .string()
    .min(FAQ_ANSWER_MIN, "Skriv ett svar på frågan.")
    .max(FAQ_ANSWER_MAX, `Svaret får vara högst ${FAQ_ANSWER_MAX} tecken.`)
    .refine((v) => !containsHtml(v), FAQ_HTML_ERROR),
  category: z.union([z.literal(""), z.literal(FAQ_NEW_CATEGORY), id], {
    error: "Välj en kategori i listan.",
  }),
  newCategory: z.string(),
  published: z.boolean(),
});

const idList = z.array(id).max(1000);

/** Fältets värde som text. En fil eller ett saknat fält blir en tom sträng. */
function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function firstError(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Kontrollera fälten.";
}

function revalidate() {
  revalidatePath("/vanliga-fragor");
  revalidatePath("/admin/vanliga-fragor");
  revalidatePath("/admin/vanliga-fragor/forhandsgranska");
}

// ---------------------------------------------------------------------------
// Frågor
// ---------------------------------------------------------------------------

type ParsedItem =
  | { ok: true; question: string; answer: string; categoryId: string | null; published: boolean }
  | { ok: false; error: string };

/**
 * Läser och kontrollerar formuläret. Har admin valt "Ny kategori" skapas den
 * här – den finns sedan kvar även om något annat i formuläret skulle stoppa.
 */
async function parseItem(formData: FormData): Promise<ParsedItem> {
  const parsed = itemSchema.safeParse({
    question: cleanLine(text(formData, "question")),
    answer: cleanText(text(formData, "answer")),
    category: text(formData, "categoryId"),
    newCategory: cleanLine(text(formData, "newCategory")),
    // Allt annat än "published" blir ett utkast – det säkra valet.
    published: text(formData, "status") === "published",
  });
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) };

  const { question, answer, category, newCategory, published } = parsed.data;
  let categoryId: string | null = category || null;

  if (category === FAQ_NEW_CATEGORY) {
    const name = categoryName.safeParse(newCategory);
    if (!name.success) return { ok: false, error: firstError(name.error) };
    const created = await createFaqCategory(name.data);
    if (!created.ok) return created;
    categoryId = created.category.id;
  }

  return { ok: true, question, answer, categoryId, published };
}

export async function createFaqItemAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireAdmin();
  await assertFeature("faq");
  const input = await parseItem(formData);
  if (!input.ok) return { error: input.error };

  const result = await createFaqItem(input);
  if (!result.ok) return { error: result.error };
  revalidate();
  redirect(`/admin/vanliga-fragor?sparad=${result.item.id}`);
}

export async function updateFaqItemAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireAdmin();
  await assertFeature("faq");
  const itemId = id.safeParse(text(formData, "id"));
  if (!itemId.success) return { error: "Frågan hittades inte. Gå tillbaka till listan och försök igen." };

  const input = await parseItem(formData);
  if (!input.ok) return { error: input.error };

  const result = await updateFaqItem(itemId.data, input);
  if (!result.ok) return { error: result.error };
  revalidate();
  redirect(`/admin/vanliga-fragor?sparad=${result.item.id}`);
}

/** Publicera eller gör till utkast med ett klick i listan. */
export async function setFaqItemPublishedAction(
  itemId: string,
  published: boolean,
): Promise<FormState> {
  await requireAdmin();
  await assertFeature("faq");
  const parsed = z.object({ itemId: id, published: z.boolean() }).safeParse({ itemId, published });
  if (!parsed.success) return { error: "Ogiltig begäran. Ladda om sidan." };

  const result = await setFaqItemPublished(parsed.data.itemId, parsed.data.published);
  if (!result.ok) return { error: result.error };
  revalidate();
  return {
    success: result.item.published
      ? "Frågan är publicerad och syns nu på webbplatsen."
      : "Frågan är ett utkast och syns inte längre för besökare.",
  };
}

/** Anropas efter att admin svarat ja på frågan i webbläsaren. */
export async function deleteFaqItemAction(itemId: string): Promise<FormState> {
  await requireAdmin();
  await assertFeature("faq");
  const parsed = id.safeParse(itemId);
  if (!parsed.success) return { error: "Ogiltig begäran. Ladda om sidan." };

  const result = await deleteFaqItem(parsed.data);
  if (!result.ok) return { error: result.error };
  revalidate();
  return { success: `Frågan "${result.question}" är borttagen.` };
}

/**
 * Anropas direkt efter ett släpp eller en pilknapp, med hela kategorins
 * frågor i den nya ordningen. categoryId null = frågorna utan kategori.
 */
export async function reorderFaqItemsAction(
  categoryId: string | null,
  orderedIds: string[],
): Promise<FormState> {
  await requireAdmin();
  await assertFeature("faq");
  const parsed = z
    .object({ categoryId: id.nullable(), orderedIds: idList })
    .safeParse({ categoryId, orderedIds });
  if (!parsed.success) return { error: "Ogiltig begäran. Ladda om sidan." };

  const result = await reorderFaqItems(parsed.data.categoryId, parsed.data.orderedIds);
  if (!result.ok) return { error: result.error };
  revalidate();
  return { success: "Ordningen är sparad." };
}

// ---------------------------------------------------------------------------
// Kategorier
// ---------------------------------------------------------------------------

export async function createFaqCategoryAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireAdmin();
  await assertFeature("faq");
  const name = categoryName.safeParse(cleanLine(text(formData, "name")));
  if (!name.success) return { error: firstError(name.error) };

  const result = await createFaqCategory(name.data);
  if (!result.ok) return { error: result.error };
  revalidate();
  return { success: `Kategorin "${result.category.name}" är skapad.` };
}

export async function renameFaqCategoryAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireAdmin();
  await assertFeature("faq");
  const categoryId = id.safeParse(text(formData, "id"));
  if (!categoryId.success) return { error: "Kategorin hittades inte. Ladda om sidan." };
  const name = categoryName.safeParse(cleanLine(text(formData, "name")));
  if (!name.success) return { error: firstError(name.error) };

  const result = await renameFaqCategory(categoryId.data, name.data);
  if (!result.ok) return { error: result.error };
  revalidate();
  return { success: `Namnet är sparat: "${result.category.name}".` };
}

export async function reorderFaqCategoriesAction(orderedIds: string[]): Promise<FormState> {
  await requireAdmin();
  await assertFeature("faq");
  const parsed = idList.safeParse(orderedIds);
  if (!parsed.success) return { error: "Ogiltig begäran. Ladda om sidan." };

  const result = await reorderFaqCategories(parsed.data);
  if (!result.ok) return { error: result.error };
  revalidate();
  return { success: "Kategoriernas ordning är sparad." };
}

/**
 * Tar bort en kategori. Frågorna i den flyttas till kategorin i "moveTo"
 * (tom = utan kategori) – de raderas aldrig.
 */
export async function deleteFaqCategoryAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireAdmin();
  await assertFeature("faq");
  const parsed = z
    .object({ categoryId: id, moveTo: z.union([z.literal(""), id]) })
    .safeParse({ categoryId: text(formData, "id"), moveTo: text(formData, "moveTo") });
  if (!parsed.success) return { error: "Ogiltig begäran. Ladda om sidan." };

  const result = await deleteFaqCategory(parsed.data.categoryId, parsed.data.moveTo || null);
  if (!result.ok) return { error: result.error };
  revalidate();
  const moved =
    result.moved === 0
      ? ""
      : result.moved === 1
        ? " Frågan i den är flyttad."
        : ` De ${result.moved} frågorna i den är flyttade.`;
  return { success: `Kategorin "${result.name}" är borttagen.${moved}` };
}
