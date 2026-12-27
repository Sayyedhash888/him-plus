// Rank file names locally without loading source text.
export function relatedPaths(files: string[], request: string, active?: string | null): string[] {
  const words = (text: string) => text.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const ignored = new Set('the and for from this that with please fix add make update file files code project test tests src can how why not are does'.split(' '));
  const terms = new Set(words(request.slice(0, 3000)).filter(w => w.length >= 3 && !ignored.has(w)).slice(0, 32));
  if (!terms.size) return [];
  const candidates: { path: string; score: number }[] = [];
  for (const path of files) {
    if (path === active || path.length > 180 || /[\r\n]/.test(path)) continue;
    const slash = path.lastIndexOf('/');
    const name = path.slice(slash + 1);
    const tokens = new Set(words(name.replace(/\.[^.]+$/, '')));
    let score = 0;
    for (const word of tokens) if (terms.has(word)) score += 5;
    for (const word of new Set(words(path.slice(0, slash + 1)))) if (terms.has(word)) score++;
    if (!score) continue;
    if (active && slash >= 0 && active.startsWith(path.slice(0, slash + 1))) score++;
    candidates.push({ path, score });
  }
  return candidates.sort((a, b) => b.score - a.score || a.path.length - b.path.length)
    .slice(0, 8).map(item => item.path);
}
