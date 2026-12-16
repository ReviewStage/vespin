import { accountPictureAt, pinnedPictureUrl } from "@repo/features/account-picture";
import { repositoryOwnerPictureUrl } from "@repo/features/tasks-model";
import { heldPicture, MARK_SIZE, type MenuPhotoFile, menuPhotoFile } from "@repo/ui-native";
import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import { Image } from "expo-image";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppState, PixelRatio } from "react-native";
import { cachedPicture } from "./cached-media.js";
import type { PictureOf } from "./member-pictures.js";

const PHOTO_LIFETIME = 24 * 60 * 60 * 1000;

const FILE_SCHEME = "file://";

const DATA_SCHEME = "data:";

const DAY_PARAMETER = "vespin-day";

const DATA_PHOTO_PREFIX = "menu-photo";

const RETRY_AFTER = 10 * 60 * 1000;

interface HeldPhoto {
  readonly uri: string;
  readonly at: number;
}

function freshSince(at: number | undefined): at is number {
  return at !== undefined && Date.now() - at < PHOTO_LIFETIME;
}

function dayAddress(address: string, day: number): string {
  const dated = new URL(address);
  dated.searchParams.set(DAY_PARAMETER, String(Math.floor(Date.now() / PHOTO_LIFETIME) + day));

  return dated.toString();
}

async function keptFile(key: string): Promise<string | undefined> {
  const path = await Image.getCachePathAsync(key);

  return path === null ? undefined : `${FILE_SCHEME}${path}`;
}

async function keptDataPhoto(address: string): Promise<HeldPhoto | undefined> {
  const held = heldPicture(address);

  if (held === undefined) return undefined;
  const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, address);
  const uri = await cachedPicture(DATA_PHOTO_PREFIX, digest, held.mediaType, held.base64);

  return uri === undefined ? undefined : { uri, at: Date.now() };
}

async function keptPhoto(address: string): Promise<HeldPhoto | undefined> {
  if (address.startsWith(DATA_SCHEME)) return keptDataPhoto(address);

  const today = dayAddress(address, 0);
  const read = await Image.prefetch([today], { cachePolicy: "disk" }).catch(() => false);
  const uri = await keptFile(today);

  if (read && uri !== undefined) return { uri, at: Date.now() };
  const kept = uri ?? (await keptFile(dayAddress(address, -1)));

  return kept === undefined
    ? undefined
    : { uri: kept, at: Date.now() - PHOTO_LIFETIME + RETRY_AFTER };
}

export function menuAddress(
  picture: string | undefined,
  size: number = MARK_SIZE.MENU_PHOTO,
): string | undefined {
  const pinned = pinnedPictureUrl(picture);

  return pinned === undefined ? undefined : accountPictureAt(pinned, size * PixelRatio.get());
}

export interface MenuPictures {
  readonly fileOf: (address: string) => MenuPhotoFile | undefined;
  readonly coming: (address: string) => boolean;
}

export function useMenuPictures(addresses: readonly string[]): MenuPictures {
  const [files, setFiles] = useState<ReadonlyMap<string, HeldPhoto>>(new Map());
  const [missed, setMissed] = useState<ReadonlySet<string>>(new Set());
  const [resumes, setResumes] = useState(0);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") setResumes((count) => count + 1);
    });

    return () => subscription.remove();
  }, []);

  useEffect(() => {
    let live = true;
    void resumes;

    for (const address of new Set(addresses)) {
      if (freshSince(files.get(address)?.at)) continue;

      setMissed((held) => {
        if (!held.has(address)) return held;
        const next = new Set(held);
        next.delete(address);

        return next;
      });

      void keptPhoto(address)
        .catch(() => undefined)
        .then((photo) => {
          if (!live) return;

          if (photo !== undefined) {
            setFiles((held) => new Map(held).set(address, photo));

            return;
          }

          setMissed((held) => new Set(held).add(address));
          setFiles((held) => {
            if (!held.has(address)) return held;
            const next = new Map(held);
            next.delete(address);

            return next;
          });
        });
    }

    return () => {
      live = false;
    };
  }, [addresses, files, resumes]);

  return useMemo(
    () => ({
      fileOf: (address: string) => {
        const uri = files.get(address)?.uri;

        return uri === undefined ? undefined : menuPhotoFile(uri);
      },
      coming: (address: string) => !files.has(address) && !missed.has(address),
    }),
    [files, missed],
  );
}

export function useMenuPictureFiles(
  addresses: readonly string[],
): (address: string) => MenuPhotoFile | undefined {
  return useMenuPictures(addresses).fileOf;
}

export function useMenuPhotos(
  pictureOf: PictureOf,
  userIds: readonly string[],
): (userId: string) => MenuPhotoFile | undefined {
  const byUser = useMemo(() => {
    const addresses = new Map<string, string>();

    for (const userId of userIds) {
      const address = menuAddress(pictureOf(userId));

      if (address !== undefined) addresses.set(userId, address);
    }

    return addresses;
  }, [pictureOf, userIds]);

  const addresses = useMemo(() => [...byUser.values()], [byUser]);
  const fileOf = useMenuPictureFiles(addresses);

  return useCallback(
    (userId: string) => {
      const address = byUser.get(userId);

      return address === undefined ? undefined : fileOf(address);
    },
    [byUser, fileOf],
  );
}

function repositoryMenuAddress(repository: string): string {
  const address = new URL(repositoryOwnerPictureUrl(repository));
  address.searchParams.set("size", String(Math.round(MARK_SIZE.MENU_PHOTO * PixelRatio.get())));

  return address.toString();
}

export function useMenuRepositoryPictures(
  repositories: readonly string[],
): (repository: string) => MenuPhotoFile | undefined {
  const byRepository = useMemo(() => {
    const addresses = new Map<string, string>();

    for (const repository of repositories)
      addresses.set(repository, repositoryMenuAddress(repository));

    return addresses;
  }, [repositories]);

  const addresses = useMemo(() => [...byRepository.values()], [byRepository]);
  const fileOf = useMenuPictureFiles(addresses);

  return useCallback(
    (repository: string) => {
      const address = byRepository.get(repository);

      return address === undefined ? undefined : fileOf(address);
    },
    [byRepository, fileOf],
  );
}
