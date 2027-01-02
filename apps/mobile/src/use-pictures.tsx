import {
  PRODUCT_PICTURE_FROM,
  PRODUCT_PICTURE_KIND,
  type ProductPictureKind,
} from "@repo/features/analytics";
import { localFileAddress } from "@repo/features/picture-chips";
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
import { selectAccountId } from "@repo/host/app-state-reads";
import {
  PICTURE_CACHE,
  type PictureById,
  PictureByIdProvider,
  type PictureEvents,
  PictureEventsProvider,
  type PictureSource,
  type SaidPicture,
} from "@repo/ui-native";
import { type QueryClient, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Predicate } from "effect";
import { randomUUID } from "expo-crypto";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useBuiltPicture } from "./built-picture.js";
import { cachedPicture, cachedPlayed } from "./cached-media.js";
import { useHostActs } from "./host/host-provider.js";
import { useAppState } from "./host/use-app-state.js";
import {
  keptPictureBytes,
  knownPictureFile,
  pictureFile,
  readPictureAhead,
  warmPictureFile,
} from "./picture-files.js";
import { usePictureLost } from "./picture-lost.js";
import { PICTURE_ORIGIN } from "./picture-origin.js";
import { usePictureShownCount } from "./picture-shown.js";

const PICTURE_QUERY = "picture-source";

const PICTURE_HEADER_QUERY = "picture-header";

const HEADER_ASKED_AGAIN_MS = 5_000;

type PictureHeaders = Readonly<Record<string, string>>;

const PLAYED_PREFIX = "played";

const PLAYED_DATA = /^data:((?:video|audio)\/[^;,]+);base64,/u;

const UNRENEWED = PICTURE_SOURCE_FAILURE.UNRENEWED;

const UNREAD: PictureSourceView = { failure: PICTURE_SOURCE_FAILURE.UNOFFERED };

function drawnFrom(
  view: PictureSourceView | undefined,
  failed: boolean,
): PictureSource | null | undefined {
  if (failed) return null;

  if (view === undefined) return undefined;

  if ("failure" in view) return null;

  return view.headers === undefined ? view.uri : view;
}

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

interface HeaderRead {
  readonly data: PictureHeaderView | undefined;
  readonly dataUpdatedAt: number;
}

interface PictureScope {
  readonly owner: PictureOwner;
  readonly ownerId: string;
}

function paramsOf(scope: PictureScope, id: string): PictureSourceParams {
  switch (scope.owner) {
    case PICTURE_OWNER.AGENT:
    case PICTURE_OWNER.AGENT_BACKGROUND:
      return { owner: scope.owner, agentId: scope.ownerId, pictureId: id };
    case PICTURE_OWNER.TASK:
      return { owner: scope.owner, taskId: scope.ownerId, attachmentId: id };
    case PICTURE_OWNER.INBOX:
      return { owner: scope.owner, itemId: scope.ownerId, attachmentId: id };
  }
}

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

function headerQuery(acts: ReturnType<typeof useHostActs>, accountId: string | undefined) {
  return {
    queryKey: [PICTURE_HEADER_QUERY, accountId] as const,
    queryFn: () => acts[ACT_KIND.ACCOUNT_PICTURE_HEADER](undefined),
    staleTime: ({ state }: { readonly state: HeaderRead }) =>
      headerFreshFor(state.data, state.dataUpdatedAt),
  };
}

function useOnDisk(uri: string | undefined): boolean | undefined {
  const [asked, setAsked] = useState<{ readonly uri: string; readonly kept: boolean }>();

  useEffect(() => {
    if (uri === undefined) return;
    let live = true;
    void warmPictureFile(uri).then((file) => {
      if (live) setAsked({ uri, kept: file !== undefined });
    });

    return () => {
      live = false;
    };
  }, [uri]);

  return asked?.uri === uri ? asked?.kept : undefined;
}

