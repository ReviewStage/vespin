import type { CopiedFile } from "./contract.js";

const DATA_ADDRESS =
  /^data:([^;,]+);base64,((?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?)$/u;

export function dataAddress(file: CopiedFile): string {
  return `data:${file.mediaType};base64,${file.data}`;
}

export function copiedFileOf(address: string | null): CopiedFile | undefined {
  const match = DATA_ADDRESS.exec(address ?? "");
  const [, mediaType, data] = match ?? [];

  if (mediaType === undefined || data === undefined || data === "") return undefined;

  return { mediaType, data };
}

export function sameFile(first: CopiedFile, second: CopiedFile): boolean {
  return first.mediaType === second.mediaType && first.data === second.data;
}

export function fileOfCopy(file: CopiedFile, name: string): File {
  const bytes = Uint8Array.from(atob(file.data), (character) => character.charCodeAt(0));

  return new File([bytes], name, { type: file.mediaType });
}
