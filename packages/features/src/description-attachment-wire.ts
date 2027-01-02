import {
  DESCRIPTION_FILE_TYPE,
  type DescriptionFile,
  type Picture,
  pdfOfDataUrl,
  pictureOfDataUrl,
} from "@repo/wire/task-files";

export {
  DESCRIPTION_ATTACHMENT_REFUSAL,
  DESCRIPTION_ATTACHMENT_STATUS,
  DESCRIPTION_FILE_TYPE,
  type DescriptionFile,
  type DescriptionFileType,
  descriptionAttachmentTypeSchema,
  descriptionFileDataUrlSchema,
  descriptionFileTypeSchema,
} from "@repo/wire/task-files";

export const DESCRIPTION_ATTACHMENT_BOUNDS = {
  MAX_PER_DESCRIPTION: 100,
} as const;

export function isPdfFile(file: { readonly contentType: string }): boolean {
  return file.contentType === DESCRIPTION_FILE_TYPE.PDF;
}

export function descriptionFileOfDataUrl(text: string): DescriptionFile | Picture | undefined {
  return pictureOfDataUrl(text) ?? pdfOfDataUrl(text);
}
