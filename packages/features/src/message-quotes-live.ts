import { arrayReadingKnown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { refuses } from "./contract/base.js";
import { LIVE_MODE, LIVE_PARAM, type LiveRowOf, liveRead, liveRows, ORDER } from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY } from "./live-wire.js";
import {
  type LinkedMessageKey,
  type MessagePreview,
  messagePreviewSchema,
} from "./message-preview-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { HOSTED_API_ERROR } from "./service-wire.js";

export const MESSAGE_QUOTES_READ = liveRead({
  name: LIVE_READ.MESSAGE_QUOTES,
  path: HOSTED_SERVICE_PATH.LIVE_MESSAGE_QUOTES,
  params: { id: LIVE_PARAM.ID, message: LIVE_PARAM.TEXT, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.DELTA,
  parts: {
    holders: liveRows({
      row: EffectSchema.Struct({
        holderMessageId: EffectSchema.String,
        quotes: arrayReadingKnown(
          EffectSchema.Struct({
            agentId: EffectSchema.String,
            messageId: EffectSchema.String,
            preview: messagePreviewSchema,
          }),
        ),
      }),
      key: "holderMessageId",
      order: [["holderMessageId", ORDER.ASC]],
    }),
  },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export type MessageQuotesHolder = LiveRowOf<typeof MESSAGE_QUOTES_READ.parts.holders>;

export function messageQuoteOf(
  holders: readonly MessageQuotesHolder[],
  linked: LinkedMessageKey,
): MessagePreview | undefined {
  return holders
    .flatMap(({ quotes }) => quotes)
    .find(({ agentId, messageId }) => agentId === linked.agentId && messageId === linked.messageId)
    ?.preview;
}
