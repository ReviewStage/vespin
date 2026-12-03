import { AGENT_ATTACHMENT_TYPE } from "@repo/features/agent-wire";
import { descriptionAttachmentOf } from "@repo/features/description-attachment-link";
import { ACT_KIND } from "@repo/host/acts";
import { askAct } from "../act.js";
import type { LinkedPicture } from "../description-editor/contract.js";
import type { PendingFile } from "../use-attached-files.js";

const PDF_ALT = /\.pdf$/iu;

const READ_DEADLINE_MS = 30_000;

async function pictureFile(address: string, name: string, pdf: boolean): Promise<File | undefined> {
  const named = descriptionAttachmentOf(address);

  if (named === undefined) return undefined;

  const read = askAct(ACT_KIND.TASKS_PICTURE_READ, {
    taskId: named.taskId,
    attachmentId: named.attachmentId,
  }).catch(() => undefined);

  let deadline: ReturnType<typeof setTimeout> | undefined;

  const late = new Promise<undefined>((resolve) => {
    deadline = setTimeout(resolve, READ_DEADLINE_MS, undefined);
  });

  const answer = await Promise.race([read, late]).finally(() => clearTimeout(deadline));

  if (answer === undefined || "failure" in answer) return undefined;

  if ((answer.contentType === AGENT_ATTACHMENT_TYPE.PDF) !== pdf) return undefined;
  const bytes = Uint8Array.from(atob(answer.base64), (character) => character.charCodeAt(0));

  return new File([bytes], name, { type: answer.contentType });
}

export function copiedFiles(files: readonly File[]): PendingFile[] {
  return files.map((file) => ({ name: file.name, type: file.type, file: Promise.resolve(file) }));
}

export function linkedFiles(pictures: readonly LinkedPicture[]): PendingFile[] {
  return pictures.map((picture) => {
    const pdf = PDF_ALT.test(picture.alt.trim());
    const name = pdf ? picture.alt.trim() : "";
    const type = pdf ? AGENT_ATTACHMENT_TYPE.PDF : AGENT_ATTACHMENT_TYPE.PNG;

    return { name, type, file: pictureFile(picture.address, name, pdf) };
  });
}
