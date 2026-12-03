// text-cut.ts -- cut text to a bound, ending in an ellipsis, without splitting an emoji.
export function cutText(text: string, maximumChars: number): string {
  if (text.length <= maximumChars) return text;
  const end = Math.max(0, maximumChars - 1);
  const code = text.charCodeAt(end - 1);
  const safe = code >= 0xd800 && code <= 0xdbff ? end - 1 : end;

  return `${text.slice(0, safe)}…`;
}
