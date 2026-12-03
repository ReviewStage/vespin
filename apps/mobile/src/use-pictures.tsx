/**
 * use-pictures.tsx -- what each picture and recording an agent showed, a task's comment or description carried, or an Inbox thread holds, is drawn or played from: the service's address and the header its read carries, asked of the host through TanStack Query where it is drawn, and handed to expo-image, which downloads, caches, and decodes a picture itself, or to expo-video, which plays and caches a recording as its MP4 copy; pictures read ahead for the rows about to scroll in, and each tried once more under a renewed header where the service refused it.
 *
 * Each picture reads its own query where it is drawn (`usePictureById`,
 * handed to `@repo/ui-native` through `PictureByIdProvider`), so a picture
 * landing draws that picture again and never the agent's page or its rows,
 * one of which may hold an open long-press menu. The page only reads ahead
 * (`fetchQuery`, `Image.prefetch`), which nothing listens to. The host
 * answers once a session where the account's pictures stand, the service's
 * origin and the header their reads carry (`ACCOUNT_PICTURE_HEADER`), kept
 * under the account that read it, and each picture's address is built from
 * it and the picture's ids as it is drawn (`picturePathOf`), so a picture
 * expo-image already keeps draws on its row's first frame rather than after
 * an ask of its own; where the host answers no origin, as a fixture run's
 * pictures are each their own `data:` address, each is asked for
 * (`ACCOUNT_PICTURE_SOURCE`). A picture renewed, or whose read failed for
 * good, stands under its own query, which wins over the built address.
 * expo-image keeps the picture in memory and on disk under its address,
 * which names it by its ids alone. Note that the header goes to the
 * loader's source alone, never to a log, a report, or a counted event; and
 * that each picture is counted once as it first draws (`picture:shown`), as
 * kept where the loader had it and downloaded where it read it now, with the
 * part of its wait that went to its source apart from the draw.
 */

