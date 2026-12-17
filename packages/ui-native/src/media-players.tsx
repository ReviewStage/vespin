import { createContext, type ReactNode, useContext } from "react";

export const MEDIA_PLAYERS = {
  PLAY: "play",
  STILL: "still",
} as const;

export type MediaPlayers = (typeof MEDIA_PLAYERS)[keyof typeof MEDIA_PLAYERS];

const MediaPlayersContext = createContext<MediaPlayers>(MEDIA_PLAYERS.PLAY);

export function MediaPlayersProvider({
  players,
  children,
}: {
  readonly players: MediaPlayers;
  readonly children: ReactNode;
}) {
  return <MediaPlayersContext value={players}>{children}</MediaPlayersContext>;
}

export function useMediaPlayers(): MediaPlayers {
  return useContext(MediaPlayersContext);
}
