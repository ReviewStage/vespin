import { type LinkWorkspaceAround, linkWorkspaceId } from "@repo/features/link-standing-model";
import { createContext, useContext } from "react";
import { useChosenWorkspaceId } from "../member-pictures.js";

export const LinkWorkspaceContext = createContext<LinkWorkspaceAround | undefined>(undefined);

export function useLinkWorkspaceId(): string | undefined {
  return linkWorkspaceId(useContext(LinkWorkspaceContext), useChosenWorkspaceId());
}
