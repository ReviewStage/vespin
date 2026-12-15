import type { LineSender } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { FIRST_PARTY_OAUTH_CLIENT_ID } from "@repo/features/oauth-client-ids";
import { Context, Effect, Option } from "effect";

export interface ConnectionOfCaller {
  readonly userId: string;
  readonly clientId: string;
}

export class CallerConnection extends Context.Service<
  CallerConnection,
  { connection: Option.Option<ConnectionOfCaller> }
>()("@repo/service/CallerConnection") {}

const APP_CLIENTS: ReadonlySet<string> = new Set([
  FIRST_PARTY_OAUTH_CLIENT_ID.DESKTOP,
  FIRST_PARTY_OAUTH_CLIENT_ID.IOS,
]);

export function connectionHeld(clientId: string | undefined, userId: string) {
  return Effect.map(Effect.serviceOption(CallerConnection), (held) => {
    if (Option.isNone(held) || clientId === undefined || APP_CLIENTS.has(clientId)) return;
    held.value.connection = Option.some({ userId, clientId });
  });
}

export const viaClientOf = (userId: string) =>
  Effect.map(Effect.serviceOption(CallerConnection), (held) =>
    Option.getOrUndefined(
      Option.flatMap(held, ({ connection }) =>
        Option.flatMap(connection, (caller) =>
          caller.userId === userId ? Option.some(caller.clientId) : Option.none(),
        ),
      ),
    ),
  );

export const memberSenderOf = (userId: string) =>
  Effect.map(
    viaClientOf(userId),
    (viaClientId): LineSender =>
      viaClientId === undefined
        ? { kind: MESSAGE_SENDER.MEMBER, userId }
        : { kind: MESSAGE_SENDER.MEMBER, userId, viaClientId },
  );
