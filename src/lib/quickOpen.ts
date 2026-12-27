export function parseLocation(query: string) {
  const text = query.trim().replaceAll('\\', '/').replace(/^\.\//, '');
  const match = /^(.+?):([1-9]\d*)(?::([1-9]\d*))?$/.exec(text);
  if (!match) return { text };
  const line = Number(match[2]);
  const column = Number(match[3] ?? 1);
  if (!Number.isSafeInteger(line) || !Number.isSafeInteger(column)) return { text };
  return { text: match[1], line, column };
}

export function fuzzyScore(candidate: string, query: string): number {
  return scoreLower(candidate.toLowerCase(), query.toLowerCase());
}

function scoreLower(lower: string, needle: string): number {
  if (!needle) return 1;
  if (lower === needle) return 4000;
  const direct = lower.indexOf(needle);
  if (direct === 0) return 3000 - Math.min(999, lower.length);
  if (direct > 0) return 2000 - Math.min(999, direct + lower.length / 10);
  let index = 0;
  let score = 0;
  for (const char of needle) {
    const found = lower.indexOf(char, index);
    if (found === -1) return 0;
    score += found === index ? 4 : 1;
    index = found + 1;
  }
  return Math.min(999, score);
}

export function createFileSearch(files: string[]) {
  const index = files.map((file, order) => {
    const path = file.replaceAll('\\', '/').toLowerCase();
    return { file, order, path, name: path.slice(path.lastIndexOf('/') + 1) };
  });
  let previous = '';
  let subset = index;
  return (text: string) => {
    const needle = text.toLowerCase();
    if (!needle) return files;
    // Extending a subsequence cannot introduce a previously excluded path.
    const source = needle.startsWith(previous) ? subset : index;
    const hits: { entry: typeof index[number]; score: number }[] = [];
    for (const entry of source) {
      const pathScore = scoreLower(entry.path, needle);
      if (!pathScore) continue;
      const nameScore = scoreLower(entry.name, needle);
      hits.push({ entry, score: Math.max(pathScore, nameScore ? nameScore + 500 : 0) });
    }
    previous = needle;
    hits.sort((a, b) => b.score - a.score || a.entry.file.length - b.entry.file.length || a.entry.order - b.entry.order);
    subset = hits.map(hit => hit.entry);
    return subset.map(entry => entry.file);
  };
}

export function rankFiles(files: string[], text: string) {
  return createFileSearch(files)(text);
}
