import { THEME } from "@repo/settings";
import { PROFILE, surfaceAttributes } from "../../tokens/surface.js";
import { AVATAR_SIZE, Avatar } from "../avatar/avatar.js";
import { type LandingPerson, useLandingMember, useLandingTeammate } from "./landing-desktop.js";

const MAYA: LandingPerson = { name: "Maya Chen" };

const SEAT = {
  HOST: "host",
  MEMBER: "member",
  INVITED: "invited",
} as const;

type Seat = (typeof SEAT)[keyof typeof SEAT];

const OPEN_LINE = "M162 159C214 165 214 245 248 245";

function PersonNode({ person, seat }: { person: LandingPerson; seat: Seat }): React.JSX.Element {
  return (
    <span className="ui-landing-invite-node" data-seat={seat}>
      <Avatar name={person.name} src={person.picture} size={AVATAR_SIZE.ACCOUNT} decorative />
      <span className="ui-landing-invite-online" />
    </span>
  );
}

export function WorkspaceScene(): React.JSX.Element {
  const member = useLandingMember();
  const teammate = useLandingTeammate();

  return (
    <div
      className="ui-landing-scene ui-landing-invite"
      role="img"
      aria-label="Two connected teammates, and a pointer dragging a third into the empty place beside them"
      {...surfaceAttributes(PROFILE.DESKTOP, THEME.DARK)}
    >
      <div className="ui-landing-invite-art">
        <svg
          className="ui-landing-invite-lines"
          viewBox="0 0 600 400"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M162 159C214 159 222 105 258 105" />
          <path className="ui-landing-invite-waiting" d={OPEN_LINE} />
          <path className="ui-landing-invite-joined" d={OPEN_LINE} pathLength={1} />
          <g className="ui-landing-invite-slot">
            <circle cx="290" cy="245" r="40" />
            <path className="ui-landing-invite-plus" d="M290 234v22M279 245h22" />
          </g>
        </svg>
        <PersonNode person={member} seat={SEAT.HOST} />
        <PersonNode person={MAYA} seat={SEAT.MEMBER} />
        <span className="ui-landing-invite-drag">
          <PersonNode person={teammate} seat={SEAT.INVITED} />
          <svg
            className="ui-landing-invite-pointer"
            viewBox="-2.186 -0.256 18.514 22.277"
            aria-hidden="true"
            focusable="false"
          >
            <path
              transform="rotate(21.37)"
              d="M13.92 4.07c1.69.66 3.03 1.18 3.94 1.68.46.25.87.53 1.16.86.31.35.51.79.48 1.29-.03.51-.27.92-.62 1.23-.33.3-.77.53-1.25.74-.96.4-2.36.78-4.12 1.26-.56.15-.98.27-1.26.37-.26.1-.38.18-.47.27-.09.09-.17.21-.27.47-.1.28-.22.7-.37 1.26-.48 1.76-.86 3.16-1.26 4.12-.2.49-.44.93-.74 1.25-.32.35-.72.6-1.23.62-.51.03-.94-.17-1.29-.48-.33-.29-.61-.7-.86-1.16-.5-.91-1.02-2.25-1.68-3.94L1.66 7.76C.96 5.99.41 4.59.16 3.51-.09 2.44-.12 1.39.63.63 1.39-.12 2.44-.09 3.51.16c1.08.25 2.48.8 4.25 1.5l6.16 2.41Z"
            />
          </svg>
        </span>
      </div>
    </div>
  );
}
