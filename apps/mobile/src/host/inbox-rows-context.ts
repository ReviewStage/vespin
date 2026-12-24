import type { InboxRowsSource } from "@repo/host/inbox-rows";
import { createContext, useContext } from "react";

export const InboxRowsContext = createContext<InboxRowsSource | undefined>(undefined);

export function useInboxRowsSource(): InboxRowsSource {
  const source = useContext(InboxRowsContext);

  if (source === undefined) throw new Error("A screen read the Inbox outside the host's provider.");

  return source;
}
