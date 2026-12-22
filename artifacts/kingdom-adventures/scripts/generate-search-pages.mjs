/** Deterministic metadata documents, followed by rendering the actual public app. */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getSeoMeta, getDocumentTitle, getShareImageUrl, SITE_NAME, SITE_URL, encodeCanonicalPath } from "../src/app/seo.ts";
import { LEGACY_TOOL_TABS, ROUTE_ALIASES, isIndexablePage } from "../src/app/seo-policy.ts";
import { SHOP_RECORDS } from "../src/lib/shop-utils.ts";
import { buildGlobalSearchEntries } from "../src/app/global-search.ts";
import { previousRules } from "./previous-client.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "dist/public");
const shared = JSON.parse(await readFile(path.join(root, "../api-server/data/ka_shared.json"), "utf8"));
const app = await readFile(path.join(root, "src/App.tsx"), "utf8");
const staticPaths = [...app.matchAll(/<Route path="([^":]+)"/g)].map(m => m[1]);
const paths = [...new Set([
  ...staticPaths,
  ...Object.keys(shared.jobs).map(name => `/jobs/${name}`),
  ...SHOP_RECORDS.map(shop => `/shops/${shop.slug}`),
])].sort();

// Refresh public route identities and searchable labels, using the existing search builder.
const catalog = JSON.stringify({ paths }, null, 2) + "\n";
const catalogFile = path.join(root, "src/app/search-route-catalog.json");
const searchIndex = JSON.stringify(buildGlobalSearchEntries(), null, 2) + "\n";
const searchIndexFile = path.join(root, "src/app/global-search-index.json");
const statIconMap = JSON.stringify(shared.statIcons ?? {}, null, 2) + "\n";
const statIconMapFile = path.join(root, "src/game-data/stat-icon-map.json");
if (process.argv.includes("--prepare")) {
  await writeFile(catalogFile, catalog);
  await writeFile(searchIndexFile, searchIndex);
  await writeFile(statIconMapFile, statIconMap);
  console.log(`Prepared ${paths.length} known route identities`);
  process.exit(0);
}
if ((await readFile(catalogFile, "utf8")).replace(/\r\n/g, "\n") !== catalog) {
  throw new Error("Search route catalog is stale: run npm run seo:prepare before building");
}

if ((await readFile(searchIndexFile, "utf8")).replace(/\r\n/g, "\n") !== searchIndex) {
  throw new Error("Global search index is stale: run npm run seo:prepare before building");
}

if ((await readFile(statIconMapFile, "utf8")).replace(/\r\n/g, "\n") !== statIconMap) {
  throw new Error("Stat icon map is stale: run npm run seo:prepare before building");
}

const builtIndex = await readFile(path.join(output, "index.html"), "utf8");
const templateFile = path.join(root, "dist/search-template.html");
if (!builtIndex.includes("data-prerendered-page=")) await writeFile(templateFile, builtIndex);
const html = await readFile(templateFile, "utf8");
const escape = value => String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);

