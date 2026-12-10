import { useCallback, useLayoutEffect, useRef } from "react";

const TYPED_INPUT = {
  TEXT: "insertText",
  BACK: "deleteContentBackward",
} as const;

export interface StandInTyping {
  readonly onTyped: (text: string) => void;
  readonly onComposing: (composing: boolean) => void;
}

function withoutLast(text: string): string {
  return Array.from(text).slice(0, -1).join("");
}

export function ComposerStandIn({
  className,
  label,
  placeholder,
  onOpen,
  typing,
}: {
  className?: string | undefined;
  label: string;
  placeholder: string;
  onOpen: () => void;
  typing?: StandInTyping | undefined;
}): React.JSX.Element {
  const told = useRef(typing);
  useLayoutEffect(() => {
    told.current = typing;
  });

  const refusing = useCallback((node: HTMLDivElement | null) => {
    if (node === null) return undefined;

    let text = "";

    const tell = (next: string) => {
      text = next;
      told.current?.onTyped(text);
    };

    const refuseInput = (event: InputEvent) => {
      if (event.inputType === TYPED_INPUT.TEXT && event.data !== null) tell(text + event.data);
      else if (event.inputType === TYPED_INPUT.BACK && text !== "") tell(withoutLast(text));

      if (event.cancelable) event.preventDefault();
    };

    const startComposing = () => told.current?.onComposing(true);

    const takeComposed = (event: CompositionEvent) => {
      if (event.data !== "") tell(text + event.data);

      node.replaceChildren();
      told.current?.onComposing(false);
    };

    node.addEventListener("beforeinput", refuseInput);
    node.addEventListener("compositionstart", startComposing);
    node.addEventListener("compositionend", takeComposed);

    return () => {
      node.removeEventListener("beforeinput", refuseInput);
      node.removeEventListener("compositionstart", startComposing);
      node.removeEventListener("compositionend", takeComposed);
    };
  }, []);

  return (
    // biome-ignore lint/a11y/useSemanticElements: it stands for a rich editor until it is focused, and its focus mounts the editor in its place; a native field would keep keys the editor must take.
    <div
      ref={refusing}
      className={className}
      role="textbox"
      contentEditable
      suppressContentEditableWarning
      tabIndex={0}
      aria-multiline="true"
      aria-label={label}
      aria-placeholder={placeholder}
      onFocus={onOpen}
    />
  );
}
