import {
  type NewTaskDraft,
  type NewTaskDrafts,
  newTaskDraftsSchema,
  withNewTaskDraft,
  withoutNewTaskDraft,
} from "@repo/features/new-task-draft-model";
import { Option, Schema } from "effect";
import { useEffect, useRef } from "react";
import { Settings } from "react-native";
import type { HeldPicture } from "./use-attached-pictures.js";

const DRAFTS_KEY = "newTaskDrafts";

let held: NewTaskDrafts = Option.getOrElse(
  Schema.decodeUnknownOption(newTaskDraftsSchema)(Settings.get(DRAFTS_KEY)),
  (): NewTaskDrafts => ({}),
);

const heldPictures = new Map<string, readonly HeldPicture[]>();

function keep(next: NewTaskDrafts): void {
  if (next === held) return;

  held = next;
  Settings.set({ [DRAFTS_KEY]: next });
}

export function savedNewTaskDraft(workspaceId: string): NewTaskDraft | undefined {
  return held[workspaceId];
}

export function saveNewTaskDraft(workspaceId: string, draft: NewTaskDraft): void {
  keep(withNewTaskDraft(held, workspaceId, draft));
}

export function newTaskPictures(workspaceId: string): readonly HeldPicture[] {
  return heldPictures.get(workspaceId) ?? [];
}

export function holdNewTaskPictures(workspaceId: string, pictures: readonly HeldPicture[]): void {
  if (pictures.length === 0) heldPictures.delete(workspaceId);
  else heldPictures.set(workspaceId, pictures);
}

export function forgetNewTaskDraft(workspaceId: string): void {
  keep(withoutNewTaskDraft(held, workspaceId));
}

export function useNewTaskDraftsSignOut(signedIn: boolean): void {
  const wasSignedIn = useRef(signedIn);

  useEffect(() => {
    if (wasSignedIn.current && !signedIn) {
      heldPictures.clear();

      if (Object.keys(held).length > 0) keep({});
    }

    wasSignedIn.current = signedIn;
  }, [signedIn]);
}
