import {
  PICTURE_MEDIA,
  type PictureFailure,
  type PictureMedia,
  pictureFailureOf,
} from "@repo/features/picture-failure";
import { Predicate } from "effect";
import { Image, type ImageSource } from "expo-image";
import {
  type ComponentRef,
  createContext,
  type ReactNode,
  type Ref,
  useContext,
  useMemo,
  useRef,
} from "react";
import { type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";
import {
  isById,
  type PictureRef,
  type PictureSource,
  pictureUri,
  type RemotePicture,
} from "./picture-ref-model.js";

export {
  type PictureById,
  type PictureRef,
  type PictureSource,
  peekPicture,
  pictureUri,
  type RemotePicture,
} from "./picture-ref-model.js";

export const PICTURE_CACHE = {
  NONE: "none",
  DISK: "disk",
  MEMORY: "memory",
} as const;

export type PictureCache = (typeof PICTURE_CACHE)[keyof typeof PICTURE_CACHE];

export interface PictureEvents {
  readonly shown: (uri: string, cache: PictureCache, loadedAt?: number) => void;
  readonly failed: (uri: string) => void;
  readonly lost: (uri: string, media: PictureMedia, failure: PictureFailure) => void;
}

const PictureEventsDoor = createContext<PictureEvents | undefined>(undefined);

const DATA_ADDRESS = "data:";

function loaderSource(uri: string, headers: RemotePicture["headers"]): ImageSource {
  return headers === undefined ? { uri } : { uri, headers: { ...headers } };
}

export function PictureEventsProvider({
  events,
  children,
}: {
  readonly events: PictureEvents;
  readonly children: ReactNode;
}) {
  return <PictureEventsDoor.Provider value={events}>{children}</PictureEventsDoor.Provider>;
}

export function usePictureEvents(): PictureEvents | undefined {
  return useContext(PictureEventsDoor);
}

export const PICTURE_FIT = {
  COVER: "cover",
  CONTAIN: "contain",
} as const;

export type PictureFit = (typeof PICTURE_FIT)[keyof typeof PICTURE_FIT];

const styles = StyleSheet.create({
  box: { overflow: "hidden" },
});

export function LoaderImage({
  source,
  fit,
  style,
  drawn,
  onSize,
}: {
  readonly source: PictureSource;
  readonly fit: PictureFit;
  readonly style: StyleProp<ViewStyle>;
  readonly drawn?: Ref<ComponentRef<typeof View>> | undefined;
  readonly onSize?: ((width: number, height: number) => void) | undefined;
}) {
  const events = usePictureEvents();
  const uri = pictureUri(source);
  const headers = Predicate.isString(source) ? undefined : source.headers;
  const loading = useMemo(() => loaderSource(uri, headers), [uri, headers]);

  const loaded = useRef<{ readonly cache: PictureCache; readonly at: number } | undefined>(
    undefined,
  );

  return (
    <View ref={drawn} collapsable={false} style={[styles.box, style]}>
      <Image
        source={loading}
        cachePolicy={uri.startsWith(DATA_ADDRESS) ? "memory" : "memory-disk"}
        recyclingKey={uri}
        contentFit={fit}
        style={StyleSheet.absoluteFill}
        onLoad={(event) => {
          onSize?.(event.source.width, event.source.height);
          loaded.current = { cache: event.cacheType, at: performance.now() };
        }}
        onDisplay={() => {
          const read = loaded.current;

          if (read !== undefined) events?.shown(uri, read.cache, read.at);
        }}
        onError={({ error }) => {
          events?.lost(uri, PICTURE_MEDIA.IMAGE, pictureFailureOf(error));
          events?.failed(uri);
        }}
        accessible={false}
      />
    </View>
  );
}

export type UsePictureById = (pictureId: string | undefined) => PictureSource | null | undefined;

const PictureByIdDoor = createContext<UsePictureById>(() => undefined);

export function PictureByIdProvider({
  use,
  children,
}: {
  readonly use: UsePictureById;
  readonly children: ReactNode;
}) {
  return <PictureByIdDoor.Provider value={use}>{children}</PictureByIdDoor.Provider>;
}

export function usePictureRef(
  ref: PictureRef | null | undefined,
): PictureSource | null | undefined {
  const useById = useContext(PictureByIdDoor);
  const read = useById(isById(ref) ? ref.pictureId : undefined);

  return isById(ref) ? read : ref;
}
