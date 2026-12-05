const said = new Map<string, string>();

export function probe(what: string, data: unknown): void {
  const words = JSON.stringify(data);

  if (said.get(what) === words) return;
  said.set(what, words);
  console.error(`G09 ${performance.now().toFixed(1)} ${what} ${words}`);
}
