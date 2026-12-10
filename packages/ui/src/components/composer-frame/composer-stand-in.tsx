import { useCallback, useLayoutEffect, useRef } from "react";

const TYPED_INPUT = "insertText";

export function ComposerStandIn({
  className,
  label,
  placeholder,
  onOpen,
  onTyped,
}: {
  className?: string | undefined;
  label: string;
  placeholder: string;
  onOpen: () => void;
  onTyped?: ((words: string) => void) | undefined;
}): React.JSX.Element {
  const typed = useRef(onTyped);
  useLayoutEffect(() => {
    typed.current = onTyped;
  });

  const refusing = useCallback((node: HTMLDivElement | null) => {
    if (node === null) return undefined;

    const refuseInput = (event: InputEvent) => {
      if (event.inputType === TYPED_INPUT && event.data !== null) typed.current?.(event.data);

      if (event.cancelable) event.preventDefault();
    };

    const takeComposed = (event: CompositionEvent) => {
      if (event.data !== "") typed.current?.(event.data);

      node.replaceChildren();
    };

    node.addEventListener("beforeinput", refuseInput);
    node.addEventListener("compositionend", takeComposed);

    return () => {
      node.removeEventListener("beforeinput", refuseInput);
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
