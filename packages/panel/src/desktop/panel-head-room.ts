import { createContext } from "react";

export type ClaimPanelHeadRoom = (room: HTMLElement | null) => void;

export const PanelHeadRoomContext = createContext<ClaimPanelHeadRoom | undefined>(undefined);
