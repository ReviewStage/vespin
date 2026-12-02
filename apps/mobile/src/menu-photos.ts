// menu-photos.ts -- a picture as the file expo-image keeps it in, which a system menu draws in a choice's glyph place: each member's sign-in picture, a workspace's photo, and a repository's owner's picture.

import { accountPictureAt, pinnedPictureUrl } from "@repo/features/account-picture";
import { repositoryOwnerPictureUrl } from "@repo/features/tasks-model";
import { MARK_SIZE, type MenuPhotoFile, menuPhotoFile } from "@repo/ui-native";
import { Image } from "expo-image";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppState, PixelRatio } from "react-native";
import type { PictureOf } from "./member-pictures.js";

/**
 * How long a photo stands before it's read again, in milliseconds: a day.
 * Note that a picture's address can stay the same when the member changes
 * their photo, as GitHub's does, so one kept for good would show the old face
 * until iOS cleared the app's caches.
 */
const PHOTO_LIFETIME = 24 * 60 * 60 * 1000;

/** The scheme a file the loader keeps is addressed by. */
const FILE_SCHEME = "file://";

/** The scheme of a photo whose bytes its address carries, as the host holds a workspace's. */
const DATA_SCHEME = "data:";

/** The query word a downloaded photo's address carries the day it is read on, so each day's read is a new one. */
const DAY_PARAMETER = "vespin-day";

/** How soon a photo whose read failed is tried again, in milliseconds: ten minutes, so a phone back online soon draws the new day's. */
const RETRY_AFTER = 10 * 60 * 1000;

/** A photo's file as a hook holds it: where it stands, and since when it counts as fresh. */
interface HeldPhoto {
  readonly uri: string;
  readonly at: number;
}

/** Whether a photo counted fresh since `at` is still within its lifetime. */
function freshSince(at: number | undefined): at is number {
  return at !== undefined && Date.now() - at < PHOTO_LIFETIME;
}

/**
 * The address a downloaded photo is read and kept under on the day `day`
 * days from today: its own with that day's number added, so expo-image keeps
 * one copy a day and reads the picture anew from the network the next day,
 * whatever its server's headers say. Note that GitHub's picture hosts, the
 * only ones a menu draws, ignore a query word they don't know.
 */
function dayAddress(address: string, day: number): string {
  const dated = new URL(address);
  dated.searchParams.set(DAY_PARAMETER, String(Math.floor(Date.now() / PHOTO_LIFETIME) + day));

  return dated.toString();
}

/** The file expo-image keeps under `key`; none where it keeps none, as for a key never read or a file iOS cleared. */
async function keptFile(key: string): Promise<string | undefined> {
  const path = await Image.getCachePathAsync(key);

  return path === null ? undefined : `${FILE_SCHEME}${path}`;
}

/**
 * The photo's file as expo-image keeps it: a `data:` address's picture
 * written into its cache under that address, and any other read once a day
 * and kept on disk (`dayAddress`). Where today's read fails, as offline, the
 * copy the loader still keeps of today's or yesterday's read stands in, tried
 * again soon (`RETRY_AFTER`); none where it keeps neither. Note that the
 * loader shares a download two menus ask for at once.
 */
async function keptPhoto(address: string): Promise<HeldPhoto | undefined> {
  // Note that the loader writes only a loaded image or a file into its cache, so a `data:` photo is loaded first.
  if (address.startsWith(DATA_SCHEME)) {
    await Image.writeToCacheAsync(await Image.loadAsync(address), address);
    const uri = await keptFile(address);

    return uri === undefined ? undefined : { uri, at: Date.now() };
  }

  const today = dayAddress(address, 0);
  const read = await Image.prefetch([today], { cachePolicy: "disk" }).catch(() => false);
  const uri = await keptFile(today);

  if (read && uri !== undefined) return { uri, at: Date.now() };
  const kept = uri ?? (await keptFile(dayAddress(address, -1)));

  return kept === undefined
    ? undefined
    : { uri: kept, at: Date.now() - PHOTO_LIFETIME + RETRY_AFTER };
}

/** A sign-in picture, asked for at `size` points in device pixels, a menu photo's where none is given; none for someone with no picture the app may draw. */
export function menuAddress(
  picture: string | undefined,
  size: number = MARK_SIZE.MENU_PHOTO,
): string | undefined {
  const pinned = pinnedPictureUrl(picture);

  return pinned === undefined ? undefined : accountPictureAt(pinned, size * PixelRatio.get());
}

/** A menu's pictures as files on this device: each address's file once written, and whether it is still on its way rather than failed. */
export interface MenuPictures {
  readonly fileOf: (address: string) => MenuPhotoFile | undefined;
  /** Whether the address's file is still being downloaded or written, so its choice shows nothing rather than its fallback meanwhile. */
  readonly coming: (address: string) => boolean;
}

/**
 * Each picture address's file on this device, for a menu that draws them,
 * and which of them are still on their way, as against failed. Note that a
 * system menu reads its images once, as it opens, so a photo still on its
 * way shows the next time the menu opens. A photo held past its lifetime is
 * read again as the app comes back to the front, since a picture can change
 * under the same address while a screen stays mounted.
 */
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
    // Note that a resume runs this again, so a photo past its lifetime is read again while the screen stays mounted.
    void resumes;

    for (const address of new Set(addresses)) {
      if (freshSince(files.get(address)?.at)) continue;

      // Note that a photo tried again is on its way again, not failed, so its choice shows nothing rather than its fallback until this try settles.
      setMissed((held) => {
        if (!held.has(address)) return held;
        const next = new Set(held);
        next.delete(address);

        return next;
      });

      // Note that a photo the loader keeps no copy of at all stands missed, so its choice draws its fallback.
      void keptPhoto(address)
        .catch(() => undefined)
        .then((photo) => {
          if (!live) return;

          if (photo !== undefined) {
            setFiles((held) => new Map(held).set(address, photo));

            return;
          }

          // Note that a file held before is let go too, since the loader no longer keeps it.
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

  // Note that the readers stand still while nothing landed, so a memo drawn from them does too.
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

/** Each picture address's file on this device, for a menu that draws them; none while one is still on its way, or failed (`useMenuPictures`). */
export function useMenuPictureFiles(
  addresses: readonly string[],
): (address: string) => MenuPhotoFile | undefined {
  return useMenuPictures(addresses).fileOf;
}

/** Each of `userIds`' pictures as a file on this device, for a menu that draws them, as `useMenuPictureFiles` holds them; none for a member with no picture. */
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

  // Note that the reader stands still while no photo landed, so a list memoized on it isn't built anew on every draw.
  return useCallback(
    (userId: string) => {
      const address = byUser.get(userId);

      return address === undefined ? undefined : fileOf(address);
    },
    [byUser, fileOf],
  );
}

/**
 * A repository's owner's picture, asked for at a menu photo's size in device
 * pixels. Note that it is GitHub's own address for an account's picture
 * (`repositoryOwnerPictureUrl`), which redirects to its avatar, so it is
 * sized here rather than through `menuAddress`, which takes only a picture
 * already on GitHub's avatar host and refused this one, drawing every
 * repository as its glyph.
 */
function repositoryMenuAddress(repository: string): string {
  const address = new URL(repositoryOwnerPictureUrl(repository));
  address.searchParams.set("size", String(Math.round(MARK_SIZE.MENU_PHOTO * PixelRatio.get())));

  return address.toString();
}

/** Each repository's owner's picture as a file on this device, by `owner/name`, for a menu that leads each repository with it, as `useMenuPictureFiles` holds them; none while it's on its way, or failed. */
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
