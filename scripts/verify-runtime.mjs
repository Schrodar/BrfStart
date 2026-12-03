import { createRequire } from "node:module";

const projectRequire = createRequire(import.meta.url);
const atLeast = (actual, minimum) => {
  if (!/^\d+\.\d+\.\d+$/.test(actual)) return false;
  const parts = actual.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (parts[i] !== minimum[i]) return parts[i] > minimum[i];
  }
  return true;
};

try {
  const node = process.versions.node;
  const nodeMajor = Number(node.split(".")[0]);
  const next = projectRequire("next/package.json").version;
  const fromNext = createRequire(projectRequire.resolve("next/package.json"));
  // Loading the native addon also detects missing/incompatible image binaries.
  const sharp = fromNext("sharp").versions.sharp;
  const valid = ((nodeMajor === 22 && atLeast(node, [22, 23, 5])) ||
    (nodeMajor === 24 && atLeast(node, [24, 22, 3]))) &&
    next.startsWith("16.") && atLeast(next, [16, 4, 6]) && atLeast(sharp, [0, 35, 5]);
  console.log(JSON.stringify({ node, next, sharpLoadedByNext: sharp, platform: process.platform, valid }, null, 2));
  if (!valid) process.exitCode = 1;
} catch {
  console.error("Runtime verification failed: Next/Sharp or its native binary could not be loaded.");
  process.exitCode = 1;
}
