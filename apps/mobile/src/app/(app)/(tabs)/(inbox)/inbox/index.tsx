import { INBOX_VIEW } from "@repo/settings/inbox-view";
import { InboxFocus } from "../../../../../screens/inbox-focus.js";
import { InboxListScreen, type InboxViewScreens } from "../../../../../screens/inbox-screens.js";

export { ScreenBoundary as ErrorBoundary } from "../../../../../screen-boundary.js";

const VIEWS: InboxViewScreens = { [INBOX_VIEW.FOCUS]: InboxFocus };

export default function InboxScreen() {
  return <InboxListScreen views={VIEWS} />;
}
