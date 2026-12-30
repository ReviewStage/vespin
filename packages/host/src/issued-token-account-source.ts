import type { AccountWrite, StoredAccount } from "@repo/credentials";
import { Clock, Effect, Layer } from "effect";
import type { AccountSourceHost } from "./account-source.js";
import { AccountSource } from "./effect/seams.js";

interface IssuedToken {
  readonly token: string;
  readonly expiresAt: number;
}

export type KeepIssuedToken = (issued: IssuedToken | undefined) => boolean;

export interface IssuedTokenSink {
  readonly keep: KeepIssuedToken;
  readonly lifetimeMs: number;
}

type AccountStore = AccountSourceHost["store"];

type Told = { issued?: IssuedToken | undefined; once: boolean; refused: boolean };

function tellingStore(store: AccountStore, sink: IssuedTokenSink): AccountStore {
  const told: Told = {
    once: false,
    refused: false,
  };

  const tell = (issued: IssuedToken | undefined) =>
    Effect.sync(() => {
      told.once = true;
      told.issued = issued;
      told.refused = !sink.keep(issued);
    });

  const afterRead = (account: StoredAccount | undefined) => {
    if (account === undefined && (!told.once || told.issued !== undefined)) return tell(undefined);

    return told.refused ? tell(told.issued) : Effect.void;
  };

  const issue = (account: StoredAccount) =>
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      tell({ token: account.accessToken, expiresAt: now + sink.lifetimeMs }),
    );

  return {
    readAccount: () => store.readAccount().pipe(Effect.tap(afterRead)),
    accountToRevoke: () => store.accountToRevoke(),
    setAccount: (account: StoredAccount, write?: AccountWrite) =>
      store.setAccount(account, write).pipe(Effect.tap(() => issue(account))),
    clearAccount: () => store.clearAccount().pipe(Effect.tap(() => tell(undefined))),
    accountSnapshot: () => store.accountSnapshot(),
    settleSessionAccount: (accountEmail: string) => store.settleSessionAccount(accountEmail),
  };
}

export function issuedTokenAccountSourceLayer<E, R>(
  source: Layer.Layer<AccountSource, E, R>,
  sink: IssuedTokenSink,
): Layer.Layer<AccountSource, E, R> {
  return Layer.effect(
    AccountSource,
    Effect.gen(function* () {
      const opened = yield* AccountSource;

      return {
        tokenCipher: opened.tokenCipher,
        ...(opened.tokenVault === undefined ? undefined : { tokenVault: opened.tokenVault }),
        open: (host: AccountSourceHost) =>
          opened.open({ ...host, store: tellingStore(host.store, sink) }),
      };
    }),
  ).pipe(Layer.provide(source));
}
