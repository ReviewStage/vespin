import { loadingWords, type Noun } from "@repo/features/words";
import {
  DetailPage,
  GAP,
  GROUP_ACTIONS,
  GROUP_HEADING,
  type GroupFold,
  GroupHeader,
  Inline,
  List,
  ListRow,
  PAGE_FRAME,
  SKELETON_KIND,
  Skeleton,
  SkeletonRegion,
  type StatusTone,
} from "@repo/ui";
import type { ReactNode } from "react";

const SKELETON_SECTION_NAME = "120px";

const SKELETON_HEAD = { NAME: "180px", LINE: "240px" } as const;

const SKELETON_FACE = "48px";

const SKELETON_MARK = "16px";

const SKELETON_ROWS = [
  { name: "46%", context: "96px" },
  { name: "38%", context: "120px" },
  { name: "54%", context: "80px" },
] as const;

export const PERSON_SECTION_FOLD = { defaultOpen: true } as const satisfies GroupFold;

export const PROFILE = "Profile";

export function PersonTitle({
  face,
  name,
}: {
  face: ReactNode;
  name: ReactNode;
}): React.JSX.Element {
  return (
    <Inline gap={GAP.CONTROL}>
      {face}
      {name}
    </Inline>
  );
}

export function PersonTitleSkeleton({ name }: { name: string | undefined }): React.JSX.Element {
  return (
    <PersonTitle
      face={<Skeleton kind={SKELETON_KIND.CIRCLE} width={SKELETON_FACE} />}
      name={name ?? <Skeleton width={SKELETON_HEAD.NAME} />}
    />
  );
}

export function PersonLineSkeleton(): React.JSX.Element {
  return <Skeleton width={SKELETON_HEAD.LINE} />;
}

export function PersonTop({ children }: { children?: ReactNode }): React.JSX.Element {
  return <div className="person-top">{children}</div>;
}

export function PersonBody({ children }: { children: ReactNode }): React.JSX.Element {
  return <div>{children}</div>;
}

export function PersonReadingSkeleton(): React.JSX.Element {
  return <SkeletonRegion label={loadingWords("who they are")}>{null}</SkeletonRegion>;
}

export function PersonSectionFrame({
  label,
  title,
  glyph,
  count,
  noun,
  tone,
  fold,
  standing,
  actions,
  children,
}: {
  label?: string | undefined;
  title: ReactNode;
  glyph?: ReactNode;
  count?: number | undefined;
  noun?: Noun | undefined;
  tone?: StatusTone | undefined;
  fold?: GroupFold | undefined;
  standing?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <section
      className="home-section flex flex-col gap-tight-gap [.home-section+&]:mt-page-section-gap pointer-coarse:[&_.ui-list-row-main]:min-h-touch"
      aria-label={label}
    >
      <GroupHeader
        heading={label === undefined ? GROUP_HEADING.NONE : GROUP_HEADING.H2}
        label={title}
        glyph={glyph}
        count={
          count === undefined
            ? undefined
            : {
                value: count,
                tone,
                noun: noun === undefined ? undefined : count === 1 ? noun.one : noun.many,
              }
        }
        fold={fold}
        standing={standing}
        actions={actions}
        actionsShown={GROUP_ACTIONS.AT_REST}
      >
        {children}
      </GroupHeader>
    </section>
  );
}

export function SectionSkeleton({
  fold,
  children,
}: {
  fold?: GroupFold | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <PersonSectionFrame title={<Skeleton width={SKELETON_SECTION_NAME} />} fold={fold}>
      {children}
    </PersonSectionFrame>
  );
}

export function RowsSkeleton({ label }: { label: string }): React.JSX.Element {
  return (
    <SectionSkeleton fold={PERSON_SECTION_FOLD}>
      <SkeletonRegion label={label}>
        <List label={label}>
          {SKELETON_ROWS.map(({ name, context }) => (
            <ListRow
              key={name}
              leading={<Skeleton kind={SKELETON_KIND.CIRCLE} width={SKELETON_MARK} />}
              title={<Skeleton width={name} />}
              meta={<Skeleton width={context} />}
            />
          ))}
        </List>
      </SkeletonRegion>
    </SectionSkeleton>
  );
}

export function PersonPageSkeleton({ name }: { name: string | undefined }): React.JSX.Element {
  return (
    <DetailPage
      frame={PAGE_FRAME.PAGE}
      title={<PersonTitleSkeleton name={name} />}
      description={<PersonLineSkeleton />}
    >
      <PersonTop>
        <PersonReadingSkeleton />
      </PersonTop>
    </DetailPage>
  );
}
