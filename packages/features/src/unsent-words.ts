export function wordsAhead(went: string, now: string): string {
  return [went, now].filter((words) => words.trim() !== "").join("\n\n");
}
