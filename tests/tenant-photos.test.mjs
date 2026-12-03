import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";

// Testa faktisk applikationskod utan att starta Prisma, ladda .env eller nå nätet.
function load(file, imports) {
  const loaded = { exports: {} };
  const source = ts.transpileModule(readFileSync(resolve(file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, {
    module: loaded, exports: loaded.exports,
    require(name) {
      assert.ok(Object.hasOwn(imports, name), `Oväntad import: ${name}`);
      return imports[name];
    },
  }, { filename: file });
  return loaded.exports;
}

function apartmentModule(db) {
  return load("src/lib/data/apartments.ts", {
    "@/lib/tenant": { getTenantDb: async () => ({ db, associationId: "tenant-a" }) },
    "@/lib/numbering": { compareApartmentNumbers: () => 0 },
    "@/config/terms": {}, "@/lib/site-settings": {}, "@/lib/storage": {},
  });
}

test("addPhoto stoppar främmande lägenhet före count/create", async () => {
  let queries = 0;
  const tx = {
    apartment: { findFirst: async ({ where }) => {
      assert.equal(where.id, "foreign");
      assert.equal(where.associationId, "tenant-a");
      return null;
    } },
    apartmentPhoto: { count: async () => { queries++; }, create: async () => { queries++; } },
  };
  const data = apartmentModule({ $transaction: async (fn, options) => {
    assert.equal(options.isolationLevel, "Serializable");
    return fn(tx);
  } });
  await assert.rejects(data.addPhoto("foreign", "path"), /inte i föreningen/);
  assert.equal(queries, 0);
});

test("addPhoto verifierar och skapar inom samma förening och transaktion", async () => {
  const calls = [];
  const tx = {
    apartment: { findFirst: async ({ where }) => {
      assert.equal(where.associationId, "tenant-a");
      calls.push("ownership");
      return { id: "owned" };
    } },
    apartmentPhoto: {
      count: async ({ where }) => {
        assert.equal(where.associationId, "tenant-a");
        assert.equal(where.apartmentId, "owned");
        calls.push("count"); return 2;
      },
      create: async ({ data }) => {
        assert.equal(data.associationId, "tenant-a");
        assert.equal(data.apartmentId, "owned");
        assert.equal(data.sortOrder, 2);
        calls.push("create");
      },
    },
  };
  await apartmentModule({ $transaction: async (fn) => fn(tx) }).addPhoto("owned", "tenant-a/owned/file");
  assert.deepEqual(calls, ["ownership", "count", "create"]);
});

test("uppladdningsprefix lämnas bara för föreningens egen lägenhet", async () => {
  const data = apartmentModule({ apartment: { findFirst: async ({ where }) => {
    assert.equal(where.associationId, "tenant-a");
    return where.id === "owned" ? { id: "owned" } : null;
  } } });
  assert.equal(await data.getApartmentPhotoUploadPrefix("foreign"), null);
  assert.equal(await data.getApartmentPhotoUploadPrefix("owned"), "tenant-a/owned");
});

for (const name of ["getListings", "getApartmentsNotForSale", "getPublishedListings", "getListingById", "getOwnedApartment", "getApartmentById", "getAllApartments", "getApartmentsByBuilding", "getUnassignedApartments"]) {
  test(`${name} filtrerar även nästlade foton per förening`, async () => {
    let queries = 0;
    const check = ({ include }) => {
      assert.equal(include.photos.where.associationId, "tenant-a");
      queries++;
    };
    const data = apartmentModule({ apartment: {
      findMany: async (args) => { check(args); return []; },
      findFirst: async (args) => { check(args); return null; },
    } });
    await data[name]("id");
    assert.equal(queries, 1);
  });
}

function uploadAction({ owned, failCreate = false }) {
  const calls = [];
  const actions = load("src/app/(site)/admin/till-salu/actions.ts", {
    "next/navigation": {}, "next/cache": { revalidatePath() {} },
    "@/lib/auth": { requireAdmin: async () => { calls.push("auth"); } },
    "@/lib/site-settings": { assertFeature: async () => {} },
    "@/lib/data": {
      getApartmentPhotoUploadPrefix: async () => { calls.push("ownership"); return owned ? "tenant-a/owned" : null; },
      addPhoto: async () => { calls.push("create"); if (failCreate) throw new Error("gone"); },
    },
    "@/lib/storage": {
      validateFile: () => null,
      uploadFile: async (_, prefix) => { assert.equal(prefix, "tenant-a/owned"); calls.push("upload"); return { ok: true, path: "new-file" }; },
      removeFile: async (_, path) => { assert.equal(path, "new-file"); calls.push("cleanup"); },
    },
  });
  const fd = new FormData();
  fd.set("apartmentId", owned ? "owned" : "foreign");
  return { calls, run: () => actions.uploadPhotoAction({}, fd) };
}

test("adminåtgärd nekar främmande lägenhet före lagringsuppladdning", async () => {
  const action = uploadAction({ owned: false });
  assert.ok((await action.run()).error);
  assert.deepEqual(action.calls, ["auth", "ownership"]);
});

test("adminåtgärd städar den nya filen om dataskrivningen avvisas", async () => {
  const action = uploadAction({ owned: true, failCreate: true });
  assert.ok((await action.run()).error);
  assert.deepEqual(action.calls, ["auth", "ownership", "upload", "create", "cleanup"]);
});

test("lägenhetsradering samlar bara föreningens foton för lagringsstädning", async () => {
  const data = apartmentModule({ apartment: {
    findFirst: async ({ include }) => {
      assert.equal(include.photos.where.associationId, "tenant-a");
      return { floorPlanPath: null, photos: [{ path: "own-file" }] };
    },
    deleteMany: async () => ({ count: 1 }),
  } });
  assert.deepEqual(Array.from((await data.deleteApartment("owned")).photoPaths), ["own-file"]);
});

test("husradering filtrerar nästlade foton innan lagringsstädning", async () => {
  const db = {
    building: { findFirst: async () => ({ id: "owned" }), deleteMany: async () => ({ count: 1 }) },
    apartment: {
      findMany: async ({ include }) => {
        assert.equal(include.photos.where.associationId, "tenant-a");
        return [];
      },
      deleteMany: async () => ({ count: 0 }),
    },
  };
  const data = load("src/lib/data/buildings.ts", {
    "@/lib/tenant": { getTenantDb: async () => ({ db, associationId: "tenant-a" }) },
    "@/lib/numbering": {},
    "@/lib/site-settings": {},
  });
  assert.equal((await data.deleteBuilding("owned")).ok, true);
});

test("medlemsuppladdning använder ägarobjektet och städar vid misslyckad transaktion", async () => {
  const calls = [];
  const actions = load("src/app/(site)/medlem/min-lagenhet/actions.ts", {
    "next/cache": { revalidatePath() {} },
    "@/lib/auth": { requireApprovedMember: async () => ({ id: "member-a", canManageListing: true }) },
    "@/lib/site-settings": { assertFeature: async () => {} },
    "@/lib/listing-rules": { canEditListing: () => true },
    "@/lib/data": {
      getOwnedApartment: async (id) => { assert.equal(id, "member-a"); return { id: "owned" }; },
      getApartmentPhotoUploadPrefix: async (id) => { assert.equal(id, "owned"); return "tenant-a/owned"; },
      addPhoto: async (id) => { assert.equal(id, "owned"); calls.push("create"); throw new Error("serialization"); },
    },
    "@/lib/storage": {
      validateFile: () => null,
      uploadFile: async (_, prefix) => { assert.equal(prefix, "tenant-a/owned"); calls.push("upload"); return { ok: true, path: "new-file" }; },
      removeFile: async (_, path) => { assert.equal(path, "new-file"); calls.push("cleanup"); },
    },
  });
  const form = new FormData();
  form.set("apartmentId", "foreign");
  assert.ok((await actions.uploadPhotoAction({}, form)).error);
  assert.deepEqual(calls, ["upload", "create", "cleanup"]);
});
