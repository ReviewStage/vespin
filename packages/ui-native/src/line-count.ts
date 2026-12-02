// line-count.ts -- a count of lines drawn short, as every place that counts a change's lines writes it, apart from the views so a view model can say it too.

/** A line count drawn short: "+1.9k", "−312". */
export function lineCount(sign: string, count: number): string {
  const short = count >= 1000 ? `${(count / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(count);

  return `${sign}${short}`;
}
