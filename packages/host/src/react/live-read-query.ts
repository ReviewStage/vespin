import { hashKey } from "@tanstack/react-query";
import { Predicate } from "effect";
import type { AppHostRead, AppHostReads, LiveReadSlices } from "../app-state.js";
import type { LiveReadAsked, LiveReadFollow, LiveReadName } from "../read-transport.js";

const LIVE_READ_QUERY: unique symbol = Symbol("LiveReadQuery");

export interface LiveReadQuery<
  Read extends LiveReadName,
  Follow extends LiveReadFollow<Read> = LiveReadFollow<Read>,
> {
  readonly [LIVE_READ_QUERY]: Read;
  readonly key: string;
  readonly asked: LiveReadAsked<Read, Follow> | undefined;
}

export function liveReadQuery<Read extends LiveReadName, const Follow extends LiveReadFollow<Read>>(
  read: Read,
  asked: LiveReadAsked<Read, Follow> | undefined,
): LiveReadQuery<Read, Follow> {
  return {
    [LIVE_READ_QUERY]: read,
    key: hashKey(asked === undefined ? [read] : [read, asked.ids, asked.follow, asked.rests]),
    asked,
  };
}

export function liveReadNameOf<Read extends LiveReadName>(query: LiveReadQuery<Read>): Read {
  return query[LIVE_READ_QUERY];
}

export function heldAt<Read extends LiveReadName>(
  state: Partial<LiveReadSlices>,
  query: LiveReadQuery<Read>,
): AppHostRead<AppHostReads[Read]> | undefined {
  if (query.asked === undefined) return undefined;
  let at: unknown = state[liveReadNameOf(query)];

  for (const id of query.asked.ids) {
    at =
      Predicate.isObjectOrArray(at) && Object.hasOwn(at, id) && Predicate.hasProperty(at, id)
        ? at[id]
        : undefined;
  }

  // SAFETY: what a read's slice holds at its whole path of ids is that read (`HOST_READ_SLICE`).
  return at as AppHostRead<AppHostReads[Read]> | undefined;
}
