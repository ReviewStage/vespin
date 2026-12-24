import type { KeyboardEvent, Ref } from "react";
import { isComposingKey } from "../../composing-key.js";
import { ShadcnTextarea } from "../../shadcn/textarea.js";

export const CAPTION_LEAVE = {
  UP: "up",
  DOWN: "down",
  NEW_LINE: "new-line",
} as const;

export type CaptionLeave = (typeof CAPTION_LEAVE)[keyof typeof CAPTION_LEAVE];

const CAPTION_FIELD =
  "ui-caption-field m-0 block h-auto min-h-0 w-full resize-none overflow-hidden rounded-none border-0 bg-transparent p-0 text-picture-caption text-muted-foreground outline-none field-sizing-content focus:bg-transparent placeholder:opacity-0 focus:placeholder:opacity-100 pointer-coarse:text-touch";

function wraps(field: HTMLTextAreaElement): boolean {
  const line = Number.parseFloat(getComputedStyle(field).lineHeight);

  return Number.isFinite(line) && field.scrollHeight > line * 1.5;
}

function leavingBy(event: KeyboardEvent<HTMLTextAreaElement>): CaptionLeave | undefined {
  const field = event.currentTarget;
  const { selectionStart, selectionEnd, value } = field;
  const caret = selectionStart === selectionEnd;

  if (event.key === "Enter") return CAPTION_LEAVE.NEW_LINE;

  if (!caret || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return undefined;

  if (event.key === "ArrowUp" && (selectionStart === 0 || !wraps(field))) return CAPTION_LEAVE.UP;

  if (event.key === "ArrowDown" && (selectionEnd === value.length || !wraps(field))) {
    return CAPTION_LEAVE.DOWN;
  }

  return undefined;
}

export function CaptionField({
  value,
  onChange,
  label,
  placeholder,
  onLeave,
  onEscape,
  onBlur,
  ref,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string | undefined;
  onLeave: (way: CaptionLeave) => void;
  onEscape?: (() => void) | undefined;
  onBlur?: (() => void) | undefined;
  ref?: Ref<HTMLTextAreaElement> | undefined;
}): React.JSX.Element {
  return (
    <ShadcnTextarea
      ref={ref}
      className={CAPTION_FIELD}
      rows={1}
      aria-label={label}
      placeholder={placeholder}
      value={value}
      onChange={(event) => onChange(event.target.value.replace(/\r?\n/gu, " "))}
      onBlur={onBlur}
      onKeyDown={(event) => {
        if (isComposingKey(event)) return;

        if (event.key === "Escape" && onEscape !== undefined) {
          event.preventDefault();
          onEscape();

          return;
        }

        const way = leavingBy(event);

        if (way === undefined) return;
        event.preventDefault();
        onLeave(way);
      }}
    />
  );
}
