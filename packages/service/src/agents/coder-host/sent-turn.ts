import { type ContentBlock, ResolvedContentBlockSchema } from "@repo/agent-runner/protocol";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAccountTimeZone } from "@repo/database/models/account-time-zone";
import { type Agent, readAgentRouting } from "@repo/database/models/agent-store";
import {
  readSessionEntryOfUuid,
  type SessionEntry,
} from "@repo/database/models/claude-session-entries";
import { readManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import { readSentLine } from "@repo/database/models/writer";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { imageDimensions, sniffImageType } from "@repo/features/image-signature";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import {
  SENT_BLOCK,
  SENT_TURN_HARNESS,
  SENT_TURN_SOURCE,
  type SentBlock,
  type SentTurn,
  type SentTurnAnswer,
  type SentTurnHarness,
  type SentTurnSource,
} from "@repo/features/sent-turn-wire";
import { Effect, Option, Predicate, Schema } from "effect";
import { logStoreFailure } from "../../http/store-failure.js";
import { restoredSessionEntries } from "../../storage/session-entry-blobs.js";
import { standingContext } from "../agent-runtime/standing-context.js";
import { SANDBOX_LAYOUT, sandboxLayoutOf } from "../machine/sandbox-machine.js";
import {
  COMMAND_ROUTE,
  type CommandRoute,
  commandRouteOf,
  HARNESS_COMMANDS,
} from "./harness-commands.js";
import { coderInstructionsWith } from "./native-agent-sessions.js";
import { harnessOf } from "./native-runtime.js";
import type { RunnerFile } from "./runner-message.js";
import { runnerContent } from "./runner-sessions.js";
import { lostLineMessage } from "./steer.js";
import { timeWithLead } from "./turn-context.js";

const UNSENT: SentTurnAnswer = { unsent: true };

const KEPT_PICTURE = /^Image .* is attachment (\S+)$/su;

const AHEAD_PLACE = {
  [COMMAND_ROUTE.WORDS]: (ahead, content) => [ahead, ...content],
  [COMMAND_ROUTE.ESCAPED]: (ahead, content) => [...content, ahead],
  [COMMAND_ROUTE.BARE]: (_ahead, content) => content,
  [COMMAND_ROUTE.COMPACT]: (_ahead, content) => content,
  [COMMAND_ROUTE.GOAL]: (_ahead, content) => content,
} as const satisfies Record<
  CommandRoute,
  (ahead: ContentBlock, content: readonly ContentBlock[]) => readonly ContentBlock[]
>;

const FLATTENING_HARNESSES: ReadonlySet<SentTurnHarness> = new Set([
  SENT_TURN_HARNESS.CURSOR,
  SENT_TURN_HARNESS.GEMINI,
]);

function decodedBase64(data: string): Uint8Array {
  return new Uint8Array(Buffer.from(data, "base64"));
}

function imageBlockOf(mediaType: string, data: string, pictureId: string | undefined): SentBlock {
  const bytes = decodedBase64(data);
  const type = sniffImageType(bytes);
  const size = type === undefined ? undefined : imageDimensions(bytes, type);

  return {
    type: SENT_BLOCK.IMAGE,
    mediaType,
    byteCount: bytes.byteLength,
    ...(size === undefined ? undefined : { width: size.width, height: size.height }),
    ...(pictureId === undefined ? undefined : { pictureId }),
  };
}

function keptPictureOf(block: ContentBlock | undefined): string | undefined {
  if (block?.type !== "text") return undefined;

  return KEPT_PICTURE.exec(block.text)?.[1];
}

function fileByteCount(file: RunnerFile): number {
  if ("contents" in file) {
    return Predicate.isString(file.contents)
      ? Buffer.byteLength(file.contents)
      : file.contents.byteLength;
  }

  return file.byteCount;
}

export function sentBlocksOf(
  content: readonly ContentBlock[],
  files: readonly RunnerFile[] = [],
): readonly SentBlock[] {
  const bytesByPath = new Map(files.map((file) => [file.path, fileByteCount(file)]));

  return content.map((block, at): SentBlock => {
    if (block.type === "text") return { type: SENT_BLOCK.TEXT, text: block.text };
    const pictureId = keptPictureOf(content[at + 1]);

    if (block.source.type === "file") {
      return {
        type: SENT_BLOCK.IMAGE,
        mediaType: block.source.media_type,
        byteCount: bytesByPath.get(block.source.path) ?? 0,
        ...(pictureId === undefined ? undefined : { pictureId }),
      };
    }

    return imageBlockOf(block.source.media_type, block.source.data, pictureId);
  });
}

function flattened(blocks: readonly SentBlock[]): readonly SentBlock[] {
  const texts = blocks.flatMap((block) => (block.type === SENT_BLOCK.TEXT ? [block.text] : []));
  const images = blocks.filter((block) => block.type === SENT_BLOCK.IMAGE);

  return [
    ...(texts.length === 0 ? [] : [{ type: SENT_BLOCK.TEXT, text: texts.join("\n\n") } as const]),
    ...images,
  ];
}

const TranscriptEntrySchema = Schema.Struct({
  message: Schema.Struct({
    content: Schema.Union([Schema.String, Schema.Array(Schema.Unknown)]),
  }),
});

const readTranscriptEntry = Schema.decodeUnknownOption(TranscriptEntrySchema);

const readContentBlock = Schema.decodeUnknownOption(ResolvedContentBlockSchema);

function transcriptContentOf(entry: SessionEntry): readonly ContentBlock[] {
  return Option.match(readTranscriptEntry(entry), {
    onNone: () => [],
    onSome: ({ message: { content } }) =>
      Predicate.isString(content)
        ? [{ type: "text", text: content }]
        : content.flatMap((block) => Option.toArray(readContentBlock(block))),
  });
}

const transcriptTurn = (userId: string, agent: Agent, uuid: string) =>
  Effect.gen(function* () {
    const stored = yield* readSessionEntryOfUuid(userId, agent.conversationId, uuid);

    if (Option.isNone(stored)) return undefined;
    const [entry] = yield* restoredSessionEntries([stored.value]);

    if (entry === undefined) return undefined;
    const content = transcriptContentOf(entry);

    return content.length === 0 ? undefined : content;
  });

const rebuiltContent = (
  userId: string,
  agent: Agent,
  line: Parameters<typeof lostLineMessage>[2],
  harness: SentTurnHarness,
  now: number,
) =>
  Effect.gen(function* () {
    const target = { userId, conversationId: agent.conversationId };
    const message = yield* lostLineMessage(target, agent, line);

    const timeZone = Option.getOrUndefined(
      yield* readAccountTimeZone(yield* memberDb(userId)).pipe(
        Effect.tapError(logStoreFailure),
        Effect.orElseSucceed(() => Option.none<string>()),
      ),
    );

    const { content, files } = runnerContent(message.message, {
      harness: harness === SENT_TURN_HARNESS.UNKNOWN ? "" : HARNESS_SPEC[harness].name,
      lineId: line.clientId,
      attachments: SANDBOX_LAYOUT.attachments,
      fetches: SANDBOX_LAYOUT.fetchesFiles,
      fileImages: SANDBOX_LAYOUT.fileImages,
    });

    const time: ContentBlock = {
      type: "text",
      text: timeWithLead(standingContext(undefined, { now, timeZone })),
    };

    const route =
      harness === SENT_TURN_HARNESS.UNKNOWN
        ? COMMAND_ROUTE.WORDS
        : commandRouteOf(HARNESS_COMMANDS[harness], content, false);

    return { content: AHEAD_PLACE[route](time, content), files };
  });

const rebuiltInstructions = (userId: string, agent: Agent, harness: SentTurnHarness) =>
  harness === SENT_TURN_HARNESS.UNKNOWN
    ? Effect.succeed("")
    : Effect.map(
        coderInstructionsWith(
          userId,
          agent,
          harness,
          sandboxLayoutOf(agent),
          Effect.succeed({
            authorship: undefined,
            unconnected: [],
            connections: [],
            repositories: [],
          }),
        ),
        (launched) => launched.text,
      );

export const sentTurn = (userId: string, agent: Agent, messageId: string) =>
  Effect.gen(function* () {
    const said = yield* readManagerChatMessage(yield* memberDb(userId), agent.id, messageId);

    if (Option.isNone(said)) return Option.none<SentTurnAnswer>();
    const { authorKind, lineId, createdAt } = said.value;

    if (authorKind !== MANAGER_CHAT_AUTHOR.PERSON || lineId === null) return Option.some(UNSENT);
    const target = { userId, conversationId: agent.conversationId };
    const line = yield* readSentLine(target, lineId);

    if (Option.isNone(line)) return Option.some(UNSENT);
    const routing = yield* readAgentRouting(userId, agent.id);

    const read = yield* transcriptTurn(userId, agent, line.value.clientId);

    const harness: SentTurnHarness =
      read === undefined
        ? (harnessOf(Option.getOrUndefined(routing)?.runtime) ?? SENT_TURN_HARNESS.UNKNOWN)
        : SENT_TURN_HARNESS.CLAUDE_CODE;

    const source: SentTurnSource =
      read === undefined ? SENT_TURN_SOURCE.REBUILT : SENT_TURN_SOURCE.TRANSCRIPT;

    const rebuilt =
      read === undefined
        ? yield* rebuiltContent(userId, agent, line.value, harness, createdAt.getTime())
        : undefined;

    const blocks = sentBlocksOf(read ?? rebuilt?.content ?? [], rebuilt?.files ?? []);

    const turn: SentTurn = {
      source,
      harness,
      blocks:
        source === SENT_TURN_SOURCE.REBUILT && FLATTENING_HARNESSES.has(harness)
          ? flattened(blocks)
          : blocks,
      instructions: yield* rebuiltInstructions(userId, agent, harness),
    };

    return Option.some<SentTurnAnswer>({ turn });
  });
