export type CodeRun = readonly [start: number, length: number, style: number];

export interface CodePiece {
  readonly start: number;
  readonly text: string;
  readonly style?: number;
}

export function codePieces(code: string, runs: readonly CodeRun[]): readonly CodePiece[] {
  const pieces: CodePiece[] = [];
  let at = 0;

  for (const [start, length, style] of runs) {
    if (start > at) pieces.push({ start: at, text: code.slice(at, start) });
    pieces.push({ start, text: code.slice(start, start + length), style });
    at = start + length;
  }

  if (at < code.length) pieces.push({ start: at, text: code.slice(at) });

  return pieces;
}
