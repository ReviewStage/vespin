import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import { selectAccount } from "@repo/host/app-state-reads";
import { Option, Schema } from "effect";
import { useLayoutEffect } from "react";
import { Settings } from "react-native";
import { useAppState } from "./host/use-app-state.js";

type AccountClear = (endedAccountId: string | undefined) => void;

const KEPT_FOR_KEY = "accountKeptFor";

const followedAccountSchema = Schema.Struct({
  id: Schema.optionalKey(Schema.String),
  email: Schema.String,
});

type FollowedAccount = typeof followedAccountSchema.Type;

const decodeKept = Schema.decodeUnknownOption(followedAccountSchema);

const clears: AccountClear[] = [];

let standing: FollowedAccount | undefined;

let generation = 0;

export function onAccountEnd(clear: AccountClear): void {
  clears.push(clear);
}

export function accountGeneration(): number {
  return generation;
}

function endAccount(accountId: string | undefined): void {
  generation += 1;

  for (const clear of clears) {
    try {
      clear(accountId);
    } catch (cause: unknown) {
      console.error("Something the account left on the device was not cleared.", cause);
    }
  }
}

function signedIn(account: AccountSnapshot): FollowedAccount | undefined {
  if (account.status !== ACCOUNT_STATUS.SIGNED_IN) return undefined;
  const { id, email } = account;

  return id === undefined ? { email } : { id, email };
}

function samePerson(one: FollowedAccount, other: FollowedAccount): boolean {
  return one.id !== undefined && other.id !== undefined
    ? one.id === other.id
    : one.email === other.email;
}

export function followAccount(read: AccountSnapshot | undefined): void {
  if (read === undefined) {
    standing = undefined;

    return;
  }

  const account = signedIn(read);

  if (account === undefined && standing === undefined) return;

  const was = standing ?? Option.getOrUndefined(decodeKept(Settings.get(KEPT_FOR_KEY)));
  standing = account;

  if (was !== undefined && (account === undefined || !samePerson(was, account))) endAccount(was.id);
  Settings.set({ [KEPT_FOR_KEY]: account ?? null });
}

export function useAccountEnds(): void {
  const account = useAppState(selectAccount);

  useLayoutEffect(() => followAccount(account), [account]);
  useLayoutEffect(() => () => followAccount(undefined), []);
}
