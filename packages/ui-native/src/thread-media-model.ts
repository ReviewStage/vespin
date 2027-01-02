import { dayAndTimeText } from "@repo/features/time-format";
import { Predicate } from "effect";
import type { TitleMark } from "./bar-title-model.js";
import { isById, type PictureRef, peekPicture, pictureUri } from "./picture-ref-model.js";

export interface PicturePlace {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const NO_PLACE: PicturePlace = { x: 0, y: 0, width: 0, height: 0 };

export const VIEWED_KIND = { PICTURE: "picture", VIDEO: "video" } as const;

export type ViewedKind = (typeof VIEWED_KIND)[keyof typeof VIEWED_KIND];

const UNNAMED_PICTURE = "Picture";

export interface CommentedMedia {
  readonly id: string;
  readonly name: string;
}

export function commentedMedia(
  ref: PictureRef | null | undefined,
  name: string,
): CommentedMedia | undefined {
  return isById(ref) ? { id: ref.pictureId, name: name.trim() || UNNAMED_PICTURE } : undefined;
}

export interface ViewedPicture {
  readonly kind: ViewedKind;
  readonly source: string;
  readonly headers: Readonly<Record<string, string>> | undefined;
  readonly title: string;
  readonly subtitle: string | undefined;
  readonly caption: string | undefined;
  readonly startSeconds?: number | undefined;
  readonly mark?: TitleMark | undefined;
  readonly media?: CommentedMedia | undefined;
  readonly place: PicturePlace;
}

export type ListedPicture = Omit<ViewedPicture, "place" | "startSeconds">;

export interface PictureOrigin {
  readonly by?: string | undefined;
  readonly at?: number | undefined;
  readonly mark?: TitleMark | undefined;
}

export interface RowMedia {
  readonly kind: ViewedKind;
  readonly source: PictureRef | null | undefined;
  readonly name: string;
  readonly caption?: string | undefined;
  readonly by?: string | undefined;
}

export function originWords(
  origin: PictureOrigin | undefined,
  name: string,
): Pick<ViewedPicture, "title" | "subtitle"> {
  return {
    title: origin?.by ?? name,
    subtitle: origin?.at === undefined ? undefined : dayAndTimeText(origin.at),
  };
}

export function listedPictures(
  media: readonly RowMedia[],
  origin: PictureOrigin | undefined,
): readonly ListedPicture[] {
  return media.flatMap(({ kind, source: ref, name, caption, by }) => {
    const source = peekPicture(ref);

    if (source == null) return [];
    const called = name === "" ? UNNAMED_PICTURE : name;

    return [
      {
        kind,
        source: pictureUri(source),
        headers: Predicate.isString(source) ? undefined : source.headers,
        ...originWords(by === undefined ? origin : { ...origin, by }, called),
        caption: caption === "" ? undefined : caption,
        mark: origin?.mark,
        media: commentedMedia(ref, called),
      },
    ];
  });
}

export interface ThreadMediaRow {
  readonly key: string;
  readonly media: () => readonly ListedPicture[];
}

export interface MountedPicture {
  readonly row: string | undefined;
  readonly picture: ListedPicture;
  readonly place: PicturePlace;
}

interface ThreadPictures {
  readonly pictures: readonly ViewedPicture[];
  readonly index: number;
}

function inReadingOrder(mounted: readonly MountedPicture[]): readonly MountedPicture[] {
  return mounted.toSorted((a, b) => a.place.y - b.place.y || a.place.x - b.place.x);
}

export function threadPictures(
  rows: readonly ThreadMediaRow[] | undefined,
  mounted: readonly MountedPicture[],
  pressed: MountedPicture,
  startSeconds?: number | undefined,
): ThreadPictures {
  const drawn = inReadingOrder(mounted);

  const all: readonly Omit<MountedPicture, "row">[] =
    rows === undefined
      ? drawn
      : [
          ...drawn.filter(({ row }) => row === undefined),
          ...rows.flatMap((row): readonly Omit<MountedPicture, "row">[] => {
            const here = drawn.filter((each) => each.row === row.key);

            return here.length > 0
              ? here
              : row.media().map((picture) => ({ picture, place: NO_PLACE }));
          }),
        ];

  return {
    pictures: all.map((each) => ({
      ...each.picture,
      startSeconds: each === pressed ? startSeconds : undefined,
      place: each.place,
    })),
    index: all.indexOf(pressed),
  };
}
