import type { ReactNode, Ref, RefObject } from "react";
import { useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { isComposingKey } from "../../composing-key.js";
import { ShadcnInput } from "../../shadcn/input.js";
import { iconPickerChoiceOf } from "../icon-picker/icon-picker.js";

export const INLINE_EDIT_LOOK = {
  FIELD: "field",
  WELL: "well",
} as const;

export type InlineEditLook = (typeof INLINE_EDIT_LOOK)[keyof typeof INLINE_EDIT_LOOK];

export const INLINE_EDIT_FIELD =
  "ui-inline-edit pointer-coarse:data-[look]:text-touch " +
  "data-[look=field]:block data-[look=field]:h-auto data-[look=field]:w-full data-[look=field]:rounded-none data-[look=field]:border-0 data-[look=field]:bg-transparent data-[look=field]:focus:bg-transparent data-[look=field]:p-0 data-[look=field]:text-inherit data-[look=field]:outline-none data-[look=field]:[font:inherit] " +
  "data-[look=well]:inline-block data-[look=well]:h-auto data-[look=well]:w-auto data-[look=well]:rounded-none data-[look=well]:border-0 data-[look=well]:bg-transparent data-[look=well]:focus:bg-transparent data-[look=well]:p-0 data-[look=well]:text-inherit data-[look=well]:outline-none data-[look=well]:[font:inherit]";

const NOTHING_WITHIN: readonly RefObject<HTMLElement | null>[] = [];

export interface InlineEditEnd {
  readonly value: string | undefined;
  readonly byKey: boolean;
}

export interface InlineEditHandle {
  leave: () => void;
  field: () => HTMLInputElement | null;
}

function inEdit(
  target: EventTarget | null,
  field: HTMLInputElement | null,
  within: readonly RefObject<HTMLElement | null>[],
): boolean {
  const seen = new Set<Node>();
  let on: Node | undefined = target instanceof Node ? target : undefined;

  while (on !== undefined && !seen.has(on)) {
    seen.add(on);
    const node = on;

    if (field?.contains(node) === true) return true;

    if (within.some((box) => box.current?.contains(node) === true)) return true;
    on = iconPickerChoiceOf(node);
  }

  return false;
}

function InlineEditField({
  value,
  label,
  maxLength,
  look,
  placeholder,
  clearable,
  endsOnBlur,
  holding,
  within,
  onEnd,
  ref,
}: {
  value: string;
  label: string;
  maxLength: number | undefined;
  look: InlineEditLook;
  placeholder: string | undefined;
  clearable: boolean;
  endsOnBlur: boolean;
  holding: boolean;
  within: readonly RefObject<HTMLElement | null>[];
  onEnd: (end: InlineEditEnd) => void;
  ref: Ref<InlineEditHandle> | undefined;
}): React.JSX.Element {
  const field = useRef<HTMLInputElement | null>(null);
  const ended = useRef(false);
  const held = useRef(holding);
  held.current = holding;
  useLayoutEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);

  const end = (keep: boolean, byKey: boolean) => {
    if (ended.current) return;
    ended.current = true;
    const typed = field.current?.value.trim() ?? "";
    const kept = keep && typed !== value && (clearable || typed !== "");
    onEnd({ value: kept ? typed : undefined, byKey });
  };

  const leaving = (next: EventTarget | null) => {
    if (held.current || inEdit(next, field.current, within)) return;
    end(true, false);
  };

  const left = useRef(leaving);
  left.current = leaving;
  useEffect(() => {
    if (!endsOnBlur) return undefined;

    const boxes = within.flatMap((box) => (box.current === null ? [] : [box.current]));
    const onFocusOut = (event: FocusEvent) => left.current(event.relatedTarget);

    for (const box of boxes) box.addEventListener("focusout", onFocusOut);

    return () => {
      for (const box of boxes) box.removeEventListener("focusout", onFocusOut);
    };
  }, [within, endsOnBlur]);

  useImperativeHandle(ref, () => ({
    leave: () => {
      if (!inEdit(document.activeElement, field.current, within)) end(true, false);
    },
    field: () => field.current,
  }));

  return (
    <ShadcnInput
      ref={field}
      type="text"
      className={INLINE_EDIT_FIELD}
      data-look={look}
      aria-label={label}
      defaultValue={value}
      placeholder={placeholder}
      maxLength={maxLength}
      spellCheck={false}
      onBlur={endsOnBlur ? (event) => leaving(event.relatedTarget) : undefined}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();

          if (!isComposingKey(event)) end(false, true);
        }

        if (event.key === "Enter" && !isComposingKey(event)) {
          event.preventDefault();
          end(true, true);
        }
      }}
    />
  );
}

export function InlineEdit({
  value,
  label,
  editing,
  maxLength,
  look = INLINE_EDIT_LOOK.FIELD,
  placeholder,
  clearable = false,
  endsOnBlur = true,
  holding = false,
  within = NOTHING_WITHIN,
  onEnd,
  ref,
  children,
}: {
  value: string;
  label: string;
  editing: boolean;
  maxLength?: number | undefined;
  look?: InlineEditLook | undefined;
  placeholder?: string | undefined;
  clearable?: boolean | undefined;
  endsOnBlur?: boolean | undefined;
  holding?: boolean | undefined;
  within?: readonly RefObject<HTMLElement | null>[] | undefined;
  onEnd: (end: InlineEditEnd) => void;
  ref?: Ref<InlineEditHandle> | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  if (!editing) return <>{children ?? value}</>;

  return (
    <InlineEditField
      value={value}
      label={label}
      maxLength={maxLength}
      look={look}
      placeholder={placeholder}
      clearable={clearable}
      endsOnBlur={endsOnBlur}
      holding={holding}
      within={within}
      onEnd={onEnd}
      ref={ref}
    />
  );
}
