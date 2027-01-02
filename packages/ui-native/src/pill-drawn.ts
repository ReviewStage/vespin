import { readerZone } from "@repo/features/date-mention";
import type { Pill } from "@repo/features/pill-words";
import { useCallback, useMemo } from "react";
import { useColorScheme } from "react-native";
import { useChipMarkOf } from "./chip-marks-held.js";
import { useChipNames } from "./chip-names.js";
import { keptItems, useKept } from "./kept.js";
import { useLinkStandings } from "./link-standings.js";
import type { NativePill } from "./pill-field-native.js";
import { nativePillLook, type PillStill, pillGithubPages, pillMachine } from "./pill-look.js";
import { toneColor, useColors } from "./tokens/colors.js";

export type DrawnPillOf = (pill: Pill, still?: PillStill | undefined) => NativePill;

function useMachineMarksRead(pills: readonly Pill[], repository: string | null): void {
  const machine = useMemo(
    () => pillMachine(pills, { repository, now: 0, zone: "UTC" }),
    [pills, repository],
  );

  useChipNames(machine, undefined);
}

export function useDrawnPill(pills: readonly Pill[], repository: string | null): DrawnPillOf {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const markOf = useChipMarkOf();

  const pages = useMemo(
    () => pillGithubPages(pills, { repository, now: 0, zone: "UTC" }),
    [pills, repository],
  );

  useMachineMarksRead(pills, repository);

  const linkStanding = useLinkStandings(useKept(pages, keptItems));

  return useCallback(
    (pill, still) =>
      nativePillLook(
        pill,
        {
          repository,
          now: Date.now(),
          get zone() {
            return readerZone();
          },
        },
        (tone) => toneColor(colors, tone),
        dark,
        markOf,
        linkStanding,
        still,
      ),
    [repository, colors, dark, markOf, linkStanding],
  );
}
