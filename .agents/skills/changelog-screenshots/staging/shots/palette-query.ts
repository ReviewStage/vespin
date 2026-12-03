let armed: string | undefined;

export function armPaletteQuery(query: string): void {
  armed = query;
}

export function takePaletteQuery(): string | undefined {
  const query = armed;
  armed = undefined;
  return query;
}
