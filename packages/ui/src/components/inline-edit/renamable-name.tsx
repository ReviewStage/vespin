import { type ReactNode, useEffect, useRef } from "react";
import { INLINE_EDIT_LOOK, InlineEdit, type InlineEditEnd } from "./inline-edit.js";

const NAME_PRESS =
  "ui-renamable-name inline-flex min-w-0 max-w-full cursor-text items-center rounded-ui-6 border-0 bg-transparent p-0 text-start text-inherit [font:inherit] transition-[background-color,box-shadow] duration-(--ui-duration-hover) ease-motion-exit hover:bg-muted hover:shadow-inline-ref-wash hover:[--ui-inline-ref-wash:var(--ui-color-fill-hover)] focus-visible:bg-muted focus-visible:shadow-inline-ref-wash focus-visible:[--ui-inline-ref-wash:var(--ui-color-fill-hover)]";

export function RenamableName({
  value,
  label,
  editing,
  onBegin,
  onEnd,
  maxLength,
  placeholder,
  clearable,
  children,
}: {
  value: string;
  label: string;
  editing: boolean;
  onBegin: (() => void) | undefined;
  onEnd: (end: InlineEditEnd) => void;
  maxLength?: number | undefined;
  placeholder?: string | undefined;
  clearable?: boolean | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  const press = useRef<HTMLButtonElement | null>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (editing || !refocus.current) return;
    refocus.current = false;
    press.current?.focus();
  }, [editing]);

  if (editing) {
    return (
      <InlineEdit
        value={value}
        label={label}
        editing
        look={INLINE_EDIT_LOOK.FIELD}
        maxLength={maxLength}
        placeholder={placeholder}
        clearable={clearable}
        onEnd={(end) => {
          refocus.current = end.byKey;
          onEnd(end);
        }}
      />
    );
  }

  const shown = children ?? value;

  if (onBegin === undefined) return <>{shown}</>;

  return (
    <button
      ref={press}
      type="button"
      className={NAME_PRESS}
      aria-description="Rename"
      onClick={onBegin}
    >
      {shown}
    </button>
  );
}
