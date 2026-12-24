import { useId } from "react";
import { AVATAR_SIZE, Avatar } from "../avatar/avatar.js";

type TeamInviteAvatar = {
  src?: string | undefined;
  name: string;
};

type TeamInviteProps = {
  avatars: [TeamInviteAvatar, TeamInviteAvatar, TeamInviteAvatar];
  className?: string;
  label?: string;
};

export function TeamInvite({ avatars, className, label }: TeamInviteProps) {
  const id = `ui-team-invite${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [a, b, c] = avatars;
  const names = avatars.map((p) => p.name);

  return (
    <div
      className={["ui-team-invite", className].filter(Boolean).join(" ")}
      role="img"
      aria-label={
        label ??
        `${names[0]} and ${names[1]} are connected; ${names[2]} is dragged into the empty slot and joins the team`
      }
    >
      <svg className="ui-team-invite-lines" viewBox="0 0 600 400" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}-line`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" className="ui-team-invite-stop-a" />
            <stop offset="100%" className="ui-team-invite-stop-b" />
          </linearGradient>
        </defs>
        <path
          className="ui-team-invite-line"
          d="M162 159C214 159 222 105 258 105"
          stroke={`url(#${id}-line)`}
        />
        <path
          className="ui-team-invite-line ui-team-invite-line--dashed"
          d="M162 159C214 165 214 245 248 245"
        />
        <path
          className="ui-team-invite-line ui-team-invite-line--joined"
          d="M162 159C214 165 214 245 248 245"
          pathLength={1}
          stroke={`url(#${id}-line)`}
        />
        <g className="ui-team-invite-slot">
          <circle
            className="ui-team-invite-line ui-team-invite-line--slot"
            cx="290"
            cy="245"
            r="40"
          />
          <path className="ui-team-invite-plus" d="M290 234v22M279 245h22" />
        </g>
      </svg>

      <Node className="ui-team-invite-node--a" avatar={a} online />
      <Node className="ui-team-invite-node--b" avatar={b} online />

      <div className="ui-team-invite-drag" aria-hidden="true">
        <Node className="ui-team-invite-node--c" avatar={c} online />
        <svg
          className="ui-team-invite-cursor"
          viewBox="-2.186 -0.256 18.514 22.277"
          aria-hidden="true"
        >
          <path
            transform="rotate(21.37)"
            d="M13.92 4.07c1.69.66 3.03 1.18 3.94 1.68.46.25.87.53 1.16.86.31.35.51.79.48 1.29-.03.51-.27.92-.62 1.23-.33.3-.77.53-1.25.74-.96.4-2.36.78-4.12 1.26-.56.15-.98.27-1.26.37-.26.1-.38.18-.47.27-.09.09-.17.21-.27.47-.1.28-.22.7-.37 1.26-.48 1.76-.86 3.16-1.26 4.12-.2.49-.44.93-.74 1.25-.32.35-.72.6-1.23.62-.51.03-.94-.17-1.29-.48-.33-.29-.61-.7-.86-1.16-.5-.91-1.02-2.25-1.68-3.94L1.66 7.76C.96 5.99.41 4.59.16 3.51-.09 2.44-.12 1.39.63.63 1.39-.12 2.44-.09 3.51.16c1.08.25 2.48.8 4.25 1.5l6.16 2.41Z"
          />
        </svg>
      </div>
    </div>
  );
}

function Node({
  avatar,
  online,
  className,
}: {
  avatar: TeamInviteAvatar;
  online?: boolean;
  className: string;
}) {
  return (
    <div className={`ui-team-invite-node ${className}`} aria-hidden="true">
      <span className="ui-team-invite-face">
        <Avatar name={avatar.name} src={avatar.src} size={AVATAR_SIZE.ACCOUNT} decorative />
      </span>
      {online && <span className="ui-team-invite-dot" />}
    </div>
  );
}
