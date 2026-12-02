/**
 * view-choices.ts -- one of the account's view choices (a sort, a filter, a fold) as a screen reads and makes it on the phone, kept on the account so it follows the member to every device, as the panel's `view-choices.ts` reads it.
 *
 * The account's choices are followed while a screen reads one
 * (`VIEW_CHOICES_FOLLOW`), each declared once with the Schema its value
 * reads through (`@repo/features/view-choice-wire`'s `VIEW_CHOICE`). A
 * choice made is drawn in the press's own frame, held here for every screen
 * reading it until the account's read carries it (`PENDING`), and the host
 * draws it over its read as well (`VIEW_CHOICE_WRITE`), under the id of the row
 * standing in its place or one minted here; a write that did not go says so
 * in the failure notice in the screen's own words.
 *
 * A choice an earlier build kept in this device's `NSUserDefaults` moves up
 * once (`useDeviceKeptMovedUp`), as the panel's `useKeptMovedUp` moves a
 * window's: where the account keeps none in its place, the device's is kept
 * on the account and let go once the account kept it; where the account
 * keeps one, the device's is let go at once.
 */

import { signedInAccountId } from "@repo/credentials/snapshot";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  NO_PENDING_VIEW_CHOICES,
  type PendingViewChoices,
  pendingViewChoice,
  type ViewChoiceLiveRow,
  viewChoiceDrawn,
  viewChoiceKept,
  viewChoiceOf,
  viewChoiceSent,
  viewChoiceSettled,
  viewChoicesRead,
} from "@repo/features/view-choice-live";
import type { ViewChoiceKey, ViewChoiceValue } from "@repo/features/view-choice-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue as heldRows } from "@repo/host/held-read";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Equal, Option, Schema } from "effect";
import { randomUUID } from "expo-crypto";
import { useCallback, useEffect, useMemo } from "react";
import { Settings } from "react-native";
import { appStateQuery } from "./host/app-state-query.js";
import { useHostActs } from "./host/host-provider.js";
import { useLiveFollow } from "./host/live-follow.js";
import { useHeld } from "./host/use-held.js";
import { useWrite } from "./use-write.js";

/** No choices, one list for every draw. */
const NO_CHOICES: readonly ViewChoiceLiveRow[] = [];

/** The choices made on this phone and not yet answered, under the account that made them. */
interface PendingBook {
  readonly accountId: string | undefined;
  readonly pending: PendingViewChoices;
}

/**
 * The choices made on this phone the account's read does not carry yet, one
 * book for every screen, so a choice pressed on one is drawn on all. Note
 * that a choice is drawn from here rather than from the host's read, and
 * stands past the service's answer until the read carries it
 * (`viewChoicesRead`), because the read reaches a screen only on the host's
 * next delivery, which waits behind whatever else the host is drawing on the
 * one JavaScript thread, and can land after the answer; and that
 * the book is the account's that made them, so the next account signed in
 * while one is still out never reads it, as the host's pool never lets the
 * next account adopt it.
 */
const PENDING = heldValue<PendingBook>({ accountId: undefined, pending: NO_PENDING_VIEW_CHOICES });

/** The choices `accountId` made that its read does not carry yet; none for any other account. */
function pendingOf(book: PendingBook, accountId: string | undefined): PendingViewChoices {
  return accountId !== undefined && book.accountId === accountId
    ? book.pending
    : NO_PENDING_VIEW_CHOICES;
}

/** The account's view choices the host holds, as a `select`: kept from an earlier launch or live, or none until read. */
function heldChoices(accountId: string) {
  return (state: AppStateSnapshot) => state[LIVE_READ.VIEW_CHOICES][accountId];
}

/** One view choice as a screen reads it: its value, none where the account keeps none or keeps one this build cannot read; whether the host has read the account's choices; the account it is read for, none while none is signed in; and the press that keeps another, or forgets it with null, answering whether the account kept it. */
export interface ViewChoiceControl<Key extends ViewChoiceKey> {
  readonly value: Option.Option<ViewChoiceValue<Key>>;
  readonly answered: boolean;
  readonly accountId: string | undefined;
  readonly choose: (value: ViewChoiceValue<Key> | null) => Promise<boolean>;
}

/** A choice an earlier build kept in this device's `NSUserDefaults`: the name it is kept under, and its value as read at launch, none where none reads. */
export interface DeviceKept<Value> {
  readonly name: string;
  readonly left: ReturnType<typeof heldValue<Value | undefined>>;
}

