const MAY_BREAK = "\u200B";

const NO_BREAK = "\u2060";

const PARTS = /(?<=@)|(?=[./])/u;

const SPACED = /\s/u;

function joined(part: string): string {
  return [...part].join(NO_BREAK);
}

export function addressWords(address: string): string {
  if (SPACED.test(address)) return address;

  return address.split(PARTS).map(joined).join(MAY_BREAK);
}
