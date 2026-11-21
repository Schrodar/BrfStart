import type {
  FaqCategory as DbFaqCategory,
  FaqItem as DbFaqItem,
} from "@prisma/client";
import { Prisma } from "@prisma/client";
import type { FaqCategory, FaqGroup, FaqItem } from "@/lib/types";
import { groupFaq } from "@/lib/faq";
import { getTenantDb } from "@/lib/tenant";

/**
 * Vanliga frågor: kategorier och frågor med svar. Allt går via den
 * tenant-scopade klienten, så en fråga eller kategori från en annan förening
 * ger "hittades inte" – aldrig en ändring hos någon annan.
 *
 * Indata kontrolleras och rensas i admin-actions innan den når hit. Här finns
 * reglerna som kräver databasen: att kategorin finns, att namnen är unika och
 * att ordningen stämmer.
 */

type Db = Awaited<ReturnType<typeof getTenantDb>>["db"];

export type FaqResult<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; error: string };

function toCategory(c: DbFaqCategory): FaqCategory {
  return { id: c.id, name: c.name, order: c.sortOrder };
}

function toItem(i: DbFaqItem): FaqItem {
  return {
    id: i.id,
    categoryId: i.categoryId,
    question: i.question,
    answer: i.answer,
    published: i.published,
    order: i.sortOrder,
    createdAt: i.createdAt.toISOString(),
    updatedAt: i.updatedAt.toISOString(),
  };
}

const CATEGORY_ORDER = [{ sortOrder: "asc" }, { name: "asc" }] satisfies Prisma.FaqCategoryOrderByWithRelationInput[];
const ITEM_ORDER = [{ sortOrder: "asc" }, { createdAt: "asc" }] satisfies Prisma.FaqItemOrderByWithRelationInput[];

/** Två namn som bara skiljer sig i versaler räknas som samma kategori. */
const sameName = (name: string) => ({ equals: name, mode: "insensitive" as const });

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

// ---------------------------------------------------------------------------
// Läsning
// ---------------------------------------------------------------------------

/**
 * Den publika sidan: bara publicerade frågor, i sidans ordning. Utkast hämtas
 * aldrig härifrån och kan därför inte hamna i sidans payload.
 */
export async function getPublishedFaqGroups(): Promise<FaqGroup[]> {
  const { db } = await getTenantDb();
  const [categories, items] = await Promise.all([
    db.faqCategory.findMany({ orderBy: CATEGORY_ORDER }),
    db.faqItem.findMany({ where: { published: true }, orderBy: ITEM_ORDER }),
  ]);
  return groupFaq(categories.map(toCategory), items.map(toItem));
}

/** Allt, utkasten inräknade – för admin och förhandsgranskningen. */
export async function getFaqAdminData(): Promise<{
  categories: FaqCategory[];
  items: FaqItem[];
}> {
  const { db } = await getTenantDb();
  const [categories, items] = await Promise.all([
    db.faqCategory.findMany({ orderBy: CATEGORY_ORDER }),
    db.faqItem.findMany({ orderBy: ITEM_ORDER }),
  ]);
  return { categories: categories.map(toCategory), items: items.map(toItem) };
}

export async function getFaqCategories(): Promise<FaqCategory[]> {
  const { db } = await getTenantDb();
  const rows = await db.faqCategory.findMany({ orderBy: CATEGORY_ORDER });
  return rows.map(toCategory);
}

export async function getFaqItemById(id: string): Promise<FaqItem | null> {
  const { db } = await getTenantDb();
  const row = await db.faqItem.findFirst({ where: { id } });
  return row ? toItem(row) : null;
}

// ---------------------------------------------------------------------------
// Frågor
// ---------------------------------------------------------------------------

export interface FaqItemInput {
  question: string;
  answer: string;
  /** Null = utan kategori. */
  categoryId: string | null;
  published: boolean;
}

/** Kategorin slås upp i den egna föreningen – ett id från en annan ger null här. */
async function categoryExists(db: Db, categoryId: string | null): Promise<boolean> {
  if (categoryId === null) return true;
  return (await db.faqCategory.count({ where: { id: categoryId } })) > 0;
}

