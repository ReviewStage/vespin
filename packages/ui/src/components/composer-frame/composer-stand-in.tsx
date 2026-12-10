import { useCallback } from "react";

function refuseInput(event: InputEvent): void {
  if (event.cancelable) event.preventDefault();
}

export function ComposerStandIn({
  className,
  label,
  placeholder,
  onOpen,
}: {
  className?: string | undefined;
  label: string;
  placeholder: string;
  onOpen: () => void;
}): React.JSX.Element {
  const refusing = useCallback((node: HTMLDivElement | null) => {
    if (node === null) return undefined;
    node.addEventListener("beforeinput", refuseInput);

    return () => node.removeEventListener("beforeinput", refuseInput);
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
