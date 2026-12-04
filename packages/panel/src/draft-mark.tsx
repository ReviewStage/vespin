import { DraftMark, NotDeliveredMark } from "@repo/ui";

export function leftMark(failed: boolean, drafted: boolean): React.JSX.Element | null {
  if (failed) return <NotDeliveredMark />;

  return drafted ? <DraftMark /> : null;
}
