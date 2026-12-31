import { signedInAccountId } from "@repo/credentials/snapshot";
import { type ViewChoiceWriteParams, viewChoiceWriteParamsSchema } from "@repo/features/agent-view";
import {
  VIEW_CHOICE_MOVE_UP,
  type ViewChoiceLiveRow,
  viewChoiceChosen,
  viewChoiceMoveUp,
  viewChoiceMoveUpAnswered,
  viewChoiceOf,
} from "@repo/features/view-choice-live";
import type {
  ViewChoiceKey,
  ViewChoiceValue,
  ViewChoiceWrite,
} from "@repo/features/view-choice-wire";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useRead, viewChoicesQuery } from "@repo/host/react";
import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import { createStore, type Store, useSelector } from "@tanstack/react-store";
import { Option, Schema } from "effect";
import { useEffect, useMemo, useState } from "react";
import { actMutation, pressMutation } from "./act-mutations.js";
import { useSteadyDoor } from "./steady-door.js";
import { selectAccount, useAppStateSlice } from "./use-app-state.js";
import { isKept, type KeptKey, useKeptFollowed } from "./use-kept.js";

export interface ViewChoiceControl<Key extends ViewChoiceKey> {
  readonly value: Option.Option<ViewChoiceValue<Key>>;
  readonly answered: boolean;
  readonly choose: (value: ViewChoiceValue<Key> | null, quietly?: boolean) => Promise<boolean>;
}

const choiceWriteKey = (accountId: string | undefined) => [ACT_KIND.VIEW_CHOICE_WRITE, accountId];

const choicePress = (accountId: string | undefined) => ({
  ...pressMutation(ACT_KIND.VIEW_CHOICE_WRITE, { words: () => "Couldn't keep that choice." }),
  mutationKey: choiceWriteKey(accountId),
});

const quietChoice = (accountId: string | undefined) => ({
  ...actMutation(ACT_KIND.VIEW_CHOICE_WRITE),
  mutationKey: choiceWriteKey(accountId),
});

const NO_CHOICES: readonly ViewChoiceLiveRow[] = [];

interface ChoiceRows {
  readonly rows: readonly ViewChoiceLiveRow[];
  readonly answered: boolean;
  readonly rowsNow: () => readonly ViewChoiceLiveRow[];
}

function useChoiceRows(accountId: string | undefined): ChoiceRows {
  const read = useRead(viewChoicesQuery(accountId));
  const rows = heldValue(read) ?? NO_CHOICES;

  return {
    rows,
    answered: read.standing === HELD_STANDING.LIVE,
    rowsNow: useSteadyDoor(() => rows),
  };
}

function windowStore<S>(
  stores: WeakMap<QueryClient, Store<S>>,
  client: QueryClient,
  empty: () => S,
): Store<S> {
  const standing = stores.get(client);

  if (standing !== undefined) return standing;
  const made = createStore<S>(empty());
  stores.set(client, made);

  return made;
}

const isChoiceWrite = Schema.is(viewChoiceWriteParamsSchema);

function lastSent(
  client: QueryClient,
  accountId: string,
  key: ViewChoiceKey,
  place: string | null,
): ViewChoiceWriteParams | undefined {
  return client
    .getMutationCache()
    .findAll({ mutationKey: choiceWriteKey(accountId), status: "pending" })
    .map(({ state }) => state.variables)
    .filter(isChoiceWrite)
    .findLast((write) => write.key === key && write.workspaceId === place);
}

function rowsStanding(
  client: QueryClient,
  rows: readonly ViewChoiceLiveRow[],
  accountId: string,
  key: ViewChoiceKey,
  place: string | null,
): readonly ViewChoiceLiveRow[] {
  const sent = lastSent(client, accountId, key, place);

  if (sent === undefined) return rows;
  const others = rows.filter((row) => row.key !== key || row.workspaceId !== place);

  return sent.value === null ? others : [...others, { ...sent, value: sent.value }];
}

function drawnNow<Key extends ViewChoiceKey>(
  client: QueryClient,
  rows: readonly ViewChoiceLiveRow[],
  accountId: string,
  key: Key,
  place: string | null,
): Option.Option<ViewChoiceValue<Key>> {
  return viewChoiceOf(rowsStanding(client, rows, accountId, key, place), key, place);
}

async function keepChoice<Key extends ViewChoiceKey>(
  client: QueryClient,
  rows: readonly ViewChoiceLiveRow[],
  accountId: string,
  key: Key,
  place: string | null,
  chosen: ViewChoiceValue<Key> | null,
  send: (write: ViewChoiceWrite) => Promise<boolean>,
): Promise<boolean> {
  const standing = rowsStanding(client, rows, accountId, key, place);
  const write = viewChoiceChosen(standing, key, place, chosen, crypto.randomUUID());

  return write === undefined || send(write);
}

