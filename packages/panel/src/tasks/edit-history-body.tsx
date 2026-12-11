import { VERSION_CHANGE } from "@repo/features/description-version-change";
import { versionDiff } from "@repo/features/description-version-diff";
import { EDIT_HISTORY_VIEW, type EditHistoryBody } from "@repo/ui";
import { type ReactNode, useMemo } from "react";
import { MarkdownMessage } from "../markdown-message.js";
import { useOpenLink } from "./use-open-link.js";

const CHANGE_CLASS = {
  [VERSION_CHANGE.SAME]: "",
  [VERSION_CHANGE.ADDED]: " version-added",
  [VERSION_CHANGE.REMOVED]: " version-removed",
  [VERSION_CHANGE.CHANGED]: " version-changed",
} as const;

export function EditHistoryMarkdown({
  version,
  previous,
  view,
}: EditHistoryBody): React.JSX.Element {
  const openLink = useOpenLink();

  const diff = useMemo(
    () =>
      versionDiff(
        view === EDIT_HISTORY_VIEW.DIFF && previous !== undefined
          ? { body: previous.text, assumptions: [] }
          : null,
        { body: version.text, assumptions: [] },
      ),
    [version.text, previous?.text, view],
  );

  return (
    <div className="ui-edit-history-body ui-edit-history-diff description-body flex flex-col gap-block-gap">
      {diff.units.map((unit, at) => (
        <MarkdownMessage
          key={at}
          words={unit.words}
          className={`description-unit${CHANGE_CLASS[unit.change]}`}
          edit={unit.marks.length === 0 ? undefined : { marks: unit.marks }}
          link={null}
          openLink={openLink}
          diagrams
        />
      ))}
    </div>
  );
}

export function renderEditHistoryMarkdown(body: EditHistoryBody): ReactNode {
  return <EditHistoryMarkdown {...body} />;
}
