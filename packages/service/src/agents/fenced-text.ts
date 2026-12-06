import { escapeHtmlText } from "@repo/features/text-escape";

export function fencedWithin(text: string, room: number, cutMark: string): string {
  const fenced = escapeHtmlText(text);

  if (fenced.length <= room) return fenced;
  const budget = Math.max(0, room - cutMark.length);
  let kept = "";

  for (const character of text) {
    const spelled = escapeHtmlText(character);

    if (kept.length + spelled.length > budget) break;
    kept += spelled;
  }

  return `${kept}${cutMark}`;
}
