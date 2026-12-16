import { Predicate } from "effect";
import { Image, type ImageSource } from "expo-image";
import {
  type ComponentRef,
  createContext,
  type ReactNode,
  type Ref,
  useContext,
  useRef,
} from "react";
import { type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";

export type RemotePicture = {
  readonly uri: string;
  readonly headers?: Readonly<Record<string, string>> | undefined;
};

export type PictureSource = string | RemotePicture;

export const PICTURE_CACHE = {
  NONE: "none",
  DISK: "disk",
  MEMORY: "memory",
} as const;

export type PictureCache = (typeof PICTURE_CACHE)[keyof typeof PICTURE_CACHE];

export interface PictureEvents {
  readonly shown: (uri: string, cache: PictureCache, loadedAt?: number) => void;
  readonly failed: (uri: string) => void;
}

const PictureEventsDoor = createContext<PictureEvents | undefined>(undefined);

const DATA_ADDRESS = "data:";

export function inlinePicture(address: string): boolean {
  return address.startsWith(DATA_ADDRESS);
}

export function pictureUri(source: PictureSource): string {
  return Predicate.isString(source) ? source : source.uri;
}

function loaderSource(source: PictureSource): ImageSource {
  if (Predicate.isString(source)) return { uri: source };

  return source.headers === undefined
    ? { uri: source.uri }
    : { uri: source.uri, headers: { ...source.headers } };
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

  const loaded = useRef<{ readonly cache: PictureCache; readonly at: number } | undefined>(
    undefined,
  );

  return (
    <View ref={drawn} collapsable={false} style={[styles.box, style]}>
      <Image
        source={loaderSource(source)}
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
        onError={() => events?.failed(uri)}
        accessible={false}
      />
    </View>
  );
}

export type PictureById = {
  readonly pictureId: string;
  readonly peek: () => PictureSource | null | undefined;
};

export type PictureRef = PictureSource | PictureById;

export type UsePictureById = (pictureId: string | undefined) => PictureSource | null | undefined;

const PictureByIdDoor = createContext<UsePictureById>(() => undefined);

function isById(ref: PictureRef | null | undefined): ref is PictureById {
  return ref != null && !Predicate.isString(ref) && "pictureId" in ref;
}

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

export function pictureAddress(ref: PictureRef | null | undefined): string | undefined {
  if (ref == null) return undefined;

  return isById(ref) ? ref.pictureId : pictureUri(ref);
}

export function peekPicture(ref: PictureRef | null | undefined): PictureSource | null | undefined {
  return isById(ref) ? ref.peek() : ref;
}
