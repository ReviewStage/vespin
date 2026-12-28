import {
  type OlderAskNamed,
  type OlderReadStanding,
  olderAskedHere,
} from "@repo/features/older-reads";
import { SURFACE_FAMILY, type SurfaceKind } from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { ACT_KIND } from "@repo/host/acts";
import type { AppManagerChat } from "@repo/host/app-state";
import { chatOfRows } from "@repo/host/message-chat";
import { type MessagesIndex, POOL_KIND, type PoolKindRows } from "@repo/host/pool-rows";
import { type ReadWindow, WINDOW_READ, windowRows } from "@repo/host/read-window";
import { threadMissesReplies } from "@repo/host/thread-view";
import { useKeptShown, whileKeptShown } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readFailedWith } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { usePoolRowsRead, usePoolThreadRows } from "../pool-rows.js";
import { beginSurfaceOpen, endSurfaceOpen, type SurfaceOpening } from "../surface-open-span.js";
import { selectSyncApplied, useAppStateSlice } from "../use-app-state.js";

type PooledMessage = PoolKindRows[typeof POOL_KIND.MESSAGE];

const SELECT_MESSAGES_APPLIED = selectSyncApplied(SYNC_FAMILY.MESSAGES.switch);

export interface ThreadOlder<Ask extends OlderAsk> {
  readonly mutate: (asked: Ask) => void;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly failedWith: unknown;
  readonly variables: Ask | undefined;
  readonly data: { readonly landed: boolean } | { readonly failure: unknown } | undefined;
}

export function olderStanding<Ask extends OlderAsk>(
  older: ThreadOlder<Ask>,
  here: Ask | undefined,
): OlderReadStanding | undefined {
  const { isPending, isError, data, variables } = older;

  return olderAskedHere({ pending: isPending, threw: isError, answer: data, of: variables }, here);
}

export interface ThreadRows<Ask extends OlderAsk> {
  readonly chat: AppManagerChat | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
  readonly older: ThreadOlder<Ask>;
}

type OlderAsk = OlderAskNamed & { readonly before: number };

export function useMessagesFromDevice(): boolean {
  return useAppStateSlice(SELECT_MESSAGES_APPLIED) === true;
}

interface RowsOlderRead {
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: unknown;
  readonly variables: unknown;
  readonly data: { readonly more: boolean } | undefined;
}

interface RowsRead {
  readonly window: ReadWindow<PooledMessage>;
  readonly held: string | undefined;
  readonly mayHoldOlder: boolean;
  readonly retry: () => void;
  readonly readOlder: (answered: (more: boolean) => void) => void;
  readonly olderRead: RowsOlderRead;
}

function useRowsChat<Ask extends OlderAsk>(read: RowsRead): ThreadRows<Ask> {
  const { window, held, mayHoldOlder, retry, readOlder, olderRead } = read;
  const [whole, setWhole] = useState<string | undefined>(undefined);
  const [asked, setAsked] = useState<Ask | undefined>(undefined);
  const more = mayHoldOlder && held !== undefined && whole !== held;
  const rows = window.status === WINDOW_READ.ROWS ? window.rows : undefined;

  const chat = useMemo(
    () => (rows === undefined ? undefined : chatOfRows(rows, more)),
    [rows, more],
  );

  const mutate = useCallback(
    (older: Ask) => {
      if (held === undefined) return;
      setAsked(older);
      readOlder((landed) => {
        if (!landed) setWhole(held);
      });
    },
    [held, readOlder],
  );

  const landed = olderRead.data?.more;

  return {
    chat,
    failed: window.status === WINDOW_READ.FAILED,
    retry,
    older: {
      mutate,
      isPending: olderRead.isPending,
      isError: olderRead.isError,
      failedWith: readFailedWith(olderRead),
      variables: olderRead.variables === undefined ? undefined : asked,
      data: landed === undefined ? undefined : { landed },
    },
  };
}

export function useThreadRows<Ask extends OlderAsk>(
  index: MessagesIndex,
  value: string | undefined,
): ThreadRows<Ask> {
  const { window, retry } = usePoolRowsRead(POOL_KIND.MESSAGE, index, value);
  const olderRead = useMutation(actMutation(ACT_KIND.POOL_ROWS_OLDER));
  const { mutate: readEarlier } = olderRead;

  const readOlder = useCallback(
    (answered: (more: boolean) => void) => {
      if (value === undefined) return;
      readEarlier(
        { kind: POOL_KIND.MESSAGE, index, value },
        { onSuccess: (answer) => answered(answer.more) },
      );
    },
    [readEarlier, index, value],
  );

  return useRowsChat<Ask>({
    window,
    held: value,
    mayHoldOlder: true,
    retry,
    readOlder,
    olderRead,
  });
}

export function usePoolThread<Ask extends OlderAsk>(
  agentId: string,
  root: string | undefined,
): ThreadRows<Ask> {
  const { window, retry } = usePoolThreadRows(agentId, root);
  const olderRead = useMutation(actMutation(ACT_KIND.POOL_THREAD_OLDER));
  const { mutate: readEarlier } = olderRead;

  const readOlder = useCallback(
    (answered: (more: boolean) => void) => {
      if (root === undefined) return;
      readEarlier({ agentId, root }, { onSuccess: (answer) => answered(answer.more) });
    },
    [readEarlier, agentId, root],
  );

  const mayHoldOlder = useMemo(
    () => root !== undefined && threadMissesReplies(windowRows(window), root),
    [window, root],
  );

  return useRowsChat<Ask>({ window, held: root, mayHoldOlder, retry, readOlder, olderRead });
}

export interface MessagesOpen {
  readonly shown: boolean;
  readonly subject: string;
  readonly kind: SurfaceKind;
  readonly heldSome: boolean;
  readonly heldNewest: boolean;
  readonly rows: number;
}

export function useMessagesOpenSpan(open: MessagesOpen): void {
  const { shown, subject, kind, heldSome, heldNewest, rows } = open;
  const switched = useMessagesFromDevice();
  const page = useKeptShown();
  const opening = useRef<SurfaceOpening | undefined>(undefined);
  const heldNow = useRef({ heldSome, heldNewest, rows });
  heldNow.current = { heldSome, heldNewest, rows };

  useEffect(() => {
    if (!shown) return;

    return whileKeptShown(page, () => {
      const held = heldNow.current;

      const begun = beginSurfaceOpen(
        {
          family: SURFACE_FAMILY.MESSAGES,
          kind,
          switched,
          heldSome: held.heldSome,
          heldNewest: held.heldNewest,
        },
        subject,
      );

      if (begun !== undefined && held.heldNewest) {
        endSurfaceOpen(begun, held.rows);

        return undefined;
      }

      opening.current = begun;

      return () => {
        opening.current = undefined;
      };
    });
  }, [shown, subject, kind, switched, page]);

  useEffect(() => {
    const begun = opening.current;

    if (begun === undefined || !heldNewest) return;
    opening.current = undefined;
    endSurfaceOpen(begun, rows);
  }, [heldNewest, rows, shown, subject, kind, switched]);
}
