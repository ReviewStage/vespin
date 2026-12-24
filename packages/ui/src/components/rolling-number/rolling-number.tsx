import { useState } from "react";
import { cssCustomProperties } from "../../css.js";
import { REPLAY_LEFT_OUT } from "../../session-replay-marks.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

const FACES = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

interface Glyph {
  readonly key: string;
  readonly char: string;
  readonly turn: number | undefined;
  readonly arrived: boolean;
}

interface Shown {
  readonly value: number;
  readonly text: string;
  readonly glyphs: readonly Glyph[];
}

function digitOf(char: string): number | undefined {
  return char >= "0" && char <= "9" ? Number(char) : undefined;
}

function turnTo(digit: number, from: number, up: boolean): number {
  const ahead = (((digit - from) % FACES.length) + FACES.length) % FACES.length;

  return ahead === 0 || up ? from + ahead : from + ahead - FACES.length;
}

function glyphsOf(text: string, before: Shown | undefined, up: boolean): readonly Glyph[] {
  const chars = [...text];
  const first = chars.findIndex((char) => digitOf(char) !== undefined);
  const last = chars.findLastIndex((char) => digitOf(char) !== undefined);
  const point = chars.indexOf(".", first);
  const units = point === -1 || point > last ? last + 1 : point;
  const held = new Map(before?.glyphs.map((glyph) => [glyph.key, glyph]));

  return chars.map((char, index) => {
    const digit = digitOf(char);

    const key =
      digit !== undefined
        ? `digit ${units - index}`
        : index < first
          ? `lead ${index} ${char}`
          : index > last
            ? `tail ${index - last} ${char}`
            : `mark ${units - index} ${char}`;

    const was = held.get(key);

    return {
      key,
      char,
      turn: digit === undefined ? undefined : turnTo(digit, was?.turn ?? digit, up),
      arrived: before !== undefined && (was === undefined || was.arrived),
    };
  });
}

function DigitWheel({ turn, arrived }: { turn: number; arrived: boolean }): React.JSX.Element {
  return (
    <span
      className="ui-rolling-number-wheel inline-grid text-center"
      style={cssCustomProperties({ "--ui-rolling-number-turn": turn })}
      data-arrived={arrived ? "" : undefined}
    >
      {FACES.map((face) => (
        <span
          key={face}
          className="ui-rolling-number-face [grid-area:1/1] before:content-[attr(data-face)]"
          style={cssCustomProperties({ "--ui-rolling-number-face": face })}
          data-face={face}
        />
      ))}
    </span>
  );
}

export function RollingNumber({
  value,
  text = String(value),
  countIn = false,
}: {
  value: number;
  text?: string | undefined;
  countIn?: boolean | undefined;
}): React.JSX.Element {
  const [held, setHeld] = useState<Shown>(() => ({
    value,
    text,
    glyphs: glyphsOf(text, undefined, true),
  }));

  let shown = held;

  if (value !== held.value || text !== held.text) {
    shown = { value, text, glyphs: glyphsOf(text, held, value >= held.value) };
    setHeld(shown);
  }

  return (
    <span
      className="ui-rolling-number relative inline-flex leading-figure whitespace-nowrap tabular-nums"
      data-count-in={countIn ? "" : undefined}
    >
      <VisuallyHidden>{text}</VisuallyHidden>
      <span className={`ui-rolling-number-drawn inline-flex ${REPLAY_LEFT_OUT}`} aria-hidden="true">
        {shown.glyphs.map(({ key, char, turn, arrived }) =>
          turn === undefined ? (
            <span
              key={key}
              className="whitespace-pre before:content-[attr(data-char)]"
              data-char={char}
            />
          ) : (
            <DigitWheel key={key} turn={turn} arrived={arrived} />
          ),
        )}
      </span>
    </span>
  );
}
