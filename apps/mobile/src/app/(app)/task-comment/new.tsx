// new.tsx -- a new comment thread in the comment sheet, on words of a task's description or on a page an agent showed, whole or the words selected in it, with its comment field.

import { NewCommentScreen } from "../../../screens/comment-screens.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function NewCommentRoute() {
  return <NewCommentScreen />;
}
