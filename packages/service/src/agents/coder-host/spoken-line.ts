import { MESSAGE_AUTHOR, MESSAGE_CHANNEL, type SpokenAskMetadata } from "@repo/wire";

export function spokenLineMetadata(request: {
  readonly channel?: typeof MESSAGE_CHANNEL.VOICE | undefined;
  readonly delegationId?: string | undefined;
}): SpokenAskMetadata | undefined {
  if (request.channel !== MESSAGE_CHANNEL.VOICE) return undefined;

  return {
    author: MESSAGE_AUTHOR.DEVELOPER,
    channel: MESSAGE_CHANNEL.VOICE,
    ...(request.delegationId === undefined ? undefined : { delegation_id: request.delegationId }),
  };
}
