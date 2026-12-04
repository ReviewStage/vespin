const NEWLINE = "\n";

export function withoutTrailingNewlines(text: string): string {
  let end = text.length;

  while (end > 0 && text[end - 1] === NEWLINE) end -= 1;

  return end === text.length ? text : text.slice(0, end);
}
