// Skapar (eller uppdaterar) en förening. Idempotent.
// Kör: npx tsx scripts/create-association.ts <slug> <namn> [--typ brf|samfallighet]
//
// slug matchar ASSOCIATION_SLUG i deployens env. Körs en gång per ny förening.
//
// --typ sätter föreningstypen (Association.kind, se src/config/features.ts).
// Utan --typ blir en ny förening brf, och en befintlig behåller sin typ.
// Typen väljer felkategorierna och felanmälans texter som skapas här. Typen och
// strömbrytarna ändras sedan i JnM-panelen.
//
// Utöver Association-raden skapas de singelrader och kategorier som appen
// behöver för att fungera. Utan dem faller sidorna tillbaka på kod-defaults,
// och utan felkategorier går det inte att skicka en felanmälan alls.
//
// Innehållet är TOMT med flit – styrelsen fyller i sina egna uppgifter via
// adminpanelen, och sidorna hoppar över det som inte är ifyllt. Demodata för
// utveckling skapas i stället av prisma/seed.ts.

import { PrismaClient } from "@prisma/client";
import {
  ASSOCIATION_KIND_LABELS,
  ASSOCIATION_KINDS,
  parseAssociationKind,
  type AssociationKind,
} from "../src/config/features";
import {
  EMPTY_ASSOCIATION_INFO,
  emptySiteContent,
} from "../src/lib/data/defaults";
import {
  defaultMaintenanceCategories,
  defaultMaintenanceSettings,
} from "../src/lib/data/maintenance";

const prisma = new PrismaClient();

// --typ <typ> kan stå var som helst efter slug; resten är namnet.
const args = process.argv.slice(2);
const typIndex = args.indexOf("--typ");
const kindArg = typIndex >= 0 ? args[typIndex + 1] : undefined;
if (typIndex >= 0) args.splice(typIndex, 2);
const slug = args[0]?.trim();
const name = args.slice(1).join(" ").trim();

if (!slug || !name) {
  console.error(
    'Kör: npx tsx scripts/create-association.ts <slug> "<namn>" [--typ brf|samfallighet]',
  );
  process.exit(1);
}
if (typIndex >= 0 && !ASSOCIATION_KINDS.includes(kindArg as AssociationKind)) {
  console.error(`--typ ska vara ${ASSOCIATION_KINDS.join(" eller ")}.`);
  process.exit(1);
}
const kind = kindArg as AssociationKind | undefined;

async function main() {
  const association = await prisma.association.upsert({
    where: { slug: slug! },
    update: { name, ...(kind ? { kind } : {}) },
    create: { slug: slug!, name, kind: kind ?? "brf" },
  });
  const associationId = association.id;
  const associationKind = parseAssociationKind(association.kind);
  const skapat: string[] = [];

  if (!(await prisma.siteContent.findFirst({ where: { associationId } }))) {
    await prisma.siteContent.create({
      data: { associationId, ...emptySiteContent(association.name) },
    });
    skapat.push("sidinnehåll");
  }

  if (!(await prisma.associationInfo.findFirst({ where: { associationId } }))) {
    await prisma.associationInfo.create({
      data: { associationId, ...EMPTY_ASSOCIATION_INFO },
    });
    skapat.push("föreningsfakta");
  }

  if (
    !(await prisma.maintenanceSettings.findFirst({ where: { associationId } }))
  ) {
    await prisma.maintenanceSettings.create({
      data: { associationId, ...defaultMaintenanceSettings(associationKind) },
    });
    skapat.push("felanmälningsinställningar");
  }

  const kategorier = await prisma.maintenanceCategory.count({
    where: { associationId },
  });
  if (kategorier === 0) {
    const names = defaultMaintenanceCategories(associationKind);
    for (const [i, name] of names.entries()) {
      await prisma.maintenanceCategory.create({
        data: { associationId, name, sortOrder: i + 1 },
      });
    }
    skapat.push(`${names.length} felkategorier`);
  }

  console.info(
    `✔ Förening "${association.slug}" (${association.name}) klar – ${ASSOCIATION_KIND_LABELS[associationKind].toLowerCase()}.`,
  );
  console.info(
    skapat.length > 0
      ? `  Skapade: ${skapat.join(", ")}.`
      : "  Allt fanns redan – inget ändrat.",
  );
  console.info(
    "  Föreningsuppgifter och texter är tomma. Fyll i dem under Föreningsinfo och Innehåll i adminpanelen.",
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
