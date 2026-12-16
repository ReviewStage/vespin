import { Effect } from "effect";
import type { SlackFileTransfer } from "../slack/slack-bot.js";

export function slackFileTransferFake(
  files: Readonly<Record<string, Uint8Array>> = {},
  send: SlackFileTransfer["send"] = () => Effect.void,
): SlackFileTransfer {
  const bytesAt = (url: string) => files[url] ?? new Uint8Array();

  return {
    send,
    read: (url) => Effect.succeed(bytesAt(url)),
    open: (url) =>
      Effect.sync(() => {
        const bytes = bytesAt(url);

        return { stream: new Blob([bytes.slice()]).stream(), byteCount: bytes.byteLength };
      }),
  };
}
