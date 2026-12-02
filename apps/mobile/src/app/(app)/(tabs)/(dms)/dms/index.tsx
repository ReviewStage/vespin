// index.tsx -- the DMs list: the chosen workspace's Managers and the reader's agents, one conversation each, read from the host's document.

import { DmsListScreen } from "../../../../../screens/dms-screens.js";

export { ScreenBoundary as ErrorBoundary } from "../../../../../screen-boundary.js";

export default function DmsScreen() {
  return <DmsListScreen />;
}
