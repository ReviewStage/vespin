export function keyboardInset(
  keyboardTop: number | undefined,
  windowHeight: number,
  insetAlready: number,
): number {
  return keyboardTop === undefined ? 0 : Math.max(0, windowHeight - keyboardTop - insetAlready);
}
