export const PICTURE_MEDIA = {
  IMAGE: "image",
  VIDEO: "video",
  AUDIO: "audio",
} as const;

export type PictureMedia = (typeof PICTURE_MEDIA)[keyof typeof PICTURE_MEDIA];

export const FACE_KIND_LOST = {
  AVATAR: "avatar",
  ATTACHMENT: "attachment",
} as const;

export type FaceKindLost = (typeof FACE_KIND_LOST)[keyof typeof FACE_KIND_LOST];

export const PICTURE_FAILURE = {
  NETWORK: "network",
  TIMEOUT: "timeout",
  UNAUTHORIZED: "unauthorized",
  NOT_FOUND: "not_found",
  HTTP_4XX: "http_4xx",
  HTTP_5XX: "http_5xx",
  DECODE: "decode",
  UNKNOWN: "unknown",
} as const;

export type PictureFailure = (typeof PICTURE_FAILURE)[keyof typeof PICTURE_FAILURE];

const ADDRESS = /\b(?:[a-z][a-z0-9+.-]*:\/\/|data:)\S+/giu;

const STATUS = /\bstatus code:? (\d{3})\b/iu;

const SAID: readonly (readonly [RegExp, PictureFailure])[] = [
  [/timed out/iu, PICTURE_FAILURE.TIMEOUT],
  [
    /offline|internet connection|network connection|connect to the server|hostname could not be found|secure connection/iu,
    PICTURE_FAILURE.NETWORK,
  ],
  [/permission to access|authentication required/iu, PICTURE_FAILURE.UNAUTHORIZED],
  [/not found on this server|no such file/iu, PICTURE_FAILURE.NOT_FOUND],
  [
    /decod|0 pixels|image data is nil|content type|mimetype|damaged|cannot open|svg document/iu,
    PICTURE_FAILURE.DECODE,
  ],
];

function statusFailure(status: number): PictureFailure {
  if (status === 401 || status === 403) return PICTURE_FAILURE.UNAUTHORIZED;

  if (status === 404 || status === 410) return PICTURE_FAILURE.NOT_FOUND;

  if (status >= 500) return PICTURE_FAILURE.HTTP_5XX;

  return status >= 400 ? PICTURE_FAILURE.HTTP_4XX : PICTURE_FAILURE.UNKNOWN;
}

export function pictureFailureOf(words: string | undefined): PictureFailure {
  if (words === undefined) return PICTURE_FAILURE.UNKNOWN;
  const said = words.replace(ADDRESS, " ");
  const status = STATUS.exec(said)?.[1];

  if (status !== undefined) return statusFailure(Number(status));

  return SAID.find(([pattern]) => pattern.test(said))?.[1] ?? PICTURE_FAILURE.UNKNOWN;
}
