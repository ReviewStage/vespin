// ask-note.tsx -- the line under a box whose last send did not go, saying why, a module of its own so a surface that draws only the note, such as the share sheet's page, never loads the ask card's markdown.

import { useAnnounced } from "./accessibility.js";
import { ProblemLine } from "./problem-line.js";

const ASK_NOTE_ID = "ask-note";

/** What the box's last send said where it did not go, under the ask: what the answer lacks, or the refusal, as every refusal stands (`ProblemLine`), never red words. */
export function AskNote({ words }: { readonly words: string }) {
  // Note that a note stands because a send did not go, so VoiceOver is told it at once, rather than the reader finding it only by walking the screen.
  useAnnounced(words, true);

  return <ProblemLine text={words} id={ASK_NOTE_ID} />;
}
