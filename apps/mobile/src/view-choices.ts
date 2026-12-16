import { signedInAccountId } from "@repo/credentials/snapshot";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  NO_VIEW_CHOICE_BOOK,
  pendingViewChoice,
  VIEW_CHOICE_MOVE_UP,
  type ViewChoiceBook,
  type ViewChoiceLiveRow,
  viewChoiceAnswered,
  viewChoiceBookOf,
  viewChoiceBookRead,
  viewChoiceChosen,
  viewChoiceDrawn,
  viewChoiceMoveUp,
  viewChoiceMoveUpAnswered,
  viewChoiceOf,
} from "@repo/features/view-choice-live";
import type { ViewChoiceKey, ViewChoiceValue } from "@repo/features/view-choice-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue as heldRows, standingHolds } from "@repo/host/held-read";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Option, Predicate, Schema } from "effect";
import { randomUUID } from "expo-crypto";
import { useCallback, useEffect, useMemo } from "react";
import { Settings } from "react-native";
import { appStateQuery } from "./host/app-state-query.js";
import { useHostActs } from "./host/host-provider.js";
import { useLiveFollow } from "./host/live-follow.js";
import { useHeld } from "./host/use-held.js";
import { useWrite } from "./use-write.js";

const NO_CHOICES: readonly ViewChoiceLiveRow[] = [];

const PENDING = heldValue<ViewChoiceBook>(NO_VIEW_CHOICE_BOOK);

const KEPT_FOR_KEY = "viewChoicesKeptFor";

function launchKeptFor(): string | undefined {
  const kept: unknown = Settings.get(KEPT_FOR_KEY);

  return Predicate.isString(kept) ? kept : undefined;
}

const keptFor = heldValue(launchKeptFor());

export function forgetKeptViewChoices(): void {
  Settings.set({ [KEPT_FOR_KEY]: null });
  keptFor.set(undefined);
}

function heldChoices(accountId: string) {
  return (state: AppStateSnapshot) => state[LIVE_READ.VIEW_CHOICES][accountId];
}

export interface ViewChoiceControl<Key extends ViewChoiceKey> {
  readonly key: Key;
  readonly workspaceId: string | null | undefined;
  readonly value: Option.Option<ViewChoiceValue<Key>>;
  readonly answered: boolean;
  readonly held: boolean;
  readonly accountId: string | undefined;
  readonly choose: (value: ViewChoiceValue<Key> | null) => Promise<boolean>;
}

export interface DeviceKept<Value> {
  readonly name: string;
  readonly left: ReturnType<typeof heldValue<Value | undefined>>;
}

export function useViewChoice<Key extends ViewChoiceKey>(
  key: Key,
  workspaceId: string | null | undefined,
  refused: string,
): ViewChoiceControl<Key> {
  const acts = useHostActs();
  const write = useWrite();
  const client = useQueryClient();
  const account = useQuery({ ...appStateQuery, select: selectAccount }).data;
  const accountId = account === undefined ? undefined : signedInAccountId(account);
  const held = accountId ?? "";

  useLiveFollow(workspaceId === undefined ? undefined : accountId, () =>
    acts[ACT_KIND.VIEW_CHOICES_FOLLOW](),
  );

  const choices = useHeld(useCallback(heldChoices(held), [held]));
  const rows = heldRows(choices) ?? NO_CHOICES;
  const live = choices.standing === HELD_STANDING.LIVE ? rows : undefined;
  const pending = viewChoiceBookOf(useHeldValue(PENDING), accountId);
  const own = workspaceId === undefined ? undefined : pendingViewChoice(pending, key, workspaceId);
  const keptHere = useHeldValue(keptFor) === accountId;
  const holds = standingHolds(choices.standing);

  useEffect(() => {
    if (accountId === undefined || !holds || keptFor.read() === accountId) return;

    Settings.set({ [KEPT_FOR_KEY]: accountId });
    keptFor.set(accountId);
  }, [accountId, holds]);

  const stored = useMemo(
    () => (workspaceId === undefined ? Option.none() : viewChoiceOf(rows, key, workspaceId)),
    [rows, key, workspaceId],
  );

  const value = useMemo(() => viewChoiceDrawn(stored, own, key), [stored, own, key]);

  const choose = (chosen: ViewChoiceValue<Key> | null): Promise<boolean> => {
    if (workspaceId === undefined || accountId === undefined) return Promise.resolve(false);

    const made = viewChoiceChosen(
      PENDING.read(),
      accountId,
      rows,
      key,
      workspaceId,
      chosen,
      randomUUID(),
    );

    if (made === undefined) return Promise.resolve(true);
    const { sent } = made;

    PENDING.set(made.book);

    return write(() => acts[ACT_KIND.VIEW_CHOICE_WRITE](sent.write), {
      refused: (answer) => ("failure" in answer ? refused : undefined),
    }).then((went) => {
      const state = client.getQueryData(appStateQuery.queryKey);
      const answer = state === undefined ? undefined : heldChoices(accountId)(state);
      const read = answer?.kept === true ? undefined : answer?.rows;

      PENDING.set(viewChoiceAnswered(PENDING.read(), accountId, sent, went, read));

      return went;
    });
  };

  useEffect(() => {
    const book = PENDING.read();
    const read = viewChoiceBookRead(book, accountId, live);

    if (read !== book) PENDING.set(read);
  }, [accountId, live]);

  return {
    key,
    workspaceId,
    value,
    answered: workspaceId !== undefined && live !== undefined,
    held: workspaceId !== undefined && (choices.standing !== HELD_STANDING.NEVER || !keptHere),
    accountId,
    choose,
  };
}

export function deviceKept<Value>(
  name: string,
  schema: Schema.Codec<Value, unknown>,
): DeviceKept<Value> {
  const kept: unknown = Settings.get(name);

  return { name, left: heldValue(Option.getOrUndefined(Schema.decodeUnknownOption(schema)(kept))) };
}

function forgetDeviceKept<Value>(kept: DeviceKept<Value>): void {
  Settings.set({ [kept.name]: null });
  kept.left.set(undefined);
}

export function useDeviceKeptMovedUp<Key extends ViewChoiceKey>(
  choice: ViewChoiceControl<Key>,
  kept: DeviceKept<ViewChoiceValue<Key>>,
): void {
  const left = useHeldValue(kept.left);
  const { accountId, answered, key, workspaceId, value, choose } = choice;
  const unkept = Option.isNone(value);

  useEffect(() => {
    const next = viewChoiceMoveUp(accountId, key, workspaceId, {
      answered,
      kept: left !== undefined,
      unkept,
    });

    if (next === VIEW_CHOICE_MOVE_UP.FORGET) forgetDeviceKept(kept);

    if (next !== VIEW_CHOICE_MOVE_UP.SEND || left === undefined) return;
    void choose(left).then((keptThere) => {
      viewChoiceMoveUpAnswered(accountId, key, workspaceId);

      if (keptThere) forgetDeviceKept(kept);
    });
  }, [accountId, answered, key, workspaceId, left, unkept, choose, kept]);
}
