import { Schema as EffectSchema } from "effect";

export const PAGE_KEYS_TYPE = "app-page-keys";

const MAX_KEY_CHARS = 32;

const MODIFIER_KEYS = ["Meta", "Control", "Alt", "Shift", "AltGraph", "CapsLock"] as const;

const EDITING_KEYS = ["a", "c", "v", "x", "z"] as const;

const ARROW_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"] as const;

const TYPING_CHORD_KEYS = [...ARROW_KEYS, "Backspace", "Delete", "Home", "End"] as const;

const MODIFIER_KEY_SET: ReadonlySet<string> = new Set(MODIFIER_KEYS);

const EDITING_KEY_SET: ReadonlySet<string> = new Set(EDITING_KEYS);

const ARROW_KEY_SET: ReadonlySet<string> = new Set(ARROW_KEYS);

const TYPING_CHORD_KEY_SET: ReadonlySet<string> = new Set(TYPING_CHORD_KEYS);

export const pageKeySchema = EffectSchema.Struct({
  type: EffectSchema.Literal(PAGE_KEYS_TYPE),
  key: EffectSchema.String.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isMaxLength(MAX_KEY_CHARS),
  ),
  code: EffectSchema.String.check(EffectSchema.isMaxLength(MAX_KEY_CHARS)),
  altKey: EffectSchema.Boolean,
  ctrlKey: EffectSchema.Boolean,
  metaKey: EffectSchema.Boolean,
  shiftKey: EffectSchema.Boolean,
  repeat: EffectSchema.Boolean,
});

export type PageKeyPress = typeof pageKeySchema.Type;

export interface PageKeyInput {
  readonly key: string;
  readonly code: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly repeat: boolean;
}

export function isForwardablePageKey(event: PageKeyInput, typing = false): boolean {
  if (MODIFIER_KEY_SET.has(event.key)) return false;

  if (event.key === "Escape") {
    return !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.repeat;
  }

  if (!event.metaKey && !event.ctrlKey) return false;

  if (event.metaKey !== event.ctrlKey && !event.altKey) {
    const lower = event.key.toLowerCase();

    if (!event.shiftKey && (EDITING_KEY_SET.has(lower) || (event.ctrlKey && lower === "y"))) {
      return false;
    }

    if (event.shiftKey && lower === "z") return false;
  }

  if (!event.altKey) {
    if (!event.shiftKey && ARROW_KEY_SET.has(event.key)) return false;

    if (typing && TYPING_CHORD_KEY_SET.has(event.key)) return false;
  }

  return true;
}

export const PAGE_KEYS_SCRIPT = `(() => {
  "use strict";
  const TYPE = ${JSON.stringify(PAGE_KEYS_TYPE)};
  const MODIFIERS = new Set(${JSON.stringify(MODIFIER_KEYS)});
  const EDITING = new Set(${JSON.stringify(EDITING_KEYS)});
  const ARROWS = new Set(${JSON.stringify(ARROW_KEYS)});
  const TYPING_CHORDS = new Set(${JSON.stringify(TYPING_CHORD_KEYS)});

  const typing = (event) => {
    const target = typeof event.composedPath === "function" ? (event.composedPath()[0] ?? event.target) : event.target;
    if (!(target instanceof Element)) return false;
    return target.matches("input, textarea, select") || (target instanceof HTMLElement && target.isContentEditable);
  };

  const forwardable = (event) => {
    if (MODIFIERS.has(event.key)) return false;
    if (event.key === "Escape") {
      return !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.repeat;
    }
    if (!event.metaKey && !event.ctrlKey) return false;
    if (event.metaKey !== event.ctrlKey && !event.altKey) {
      const lower = event.key.toLowerCase();
      if (!event.shiftKey && (EDITING.has(lower) || (event.ctrlKey && lower === "y"))) return false;
      if (event.shiftKey && lower === "z") return false;
    }
    if (!event.altKey) {
      if (!event.shiftKey && ARROWS.has(event.key)) return false;
      if (typing(event) && TYPING_CHORDS.has(event.key)) return false;
    }
    return true;
  };

  addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || !forwardable(event)) return;
    const last = (back) => {
      if (back !== event) return;
      removeEventListener("keydown", last);
      if (event.defaultPrevented) return;
      parent.postMessage({
        type: TYPE,
        key: event.key,
        code: event.code,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        repeat: event.repeat,
      }, "*");
    };
    addEventListener("keydown", last);
    setTimeout(() => removeEventListener("keydown", last), 0);
  }, true);
})();`;
