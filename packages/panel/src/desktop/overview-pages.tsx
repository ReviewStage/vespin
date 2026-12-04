import { LINK_DESTINATION } from "@repo/features/link-grammar";
import type { PageLine, TaskPagePlace } from "@repo/features/page-wire";
import { TERM } from "@repo/features/words";
import { GROUP_HEADING, GROUP_LOOK, GroupHeader, type SelectionAct, TaskRows } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { opensTabs } from "../app-platform.js";
import { useCoarsePointer } from "../coarse-pointer.js";
import { useCopyToast } from "../copy-feedback.js";
import { useLinkItems, useOpenInTab, usePlaceLink } from "../copy-link-item.js";
import { PAGE_ROW_CELLS, PageListRow } from "./page-list-row.js";
import { useChosen, useChosenOf } from "./tasks-selection.js";

const PAGES_LIST = "Pages";

const LINKS_COPY = { LABEL: "Copy links", COPIED: "Links copied" } as const;

const OPEN_IN_TABS = "Open in new tabs";

export function OverviewPages({
  pages,
  place,
  shown,
  onOpenPage,
}: {
  pages: readonly PageLine[] | undefined;
  place: TaskPagePlace;
  shown: boolean;
  onOpenPage: (pageId: string) => void;
}): React.JSX.Element | null {
  const listed = pages ?? [];
  const more = !useCoarsePointer();
  const linkItemsOf = useLinkItems();
  const openInTabOf = useOpenInTab();
  const linkOf = usePlaceLink();
  const copy = useCopyToast();

  const { regionId, selected, setChosen, onClear } = useChosen(
    new Set(listed.map((page) => page.id)),
  );

  const placeOf = (pageId: string) =>
    ({ kind: LINK_DESTINATION.PAGE, taskId: place.taskId, pageId }) as const;

  const chosenPages = () => listed.filter((page) => selected.has(page.id));

  const openAll: SelectionAct[] = opensTabs()
    ? [
        {
          label: OPEN_IN_TABS,
          icon: <GLYPH.OPEN_EXTERNALLY />,
          onAct: () => {
            for (const page of chosenPages()) openInTabOf(placeOf(page.id))?.();
            onClear();
          },
        },
      ]
    : [];

  const acts: SelectionAct[] = [
    ...openAll,
    {
      label: LINKS_COPY.LABEL,
      icon: <GLYPH.LINK />,
      onAct: () => {
        const links = chosenPages().flatMap((page) => {
          const link = linkOf(placeOf(page.id));

          return link === undefined ? [] : [link];
        });

        if (links.length > 0) copy(links.join("\n"), LINKS_COPY.COPIED);
        onClear();
      },
    },
  ];

  const chosenOf = useChosenOf(selected, TERM.PAGE, acts);

  if (listed.length === 0) return null;

  return (
    <div className="overview-pages -mx-row-inset mb-block-gap">
      <ReplayUnmask>
        <GroupHeader
          heading={GROUP_HEADING.NONE}
          label={PAGES_LIST}
          look={GROUP_LOOK.SECTION}
          count={{
            value: listed.length,
            noun: listed.length === 1 ? TERM.PAGE.one : TERM.PAGE.many,
          }}
          fold={{ defaultOpen: true }}
        >
          <TaskRows
            id={regionId}
            label={PAGES_LIST}
            cells={PAGE_ROW_CELLS}
            more={more}
            selection={{ selected, onChange: setChosen }}
          >
            {listed.map((page) => (
              <PageListRow
                key={page.id}
                page={page}
                place={place}
                links={linkItemsOf(placeOf(page.id))}
                shown={shown}
                chosen={chosenOf(page.id)}
                more={more}
                onOpen={() => onOpenPage(page.id)}
                onOpenInTab={openInTabOf(placeOf(page.id))}
              />
            ))}
          </TaskRows>
        </GroupHeader>
      </ReplayUnmask>
    </div>
  );
}
