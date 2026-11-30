/**
 * manager-face-characters.ts -- each React Kawaii character a Manager's face may be, and the square of Kawaii's 240 box its body fills in every mood.
 *
 * Kawaii leaves a wide margin round each character, which would shrink a
 * face to half its seat, so each is drawn in its own square cut, measured to
 * its body in every mood: the window's face (`manager-face.tsx`) and the
 * picture Slack shows on a Manager's post (`manager-face-picture.tsx`) alike.
 */

import { MANAGER_FACE_CHARACTER, type ManagerFaceCharacter } from "@repo/features/manager-face";
import { Backpack, Cat, Ghost, type KawaiiProps, Mug, Planet, SpeechBubble } from "react-kawaii";

/** Each character's drawing, and the square of Kawaii's 240 box its body fills in every mood. */
export const MANAGER_FACE_CHARACTER_DRAWING = {
  [MANAGER_FACE_CHARACTER.GHOST]: { Drawing: Ghost, viewBox: "39 39 162 162" },
  [MANAGER_FACE_CHARACTER.PLANET]: { Drawing: Planet, viewBox: "51 51 138 138" },
  [MANAGER_FACE_CHARACTER.CAT]: { Drawing: Cat, viewBox: "32 32 176 176" },
  [MANAGER_FACE_CHARACTER.BACKPACK]: { Drawing: Backpack, viewBox: "34 34 171 171" },
  [MANAGER_FACE_CHARACTER.MUG]: { Drawing: Mug, viewBox: "33 48 145 145" },
  [MANAGER_FACE_CHARACTER.SPEECH_BUBBLE]: { Drawing: SpeechBubble, viewBox: "38 48 164 164" },
} as const satisfies Record<
  ManagerFaceCharacter,
  { Drawing: React.FunctionComponent<KawaiiProps>; viewBox: string }
>;