import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  PRODUCT_PICTURE_FROM,
  PRODUCT_PICTURE_KIND,
  type ProductPictureKind,
} from "@repo/features/analytics";
import {
  PICTURE_OWNER,
  PICTURE_SOURCE_FAILURE,
  type PictureHeaderView,
  type PictureOwner,
  type PictureSourceParams,
  type PictureSourceView,
  picturePathOf,
} from "@repo/features/picture-source-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  PICTURE_CACHE,
  type PictureById,
  PictureByIdProvider,
  type PictureEvents,
  PictureEventsProvider,
  type PictureSource,
} from "@repo/ui-native";
import { type QueryClient, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { cachedPlayed } from "./cached-media.js";
import { appStateQuery } from "./host/app-state-query.js";
import { useHostActs } from "./host/host-provider.js";
import { pictureFile } from "./picture-files.js";
import { usePictureShownCount } from "./picture-shown.js";

/** The key a picture's source is held under, by the account, its owner, and the picture. */
const PICTURE_QUERY = "picture-source";

/** The key where the account's pictures stand is held under, by the account. */
const PICTURE_HEADER_QUERY = "picture-header";

/** The prefix a recording answered as its bytes is written under in the app's caches. */
const PLAYED_PREFIX = "played";

/** What a `data:` address of a recording or a clip opens with, which the system's player cannot read. */
const PLAYED_DATA = /^data:((?:video|audio)\/[^;,]+);base64,/u;

/** Why a source the host answered stands failed where its renewal left the refused header as it stood. */
const UNRENEWED = PICTURE_SOURCE_FAILURE.UNRENEWED;

/** A source the loader could not read even under a renewed header, which stands failed until Try again. */
const UNREAD: PictureSourceView = { failure: PICTURE_SOURCE_FAILURE.UNOFFERED };

/** The account signed in, whose sources a picture's query is kept under; none while signed out. */
function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

/** What a source the host answered is drawn from: its address with the header its read carries, a fixture's own address, or `null` where it answered none. */
function drawnFrom(
  view: PictureSourceView | undefined,
  failed: boolean,
): PictureSource | null | undefined {
  if (failed) return null;

  if (view === undefined) return undefined;

  if ("failure" in view) return null;

  return view.headers === undefined ? view.uri : view;
}

/**
 * A source answered as its bytes, as a fixture run's is, written to a file
 * where it is a recording, since the system's player reads no `data:`
 * address; a picture's stands as it is, which the loader draws.
 */
async function playableView(
  view: PictureSourceView,
  pictureId: string,
): Promise<PictureSourceView> {
  if ("failure" in view) return view;
  const played = PLAYED_DATA.exec(view.uri);

  if (played?.[1] === undefined) return view;
  const base64 = view.uri.slice(played[0].length);

  return { uri: await cachedPlayed(PLAYED_PREFIX, pictureId, played[1], base64) };
}

/** Whose pictures a page draws: an agent's, a task's (its description's and its comments'), or an Inbox thread's, by that owner's id. */
interface PictureScope {
  readonly owner: PictureOwner;
  readonly ownerId: string;
}

/** What the host is asked for one picture of `scope`. */
function paramsOf(scope: PictureScope, id: string): PictureSourceParams {
  switch (scope.owner) {
    case PICTURE_OWNER.AGENT:
      return { owner: scope.owner, agentId: scope.ownerId, pictureId: id };
    case PICTURE_OWNER.TASK:
      return { owner: scope.owner, taskId: scope.ownerId, attachmentId: id };
    case PICTURE_OWNER.INBOX:
      return { owner: scope.owner, itemId: scope.ownerId, attachmentId: id };
  }
}

/** One picture's or recording's source as a query, renewed first where `renew`. */
function sourceQuery(
  acts: ReturnType<typeof useHostActs>,
  accountId: string | undefined,
  scope: PictureScope,
  pictureId: string,
  renew = false,
) {
  return {
    queryKey: [PICTURE_QUERY, accountId, scope.owner, scope.ownerId, pictureId] as const,
    queryFn: () =>
      acts[ACT_KIND.ACCOUNT_PICTURE_SOURCE]({
        ...paramsOf(scope, pictureId),
        ...(renew ? { renew: true } : undefined),
      }).then((view) => playableView(view, pictureId)),
    staleTime: Number.POSITIVE_INFINITY,
  };
}

/** Where the account's pictures stand, asked once a session, as a query. */
function headerQuery(acts: ReturnType<typeof useHostActs>, accountId: string | undefined) {
  return {
    queryKey: [PICTURE_HEADER_QUERY, accountId] as const,
    queryFn: () => acts[ACT_KIND.ACCOUNT_PICTURE_HEADER](undefined),
    staleTime: Number.POSITIVE_INFINITY,
  };
}

/** One picture's source built from where the account's pictures stand, without asking for it; none where the host answered no origin. */
function builtSource(
  header: PictureHeaderView | undefined,
  scope: PictureScope,
  pictureId: string,
): Extract<PictureSourceView, { readonly uri: string }> | undefined {
  if (header === undefined || "failure" in header) return undefined;

  return {
    uri: `${header.origin}${picturePathOf(paramsOf(scope, pictureId))}`,
    headers: header.headers,
  };
}

/** Reads ahead a picture the loader reads from the service, under its header, so it draws from the loader's cache once it scrolls in. */
function readAhead(view: PictureSourceView): void {
  if ("failure" in view || view.headers === undefined) return;
  void Image.prefetch([view.uri], { cachePolicy: "memory-disk", headers: { ...view.headers } });
}

/** What one page holds of its pictures beside their queries: whose they are, when each was first asked for and when its latest source was in hand, which were renewed and counted, and each by its address. */
interface PicturesHeld {
  readonly scope: PictureScope;
  readonly askedAt: Map<string, number>;
  readonly sourcedAt: Map<string, number>;
  readonly renewed: Set<string>;
  readonly counted: Set<string>;
  readonly byUri: Map<string, string>;
}

/** No owner, for a picture drawn outside a page of pictures, whose query never runs. */
const NO_SCOPE: PictureScope = { owner: PICTURE_OWNER.AGENT, ownerId: "" };

/** The page's pictures, for each picture drawn under it. */
const PicturesDoor = createContext<PicturesHeld | undefined>(undefined);

/** The account signed in, as a picture's query is kept under it. */
function useAccountId(): string | undefined {
  return useQuery({ ...appStateQuery, select: selectAccountId }).data;
}

/**
 * What one picture of the page is drawn from, read where it is drawn so its
 * landing draws it alone: none for no id, while it is asked for, and outside
 * a page of pictures, and `null` where it could not be read.
 */
function usePictureById(pictureId: string | undefined): PictureSource | null | undefined {
  const held = useContext(PicturesDoor);
  const acts = useHostActs();
  const accountId = useAccountId();
  const scope = held?.scope ?? NO_SCOPE;
  const reads = held !== undefined && pictureId !== undefined && accountId !== undefined;
  const header = useQuery({ ...headerQuery(acts, accountId), enabled: reads });

  const fresh = useMemo(
    () => (pictureId === undefined ? undefined : builtSource(header.data, scope, pictureId)),
    [header.data, scope, pictureId],
  );

  // Note that a mounted picture or recording keeps the source it was first built with until it stands for another one, because a header read again after another picture's renewal would hand a playing recording a new source, and the player starts it over; one refused renews through its own query.
  const [built, setBuilt] = useState(fresh);

  if (fresh?.uri !== built?.uri) setBuilt(fresh);

  // Note that the picture's own query runs only where the host answered no origin to build its address from, or could not answer, and otherwise holds what a renewal or a read failed for good wrote over the built address.
  const own = useQuery({
    ...sourceQuery(acts, accountId, scope, pictureId ?? ""),
    enabled: reads && (header.isError || (header.data !== undefined && built === undefined)),
  });

  const view = own.data ?? built;

  // Note that each picture is known by its address once it lands, so the loader's word that it drew or failed finds it, and is timed from when it was first asked for and when its latest source, a renewed one included, was in hand.
  useEffect(() => {
    if (held === undefined || pictureId === undefined) return;
    const now = performance.now();

    if (!held.askedAt.has(pictureId)) held.askedAt.set(pictureId, now);

    if (view === undefined || "failure" in view) return;
    held.byUri.set(view.uri, pictureId);

    held.sourcedAt.set(pictureId, now);
  }, [held, pictureId, view]);

  return pictureId === undefined ? undefined : drawnFrom(view, own.isError);
}

/**
 * Hands the pictures drawn under it their page's owner: each reads its own
 * source where it is drawn (`usePictureById`), and the loader's word that
 * one drew is counted once as `kind` (`picture:shown`), and that one failed
 * asks for it once more under a renewed header, then stands it failed.
 */
export function PicturesProvider({
  owner,
  ownerId,
  kind,
  children,
}: PictureScope & {
  readonly kind: ProductPictureKind;
  readonly children: ReactNode;
}) {
  const acts = useHostActs();
  const client = useQueryClient();
  const count = usePictureShownCount(kind);
  const accountId = useAccountId();

  const held = useMemo<PicturesHeld>(
    () => ({
      scope: { owner, ownerId },
      askedAt: new Map(),
      sourcedAt: new Map(),
      renewed: new Set(),
      counted: new Set(),
      byUri: new Map(),
    }),
    [owner, ownerId],
  );

  const events = useMemo<PictureEvents>(
    () => ({
      shown: (uri, cache, loadedAt) => {
        const pictureId = held.byUri.get(uri);
        const askedAt = pictureId === undefined ? undefined : held.askedAt.get(pictureId);

        if (pictureId === undefined || askedAt === undefined || held.counted.has(pictureId)) {
          return;
        }

        held.counted.add(pictureId);
        count(
          cache === PICTURE_CACHE.NONE
            ? PRODUCT_PICTURE_FROM.DOWNLOADED
            : PRODUCT_PICTURE_FROM.KEPT,
          askedAt,
          { sourcedAt: held.sourcedAt.get(pictureId), loadedAt },
        );
      },
      // Note that a picture the loader could not read is asked for once more under a renewed header, and stands failed after that.
      failed: (uri) => {
        const pictureId = held.byUri.get(uri);

        if (pictureId === undefined) return;
        const query = sourceQuery(acts, accountId, held.scope, pictureId, true);

        if (held.renewed.has(pictureId)) {
          client.setQueryData(query.queryKey, UNREAD);

          return;
        }

        held.renewed.add(pictureId);
        // Note that the renewed header is read again for the pictures built from the one refused, so each does not renew on its own.
        void client
          .fetchQuery({ ...query, staleTime: 0 })
          .then(() =>
            client.invalidateQueries({ queryKey: headerQuery(acts, accountId).queryKey }),
          );
      },
    }),
    [acts, accountId, client, count, held],
  );

  return (
    <PicturesDoor.Provider value={held}>
      <PictureByIdProvider use={usePictureById}>
        <PictureEventsProvider events={events}>{children}</PictureEventsProvider>
      </PictureByIdProvider>
    </PicturesDoor.Provider>
  );
}

/** What a page draws its pictures from and does with them, none of which listens to their sources. */
interface Pictures {
  /** A picture kept by its id, which it reads where it is drawn. */
  readonly refOf: (pictureId: string) => PictureById;
  /** Reads a picture whose read failed again. */
  readonly retry: (pictureId: string) => void;
}

/** What a picture has landed as so far, its own query's or the one built from where the account's pictures stand, read without listening. */
function peekOf(
  client: QueryClient,
  acts: ReturnType<typeof useHostActs>,
  accountId: string | undefined,
  scope: PictureScope,
  pictureId: string,
): PictureSource | null | undefined {
  const state = client.getQueryState<PictureSourceView>(
    sourceQuery(acts, accountId, scope, pictureId).queryKey,
  );

  const header = client.getQueryData<PictureHeaderView>(headerQuery(acts, accountId).queryKey);

  return drawnFrom(state?.data ?? builtSource(header, scope, pictureId), state?.status === "error");
}

/** One owner's pictures a page reads: its id, and the pictures among them on screen and about to scroll in. */
export interface OwnedPictures {
  readonly ownerId: string;
  readonly ids: readonly string[];
}

/**
 * A page's pictures of several owners of one kind, such as a Manager's feed
 * card's asks' Inbox items, each owner's among its `ids`: each read ahead
 * through the query it is drawn by (`fetchQuery`) and by the loader
 * (`Image.prefetch`), neither of which the page listens to, so no picture
 * landing draws the page again; and each handed to its row by its owner and
 * its id (`refOf`), which it reads where it is drawn under that owner's
 * `PicturesProvider`. Note that the function it answers stands while the
 * account does, so a page holds it as a dependency.
 */
export function useOwnersPictures(
  owner: PictureOwner,
  owned: readonly OwnedPictures[],
): (ownerId: string) => Pictures {
  const acts = useHostActs();
  const client = useQueryClient();
  const accountId = useAccountId();

  useEffect(() => {
    if (accountId === undefined) return;

    // Note that each picture is read ahead from the address built for it, or, where the host answered no origin, from its own source asked for.
    void client.fetchQuery(headerQuery(acts, accountId)).then(
      (header) => {
        for (const { ownerId, ids } of owned) {
          for (const pictureId of ids) {
            const built = builtSource(header, { owner, ownerId }, pictureId);

            if (built !== undefined) {
              readAhead(built);
              continue;
            }

            void client
              .fetchQuery(sourceQuery(acts, accountId, { owner, ownerId }, pictureId))
              .then(readAhead, () => undefined);
          }
        }
      },
      () => undefined,
    );
  }, [acts, accountId, client, owned, owner]);

  return useCallback(
    (ownerId: string): Pictures => {
      const scope: PictureScope = { owner, ownerId };

      return {
        refOf: (pictureId) => ({
          pictureId,
          peek: () => peekOf(client, acts, accountId, scope, pictureId),
        }),
        // Note that a picture whose renewal left the refused header standing is asked for renewed again, since the header it would read now is the one the service refused.
        retry: (pictureId) => {
          const query = sourceQuery(acts, accountId, scope, pictureId);
          const view = client.getQueryData<PictureSourceView>(query.queryKey);

          if (view !== undefined && "failure" in view && view.failure === UNRENEWED) {
            void client.fetchQuery({
              ...sourceQuery(acts, accountId, scope, pictureId, true),
              staleTime: 0,
            });

            return;
          }

          void client.resetQueries({ queryKey: query.queryKey });
        },
      };
    },
    [acts, accountId, client, owner],
  );
}

/** A page's pictures among `ids` of one owner, as `useOwnersPictures` reads several owners'. */
export function usePictures(
  owner: PictureOwner,
  ownerId: string,
  ids: readonly string[],
): Pictures {
  const owned = useMemo(() => [{ ownerId, ids }], [ownerId, ids]);
  const picturesOf = useOwnersPictures(owner, owned);

  return useMemo(() => picturesOf(ownerId), [picturesOf, ownerId]);
}

/** The key a picture's file is held under, by the account, the agent, and the picture. */
const AGENT_PICTURE_FILE_QUERY = "agent-picture-file";

/**
 * The file each picture among `ids` stands in, where SwiftUI or the viewer
 * draws it, such as an app's capsule's icon or window: the one expo-image
 * keeps for it, downloaded first where it keeps none (`pictureFile`), asked
 * through TanStack Query, which tries a read that failed again. One on its
 * way is absent, and one that could not be read is `null`.
 */
export function useAgentPictureFiles(
  agentId: string,
  ids: readonly string[],
): ReadonlyMap<string, string | null> {
  const acts = useHostActs();
  const count = usePictureShownCount(PRODUCT_PICTURE_KIND.AGENT);
  const accountId = useAccountId();

  const reads = useQueries({
    queries: ids.map((pictureId) => ({
      queryKey: [AGENT_PICTURE_FILE_QUERY, accountId, agentId, pictureId] as const,
      queryFn: () => pictureFile(acts, { owner: PICTURE_OWNER.AGENT, agentId, pictureId }, count),
      enabled: accountId !== undefined,
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });

  const files = new Map<string, string | null>();

  ids.forEach((pictureId, at) => {
    const read = reads[at];

    if (read?.isError === true) files.set(pictureId, null);
    else if (read?.data !== undefined) files.set(pictureId, read.data);
  });

  return files;
}