function headerFreshFor(view: PictureHeaderView | undefined, readAt: number): number {
  if (view === undefined) return 0;

  if ("failure" in view) return HEADER_ASKED_AGAIN_MS;

  return view.expiresAt === undefined ? 0 : Math.max(0, view.expiresAt - readAt);
}

function headersNow(view: PictureHeaderView | undefined): PictureHeaders | undefined {
  if (view === undefined || "failure" in view) return undefined;

  return view.expiresAt === undefined || view.expiresAt > Date.now() ? view.headers : undefined;
}

function addressOf(scope: PictureScope, pictureId: string): string {
  return `${PICTURE_ORIGIN}${picturePathOf(paramsOf(scope, pictureId))}`;
}

function isUnoffered(header: PictureHeaderView | undefined): boolean {
  return (
    header !== undefined &&
    "failure" in header &&
    header.failure === PICTURE_SOURCE_FAILURE.UNOFFERED
  );
}

interface PicturesHeld {
  readonly scope: PictureScope;
  readonly askedAt: Map<string, number>;
  readonly sourcedAt: Map<string, number>;
  readonly renewed: Set<string>;
  readonly counted: Set<string>;
  readonly byUri: Map<string, string>;
}

const NO_SCOPE: PictureScope = { owner: PICTURE_OWNER.AGENT, ownerId: "" };

const PicturesDoor = createContext<PicturesHeld | undefined>(undefined);

function useAccountId(): string | undefined {
  return useAppState(selectAccountId);
}

function usePictureById(pictureId: string | undefined): PictureSource | null | undefined {
  const held = useContext(PicturesDoor);
  const acts = useHostActs();
  const accountId = useAccountId();
  const scope = held?.scope ?? NO_SCOPE;
  const reads = held !== undefined && pictureId !== undefined && accountId !== undefined;
  const header = useQuery({ ...headerQuery(acts, accountId), enabled: reads });
  const unoffered = header.isError || isUnoffered(header.data);
  const uri = reads && !unoffered ? addressOf(scope, pictureId) : undefined;
  const headers = headersNow(header.data);

  const onDisk = useOnDisk(headers === undefined ? uri : undefined);

  const fresh = useMemo((): PictureSourceView | undefined => {
    if (uri === undefined) return undefined;

    if (headers !== undefined) return { uri, headers };

    return onDisk === true ? { uri } : undefined;
  }, [uri, headers, onDisk]);

  const own = useQuery({
    ...sourceQuery(acts, accountId, scope, pictureId ?? ""),
    enabled: reads && unoffered,
  });

  const failed = own.isError || (own.data !== undefined && "failure" in own.data);
  const built = useBuiltPicture({ uri, fresh, failed });

  const refused = header.data !== undefined && "failure" in header.data ? header.data : undefined;
  const view = own.data ?? built ?? (onDisk === false ? refused : undefined);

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
  const lost = usePictureLost(kind);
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
        const bytes = keptPictureBytes(uri);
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
          { cache, bytes, sourcedAt: held.sourcedAt.get(pictureId), loadedAt },
        );
      },
      lost: (uri, media, failure) => {
        const pictureId = held.byUri.get(uri);

        lost(pictureId ?? uri, {
          media,
          failure,
          renews: pictureId !== undefined && !held.renewed.has(pictureId),
        });
      },
      failed: (uri) => {
        const pictureId = held.byUri.get(uri);

        if (pictureId === undefined) return;
        const query = sourceQuery(acts, accountId, held.scope, pictureId, true);

        if (held.renewed.has(pictureId)) {
          client.setQueryData(query.queryKey, UNREAD);

          return;
        }

        held.renewed.add(pictureId);
        void client
          .fetchQuery({ ...query, staleTime: 0 })
          .then(() =>
            client.invalidateQueries({ queryKey: headerQuery(acts, accountId).queryKey }),
          );
      },
    }),
    [acts, accountId, client, count, held, lost],
  );

  return (
    <PicturesDoor.Provider value={held}>
      <PictureByIdProvider use={usePictureById}>
        <PictureEventsProvider events={events}>{children}</PictureEventsProvider>
      </PictureByIdProvider>
    </PicturesDoor.Provider>
  );
}

