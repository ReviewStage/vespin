import {
  AppIcon,
  AVATAR_OUTLINE,
  AVATAR_SIZE,
  Avatar,
  DocumentIcon,
  HoverCard,
  HoverCardHead,
  HoverCardNote,
  INLINE_REF_FIT,
  INLINE_REF_LOOK,
  INLINE_REF_NAME,
  INLINE_REF_TONE,
  InlineCode,
  InlineRef,
  InlineRefFitScope,
  InlineRefStillScope,
  InlineRefToneScope,
  OneLine,
  SubjectLine,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  UserIcon,
} from "@repo/ui";
import { CalendarIcon } from "@repo/ui/icons";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const PHONE_ICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="a" x2="0" y2="1"><stop offset="0" stop-color="#5ac8fa"/><stop offset="1" stop-color="#1d6fe0"/></linearGradient></defs><rect x="4" y="4" width="56" height="56" rx="13" fill="url(#a)"/><rect x="22" y="12" width="20" height="40" rx="5" fill="#0b0d12"/><rect x="24" y="15" width="16" height="34" rx="3" fill="#e8f2ff"/></svg>',
)}`;

const TASK_CARD = (
  <HoverCard>
    <HoverCardHead glyph={<DocumentIcon />} name="Teammate invitations" sub="acme/relay" />
    <HoverCardNote>
      Expire an invitation after a week, and let its sender send it again.
    </HoverCardNote>
  </HoverCard>
);

function press(): void {}

function InlineRefs(): React.JSX.Element {
  return (
    <InlineRefFitScope fit={INLINE_REF_FIT.FLOW}>
      <CatalogSection id="inline-ref-link" title="Link">
        <Text>
          Opened{" "}
          <InlineRef
            look={INLINE_REF_LOOK.LINK}
            glyph={<DocumentIcon />}
            label="packages/service/src/maintenance/maintenance-sweep.ts"
            name={INLINE_REF_NAME.PATH}
            state="12–40"
            onPress={press}
          />{" "}
          and{" "}
          <InlineRef
            look={INLINE_REF_LOOK.LINK}
            glyph={<DocumentIcon />}
            label="Teammate invitations"
            card={TASK_CARD}
          />{" "}
          beside it.
        </Text>
      </CatalogSection>
      <CatalogSection id="inline-ref-wash" title="Wash">
        <Text>
          Edited by{" "}
          <InlineRef
            look={INLINE_REF_LOOK.WASH}
            glyph={<UserIcon />}
            label="Charles Pan"
            onPress={press}
          />{" "}
          on{" "}
          <InlineRef
            look={INLINE_REF_LOOK.WASH}
            glyph={<UserIcon />}
            label="Lee Park"
            heard=" (former member)"
          />
          ’s call.
        </Text>
      </CatalogSection>
      <CatalogSection id="inline-ref-pill" title="Pill">
        <Text>
          See{" "}
          <InlineRef
            look={INLINE_REF_LOOK.PILL}
            glyph={<DocumentIcon />}
            label="Teammate invitations"
            onPress={press}
            card={TASK_CARD}
          />
          , its issue{" "}
          <InlineRef
            look={INLINE_REF_LOOK.PILL}
            glyph={<DocumentIcon />}
            kind="issue"
            label="Invitations expire too soon"
            state="In progress"
            onPress={press}
            linkHref="https://linear.app/acme/issue/REL-42"
            leaves
          />
          , and the section{" "}
          <InlineRef
            look={INLINE_REF_LOOK.PILL}
            glyph={<DocumentIcon />}
            kind="section"
            label="Old rollout"
            gone
            onPress={press}
          />{" "}
          it no longer holds, or the skill{" "}
          <InlineRef look={INLINE_REF_LOOK.PILL} kind="skill" label="/release" onPress={press} />.
        </Text>
        <Text>
          Ask{" "}
          <InlineRef
            look={INLINE_REF_LOOK.PILL}
            glyph={<Avatar name="Charles Pan" size={AVATAR_SIZE.INLINE} decorative />}
            kind="person"
            label="Charles Pan"
            onPress={press}
          />{" "}
          before{" "}
          <InlineRef
            look={INLINE_REF_LOOK.PILL}
            glyph={
              <Avatar
                name="Nightly triage"
                glyph={<CalendarIcon />}
                outline={AVATAR_OUTLINE.SQUARE}
                size={AVATAR_SIZE.INLINE}
                decorative
              />
            }
            kind="automation"
            label="Nightly triage"
            onPress={press}
          />{" "}
          runs, on{" "}
          <InlineRef
            look={INLINE_REF_LOOK.PILL}
            glyph={<CalendarIcon />}
            kind="date"
            label="Oct 20, 2026"
            name={INLINE_REF_NAME.WHOLE}
          />
          .
        </Text>
        <Text>
          Check the build in{" "}
          <InlineRef
            look={INLINE_REF_LOOK.PILL}
            glyph={<AppIcon src={PHONE_ICON} />}
            kind="app"
            label="Simulator"
            name={INLINE_REF_NAME.WHOLE}
          />{" "}
          on the developer's Mac.
        </Text>
      </CatalogSection>
      <CatalogSection
        id="inline-ref-code"
        title="Inline code beside a pill, both filled to the line when a selection holds them"
      >
        <Text>
          <InlineRef
            look={INLINE_REF_LOOK.PILL}
            glyph={<DocumentIcon />}
            label="Teammate invitations"
            onPress={press}
          />{" "}
          calls <InlineCode>resendInvite(member)</InlineCode> from{" "}
          <InlineCode>src/members/invite.ts</InlineCode> once the old link expires.
        </Text>
      </CatalogSection>
      <CatalogSection id="inline-ref-narrow" title="Long names in a narrow column">
        <div className="catalog-column">
          <Text>
            Move{" "}
            <InlineRef
              look={INLINE_REF_LOOK.PILL}
              glyph={<DocumentIcon />}
              label="Move every scheduled automation onto the workspace's own timezone"
              onPress={press}
            />{" "}
            after{" "}
            <InlineRef
              look={INLINE_REF_LOOK.LINK}
              glyph={<DocumentIcon />}
              label="apps/desktop/src/renderer/tasks/a-very-long-folder-name/inline-ref.tsx"
              name={INLINE_REF_NAME.PATH}
              state="4–9"
              onPress={press}
            />
            , then push it to its pull request{" "}
            <InlineRef
              look={INLINE_REF_LOOK.PILL}
              glyph={<DocumentIcon />}
              kind="pull request"
              label="smol-machines/smolvm#7889"
              name={INLINE_REF_NAME.WHOLE}
              state="Open"
              onPress={press}
            />{" "}
            and ship it by{" "}
            <InlineRef
              look={INLINE_REF_LOOK.PILL}
              glyph={<CalendarIcon />}
              kind="date"
              label="Oct 20, 2026, 3:00 PM PDT"
              name={INLINE_REF_NAME.WHOLE}
            />
            .
          </Text>
        </div>
      </CatalogSection>
      <CatalogSection id="inline-ref-one-line" title="Long names on one line">
        <InlineRefFitScope fit={INLINE_REF_FIT.LINE}>
          <div className="catalog-column">
            <Text>
              <InlineRef
                look={INLINE_REF_LOOK.PILL}
                glyph={<DocumentIcon />}
                label="Move every scheduled automation onto the workspace's own timezone"
                onPress={press}
              />
            </Text>
            <Text>
              <InlineRef
                look={INLINE_REF_LOOK.LINK}
                glyph={<DocumentIcon />}
                label="apps/desktop/src/renderer/tasks/a-very-long-folder-name/inline-ref.tsx"
                name={INLINE_REF_NAME.PATH}
                state="4–9"
                onPress={press}
              />
            </Text>
          </div>
        </InlineRefFitScope>
      </CatalogSection>
      <CatalogSection id="inline-ref-title" title="Names in a one-line title">
        <Text>
          <OneLine>
            Ask{" "}
            <InlineRef
              look={INLINE_REF_LOOK.PILL}
              glyph={<UserIcon />}
              kind="person"
              label="Grace Hopper"
              onPress={press}
              hint={false}
            />{" "}
            about{" "}
            <InlineRef
              look={INLINE_REF_LOOK.PILL}
              glyph={<DocumentIcon />}
              kind="task"
              label="Teammate invitations"
              state="Open"
              onPress={press}
            />{" "}
            before it ships
          </OneLine>
        </Text>
      </CatalogSection>
      <CatalogSection id="inline-ref-still" title="Inside another press">
        <InlineRefStillScope>
          <Text>
            <InlineRef
              look={INLINE_REF_LOOK.PILL}
              glyph={<UserIcon />}
              label="Grace Hopper"
              onPress={press}
            />{" "}
            what should the expired invite page say?
          </Text>
        </InlineRefStillScope>
      </CatalogSection>
      <CatalogSection id="inline-ref-soft" title="In a soft preview line">
        <InlineRefToneScope tone={INLINE_REF_TONE.SOFT}>
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.SOFT}>
            3 steps left · Open the task{" "}
            <InlineRef
              look={INLINE_REF_LOOK.PILL}
              glyph={<DocumentIcon />}
              kind="task"
              label="Teammate invitations"
              onPress={press}
            />{" "}
            for the provider's login
          </Text>
        </InlineRefToneScope>
      </CatalogSection>
      <CatalogSection id="inline-ref-subject" title="The subject of a line">
        <div className="catalog-column">
          <SubjectLine lead="Thread answer">
            <InlineRef
              look={INLINE_REF_LOOK.PILL}
              glyph={<DocumentIcon />}
              label="Expire an invitation after a week?"
              onPress={press}
            />
          </SubjectLine>
          <SubjectLine lead="Thread message">
            <InlineRef
              look={INLINE_REF_LOOK.PILL}
              glyph={<DocumentIcon />}
              label="Move every scheduled automation onto the workspace's own timezone"
              onPress={press}
            />
          </SubjectLine>
        </div>
      </CatalogSection>
      <CatalogSection
        id="inline-ref-place"
        title="A place named as a pill with no glyph, a press that opens it, muted while its place holds nothing new and in the emphasis weight while it does"
      >
        <div className="catalog-column">
          <Text variant={TEXT_VARIANT.CAPTION}>
            <InlineRef
              look={INLINE_REF_LOOK.PILL}
              fit={INLINE_REF_FIT.LINE}
              tone={INLINE_REF_TONE.QUIET}
              label="Expire invitations after a week"
              onPress={press}
              hint={false}
            />
          </Text>
          <Text variant={TEXT_VARIANT.CAPTION}>
            <InlineRef
              look={INLINE_REF_LOOK.PILL}
              fit={INLINE_REF_FIT.LINE}
              tone={INLINE_REF_TONE.STRONG}
              label="Release manager"
              onPress={press}
              hint={false}
            />
          </Text>
        </div>
      </CatalogSection>
    </InlineRefFitScope>
  );
}

export const INLINE_REFS_EXAMPLE: Example = {
  id: "inline-refs",
  title: "Inline references",
  Render: InlineRefs,
};
