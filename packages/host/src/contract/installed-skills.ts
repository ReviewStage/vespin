import {
  INSTALLED_SKILL_CALL_FAILURE,
  installedSkillContentFollowParamsSchema,
  installedSkillContentViewSchema,
  installedSkillCreateParamsSchema,
  installedSkillDiscoverParamsSchema,
  installedSkillDiscoverViewSchema,
  installedSkillDraftParamsSchema,
  installedSkillDraftViewSchema,
  installedSkillFollowParamsSchema,
  installedSkillIdParamsSchema,
  installedSkillInstallParamsSchema,
  installedSkillInstallViewSchema,
  installedSkillLinkParamsSchema,
  installedSkillPreviewParamsSchema,
  installedSkillPreviewViewSchema,
  installedSkillRemovedViewSchema,
  installedSkillUpdateParamsSchema,
  installedSkillWrittenViewSchema,
} from "@repo/features/installed-skill-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT } from "@repo/sync";
import { contractOf, declaredActs, hostAct } from "./declared-act.js";
import { followsContractOf, HOLD, liveFollow, liveFollows } from "./live-follow.js";

const UNANSWERED = { failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED } as const;

export const INSTALLED_SKILL_ACTS = declaredActs({
  INSTALLED_SKILLS_READ: hostAct({
    input: installedSkillIdParamsSchema,
    output: installedSkillContentViewSchema,
    refusal: "Could not read the skill on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: UNANSWERED,
  }),
  INSTALLED_SKILLS_PREVIEW: hostAct({
    input: installedSkillPreviewParamsSchema,
    output: installedSkillPreviewViewSchema,
    refusal: "Could not read what that paste would install on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: UNANSWERED,
  }),
  INSTALLED_SKILLS_DRAFT: hostAct({
    input: installedSkillDraftParamsSchema,
    output: installedSkillDraftViewSchema,
    refusal: "Could not read that paste on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: UNANSWERED,
  }),
  INSTALLED_SKILLS_CREATE: hostAct({
    input: installedSkillCreateParamsSchema,
    output: installedSkillWrittenViewSchema,
    refusal: "Could not create the skill on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: UNANSWERED,
  }),
  INSTALLED_SKILLS_UPDATE: hostAct({
    input: installedSkillUpdateParamsSchema,
    output: installedSkillWrittenViewSchema,
    refusal: "Could not save the skill on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: UNANSWERED,
  }),
  INSTALLED_SKILLS_INSTALL: hostAct({
    input: installedSkillInstallParamsSchema,
    output: installedSkillInstallViewSchema,
    refusal: "Could not install the skill on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: UNANSWERED,
  }),
  INSTALLED_SKILLS_DISCOVER: hostAct({
    input: installedSkillDiscoverParamsSchema,
    output: installedSkillDiscoverViewSchema,
    refusal: "Could not read that repository's skills on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: UNANSWERED,
  }),
  INSTALLED_SKILLS_LINK: hostAct({
    input: installedSkillLinkParamsSchema,
    output: installedSkillInstallViewSchema,
    refusal: "Could not link the skills on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: UNANSWERED,
  }),
  INSTALLED_SKILLS_REMOVE: hostAct({
    input: installedSkillIdParamsSchema,
    output: installedSkillRemovedViewSchema,
    refusal: "Could not remove the skill on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: UNANSWERED,
  }),
});

export const INSTALLED_SKILL_FOLLOWS = liveFollows({
  INSTALLED_SKILLS_FOLLOW: liveFollow({
    slice: LIVE_READ.INSTALLED_SKILLS,
    hold: HOLD.WINDOW,
    key: installedSkillFollowParamsSchema,
    refusal: "Could not follow your skills on this system.",
    panelOnly: true,
    retry: {
      name: "INSTALLED_SKILLS_RETRY",
      refusal: "Could not read your skills again on this system.",
    },
  }),
  INSTALLED_SKILL_CONTENT_FOLLOW: liveFollow({
    slice: LIVE_READ.INSTALLED_SKILL_CONTENT,
    hold: HOLD.WINDOW,
    key: installedSkillContentFollowParamsSchema,
    refusal: "Could not follow that skill on this system.",
    panelOnly: true,
    retry: {
      name: "INSTALLED_SKILL_CONTENT_RETRY",
      refusal: "Could not read that skill again on this system.",
    },
  }),
});

export const installedSkillActsContract = {
  ...contractOf(INSTALLED_SKILL_ACTS),
  ...followsContractOf(INSTALLED_SKILL_FOLLOWS),
};
