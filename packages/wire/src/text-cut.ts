// text-cut.ts -- cut text to a bound, ending in an ellipsis, without splitting an emoji.

/** `trimEnd` drops the space the cut leaves before the ellipsis: "a long line…", never "a long line …". */
export function cutText(
  text: string,
  maximumChars: number,
  options: { readonly trimEnd?: boolean } = {},
): string {
  if (text.length <= maximumChars) return text;
  const end = Math.max(0, maximumChars - 1);
  const code = text.charCodeAt(end - 1);
  const safe = code >= 0xd800 && code <= 0xdbff ? end - 1 : end;
  const kept = text.slice(0, safe);

  return `${options.trimEnd === true ? kept.trimEnd() : kept}…`;
}
