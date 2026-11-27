export function literalSearch(query: string): RegExp {
  return new RegExp(query.trim().replace(/[.*+?^$+{}()|[\]\\]/g, "\\$&"), "giu");
}

export function searchTextSections<Section extends { content: string }>(
  sections: readonly Section[],
  query: string,
  limit: number,
  cleanSnippet: (text: string) => string = (text) => text,
) {
  const matches: Array<{
    section: Section;
    index: number;
    length: number;
    occurrence: number;
    snippet: string;
  }> = [];
  if (!query.trim()) return { matches, total: 0, truncated: false };

  const pattern = literalSearch(query);
  let total = 0;
  for (const section of sections) {
    let occurrence = 0;
    for (const match of section.content.matchAll(pattern)) {
      const index = match.index;
      const length = match[0].length;
      if (matches.length < limit) {
        const start = Math.max(0, index - 72);
        const end = Math.min(section.content.length, index + length + 96);
        const text = cleanSnippet(section.content.slice(start, end)).replace(/\s+/g, " ").trim();
        matches.push({
          section,
          index,
          length,
          occurrence,
          snippet: `${start > 0 ? "…" : ""}${text}${end < section.content.length ? "…" : ""}`,
        });
      }
      occurrence += 1;
      total += 1;
    }
  }
  return { matches, total, truncated: total > matches.length };
}