/** Nästa plats sist i kategorin. */
async function nextItemOrder(db: Db, categoryId: string | null): Promise<number> {
  const last = await db.faqItem.findFirst({
    where: { categoryId },
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });
  return (last?.sortOrder ?? 0) + 1;
}

/** Nya frågor hamnar sist i sin kategori. */
export async function createFaqItem(
  input: FaqItemInput,
): Promise<FaqResult<{ item: FaqItem }>> {
  const { db, associationId } = await getTenantDb();
  if (!(await categoryExists(db, input.categoryId))) {
    return { ok: false, error: "Kategorin finns inte längre. Välj en annan." };
  }
  const row = await db.faqItem.create({
    data: {
      associationId,
      categoryId: input.categoryId,
      question: input.question,
      answer: input.answer,
      published: input.published,
      sortOrder: await nextItemOrder(db, input.categoryId),
    },
  });
  return { ok: true, item: toItem(row) };
}

/** Byter frågan kategori hamnar den sist i den nya. */
export async function updateFaqItem(
  id: string,
  input: FaqItemInput,
): Promise<FaqResult<{ item: FaqItem }>> {
  const { db } = await getTenantDb();
  const existing = await db.faqItem.findFirst({ where: { id } });
  if (!existing) return { ok: false, error: "Frågan finns inte längre. Den kan ha tagits bort." };
  if (!(await categoryExists(db, input.categoryId))) {
    return { ok: false, error: "Kategorin finns inte längre. Välj en annan." };
  }

  const moved = existing.categoryId !== input.categoryId;
  const row = await db.faqItem.update({
    where: { id },
    data: {
      categoryId: input.categoryId,
      question: input.question,
      answer: input.answer,
      published: input.published,
      ...(moved ? { sortOrder: await nextItemOrder(db, input.categoryId) } : {}),
    },
  });
  return { ok: true, item: toItem(row) };
}

export async function setFaqItemPublished(
  id: string,
  published: boolean,
): Promise<FaqResult<{ item: FaqItem }>> {
  const { db } = await getTenantDb();
  const existing = await db.faqItem.findFirst({ where: { id }, select: { id: true } });
  if (!existing) return { ok: false, error: "Frågan finns inte längre. Ladda om sidan." };
  const row = await db.faqItem.update({ where: { id }, data: { published } });
  return { ok: true, item: toItem(row) };
}

export async function deleteFaqItem(
  id: string,
): Promise<FaqResult<{ question: string }>> {
  const { db } = await getTenantDb();
  const existing = await db.faqItem.findFirst({ where: { id }, select: { question: true } });
  if (!existing) return { ok: false, error: "Frågan finns inte längre. Ladda om sidan." };
  await db.faqItem.deleteMany({ where: { id } });
  return { ok: true, question: existing.question };
}

/**
 * Ny ordning inom en kategori (null = utan kategori). Listan måste innehålla
 * precis kategorins frågor – annars har någon annan ändrat under tiden, och
 * hellre en uppmaning att ladda om än en halv omsortering. Positionerna skrivs
 * om till 1..n i en transaktion.
 */
export async function reorderFaqItems(
  categoryId: string | null,
  orderedIds: string[],
): Promise<FaqResult> {
  const { db, associationId } = await getTenantDb();
  const own = await db.faqItem.findMany({ where: { categoryId }, select: { id: true } });
  const ownIds = new Set(own.map((i) => i.id));
  const ids = [...new Set(orderedIds)];
  if (ids.length !== ownIds.size || !ids.every((id) => ownIds.has(id))) {
    return { ok: false, error: "Listan har ändrats sedan sidan laddades. Ladda om sidan och försök igen." };
  }

  await db.$transaction(async (tx) => {
    for (const [i, id] of ids.entries()) {
      await tx.faqItem.updateMany({
        where: { associationId, id },
        data: { sortOrder: i + 1 },
      });
    }
  });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Kategorier
// ---------------------------------------------------------------------------

/** Nya kategorier hamnar sist. */
export async function createFaqCategory(
  name: string,
): Promise<FaqResult<{ category: FaqCategory }>> {
  const { db, associationId } = await getTenantDb();
  if (await db.faqCategory.findFirst({ where: { name: sameName(name) } })) {
    return { ok: false, error: `Kategorin "${name}" finns redan.` };
  }
  const last = await db.faqCategory.findFirst({
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });
  try {
    const row = await db.faqCategory.create({
      data: { associationId, name, sortOrder: (last?.sortOrder ?? 0) + 1 },
    });
    return { ok: true, category: toCategory(row) };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { ok: false, error: `Kategorin "${name}" finns redan.` };
    }
    throw error;
  }
}

