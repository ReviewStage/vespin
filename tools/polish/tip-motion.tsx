import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LIVED_IN_PEOPLE } from "../../packages/demo/src/people.ts";
import { LIVED_IN_MANAGER_KEY, LIVED_IN_MANAGERS } from "../../packages/demo/src/stories.ts";
import {
  MANAGER_FACE_SIZE,
  ManagerFace,
  type ManagerFaceSize,
} from "../../packages/panel/src/manager-face/manager-face.tsx";
import { SlackThreadMark } from "../../packages/panel/src/slack-thread.tsx";
import { ChannelMessage, ThreadReplies } from "../../packages/panel/src/tasks/channel-message.tsx";
import {
  AVATAR_SIZE,
  Avatar,
  CARD_PADDING,
  Card,
  INLINE_REF_LOOK,
  InlineRef,
  MARK_PROVIDER,
  PROFILE,
  ProductMark,
  ProviderMark,
  surfaceAttributes,
  WorkingMark,
} from "../../packages/ui/src/index.ts";
import type { Theme } from "./driver.ts";
import { TIP_CLIP } from "./tip-clip-budget.ts";
import { MOTION_FRAME, MOTION_ZOOM } from "./tip-recipes.ts";

const ASK = "why did CI take 40 minutes today?";

const ANSWER =
  "The Mac mini was installing a macOS update. The queue has drained, and CI is back to 11 minutes.";

function infraManager() {
  const manager = LIVED_IN_MANAGERS.find(({ key }) => key === LIVED_IN_MANAGER_KEY.INFRA);

  if (manager === undefined) throw new Error("The lived-in fixture has no Infra & costs Manager");

  return manager;
}

function Words({ children }: { children: string }): ReactNode {
  return children.split(" ").map((word, index) => (
    <span key={index}>
      <span className="word">{word}</span>{" "}
    </span>
  ));
}

function MotionCard({
  id,
  mark,
  place,
  children,
}: {
  id: string;
  mark: ReactNode;
  place: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Card id={id} padding={CARD_PADDING.NONE}>
      <div className="place">
        {mark}
        {place}
      </div>
      {children}
    </Card>
  );
}

function SlackManagersScene(): React.JSX.Element {
  const { title, face } = infraManager();
  const { name, pictureUrl } = LIVED_IN_PEOPLE.CHARLES;
  const faceAt = (size: ManagerFaceSize) => <ManagerFace face={face} size={size} />;

  return (
    <>
      <MotionCard id="slack" mark={<ProviderMark provider={MARK_PROVIDER.SLACK} />} place="#eng">
        <ChannelMessage
          avatar={<Avatar name={name} src={pictureUrl} size={AVATAR_SIZE.CARD} decorative />}
          name={name}
          at="9:12 AM"
          under={
            <div id="replies">
              <ThreadReplies
                count={1}
                faces={[faceAt(MANAGER_FACE_SIZE.ROW)]}
                onOpen={() => undefined}
              />
            </div>
          }
        >
          <p id="ask">
            <span id="mention">
              <InlineRef
                look={INLINE_REF_LOOK.PILL}
                glyph={faceAt(MANAGER_FACE_SIZE.WORDS)}
                label={title}
                hint={false}
              />
            </span>{" "}
            <Words>{ASK}</Words>
          </p>
        </ChannelMessage>
      </MotionCard>
      <MotionCard id="vespin" mark={<ProductMark />} place="Vespin">
        <ChannelMessage
          avatar={faceAt(MANAGER_FACE_SIZE.MESSAGE)}
          name={title}
          via={<SlackThreadMark />}
          at="9:13 AM"
        >
          <div id="turn">
            <p id="working">
              <WorkingMark /> Checking this morning’s CI runs
            </p>
            <p id="answer">
              <Words>{ANSWER}</Words>
            </p>
          </div>
        </ChannelMessage>
      </MotionCard>
    </>
  );
}

