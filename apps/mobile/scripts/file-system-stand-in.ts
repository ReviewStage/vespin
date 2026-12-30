type Place = string | { readonly uri: string };

const disk = new Map<string, string>();

function uriOf(places: readonly Place[]): string {
  return places.map((place) => (place instanceof Object ? place.uri : place)).join("/");
}

export class Directory {
  readonly uri: string;

  constructor(...places: readonly Place[]) {
    this.uri = uriOf(places);
  }

  private held(): readonly string[] {
    return [...disk.keys()].filter((uri) => uri.startsWith(`${this.uri}/`));
  }

  get exists(): boolean {
    return this.held().length > 0;
  }

  create(): void {}

  delete(): void {
    for (const uri of this.held()) disk.delete(uri);
  }
}

export class File {
  readonly uri: string;

  constructor(...places: readonly Place[]) {
    this.uri = uriOf(places);
  }

  get name(): string {
    return this.uri.slice(this.uri.lastIndexOf("/") + 1);
  }

  get exists(): boolean {
    return disk.has(this.uri);
  }

  get size(): number {
    return disk.get(this.uri)?.length ?? 0;
  }

  get parentDirectory(): Directory {
    return new Directory(this.uri.slice(0, this.uri.lastIndexOf("/")));
  }

  async write(words: string): Promise<void> {
    disk.set(this.uri, words);
  }

  async move(to: File): Promise<void> {
    disk.set(to.uri, disk.get(this.uri) ?? "");
    disk.delete(this.uri);
  }
}

export const Paths = { cache: "file:///cache" };
