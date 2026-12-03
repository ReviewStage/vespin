export function instantParam(param: string): Date {
  const millis = Number(param);

  return new Date(Number.isSafeInteger(millis) && millis > 0 ? millis : 0);
}
