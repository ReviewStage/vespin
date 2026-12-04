const HEIC_TYPES: ReadonlySet<string> = new Set([
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
]);

const HEIC_NAME = /\.hei[cf]$/iu;

export function isHeicFile(file: { readonly type: string; readonly name: string }): boolean {
  return HEIC_TYPES.has(file.type) || (file.type === "" && HEIC_NAME.test(file.name));
}

export function isPictureFile(file: { readonly type: string; readonly name: string }): boolean {
  return file.type.startsWith("image/") || isHeicFile(file);
}

export function imageFiles(list: ArrayLike<File> | null | undefined): File[] {
  if (!list) return [];

  return Array.from(list).filter(isPictureFile);
}

const PDF_TYPE = "application/pdf";

const PDF_NAME = /\.pdf$/iu;

export function isPdfUpload(file: { readonly type: string; readonly name: string }): boolean {
  return file.type === PDF_TYPE || (file.type === "" && PDF_NAME.test(file.name));
}

function isDescriptionFile(file: { readonly type: string; readonly name: string }): boolean {
  return isPictureFile(file) || isPdfUpload(file);
}

export function descriptionFiles(list: ArrayLike<File> | null | undefined): File[] {
  if (!list) return [];

  return Array.from(list).filter(isDescriptionFile);
}

interface DraggedItem {
  readonly kind: string;
  readonly type: string;
}

export function offersDescriptionFiles(items: ArrayLike<DraggedItem>): boolean {
  const files = Array.from(items).filter((item) => item.kind === "file");

  if (files.length === 0) return true;

  return files.some((item) => item.type === "" || isDescriptionFile({ type: item.type, name: "" }));
}
