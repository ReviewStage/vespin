import { PRODUCT_NAME } from "@repo/features/product-name";
import type { PlanSavingsLines } from "./plan-savings-model.js";

export interface SavingsInks {
  readonly ground: string;
  readonly ink: string;
  readonly muted: string;
  readonly accent: string;
  readonly family: string;
}

const CARD = { WIDTH: 1200, HEIGHT: 630, SCALE: 2, INSET: 80 } as const;

const TYPE = {
  BRAND: { size: 36, weight: 600, line: 44 },
  FIGURE: { size: 148, weight: 700, line: 160 },
  HEADLINE: { size: 40, weight: 500, line: 52 },
  NOTE: { size: 28, weight: 400, line: 38 },
} as const;

const ESTIMATE_NOTE = "Estimated from public API list prices";

const CLEAR = "rgba(0, 0, 0, 0)";

function groundOf(element: HTMLElement): string {
  for (let at: HTMLElement | null = element; at !== null; at = at.parentElement) {
    const ground = getComputedStyle(at).backgroundColor;

    if (ground !== CLEAR && ground !== "transparent") return ground;
  }

  return getComputedStyle(document.body).backgroundColor;
}

const ACCENT_INK = "text-accent-ink";

function accentOf(card: HTMLElement): string {
  const probe = document.createElement("span");
  probe.className = ACCENT_INK;
  card.append(probe);
  const accent = getComputedStyle(probe).color;
  probe.remove();

  return accent;
}

export function savingsInksOf(parts: {
  readonly card: HTMLElement;
  readonly headline: HTMLElement;
  readonly period: HTMLElement;
}): SavingsInks {
  return {
    ground: groundOf(parts.card),
    ink: getComputedStyle(parts.headline).color,
    muted: getComputedStyle(parts.period).color,
    accent: accentOf(parts.card),
    family: getComputedStyle(parts.card).fontFamily,
  };
}

function wrapped(context: CanvasRenderingContext2D, words: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";

  for (const word of words.split(" ")) {
    const next = line === "" ? word : `${line} ${word}`;

    if (line !== "" && context.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }

  return line === "" ? lines : [...lines, line];
}

export function drawPlanSavingsCard(lines: PlanSavingsLines, inks: SavingsInks): string {
  const canvas = document.createElement("canvas");
  canvas.width = CARD.WIDTH * CARD.SCALE;
  canvas.height = CARD.HEIGHT * CARD.SCALE;
  const context = canvas.getContext("2d");

  if (context === null) throw new Error("No canvas to draw the savings card on.");
  context.scale(CARD.SCALE, CARD.SCALE);
  context.fillStyle = inks.ground;
  context.fillRect(0, 0, CARD.WIDTH, CARD.HEIGHT);
  context.textBaseline = "alphabetic";
  const width = CARD.WIDTH - CARD.INSET * 2;

  const write = (
    words: string,
    type: (typeof TYPE)[keyof typeof TYPE],
    ink: string,
    top: number,
  ): number => {
    context.font = `${type.weight} ${type.size}px ${inks.family}`;
    context.fillStyle = ink;
    let y = top;

    for (const line of wrapped(context, words, width)) {
      y += type.line;
      context.fillText(line, CARD.INSET, y);
    }

    return y;
  };

  write(PRODUCT_NAME, TYPE.BRAND, inks.accent, CARD.INSET - TYPE.BRAND.line / 2);
  const figured = write(lines.figure, TYPE.FIGURE, inks.ink, CARD.INSET + 70);
  const said = write(lines.pictured, TYPE.HEADLINE, inks.ink, figured + 24);
  write(lines.period, TYPE.NOTE, inks.muted, said + 12);
  write(ESTIMATE_NOTE, TYPE.NOTE, inks.muted, CARD.HEIGHT - CARD.INSET - TYPE.NOTE.line);

  return canvas.toDataURL("image/png");
}