function isUnrenewed(view: PictureSourceView | PictureHeaderView | undefined): boolean {
  return view !== undefined && "failure" in view && view.failure === UNRENEWED;
}

interface Pictures {
  readonly refOf: (pictureId: string) => PictureById;
  readonly retry: (pictureId: string) => void;
}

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
  const uri = addressOf(scope, pictureId);
  const headers = headersNow(header);
  const address = headers === undefined ? { uri } : { uri, headers };
  const built = isUnoffered(header) ? undefined : address;

  return drawnFrom(state?.data ?? built, state?.status === "error");
}

export interface OwnedPictures {
  readonly ownerId: string;
  readonly ids: readonly string[];
}

export function useOwnersPictures(
  owner: PictureOwner,
  owned: readonly OwnedPictures[],
): (ownerId: string) => Pictures {
  const acts = useHostActs();
  const client = useQueryClient();
  const accountId = useAccountId();

  useEffect(() => {
    if (accountId === undefined) return;

    for (const { ownerId, ids } of owned) {
      for (const pictureId of ids) {
        const scope: PictureScope = { owner, ownerId };

        void readPictureAhead(addressOf(scope, pictureId), async () => {
          const header = await client.fetchQuery(headerQuery(acts, accountId));

          if (isUnoffered(header)) {
            void client.prefetchQuery(sourceQuery(acts, accountId, scope, pictureId));
          }

          return headersNow(header);
        });
      }
    }
  }, [acts, accountId, client, owned, owner]);

  return useCallback(
    (ownerId: string): Pictures => {
      const scope: PictureScope = { owner, ownerId };

      return {
        refOf: (pictureId) => ({
          pictureId,
          peek: () => peekOf(client, acts, accountId, scope, pictureId),
        }),
        retry: (pictureId) => {
          const query = sourceQuery(acts, accountId, scope, pictureId);
          const view = client.getQueryData<PictureSourceView>(query.queryKey);

          const { queryKey } = headerQuery(acts, accountId);
          const header = client.getQueryData<PictureHeaderView>(queryKey);

          const again =
            isUnrenewed(view) || isUnrenewed(header)
              ? client.fetchQuery({
                  ...sourceQuery(acts, accountId, scope, pictureId, true),
                  staleTime: 0,
                })
              : client.resetQueries({ queryKey: query.queryKey });

          void again.then(() => client.invalidateQueries({ queryKey }));
        },
      };
    },
    [acts, accountId, client, owner],
  );
}

export function usePictures(
  owner: PictureOwner,
  ownerId: string,
  ids: readonly string[],
): Pictures {
  const owned = useMemo(() => [{ ownerId, ids }], [ownerId, ids]);
  const picturesOf = useOwnersPictures(owner, owned);

  return useMemo(() => picturesOf(ownerId), [picturesOf, ownerId]);
}

const AGENT_PICTURE_FILE_QUERY = "agent-picture-file";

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

const NO_THUMBNAILS: ReadonlyMap<string, string> = new Map();

const KEPT_PICTURE_PREFIX = "kept-picture";

const DATA_PICTURE = /^data:([^;,]+);base64,(.+)$/u;

function sourceUriOf(source: PictureSource | null | undefined): string | undefined {
  if (source === null || source === undefined) return undefined;

  return Predicate.isString(source) ? source : source.uri;
}

async function dataPictureFile(id: string, address: string): Promise<string | undefined> {
  const match = DATA_PICTURE.exec(address);

  if (match === null) return undefined;
  const [, mediaType = "", base64 = ""] = match;

  return cachedPicture(KEPT_PICTURE_PREFIX, id, mediaType, base64);
}

interface ResolvedThumbnail {
  readonly source: string;
  readonly file: string;
}