function documentFor(pathname, { notFound = false, dynamicGuide = false } = {}) {
  const meta = getSeoMeta(pathname);
  const title = notFound ? `Page not found | ${SITE_NAME}` : getDocumentTitle(meta.title);
  const description = notFound ? "This page could not be found. Browse the Kingdom Adventurers tools and guides." : meta.description;
  const canonical = `${SITE_URL}${encodeCanonicalPath(meta.canonicalPath)}`;
  const image = getShareImageUrl(pathname);
  let doc = html.replace(/<title>[^]*?<\/title>/, `<title>${escape(title)}</title>`)
    .replace(/<meta\s+name="description"[^]*?\/>/, `<meta name="description" content="${escape(description)}" />`)
    .replace(/<meta name="robots"[^>]*>/, `<meta name="robots" content="${notFound || !isIndexablePage(pathname) ? "noindex, follow" : "index, follow"}" />`)
    .replace(/<link rel="canonical"[^>]*>/g, "")
    .replace(/<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${escape(title)}" />`)
    .replace(/<meta property="og:image"[^>]*>/, `<meta property="og:image" content="${escape(image)}" />`)
    .replace(/<meta name="twitter:image"[^>]*>/, `<meta name="twitter:image" content="${escape(image)}" />`)
    .replace(/<meta\s+property="og:description"[^]*?\/>/, `<meta property="og:description" content="${escape(description)}" />`)
    .replace(/<meta property="og:url"[^>]*>/, dynamicGuide || notFound ? "" : `<meta property="og:url" content="${escape(canonical)}" />`)
    .replace(/<meta name="twitter:title"[^>]*>/, `<meta name="twitter:title" content="${escape(title)}" />`)
    .replace(/<meta\s+name="twitter:description"[^]*?\/>/, `<meta name="twitter:description" content="${escape(description)}" />`);
  if (!notFound && !dynamicGuide) doc = doc.replace("</head>", `    <link rel="canonical" href="${escape(canonical)}" />\n  </head>`);
  // Actual application HTML is rendered by prerender-search-pages.mjs afterward.
  // Personal pages and runtime community guides keep the regular client render.
  return doc;
}

await mkdir(path.join(output, "_search"), { recursive: true });
const canonicalPaths = paths.filter(p => !ROUTE_ALIASES[p]);
const rewrites = [];
for (const pathname of canonicalPaths) {
  const relative = pathname === "/" ? "index.html" : `_search${pathname}.html`;
  const filename = path.join(output, relative);
  await mkdir(path.dirname(filename), { recursive: true });
  await writeFile(filename, documentFor(pathname));
  if (pathname !== "/") rewrites.push({ source: encodeCanonicalPath(pathname), destination: `/${relative}` });
}
await writeFile(path.join(output, "_search/community-guide.html"), documentFor("/guides", { dynamicGuide: true }));
await writeFile(path.join(output, "404.html"), documentFor("/404", { notFound: true }));

const sitemapPaths = canonicalPaths.filter(isIndexablePage);
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapPaths.map(p => `  <url><loc>${escape(SITE_URL + encodeCanonicalPath(p))}</loc></url>`).join("\n")}\n</urlset>\n`;
const sitemapIndex = `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>${SITE_URL}/sitemap.xml</loc></sitemap></sitemapindex>\n`;
await Promise.all([
  writeFile(path.join(output, "sitemap.xml"), sitemap),
  writeFile(path.join(output, "sitemap_index.xml"), sitemapIndex),
  writeFile(path.join(root, "public/sitemap.xml"), sitemap),
  writeFile(path.join(root, "public/sitemap_index.xml"), sitemapIndex),
]);
const vercel = JSON.parse(await readFile(path.join(root, "vercel.json"), "utf8"));
const expectedRewrites = [
  ...vercel.rewrites.filter(rule => rule.source === "/optimizer-research/v1" || rule.source.startsWith("/api/") || rule.source.startsWith("/ka-api/")),
  ...previousRules,
  ...rewrites,
  { source: "/guides/:slug", destination: "/_search/community-guide.html" },
];
const redirects = [
  ...LEGACY_TOOL_TABS.map(({ source, tab, destination }) => ({
    source, has: [{ type: "query", key: "tab", value: tab }], destination, permanent: true,
  })),
  ...Object.entries(ROUTE_ALIASES).map(([source, destination]) => ({ source, destination, permanent: true })),
];
if (JSON.stringify(vercel.rewrites) !== JSON.stringify(expectedRewrites) || JSON.stringify(vercel.redirects) !== JSON.stringify(redirects) || vercel.routes) {
  if (!process.argv.includes("--update-config")) throw new Error("Search routing changed; regenerate and commit vercel.json with --update-config");
  delete vercel.routes;
  vercel.rewrites = expectedRewrites;
  vercel.redirects = redirects;
  await writeFile(path.join(root, "vercel.json"), JSON.stringify(vercel, null, 2) + "\n");
}
await writeFile(path.join(output, "search-build-report.json"), JSON.stringify({ pages: canonicalPaths.length, sitemapPages: sitemapPaths.length, aliases: ROUTE_ALIASES, unknownRoutes: "Vercel filesystem 404; runtime community guides check existence in the client" }, null, 2));
console.log(`Generated ${canonicalPaths.length} search documents, ${sitemapPaths.length} sitemap URLs, ${redirects.length} permanent aliases and custom 404`);