const LAYOUT = `
  html, body { margin: 0; }
  #stage { position: relative; width: ${MOTION_FRAME.WIDTH}px; height: ${MOTION_FRAME.HEIGHT}px; overflow: hidden; background: var(--ui-color-ground); color: var(--ui-color-text); font-family: var(--ui-font-sans); }
  #scene { position: absolute; left: 0; top: 0; width: ${TIP_CLIP.WIDTH}px; height: ${TIP_CLIP.HEIGHT}px; zoom: ${MOTION_ZOOM}; box-sizing: border-box; padding: 0 20px; display: flex; flex-direction: column; justify-content: center; gap: 12px; }
  #slack, #vespin { flex: none; padding: 10px 16px; }
  #scene p { margin: 0; }
  .place { display: flex; align-items: center; gap: 6px; padding-bottom: 6px; font-size: 12px; font-weight: 600; color: var(--ui-color-text-muted); }
  #scene .place svg { width: 14px; height: 14px; }
  .word { display: inline-block; }
  #mention { display: inline-block; }
  #replies { overflow: hidden; }
  #turn { display: grid; }
  #turn > p { grid-area: 1 / 1; }
  #working { display: flex; gap: 6px; align-items: center; align-self: start; color: var(--ui-color-text-muted); }
`;

function timeline(seconds: number): string {
  return `
  window.__timelines = window.__timelines || {};
  const tl = gsap.timeline({ paused: true });
  const glide = "power3.inOut";
  const settle = "expo.out";

  tl.fromTo("#slack", { opacity: 0, y: 102, scale: 1 }, { opacity: 1, y: 78, scale: 1.05, duration: 0.7, ease: settle }, 0);
  tl.from("#mention", { opacity: 0, scale: 0.7, duration: 0.45, ease: "back.out(2)" }, 0.55);
  tl.from("#ask .word", { opacity: 0, y: 5, duration: 0.3, stagger: 0.08, ease: "power2.out" }, 0.8);

  tl.to("#slack", { y: 0, scale: 1, duration: 0.9, ease: glide }, 2);
  tl.from("#vespin", { opacity: 0, y: 70, scale: 0.94, duration: 0.9, ease: settle }, 2.35);
  tl.from("#working", { opacity: 0, duration: 0.3 }, 2.6);
  tl.to("#working .ui-working-mark-cell", { keyframes: { opacity: [0.3, 1, 0.3] }, duration: 0.7, stagger: { each: 0.06, repeat: 1 }, ease: "sine.inOut" }, 2.6);
  tl.to("#working", { opacity: 0, y: -4, duration: 0.2 }, 3.95);
  tl.from("#answer .word", { opacity: 0, y: 5, duration: 0.3, stagger: 0.05, ease: "power2.out" }, 4.1);

  tl.from("#replies", { height: 0, opacity: 0, duration: 0.5, ease: glide }, 5.35);
  tl.to({}, { duration: 0.01 }, ${seconds - 0.01});
  window.__timelines["root"] = tl;`;
}

export function slackManagersMotion(theme: Theme, seconds: number, styles: string): string {
  const surface = Object.entries(surfaceAttributes(PROFILE.DESKTOP, theme))
    .map(([name, value]) => `${name}="${value}"`)
    .join(" ");

  return `<!doctype html>
<html lang="en" ${surface}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=${MOTION_FRAME.WIDTH}, height=${MOTION_FRAME.HEIGHT}">
<title>Managers in Slack</title>
<style>${styles}</style>
<style>${LAYOUT}</style>
</head>
<body>
<div id="stage" data-composition-id="root" data-start="0" data-duration="${seconds}" data-width="${MOTION_FRAME.WIDTH}" data-height="${MOTION_FRAME.HEIGHT}">
  <div id="scene">${renderToStaticMarkup(<SlackManagersScene />)}</div>
</div>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
<script>${timeline(seconds)}
</script>
</body>
</html>
`;
}
