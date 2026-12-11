import { readFile, readdir, stat } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import path from "node:path";
import process from "node:process";

const distDirectory = path.resolve("dist");
const manifestPath = path.join(distDirectory, ".vite", "manifest.json");
// The three.js map viewer (ADR 0004) is measured on its own: it must stay a lazily loaded chunk
// and is excluded from the route and total budgets that every page pays for.
const mapViewerEntryKey = "src/features/mapViewer/MapViewerCanvas.tsx";
const budgets = {
  initialJavaScriptGzip: 75 * 1024,
  initialCssGzip: 8 * 1024,
  // 41 KiB since the replay page's software-renderer check and notice (CJS-083); measured in CI at
  // 40.7 KiB (40.0 before it, after the third-person runner animation, CJS-082).
  routeIncrementGzip: 41 * 1024,
  // 187.5 KiB since the map record history view in its own chunk (CJS-085, about 9.9 KiB with its
  // by-record chart view, record leads and run links), the Recent page's daily grouping (CJS-086,
  // about 2.8), the servers list's map preview (CJS-087, about 0.3) and the maps sort by record
  // age (CJS-088, about 0.4); measured at 187.0 KiB (171.6 before them, after the
  // software-renderer check, CJS-083). 188 KiB since the servers page's game chips, list query
  // codec and card game tags (CJS-089, about 0.3); measured in CI at 187.6 KiB (187.3 before it).
  // 189 KiB since the route completion FPS filter (CJS-090, about 0.3) and vite 8.4.2 (about 0.1);
  // measured in CI at 188.0 KiB.
  totalJavaScriptGzip: 189 * 1024,
  // 29.5 KiB since the map record history view's stylesheet (CJS-085, about 3.7 KiB with its
  // by-record chart view and two-line phone ledger), the Recent page's table and card forms
  // (CJS-086, about 1.8) and the servers page's tiles, list table and live status (CJS-087, about
  // 1.2); measured at 29.3 KiB (22.7 before them, after PR #33). 30 KiB since the servers
  // page's game chips and per-card game tags (CJS-089, about 0.3); measured at 29.6 KiB.
  totalCssGzip: 30 * 1024,
  // 177.5 KiB since the spatial cell split, the load-time warm-up and the software-renderer
  // profile (CJS-083); measured in CI at 176.8 KiB (175.4 before it, after the third-person
  // player rig and its floor lighting grid, CJS-082).
  mapViewerGzip: 177.5 * 1024,
};

const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const entries = Object.values(manifest);
const entry = entries.find((asset) => asset.isEntry);

if (!entry) {
  throw new Error("The Vite manifest does not contain an application entry.");
}

const initialAssets = collectInitialAssets(entry, manifest);
const assetFiles = await listFiles(path.join(distDirectory, "assets"));
const javascriptFiles = assetFiles.filter((file) => file.endsWith(".js"));
const cssFiles = assetFiles.filter((file) => file.endsWith(".css"));
const initialJavaScript = [...initialAssets].filter((file) => file.endsWith(".js"));
const initialCss = [...initialAssets].filter((file) => file.endsWith(".css"));
const mapViewerEntry = manifest[mapViewerEntryKey];
if (!mapViewerEntry?.isDynamicEntry) {
  throw new Error(
    `${mapViewerEntryKey} must stay a dynamic import so three.js never loads eagerly.`,
  );
}
if (entries.some((asset) => asset.imports?.includes(mapViewerEntryKey))) {
  throw new Error(`${mapViewerEntryKey} must not be imported statically.`);
}
const routeEntries = entries.filter((asset) => asset.isDynamicEntry && asset !== mapViewerEntry);
const routeAssetLists = routeEntries.map(incrementAssets);
const routeIncrements = await Promise.all(
  routeAssetLists.map((routeAssets) => gzipSize(routeAssets.map(fromDist))),
);
const routeAssets = new Set(routeAssetLists.flat());
const mapViewerAssets = incrementAssets(mapViewerEntry);
const mapViewerOnly = new Set(
  mapViewerAssets.filter((file) => !routeAssets.has(file)).map(fromDist),
);
const isShared = (file) => !mapViewerOnly.has(file);

const measurements = {
  initialJavaScriptGzip: await gzipSize(initialJavaScript.map(fromDist)),
  initialCssGzip: await gzipSize(initialCss.map(fromDist)),
  routeIncrementGzip: Math.max(0, ...routeIncrements),
  totalJavaScriptGzip: await gzipSize(javascriptFiles.filter(isShared)),
  totalCssGzip: await gzipSize(cssFiles.filter(isShared)),
  mapViewerGzip: await gzipSize(mapViewerAssets.map(fromDist)),
};

let failed = false;
for (const [name, budget] of Object.entries(budgets)) {
  const measured = measurements[name];
  const status = measured <= budget ? "PASS" : "FAIL";
  console.log(`${status} ${name}: ${formatBytes(measured)} / ${formatBytes(budget)}`);
  if (measured > budget) failed = true;
}

if (failed) process.exitCode = 1;

function incrementAssets(asset) {
  return [...collectInitialAssets(asset, manifest)].filter(
    (file) => !initialAssets.has(file) && /\.(css|js)$/.test(file),
  );
}

function collectInitialAssets(root, allAssets) {
  const files = new Set([root.file, ...(root.css ?? [])]);
  const pending = [...(root.imports ?? [])];
  const visited = new Set();

  while (pending.length > 0) {
    const key = pending.pop();
    if (!key || visited.has(key)) continue;
    visited.add(key);
    const asset = allAssets[key];
    if (!asset) throw new Error(`Missing Vite manifest asset: ${key}`);
    files.add(asset.file);
    for (const css of asset.css ?? []) files.add(css);
    pending.push(...(asset.imports ?? []));
  }

  return files;
}

async function listFiles(directory) {
  const entries = await readdir(directory);
  return Promise.all(
    entries.map(async (entryName) => {
      const file = path.join(directory, entryName);
      const metadata = await stat(file);
      if (!metadata.isFile()) throw new Error(`Unexpected directory in Vite assets: ${file}`);
      return file;
    }),
  );
}

async function gzipSize(files) {
  const sizes = await Promise.all(files.map(gzipFile));
  return sizes.reduce((total, size) => total + size, 0);
}

async function gzipFile(file) {
  return gzipSync(await readFile(file), { level: 9 }).byteLength;
}

function fromDist(file) {
  return path.join(distDirectory, file);
}

function formatBytes(bytes) {
  return `${(bytes / 1024).toFixed(1)} KiB gzip`;
}
