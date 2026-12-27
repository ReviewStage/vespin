import type { CommentHolder } from "@repo/features/link-grammar";
import { createContext, useContext } from "react";
import type { EditAgents } from "./edit-ref.js";

export const SHOW_ON_IMAGE = "Show on image";

export interface MediaCommentsContextValue {
  readonly doors: {
    readonly agents: EditAgents | undefined;
    readonly me: string | undefined;
  };
}

const MediaCommentsContext = createContext<MediaCommentsContextValue | undefined>(undefined);

export const MediaCommentsProvider = MediaCommentsContext.Provider;

export function useMediaCommentsContext(): MediaCommentsContextValue | undefined {
  return useContext(MediaCommentsContext);
}

const PictureShownByContext = createContext<string | undefined>(undefined);

export const PictureShownByProvider = PictureShownByContext.Provider;

export function usePictureShownBy(): string | undefined {
  return useContext(PictureShownByContext);
}

const PictureCommentHolderContext = createContext<CommentHolder | undefined>(undefined);

export const PictureCommentHolderProvider = PictureCommentHolderContext.Provider;

export function usePictureCommentHolder(): CommentHolder | undefined {
  return useContext(PictureCommentHolderContext);
}