export async function renameFaqCategory(
  id: string,
  name: string,
): Promise<FaqResult<{ category: FaqCategory }>> {
  const { db } = await getTenantDb();
  const existing = await db.faqCategory.findFirst({ where: { id }, select: { id: true } });
  if (!existing) return { ok: false, error: "Kategorin finns inte längre. Ladda om sidan." };
  if (await db.faqCategory.findFirst({ where: { name: sameName(name), NOT: { id } } })) {
    return { ok: false, error: `Det finns redan en kategori som heter "${name}".` };
  }
  try {
    const row = await db.faqCategory.update({ where: { id }, data: { name } });
    return { ok: true, category: toCategory(row) };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { ok: false, error: `Det finns redan en kategori som heter "${name}".` };
    }
    throw error;
  }
}

/** Samma regler som för frågorna: hela listan, skrivs om till 1..n. */
export async function reorderFaqCategories(orderedIds: string[]): Promise<FaqResult> {
  const { db, associationId } = await getTenantDb();
  const own = await db.faqCategory.findMany({ select: { id: true } });
  const ownIds = new Set(own.map((c) => c.id));
  const ids = [...new Set(orderedIds)];
  if (ids.length !== ownIds.size || !ids.every((id) => ownIds.has(id))) {
    return { ok: false, error: "Kategorierna har ändrats sedan sidan laddades. Ladda om sidan och försök igen." };
  }

  await db.$transaction(async (tx) => {
    for (const [i, id] of ids.entries()) {
      await tx.faqCategory.updateMany({
        where: { associationId, id },
        data: { sortOrder: i + 1 },
      });
    }
  });
  return { ok: true };
}

/**
 * Tar bort en kategori. Frågorna i den raderas aldrig: de flyttas först, sist
 * i den kategori admin valt (null = utan kategori). Flytten och borttagningen
 * sker i samma transaktion, så att inget halvt läge kan uppstå.
 */
export async function deleteFaqCategory(
  id: string,
  moveToId: string | null,
): Promise<FaqResult<{ name: string; moved: number }>> {
  const { db, associationId } = await getTenantDb();
  const category = await db.faqCategory.findFirst({ where: { id } });
  if (!category) return { ok: false, error: "Kategorin finns inte längre. Ladda om sidan." };
  if (moveToId === id) {
    return { ok: false, error: "Välj en annan kategori att flytta frågorna till." };
  }
  if (!(await categoryExists(db, moveToId))) {
    return { ok: false, error: "Kategorin du ville flytta frågorna till finns inte längre." };
  }

  // associationId står även uttryckligen här: "utan kategori" (null) är inget
  // id som bara finns i den egna föreningen.
  const moved = await db.$transaction(async (tx) => {
    const items = await tx.faqItem.findMany({
      where: { associationId, categoryId: id },
      orderBy: ITEM_ORDER,
      select: { id: true },
    });
    const last = await tx.faqItem.findFirst({
      where: { associationId, categoryId: moveToId },
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    });
    const start = (last?.sortOrder ?? 0) + 1;
    for (const [i, item] of items.entries()) {
      await tx.faqItem.updateMany({
        where: { associationId, id: item.id },
        data: { categoryId: moveToId, sortOrder: start + i },
      });
    }
    await tx.faqCategory.deleteMany({ where: { associationId, id } });
    return items.length;
  });
  return { ok: true, name: category.name, moved };
}