/**
 * The account's choice of `key`, in `workspaceId` for a workspace's choice
 * and in none for the account's own, and the press that keeps another,
 * whose refusal says `refused`. A screen with no place to read yet, such
 * as a workspace not read, passes `undefined`, which holds no read.
 */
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

  // Note that the choices are followed only while a screen reads one in a place, so a screen with none holds no read.
  useLiveFollow(workspaceId === undefined ? undefined : accountId, () =>
    acts[ACT_KIND.VIEW_CHOICES_FOLLOW](),
  );

  // Note that the choices the phone kept from an earlier launch are drawn at once, so a list stands grouped and sorted as the account chose on its first frame, and the service's answer replaces them in place.
  const choices = useHeld(useCallback(heldChoices(held), [held]));
  const rows = heldRows(choices) ?? NO_CHOICES;
  const live = choices.standing === HELD_STANDING.LIVE ? rows : undefined;
  const pending = pendingOf(useHeldValue(PENDING), accountId);
  const own = workspaceId === undefined ? undefined : pendingViewChoice(pending, key, workspaceId);

  // Note that the value is decoded once for the rows read, and once for a choice made, so a record or a list stands as one object across draws until either moves, and an effect over it runs only then.
  const stored = useMemo(
    () => (workspaceId === undefined ? Option.none() : viewChoiceOf(rows, key, workspaceId)),
    [rows, key, workspaceId],
  );

  const value = useMemo(() => viewChoiceDrawn(stored, own, key), [stored, own, key]);

  // Note that the choice is drawn at once, let go at once where refused, and where kept, once the read the client holds carries it or moves, read from the client as the answer lands rather than from this draw's rows.
  // Note that a choice is a value set whole, the same whatever stood before it, so one made over choices the phone kept is sent at once, as any is; an act read off the choice standing waits for the service's answer (`answered`).
  const choose = (chosen: ViewChoiceValue<Key> | null): Promise<boolean> => {
    if (workspaceId === undefined || accountId === undefined) return Promise.resolve(false);

    // Note that a choice the same as the one drawn changes nothing and is never written, since one drawn from what the phone kept, a teammate's row offered only because it stands chosen, would write back what another device has since changed; and that what is drawn is read from the book as the press lands, so a second press before the next draw is weighed against the first.
    const standing = pendingViewChoice(pendingOf(PENDING.read(), accountId), key, workspaceId);
    const drawn = viewChoiceDrawn(stored, standing, key);

    if (Equal.equals(chosen, Option.getOrNull(drawn))) return Promise.resolve(true);

    const { pending: made, sent } = viewChoiceSent(
      pendingOf(PENDING.read(), accountId),
      rows,
      key,
      workspaceId,
      chosen,
      randomUUID(),
    );

    PENDING.set({ accountId, pending: made });

    return write(() => acts[ACT_KIND.VIEW_CHOICE_WRITE](sent.write), {
      refused: (answer) => ("failure" in answer ? refused : undefined),
    }).then((went) => {
      const book = PENDING.read();

      // Note that a choice answered once another account is signed in leaves that account's book as it stands.
      if (book.accountId !== accountId) return went;
      const state = client.getQueryData(appStateQuery.queryKey);
      const answer = state === undefined ? undefined : heldChoices(accountId)(state);
      // Note that only the service's answer is read as carrying the choice, never what the phone kept.
      const read = answer?.kept === true ? undefined : answer?.rows;

      PENDING.set({
        accountId,
        pending: went
          ? viewChoiceKept(book.pending, sent, read)
          : viewChoiceSettled(book.pending, sent),
      });

      return went;
    });
  };

  // Note that every delivery of the account's read lets go the choices whose place it carries or moved, after the draw that read it, which still drew them over it.
  useEffect(() => {
    const book = PENDING.read();

    if (accountId === undefined || book.accountId !== accountId) return;
    const pending = viewChoicesRead(book.pending, live);

    if (pending !== book.pending) PENDING.set({ accountId, pending });
  }, [accountId, live]);

  return {
    value,
    // Note that a choice is answered only once the service has, since one made over a kept choice another device has since changed would write it back.
    answered: workspaceId !== undefined && live !== undefined,
    accountId,
    choose,
  };
}

/** A choice an earlier build kept under `name` in this device's `NSUserDefaults`, read once a launch through `schema`: none where it reads as no value this build knows. */
export function deviceKept<Value>(
  name: string,
  schema: Schema.Codec<Value, unknown>,
): DeviceKept<Value> {
  const kept: unknown = Settings.get(name);

  return { name, left: heldValue(Option.getOrUndefined(Schema.decodeUnknownOption(schema)(kept))) };
}

/** The device copies this launch already tried to move up, by the name each is kept under, so a write that did not go is tried again only next launch. */
const triedMoving = new Set<string>();

/** Lets go of the choice an earlier build kept on this device, in its `NSUserDefaults` and in memory. */
function forgetDeviceKept<Value>(kept: DeviceKept<Value>): void {
  Settings.set({ [kept.name]: null });
  kept.left.set(undefined);
}

/**
 * Moves the choice an earlier build kept on this device up to the account,
 * once the host has read the account's choices. Where the account keeps
 * none in its place, the device's is kept there, and let go here only once
 * the account kept it, so a write that did not go is tried again next
 * launch rather than lost; it is tried once a launch, so a write refused
 * again and again never asks again while the app runs. Note that a choice
 * the account already keeps stands over the device's, since another device
 * made it since, and the device's is let go at once.
 */
export function useDeviceKeptMovedUp<Key extends ViewChoiceKey>(
  choice: ViewChoiceControl<Key>,
  kept: DeviceKept<ViewChoiceValue<Key>>,
): void {
  const left = useHeldValue(kept.left);
  const { answered, value, choose } = choice;
  const unkept = Option.isNone(value);

  useEffect(() => {
    if (!answered || left === undefined || triedMoving.has(kept.name)) return;

    if (!unkept) {
      forgetDeviceKept(kept);

      return;
    }

    triedMoving.add(kept.name);
    void choose(left).then((keptThere) => {
      if (keptThere) forgetDeviceKept(kept);
    });
  }, [answered, left, unkept, choose, kept]);
}
