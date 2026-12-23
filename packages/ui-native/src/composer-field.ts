import { useState } from "react";
import { wordsHandedBack } from "./composer-model.js";

export function useComposerField(send: (body: string) => Promise<boolean>, busy: boolean) {
  const [words, setWords] = useState("");

  return {
    words,
    onWords: setWords,
    sendable: words.trim() !== "" && !busy,
    onSend: (typed: string) => {
      const body = typed.trim();

      if (body === "" || busy) return false;
      void send(body).then((went) => {
        if (!went) setWords((now) => wordsHandedBack(typed, now));
      });

      return true;
    },
  };
}
