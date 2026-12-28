export const FACE_KIND = {
  PERSON: "person",
  APP: "app",
} as const;

export type FaceKind = (typeof FACE_KIND)[keyof typeof FACE_KIND];
