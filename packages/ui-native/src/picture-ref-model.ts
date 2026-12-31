import { Predicate } from "effect";

export type RemotePicture = {
  readonly uri: string;
  readonly headers?: Readonly<Record<string, string>> | undefined;
};

export type PictureSource = string | RemotePicture;

export type PictureById = {
  readonly pictureId: string;
  readonly peek: () => PictureSource | null | undefined;
};

export type PictureRef = PictureSource | PictureById;

export function pictureUri(source: PictureSource): string {
  return Predicate.isString(source) ? source : source.uri;
}

export function isById(ref: PictureRef | null | undefined): ref is PictureById {
  return ref != null && !Predicate.isString(ref) && "pictureId" in ref;
}

export function peekPicture(ref: PictureRef | null | undefined): PictureSource | null | undefined {
  return isById(ref) ? ref.peek() : ref;
}
