export function keyboardInset(
  keyboardTop: number | undefined,
  windowHeight: number,
  insetAlready: number,
): number {
  return keyboardTop === undefined ? 0 : Math.max(0, windowHeight - keyboardTop - insetAlready);
}

const EMPTY_SHARE = 3 / 4;

export function emptyRowHeight(
  listHeight: number,
  inset: { readonly top: number; readonly bottom: number },
  keyboard: number,
): number {
  return Math.max(0, listHeight - inset.top - inset.bottom - keyboard) * EMPTY_SHARE;
}
