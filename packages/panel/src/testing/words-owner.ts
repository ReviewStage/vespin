import { act } from "react";
import { useDescriptionWordsOwner } from "../tasks/use-description-editing.js";
import { signedInAs } from "./app-state.js";
import { writeAppState } from "./copy-feedback.js";

const PASSERBY = {
  id: "user-passerby",
  email: "passerby@example.com",
  name: "Passerby",
} as const;

export function WordsOwner(): null {
  useDescriptionWordsOwner();

  return null;
}

export async function letGoOfWords(): Promise<void> {
  await act(async () => writeAppState(signedInAs(PASSERBY)));
}
