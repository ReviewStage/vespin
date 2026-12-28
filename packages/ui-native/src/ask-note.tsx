import { useAnnounced } from "./accessibility.js";
import { ProblemLine } from "./problem-line.js";

export const ASK_NOTE_ID = "ask-note";

export function AskNote({ words }: { readonly words: string }) {
  useAnnounced(words, true);

  return <ProblemLine text={words} id={ASK_NOTE_ID} />;
}
