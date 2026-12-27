import type { ComponentPropsWithRef } from "react";

export type KbdPlatform = "mac" | "other";

export type KbdProps = Omit<ComponentPropsWithRef<"kbd">, "children"> & {
  keys: readonly string[];
  size?: "sm" | "md";
  platform: KbdPlatform;
};

export function Kbd({ keys, size = "sm", platform, className, ...rest }: KbdProps) {
  const parts = keys.map((key) => describe(key, platform));
  const hidden = rest["aria-hidden"] === true || rest["aria-hidden"] === "true";

  return (
    <kbd
      className={["ui-kbd", className].filter(Boolean).join(" ")}
      data-size={size}
      data-os={platform}
      {...rest}
    >
      <span className="ui-kbd__keys" aria-hidden="true">
        {parts.map((p) => (
          <span key={p.label} className="ui-kbd__key" data-glyph={p.glyph ? "" : undefined}>
            {p.label}
          </span>
        ))}
      </span>
      {hidden ? null : <span className="ui-kbd__sr">{parts.map((p) => p.spoken).join(" ")}</span>}
    </kbd>
  );
}

type Named = { mac: string; other: string; spoken: [mac: string, other: string]; glyph?: boolean };

const NAMED: ReadonlyMap<string, Named> = new Map(
  Object.entries<Named>({
    mod: { mac: "⌘", other: "Ctrl", spoken: ["Command", "Control"], glyph: true },
    cmd: { mac: "⌘", other: "⌘", spoken: ["Command", "Command"], glyph: true },
    ctrl: { mac: "⌃", other: "Ctrl", spoken: ["Control", "Control"], glyph: true },
    alt: { mac: "⌥", other: "Alt", spoken: ["Option", "Alt"], glyph: true },
    shift: { mac: "⇧", other: "Shift", spoken: ["Shift", "Shift"], glyph: true },
    enter: { mac: "↵", other: "Enter", spoken: ["Return", "Enter"], glyph: true },
    esc: { mac: "Esc", other: "Esc", spoken: ["Escape", "Escape"] },
    tab: { mac: "Tab", other: "Tab", spoken: ["Tab", "Tab"] },
    space: { mac: "Space", other: "Space", spoken: ["Space", "Space"] },
    backspace: { mac: "⌫", other: "Backspace", spoken: ["Delete", "Backspace"], glyph: true },
    delete: { mac: "⌦", other: "Del", spoken: ["Forward delete", "Delete"], glyph: true },
    up: { mac: "↑", other: "↑", spoken: ["Up arrow", "Up arrow"], glyph: true },
    down: { mac: "↓", other: "↓", spoken: ["Down arrow", "Down arrow"], glyph: true },
    left: { mac: "←", other: "←", spoken: ["Left arrow", "Left arrow"], glyph: true },
    right: { mac: "→", other: "→", spoken: ["Right arrow", "Right arrow"], glyph: true },
    pageup: { mac: "PgUp", other: "PgUp", spoken: ["Page up", "Page up"] },
    pagedown: { mac: "PgDn", other: "PgDn", spoken: ["Page down", "Page down"] },
    home: { mac: "Home", other: "Home", spoken: ["Home", "Home"] },
    end: { mac: "End", other: "End", spoken: ["End", "End"] },
  }),
);

const ALIAS: ReadonlyMap<string, string> = new Map(
  Object.entries({
    "⌘": "cmd",
    "⌃": "ctrl",
    "⌥": "alt",
    "⇧": "shift",
    "⏎": "enter",
    "⇥": "tab",
    "⌫": "backspace",
    "↑": "up",
    "↓": "down",
    "←": "left",
    "→": "right",
    command: "cmd",
    meta: "cmd",
    control: "ctrl",
    option: "alt",
    opt: "alt",
    return: "enter",
    escape: "esc",
    del: "delete",
    arrowup: "up",
    arrowdown: "down",
    arrowleft: "left",
    arrowright: "right",
    pgup: "pageup",
    pgdn: "pagedown",
  }),
);

const SPOKEN: ReadonlyMap<string, string> = new Map(
  Object.entries({
    ".": "Period",
    ",": "Comma",
    "/": "Slash",
    "\\": "Backslash",
    "?": "Question mark",
    "[": "Left bracket",
    "]": "Right bracket",
    "-": "Minus",
    "−": "Minus",
    "+": "Plus",
    "=": "Equals",
    ";": "Semicolon",
    "'": "Quote",
    "`": "Backtick",
  }),
);

function describe(key: string, os: KbdPlatform) {
  const id = ALIAS.get(key.toLowerCase()) ?? key.toLowerCase();
  const named = NAMED.get(id);

  if (named) {
    const mac = os === "mac";
    const label = mac ? named.mac : named.other;

    return { label, spoken: named.spoken[mac ? 0 : 1], glyph: !!named.glyph && label.length === 1 };
  }

  const label = key.length === 1 ? key.toUpperCase() : key;

  return { label, spoken: SPOKEN.get(key) ?? label, glyph: false };
}
