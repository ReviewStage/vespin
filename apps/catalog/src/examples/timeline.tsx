import { INLINE_REF_LOOK, InlineRef, Timeline, TimelineEntry } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function TimelineExample(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="timeline-steps" title="Steps that led somewhere, each with its time">
        <Timeline label="How this started">
          <TimelineEntry end="Oct 7">
            <InlineRef label="Grace Hopper" look={INLINE_REF_LOOK.PILL} />
            <span>wrote to</span>
            <InlineRef label="Chief of Staff" look={INLINE_REF_LOOK.PILL} />
          </TimelineEntry>
          <TimelineEntry end="Oct 7">
            <InlineRef label="Chief of Staff" look={INLINE_REF_LOOK.PILL} />
            <span>started</span>
            <InlineRef label="Bug Fixer" look={INLINE_REF_LOOK.PILL} />
          </TimelineEntry>
          <TimelineEntry end="Oct 7">
            <InlineRef label="Bug Fixer" look={INLINE_REF_LOOK.PILL} />
            <span>opened this pull request</span>
          </TimelineEntry>
        </Timeline>
      </CatalogSection>
      <CatalogSection
        id="timeline-narrow"
        title="A step that wraps keeps its dot on its first line"
      >
        <div className="max-w-tooltip-card">
          <Timeline label="How this started">
            <TimelineEntry end="Oct 7">
              <InlineRef label="Bug Fixer" look={INLINE_REF_LOOK.PILL} />
              <span>started</span>
              <InlineRef label="Add teammate invitations" look={INLINE_REF_LOOK.PILL} />
              <span>in</span>
              <InlineRef label="Teammate invitations" look={INLINE_REF_LOOK.PILL} />
            </TimelineEntry>
            <TimelineEntry end="Oct 7">
              <InlineRef label="Add teammate invitations" look={INLINE_REF_LOOK.PILL} />
              <span>opened this pull request</span>
            </TimelineEntry>
          </Timeline>
        </div>
      </CatalogSection>
    </>
  );
}

export const TIMELINE_EXAMPLE: Example = {
  id: "timeline",
  title: "Timeline",
  Render: TimelineExample,
};
