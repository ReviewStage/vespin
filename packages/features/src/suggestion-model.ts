export function suggestedWords(written: string, suggested: string): string {
  return [written.trim(), suggested].filter((each) => each !== "").join("\n\n");
}
