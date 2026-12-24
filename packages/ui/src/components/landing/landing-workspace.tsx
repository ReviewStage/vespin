import { useLandingMember, useLandingTeammate } from "./landing-desktop.js";
import { TeamInvite } from "./team-invite.js";

const MAYA = { name: "Maya Chen" };

export function WorkspaceScene(): React.JSX.Element {
  const member = useLandingMember();
  const teammate = useLandingTeammate();

  return (
    <TeamInvite
      className="ui-landing-scene"
      avatars={[
        { name: member.name, src: member.picture },
        MAYA,
        { name: teammate.name, src: teammate.picture },
      ]}
    />
  );
}