export function useViewChoice<Key extends ViewChoiceKey>(
  key: Key,
  workspaceId: string | null | undefined,
): ViewChoiceControl<Key> {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));

  const { rows, answered, rowsNow } = useChoiceRows(
    workspaceId === undefined ? undefined : accountId,
  );

  const writing = useMutation(choicePress(accountId));
  const writingQuietly = useMutation(quietChoice(accountId));
  const client = useQueryClient();

  const value = useMemo(
    () => (workspaceId === undefined ? Option.none() : viewChoiceOf(rows, key, workspaceId)),
    [rows, key, workspaceId],
  );

  return {
    value,
    answered,
    choose: async (chosen, quietly = false) => {
      if (workspaceId === undefined || accountId === undefined) return false;
      const sending = quietly ? writingQuietly : writing;

      return keepChoice(client, rowsNow(), accountId, key, workspaceId, chosen, (write) =>
        sending.mutateAsync(write).then(
          (answer) => !("failure" in answer),
          () => false,
        ),
      );
    },
  };
}

export function useKeptMovedUp<Key extends ViewChoiceKey>(
  key: Key,
  workspaceId: string | null | undefined,
  choice: ViewChoiceControl<Key>,
  kept: ViewChoiceValue<Key> | undefined,
  forget: () => void,
): void {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const { answered, value, choose } = choice;
  const unkept = Option.isNone(value);

  useEffect(() => {
    const next = viewChoiceMoveUp(accountId, key, workspaceId, {
      answered,
      kept: kept !== undefined,
      unkept,
    });

    if (next === VIEW_CHOICE_MOVE_UP.FORGET) forget();

    if (next !== VIEW_CHOICE_MOVE_UP.SEND || kept === undefined) return;
    void choose(kept, true).then((went) => {
      viewChoiceMoveUpAnswered(accountId, key, workspaceId);

      if (went) forget();
    });
  }, [accountId, answered, key, workspaceId, kept, unkept, choose, forget]);
}

export type KeptEarlier<Value> = readonly [Value | undefined, () => void];

type ChoiceChange<Key extends ViewChoiceKey> = (
  standing: ViewChoiceValue<Key>,
) => ViewChoiceValue<Key>;

export interface AccountChoice<Key extends ViewChoiceKey> {
  readonly value: ViewChoiceValue<Key>;
  readonly choose: (next: ViewChoiceValue<Key>) => void;
  readonly change: (changed: ChoiceChange<Key>) => void;
}

type HeldChoices = ReadonlyMap<ViewChoiceKey, ReadonlyMap<string | null, unknown>>;

const HELD = new WeakMap<QueryClient, Store<HeldChoices>>();

interface WaitingChanges {
  readonly base: ViewChoiceValue<ViewChoiceKey>;
  readonly changes: readonly ChoiceChange<ViewChoiceKey>[];
}

type Waiting = ReadonlyMap<
  string,
  ReadonlyMap<ViewChoiceKey, ReadonlyMap<string | null, WaitingChanges>>
>;

const WAITING = new WeakMap<QueryClient, Store<Waiting>>();

function waitingWith(
  all: Waiting,
  accountId: string,
  key: ViewChoiceKey,
  place: string | null,
  base: ViewChoiceValue<ViewChoiceKey>,
  changed: ChoiceChange<ViewChoiceKey>,
): Waiting {
  const inAccount = all.get(accountId);
  const inKey = new Map(inAccount?.get(key));
  const was = inKey.get(place);
  inKey.set(place, { base: was?.base ?? base, changes: [...(was?.changes ?? []), changed] });

  return new Map([[accountId, new Map(inAccount).set(key, inKey)]]);
}

function waitingIn(
  all: Waiting,
  accountId: string | undefined,
  key: ViewChoiceKey,
  place: string | null,
): WaitingChanges | undefined {
  return accountId === undefined ? undefined : all.get(accountId)?.get(key)?.get(place);
}

function heldWith<Key extends ViewChoiceKey>(
  all: HeldChoices,
  key: Key,
  place: string | null,
  value: ViewChoiceValue<Key> | undefined,
): HeldChoices {
  const inKey = new Map(all.get(key));

  if (value === undefined) inKey.delete(place);
  else inKey.set(place, value);

  return new Map(all).set(key, inKey);
}

function heldIn<Key extends ViewChoiceKey>(
  all: HeldChoices,
  key: Key,
  place: string | null,
): ViewChoiceValue<Key> | undefined {
  // SAFETY: a choice is held under its key only as `useAccountChoice` holds it, a value of that key's.
  return all.get(key)?.get(place) as ViewChoiceValue<Key> | undefined;
}

