import { createContext, type ReactNode, useContext } from "react";

const MenusWaitContext = createContext(false);

export function MenusWait({
  waiting,
  children,
}: {
  readonly waiting: boolean;
  readonly children: ReactNode;
}) {
  return <MenusWaitContext value={waiting}>{children}</MenusWaitContext>;
}

export function useMenuItems(): <Item>(items: readonly Item[]) => readonly Item[] {
  const waiting = useContext(MenusWaitContext);

  return (items) => (waiting ? items.slice(0, 1) : items);
}
