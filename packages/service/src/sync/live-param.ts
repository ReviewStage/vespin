export function instantParam(param: string): Date {
  const millis = Number(param);

  return new Date(Number.isSafeInteger(millis) && millis > 0 ? millis : 0);
}

export function wholeParam(param: string): number {
  const number = Number(param);

  return Number.isSafeInteger(number) && number > 0 ? number : 0;
}
