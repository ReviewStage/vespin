import { MANAGER_FACE_CHARACTER, type ManagerFaceCharacter } from "@repo/features/manager-face";
import { Backpack, Cat, Ghost, type KawaiiProps, Mug, Planet, SpeechBubble } from "react-kawaii";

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
