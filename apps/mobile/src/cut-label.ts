export function cutLabel(typed: string, max: number): string {
  let kept = "";

  for (const character of typed) {
    if (kept.length + character.length > max) break;
    kept += character;
  }

  return kept.trim();
}
