import {
  AGENT_BOUNDS,
  base64Bytes,
  inlineAttachmentsOf,
  type MessageAttachment,
} from "@repo/features/agent-wire";
import { wordsAhead } from "@repo/features/unsent-words";
import { STATUS_TONE } from "@repo/ui";
import { showToast } from "../toast.js";

const NO_ROOM = {
  WORDS: "Your unsent message didn't fit back in the box",
  DETAIL: "Make room, then put it back ahead of what you wrote since.",
  PUT_BACK: "Put back",
} as const;

export interface BoxHeld<File extends MessageAttachment = MessageAttachment> {
  readonly text: string;
  readonly attachments: readonly File[];
}

export type HeldUpdate = (next: (now: BoxHeld) => BoxHeld | undefined) => void;

export function heldUpdateOver<D extends BoxHeld>(
  update: (next: (was: D) => D) => void,
): HeldUpdate {
  return (next) =>
    update((was) => {
      const moved = next(was);

      return moved === undefined ? was : { ...was, ...moved };
    });
}

export interface RefusedSend {
  readonly went: BoxHeld;
  readonly most: number;
  readonly update: HeldUpdate;
}

function filesFit(files: readonly MessageAttachment[]): boolean {
  const bytes = inlineAttachmentsOf(files).reduce((sum, file) => sum + base64Bytes(file.data), 0);

  return (
    files.length <= AGENT_BOUNDS.MAX_ATTACHMENTS && bytes <= AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES
  );
}

export function joinedAhead<File extends MessageAttachment>(
  went: BoxHeld<File>,
  now: BoxHeld<File>,
): BoxHeld<File> {
  return {
    text: wordsAhead(went.text, now.text),
    attachments: [...went.attachments, ...now.attachments],
  };
}

export function heldAhead<File extends MessageAttachment>(
  went: BoxHeld<File>,
  now: BoxHeld<File>,
  most: number,
): BoxHeld<File> | undefined {
  const joined = joinedAhead(went, now);

  return joined.text.length <= most && filesFit(joined.attachments) ? joined : undefined;
}

export function putBackRefused(refused: RefusedSend): void {
  let laid = false;
  refused.update((now) => {
    const joined = heldAhead(refused.went, now, refused.most);
    laid = joined !== undefined;

    return joined;
  });

  if (laid) return;
  let pressed = false;
  showToast({
    words: NO_ROOM.WORDS,
    detail: NO_ROOM.DETAIL,
    tone: STATUS_TONE.ATTENTION,
    persists: true,
    action: {
      label: NO_ROOM.PUT_BACK,
      onPress: () => {
        if (pressed) return;
        pressed = true;
        putBackRefused(refused);
      },
    },
  });
}
