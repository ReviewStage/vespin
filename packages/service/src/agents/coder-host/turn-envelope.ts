import type { ContentBlock } from "@repo/agent-runner/protocol";
import { escapeHtml } from "@repo/features/text-escape";
import { DateTime, Option } from "effect";
import type { TurnClock } from "../agent-runtime/standing-context.js";

export const TURN_EVENT = {
  MEMBER: "member",
  AGENT: "agent",
  TIMER: "timer",
  AUTOMATION: "automation",
  APP: "app",
} as const;

export interface AskAnswerShown {
  readonly key: string;
  readonly choice: string;
}

export type TurnEvent =
  | {
      readonly kind: typeof TURN_EVENT.MEMBER;
      readonly from?: string | undefined;
      readonly thread?: string | undefined;
      readonly sender: string;
      readonly askAnswer?: AskAnswerShown | undefined;
      readonly task?: string | undefined;
    }
  | {
      readonly kind: typeof TURN_EVENT.AGENT;
      readonly from?: string | undefined;
      readonly agentId?: string | undefined;
      readonly sender: string;
    }
  | {
      readonly kind: typeof TURN_EVENT.TIMER | typeof TURN_EVENT.AUTOMATION;
      readonly id: string;
      readonly from?: string | undefined;
    }
  | { readonly kind: typeof TURN_EVENT.APP; readonly sender: string };

export interface TurnEventSaid {
  readonly event: TurnEvent;
  readonly content: readonly ContentBlock[];
}

const UTC_ZONE = "UTC";

const ENVELOPE_TAG = /<(?=\s*(?:\/\s*)?(?:turn|event|message|ask-answer|task|repo)(?:[\s/>]|$))/giu;

export function withoutEnvelopeTags(text: string): string {
  return text.replace(ENVELOPE_TAG, "&lt;");
}

export function blocksWithoutEnvelopeTags(
  content: readonly ContentBlock[],
): readonly ContentBlock[] {
  return content.map((block) =>
    block.type === "text" ? { ...block, text: withoutEnvelopeTags(block.text) } : block,
  );
}

type Attributes = readonly (readonly [name: string, value: string | undefined])[];

function openTag(name: string, attributes: Attributes): string {
  const written = attributes.flatMap(([key, value]) =>
    value === undefined ? [] : [` ${key}="${escapeHtml(value.replace(/\s+/gu, " ").trim())}"`],
  );

  return `<${name}${written.join("")}`;
}

function turnTag({ now, timeZone }: TurnClock): string {
  const utc = DateTime.makeZonedUnsafe(now, { timeZone: UTC_ZONE });

  const named =
    timeZone === undefined
      ? Option.none()
      : Option.map(DateTime.makeZoned(now, { timeZone }), (at) => ({ at, zone: timeZone }));

  const { at, zone } = Option.getOrElse(named, () => ({ at: utc, zone: UTC_ZONE }));
  const local = DateTime.formatIsoOffset(at).replace(/\.\d+/u, "");

  return `${openTag("turn", [
    ["now", local],
    ["tz", zone],
  ])}>`;
}

function eventAttributes(event: TurnEvent): Attributes {
  switch (event.kind) {
    case TURN_EVENT.MEMBER:
      return [
        ["from", event.from],
        ["thread", event.thread],
        ["sender", event.sender],
      ];
    case TURN_EVENT.AGENT:
      return [
        ["from", event.from],
        ["agent-id", event.agentId],
        ["sender", event.sender],
      ];
    case TURN_EVENT.TIMER:
    case TURN_EVENT.AUTOMATION:
      return [
        ["id", event.id],
        ["from", event.from],
      ];
    case TURN_EVENT.APP:
      return [["sender", event.sender]];
  }
}

function eventState(event: TurnEvent): readonly string[] {
  if (event.kind !== TURN_EVENT.MEMBER) return [];
  const { askAnswer, task } = event;

  return [
    ...(askAnswer === undefined
      ? []
      : [
          openTag("ask-answer", [
            ["key", askAnswer.key],
            ["choice", askAnswer.choice],
          ]),
        ]),
    ...(task === undefined ? [] : [openTag("task", [["key", task]])]),
  ].map((tag) => `    ${tag} />`);
}

function eventBlocks({ event, content }: TurnEventSaid): readonly ContentBlock[] {
  const opened = [
    `  ${openTag("event", [["kind", event.kind], ...eventAttributes(event)])}>`,
    ...eventState(event),
  ].join("\n");

  if (content.length === 0) return [{ type: "text", text: `${opened}\n  </event>` }];
  const head = `${opened}\n    <message>`;
  const tail = "</message>\n  </event>";

  const said = blocksWithoutEnvelopeTags(content);

  const [only] = said;

  return said.length === 1 && only?.type === "text"
    ? [{ type: "text", text: `${head}${only.text}${tail}` }]
    : [{ type: "text", text: head }, ...said, { type: "text", text: tail }];
}

function joined(blocks: readonly ContentBlock[], tag: string, before: boolean): ContentBlock[] {
  const at = before ? 0 : blocks.length - 1;

  return blocks.map((block, index) =>
    index === at && block.type === "text"
      ? { ...block, text: before ? `${tag}\n${block.text}` : `${block.text}\n${tag}` }
      : block,
  );
}

export function turnEnvelope(
  clock: TurnClock | undefined,
  events: readonly TurnEventSaid[],
): readonly ContentBlock[] {
  const blocks = events.flatMap(eventBlocks);

  return clock === undefined
    ? blocks
    : joined(joined(blocks, turnTag(clock), true), "</turn>", false);
}
