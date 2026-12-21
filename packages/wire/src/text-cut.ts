const HIGH_SURROGATE = { FIRST: 0xd800, LAST: 0xdbff } as const;

function endsInsidePair(text: string, end: number): boolean {
  const code = text.charCodeAt(end - 1);

  return code >= HIGH_SURROGATE.FIRST && code <= HIGH_SURROGATE.LAST;
}

export function cutText(
  text: string,
  maximumChars: number,
  options: { readonly trimEnd?: boolean } = {},
): string {
  if (text.length <= maximumChars) return text;
  const end = Math.max(0, maximumChars - 1);
  const safe = endsInsidePair(text, end) ? end - 1 : end;
  const kept = text.slice(0, safe);

  return `${options.trimEnd === true ? kept.trimEnd() : kept}…`;
}

function omissionMark(chars: number): string {
  return `…[${chars} characters omitted]…`;
}

const OMISSION_MARK = /…\[\d+ characters omitted\]…/u;

export function isMiddleCut(text: string): boolean {
  return OMISSION_MARK.test(text);
}

export function cutMiddle(text: string, maximumChars: number): string {
  if (text.length <= maximumChars) return text;
  const room = Math.max(0, maximumChars - omissionMark(text.length).length);
  const half = Math.floor(room / 2);
  const headEnd = endsInsidePair(text, half) ? half - 1 : half;
  const tailFrom = text.length - half;
  const tailStart = endsInsidePair(text, tailFrom) ? tailFrom + 1 : tailFrom;

  return `${text.slice(0, headEnd)}${omissionMark(tailStart - headEnd)}${text.slice(tailStart)}`;
}
