import { useRef } from "react";
import type { ShownError } from "../../reported-failure.js";
import { FieldError } from "../../shadcn/field.js";
import { useDisclosure } from "../../use-disclosure.js";
import type { Announce } from "../announcer/announcer.js";
import { ErrorWords } from "./error-words.js";
import { useAnnouncedWords } from "./use-announced-words.js";

export function ErrorLine({
  id,
  level,
  error,
}: {
  id?: string | undefined;
  level?: Announce | undefined;
  error?: ShownError | undefined;
}): React.JSX.Element {
  const words = useAnnouncedWords(level);
  const shown = useDisclosure(error !== undefined);
  const last = useRef(error);

  if (error !== undefined) last.current = error;
  const drawn = shown.mounted ? (error ?? last.current) : undefined;

  return (
    <FieldError
      id={id}
      ref={shown.ref}
      data-leaving={shown.leaving ? "true" : undefined}
      inert={shown.leaving}
    >
      {drawn === undefined ? null : <ErrorWords ref={words} error={drawn} />}
    </FieldError>
  );
}
