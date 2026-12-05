import type { PagePlace } from "@repo/features/page-wire";
import type { CodeRef } from "@repo/features/task-wire";
import { useCallback, useRef, useState } from "react";
import type { MainTab, MainTabsControl } from "./use-main-tabs.js";
import type { FileReads, SidePanelControl, SidePanelTab } from "./use-side-panel.js";

export const COLUMN = {
  MAIN: "main",
  SIDE: "side",
} as const;

export type Column = (typeof COLUMN)[keyof typeof COLUMN];

export interface ColumnKeys {
  readonly column: Column;
  readonly ask: number;
}

export const TAB_PRESS = {
  PANEL: "panel",
  FILE: "file",
  COLUMN: "column",
} as const;

export type TabPressed =
  | {
      readonly kind: typeof TAB_PRESS.PANEL;
      readonly tab: SidePanelTab;
      readonly place?: PagePlace | undefined;
    }
  | {
      readonly kind: typeof TAB_PRESS.FILE;
      readonly ref: CodeRef;
      readonly commit?: string | undefined;
      readonly reads?: FileReads | undefined;
    }
  | { readonly kind: typeof TAB_PRESS.COLUMN; readonly tab: MainTab };

export interface TabPressDoors {
  readonly sidePanel: Pick<
    SidePanelControl,
    "fullScreen" | "onToggleFullScreen" | "onOpen" | "onOpenFile"
  >;
  readonly mainTabs: Pick<MainTabsControl, "onChoose">;
  readonly onKeys: (column: Column) => void;
}

export function pressTab(doors: TabPressDoors, pressed: TabPressed): void {
  const { sidePanel, onKeys } = doors;

  switch (pressed.kind) {
    case TAB_PRESS.PANEL:
      sidePanel.onOpen(pressed.tab, pressed.place);
      onKeys(COLUMN.SIDE);

      return;
    case TAB_PRESS.FILE:
      sidePanel.onOpenFile(pressed.ref, pressed.commit, pressed.reads);
      onKeys(COLUMN.SIDE);

      return;
    case TAB_PRESS.COLUMN:
      if (sidePanel.fullScreen) sidePanel.onToggleFullScreen();
      doors.mainTabs.onChoose(pressed.tab);
      onKeys(COLUMN.MAIN);

      return;
  }
}

export interface ColumnKeysAsk {
  readonly keys: ColumnKeys | undefined;
  readonly onKeys: (column: Column) => void;
  readonly takeKeys: (ask: number) => boolean;
}

export function useColumnKeys(): ColumnKeysAsk {
  const [keys, setKeys] = useState<ColumnKeys | undefined>(undefined);
  const asks = useRef(0);
  const taken = useRef(0);

  const onKeys = useCallback((column: Column) => {
    asks.current += 1;
    setKeys({ column, ask: asks.current });
  }, []);

  const takeKeys = useCallback((ask: number) => {
    if (ask <= taken.current) return false;
    taken.current = ask;

    return true;
  }, []);

  return { keys, onKeys, takeKeys };
}
