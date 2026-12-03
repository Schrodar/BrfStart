import assert from 'node:assert/strict';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const projectRequire = createRequire(import.meta.url);
const prismaRequire = createRequire(projectRequire.resolve('@prisma/config'));
const prismaConfig = projectRequire('@prisma/config');

function consumedVersion(name) {
  let directory = path.dirname(prismaRequire.resolve(name));
  while (directory !== path.dirname(directory)) {
    try {
      const pkg = JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8'));
      if (pkg.name === name) return pkg.version;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    directory = path.dirname(directory);
  }
  throw new Error(`Cannot locate package metadata for ${name}`);
}

test('Prisma 6 consumes the scoped patched dependencies', () => {
  assert.equal(consumedVersion('@prisma/config'), '6.19.3');
  assert.equal(consumedVersion('deepmerge-ts'), '8.0.2');
  assert.equal(consumedVersion('effect'), '3.22.5');
  const { deepmerge } = prismaRequire('deepmerge-ts');
  const original = { migrations: { path: 'migrations' }, tables: { external: ['a'] } };
  const snapshot = structuredClone(original);
  assert.deepEqual(deepmerge(original, { migrations: { seed: 'node seed.cjs' }, tables: { external: ['b'] } }), {
    migrations: { path: 'migrations', seed: 'node seed.cjs' },
    tables: { external: ['a', 'b'] },
  });
  assert.deepEqual(original, snapshot);
});

test('actual Prisma config loader accepts valid nested config and rejects invalid input', async (t) => {
  const fixtureRoot = await mkdtemp(path.join(tmpdir(), 'prisma-config-security-'));
  const files = ['valid.config.cjs', 'invalid.config.cjs'];
  t.after(async () => {
    for (const file of files) await unlink(path.join(fixtureRoot, file));
    await rmdir(fixtureRoot);
  });
  await writeFile(path.join(fixtureRoot, files[0]), "module.exports = { schema: './prisma/schema.prisma', migrations: { path: './prisma/migrations', seed: 'node seed.cjs' } };\n");
  await writeFile(path.join(fixtureRoot, files[1]), 'module.exports = { schema: 42 };\n');
  // @prisma/config uses c12 with dotenv:false; these checks never connect to a DB.
  const valid = await prismaConfig.loadConfigFromFile({ configRoot: fixtureRoot, configFile: files[0] });
  assert.equal(valid.error, undefined);
  assert.equal(valid.config.schema, path.join(fixtureRoot, 'prisma/schema.prisma'));
  assert.equal(valid.config.migrations.path, path.join(fixtureRoot, 'prisma/migrations'));
  assert.equal(valid.config.migrations.seed, 'node seed.cjs');
  const invalid = await prismaConfig.loadConfigFromFile({ configRoot: fixtureRoot, configFile: files[1] });
  assert.equal(invalid.error?._tag, 'ConfigFileSyntaxError');
});

test('current project config and legacy seed metadata still load without reading dotenv', async () => {
  const current = await prismaConfig.loadConfigFromFile({ configRoot: projectRoot });
  assert.equal(current.error, undefined);
  const manifest = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
  const legacy = await prismaConfig.loadConfigFromPackageJson(projectRoot);
  assert.deepEqual(legacy?.config ?? null, manifest.prisma ?? null);
});