const NO_RESOLVED: ReadonlyMap<string, ResolvedThumbnail> = new Map();

function pictureSourceKey(picture: Pick<SaidPicture, "url" | "pictureId">): string {
  return picture.pictureId ?? picture.url ?? "";
}

export function useKnownPictureThumbnails(
  owner: PictureOwner,
  ownerId: string,
  pictures: ReadonlyMap<string, Pick<SaidPicture, "url" | "pictureId">> | undefined,
): ReadonlyMap<string, string> {
  const acts = useHostActs();
  const client = useQueryClient();
  const accountId = useAccountId();
  const count = usePictureShownCount(PRODUCT_PICTURE_KIND.AGENT);
  const scope = useMemo((): PictureScope => ({ owner, ownerId }), [owner, ownerId]);
  const [resolved, setResolved] = useState<ReadonlyMap<string, ResolvedThumbnail>>(NO_RESOLVED);

  const known = useMemo((): ReadonlyMap<string, string> => {
    if (pictures === undefined || pictures.size === 0) return NO_THUMBNAILS;
    const found = new Map<string, string>();

    for (const [name, picture] of pictures) {
      const direct = localFileAddress(picture.url);

      if (direct !== undefined) {
        found.set(name, direct);
        continue;
      }

      if (picture.pictureId === undefined) continue;
      const uri = sourceUriOf(peekOf(client, acts, accountId, scope, picture.pictureId));

      if (uri === undefined) continue;
      const file = localFileAddress(uri) ?? knownPictureFile(uri);

      if (file !== undefined) found.set(name, file);
    }

    return found.size === 0 ? NO_THUMBNAILS : found;
  }, [pictures, client, acts, accountId, scope]);

  useEffect(() => {
    if (pictures === undefined || pictures.size === 0) {
      setResolved(NO_RESOLVED);

      return;
    }

    let live = true;

    const record = (name: string, source: string, file: string | undefined) => {
      if (!live || file === undefined) return;
      setResolved((held) => {
        const was = held.get(name);

        if (was?.source === source && was.file === file) return held;

        return new Map(held).set(name, { source, file });
      });
    };

    for (const [name, picture] of pictures) {
      if (known.has(name)) continue;
      const source = pictureSourceKey(picture);

      if (picture.url !== undefined && DATA_PICTURE.test(picture.url)) {
        void dataPictureFile(picture.pictureId ?? randomUUID(), picture.url).then((file) =>
          record(name, source, file),
        );
        continue;
      }

      const { pictureId } = picture;

      if (pictureId === undefined || accountId === undefined) continue;
      const peeked = sourceUriOf(peekOf(client, acts, accountId, scope, pictureId));

      if (peeked !== undefined && DATA_PICTURE.test(peeked)) {
        void dataPictureFile(pictureId, peeked).then((file) => record(name, source, file));
        continue;
      }

      const warm = peeked === undefined ? Promise.resolve(undefined) : warmPictureFile(peeked);

      void warm
        .then(
          (file) =>
            file ??
            pictureFile(acts, paramsOf(scope, pictureId), count).then((downloaded) =>
              DATA_PICTURE.test(downloaded) ? dataPictureFile(pictureId, downloaded) : downloaded,
            ),
        )
        .then((file) => record(name, source, file))
        .catch(() => undefined);
    }

    return () => {
      live = false;
    };
  }, [pictures, known, acts, client, accountId, scope, count]);

  return useMemo((): ReadonlyMap<string, string> => {
    if (pictures === undefined || pictures.size === 0) return NO_THUMBNAILS;

    if (resolved.size === 0) return known;
    const merged = new Map(known);

    for (const [name, entry] of resolved) {
      const picture = pictures.get(name);

      if (
        picture !== undefined &&
        entry.source === pictureSourceKey(picture) &&
        !merged.has(name)
      ) {
        merged.set(name, entry.file);
      }
    }

    return merged;
  }, [pictures, known, resolved]);
}