export function useAccountChoice<Key extends ViewChoiceKey>(
  key: Key,
  place: string | null | undefined,
  fallback: ViewChoiceValue<Key>,
  staged: boolean,
  earlier: KeptEarlier<ViewChoiceValue<Key>>,
): AccountChoice<Key> {
  const client = useQueryClient();
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const onAccount = staged || accountId === undefined ? undefined : place;
  const choice = useViewChoice(key, onAccount);

  const { rows, answered, rowsNow } = useChoiceRows(
    onAccount === undefined ? undefined : accountId,
  );

  const held = windowStore<HeldChoices>(HELD, client, () => new Map());
  const where = place ?? null;
  const heldNow = useSelector(held, (all) => heldIn(all, key, where));
  const [left, forgetLeft] = earlier;

  const waiting = windowStore<Waiting>(WAITING, client, () => new Map());
  const waitingNow = useSelector(waiting, (all) => waitingIn(all, accountId, key, where));
  const writing = useMutation(choicePress(accountId));

  useKeptMovedUp(key, onAccount, choice, left, forgetLeft);

  const own = staged ? undefined : left;

  const drawn =
    onAccount === undefined
      ? (heldNow ?? own ?? fallback)
      : Option.getOrElse(choice.value, () => own ?? fallback);

  const laid = (waitingNow?.changes ?? []).reduce<ViewChoiceValue<ViewChoiceKey>>(
    (was, changed) => changed(was),
    drawn,
  );

  // SAFETY: the changes waiting under this key were made over its value, so what they make is one.
  const value = laid as ViewChoiceValue<Key>;

  const choose = (next: ViewChoiceValue<Key>) => {
    if (place === undefined) return;

    if (onAccount === undefined) {
      held.setState((all) => heldWith(all, key, place, next));

      return;
    }

    void choice.choose(next);
  };

  const standing = (): ViewChoiceValue<Key> => {
    if (onAccount === undefined || accountId === undefined) {
      return heldIn(held.state, key, where) ?? own ?? fallback;
    }

    return Option.getOrElse(
      drawnNow(client, rowsNow(), accountId, key, onAccount),
      () => own ?? fallback,
    );
  };

  const unread = onAccount !== undefined && !answered;

  useEffect(() => {
    if (accountId === undefined || !answered) return;
    const all = waiting.state;

    if (all.size === 0) return;
    waiting.setState(() => new Map());
    const mine = all.get(accountId);

    for (const [waitingKey, places] of mine ?? []) {
      for (const [waitingPlace, { base, changes }] of places) {
        const stood = drawnNow(client, rows, accountId, waitingKey, waitingPlace);

        const made = changes.reduce(
          (was, changed) => changed(was),
          Option.getOrElse(stood, () => base),
        );

        void keepChoice(client, rows, accountId, waitingKey, waitingPlace, made, (write) =>
          writing.mutateAsync(write).then(
            (answer) => !("failure" in answer),
            () => false,
          ),
        );
      }
    }
  });

  const change = (changed: ChoiceChange<Key>) => {
    if (place === undefined) return;

    if (unread && accountId !== undefined) {
      // SAFETY: what waits under this key is only ever laid over this key's value.
      const over: ChoiceChange<ViewChoiceKey> = (standing) =>
        changed(standing as ViewChoiceValue<Key>);

      waiting.setState((all) => waitingWith(all, accountId, key, place, own ?? fallback, over));

      return;
    }

    choose(changed(standing()));
  };

  return { value, choose, change };
}

export interface DeviceFold<Value> {
  readonly value: Value;
  readonly choose: (next: Value) => void;
  readonly change: (changed: (standing: Value) => Value) => void;
}

export function useDeviceFold<Key extends ViewChoiceKey>(
  key: Key,
  kept: KeptKey<ViewChoiceValue<Key>>,
  fallback: ViewChoiceValue<Key>,
  staged: boolean,
): DeviceFold<ViewChoiceValue<Key>> {
  const [onDevice, keep, changeKept] = useKeptFollowed(kept, fallback);
  const [held, hold] = useState<ViewChoiceValue<Key> | undefined>(undefined);
  const [unseeded, setUnseeded] = useState(() => !isKept(kept));
  const account = useViewChoice(key, staged || unseeded ? null : undefined);
  const stored = Option.getOrUndefined(account.value);
  const seed = unseeded && !staged ? stored : undefined;
  const stagedStart = staged ? (stored ?? fallback) : fallback;
  const { answered } = account;

  useEffect(() => {
    if (!unseeded || staged || !answered) return;
    setUnseeded(false);

    if (!isKept(kept)) keep(seed ?? fallback);
  }, [unseeded, staged, answered, seed, fallback, kept, keep]);

  const change = (changed: (standing: ViewChoiceValue<Key>) => ViewChoiceValue<Key>) => {
    if (staged) {
      hold((was) => changed(was ?? stagedStart));

      return;
    }

    if (!unseeded) {
      changeKept(changed);

      return;
    }

    setUnseeded(false);
    changeKept((was) => changed(seed ?? was));
  };

  return {
    value: staged ? (held ?? stagedStart) : (seed ?? onDevice),
    choose: (next) => change(() => next),
    change,
  };
}
