import type { GlobalSearchEntry } from "./global-search";

// A job's name can occur in many other jobs' lists of possible children.
// Prefer direct matches before limiting the menu, retaining catalogue order
// within each group. Skip searching long descriptions once the menu is full.
export function findSearchResults(entries: GlobalSearchEntry[], query: string) {
  const phrase = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (!phrase) return [];
  const terms = phrase.split(" ");
  const limit = 8;
  const exact: GlobalSearchEntry[] = [];
  const prefix: GlobalSearchEntry[] = [];
  const named: GlobalSearchEntry[] = [];
  const related: GlobalSearchEntry[] = [];
  for (const entry of entries) {
    const label = entry.label.toLowerCase();
    if (label === phrase) exact.push(entry);
    else if (label.startsWith(phrase)) prefix.push(entry);
    else if (terms.every(term => label.includes(term))) named.push(entry);
    else if (related.length < limit) {
      const text = `${label} ${entry.subtitle} ${entry.href.replace(/[-_/]+/g, " ")}`.toLowerCase();
      if (terms.every(term => text.includes(term))) related.push(entry);
    }
  }
  return [...exact, ...prefix, ...named, ...related].slice(0, limit);
}
