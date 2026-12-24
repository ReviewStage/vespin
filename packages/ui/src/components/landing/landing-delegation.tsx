import { MARK_PROVIDER } from "../../marks/provider-mark.js";
import { MANAGER_FACE_SIZE } from "../manager-face/manager-face.js";
import { AgentTeam, type AgentTeamMember } from "./agent-team.js";
import { MANAGER, ManagerMark, TEAM } from "./landing-desktop.js";

const MEMBERS: [AgentTeamMember, AgentTeamMember, AgentTeamMember] = [
  {
    role: TEAM[MANAGER.BACKEND].name,
    avatar: <ManagerMark manager={MANAGER.BACKEND} size={MANAGER_FACE_SIZE.FILL} />,
    tools: [MARK_PROVIDER.GITHUB, MARK_PROVIDER.NEON],
  },
  {
    role: TEAM[MANAGER.FRONTEND].name,
    avatar: <ManagerMark manager={MANAGER.FRONTEND} size={MANAGER_FACE_SIZE.FILL} />,
    tools: [MARK_PROVIDER.LINEAR, MARK_PROVIDER.VERCEL],
  },
  {
    role: TEAM[MANAGER.QA].name,
    avatar: <ManagerMark manager={MANAGER.QA} size={MANAGER_FACE_SIZE.FILL} />,
    tools: [MARK_PROVIDER.SLACK, MARK_PROVIDER.GITHUB],
  },
];

export function LandingDelegation(): React.JSX.Element {
  return (
    <AgentTeam
      className="ui-landing-delegation"
      prompt="Build a team to ship invite links"
      members={MEMBERS}
    />
  );
}
