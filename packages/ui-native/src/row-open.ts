import { createContext } from "react";

export const RowOpenContext = createContext<((id: string) => void) | undefined>(undefined);

export const RowPickContext = createContext<(() => void) | undefined>(undefined);

export const RowSelectedContext = createContext<string | undefined>(undefined);

export const RowSidebarPickedContext = createContext<string | undefined>(undefined);

export const RowPickedContext = createContext<ReadonlySet<string> | undefined>(undefined);

export const RowSystemLookContext = createContext(false);

export const RowApartContext = createContext(false);

export const RowGroupedContext = createContext(false);

export const RowSearchedContext = createContext<readonly string[]>([]);

export const RowChoosingContext = createContext(false);

export const RowLiftGroundContext = createContext<string | undefined>(undefined);

export const RowWidthContext = createContext(0);

export const InRowListContext = createContext(false);

export interface RowListScroll {
  readonly watch: (heard: (scrolled: number) => void) => () => void;
}

export const RowListScrollContext = createContext<RowListScroll | undefined>(undefined);
