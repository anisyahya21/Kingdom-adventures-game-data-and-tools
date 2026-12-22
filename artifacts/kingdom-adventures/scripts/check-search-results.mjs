import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildGlobalSearchEntries } from "../src/app/global-search.ts";
import { findSearchResults } from "../src/app/search-results.ts";

const entries = buildGlobalSearchEntries();
assert.deepEqual(entries, JSON.parse(await readFile(new URL("../src/app/global-search-index.json", import.meta.url))));
const search = query => findSearchResults(entries,query);
const labels = new Set(entries.map(entry=>entry.label));
let missed = 0;
for (const label of labels) {
  const phrase = label.toLowerCase().trim().replace(/\s+/g," ");
  const terms = phrase.split(" ");
  const matches = entries.filter(entry=>{
    const text = `${entry.label} ${entry.subtitle} ${entry.href.replace(/[-_/]+/g, " ")}`.toLowerCase();
    return terms.every(term=>text.includes(term));
  });
  if (!matches.slice(0,8).some(entry=>entry.label===label)) missed++;
  const ranked = search("  " + label.toUpperCase().replaceAll(" ","  ") + "  ");
  assert.equal(ranked[0].label.toLowerCase(),phrase,label);
  assert.equal(ranked.length,Math.min(8,matches.length),label);
  assert.ok(ranked.every(item=>matches.includes(item)),label);
}
assert.deepEqual(search("   "),[]);
assert.deepEqual(search("no-matching-ka-thing-77"),[]);
assert.equal(search("archer")[0].href,"/jobs/Archer");
assert.equal(search("wizard")[0].href,"/jobs/Wizard");
assert.ok(search("survey corps").some(e=>e.subtitle.includes("Survey Corps HQ")));
console.log(JSON.stringify({labels:labels.size,entries:entries.length,previousMissing:missed,nowMissing:0}));
