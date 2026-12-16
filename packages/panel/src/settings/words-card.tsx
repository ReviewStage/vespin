import { DIALOG_SIZE, Dialog, type DialogHandle, TEXT_ELEMENT, TEXT_VARIANT, Text } from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { type RefObject, useId, useMemo, useRef } from "react";
import { EDITOR_ROOT_SELECTOR } from "../description-editor/contract.js";
import { useHandedWords } from "../tasks/box-words.js";
import { MessageBox, useMessageBox } from "../tasks/message-box.js";

const CARD_SELECTOR = '[aria-modal="true"]';

export interface WordsCardWords {
  readonly title: string;
  readonly placeholder: string;
  readonly save: string;
  readonly maxLength: number;
}

export function WordsCard({
  open,
  words,
  text,
  onChange,
  onSave,
  onDismiss,
  onExited,
}: {
  open: boolean;
  words: WordsCardWords;
  text: string;
  onChange: (text: string) => void;
  onSave: () => void;
  onDismiss: () => void;
  onExited: () => void;
}): React.JSX.Element {
  const dialog = useRef<DialogHandle>(null);
  const titleId = useId();
  const body = useRef<HTMLDivElement>(null);

  const field = useMemo(
    (): RefObject<HTMLElement | null> => ({
      get current() {
        const card = body.current?.closest<HTMLElement>(CARD_SELECTOR) ?? null;

        return body.current?.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR) ?? card;
      },
    }),
    [],
  );

  const box = useMessageBox({
    draft: useHandedWords(text),
    setDraft: onChange,
    placeholder: words.placeholder,
    label: words.title,
    maxLength: words.maxLength,
    onSubmit: onSave,
    onLeave: () => dialog.current?.dismiss(),
    enterWrites: true,
    takesFiles: false,
    focusedByOwner: true,
  });

  return (
    <Dialog
      open={open}
      size={DIALOG_SIZE.COMPOSER}
      labelledBy={titleId}
      ref={dialog}
      initialFocus={field}
      replayUnmasked
      onDismiss={onDismiss}
      onExited={onExited}
    >
      <div className="memory-card flex min-h-0 flex-col gap-block-gap" ref={body}>
        <Text variant={TEXT_VARIANT.DIALOG} as={TEXT_ELEMENT.H2} id={titleId}>
          {words.title}
        </Text>
        <ReplayMask>
          <MessageBox
            box={box}
            className="memory-field"
            send={{ label: words.save, empty: text.trim() === "" }}
          />
        </ReplayMask>
      </div>
    </Dialog>
  );
}
