import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  AVATAR_KIND,
  AVATAR_OUTLINE,
  AVATAR_SIZE,
  AVATAR_STATUS,
  Avatar,
  AvatarGroup,
  GAP,
  Inline,
  ProductMark,
  Stack,
  TerminalIcon,
  Text,
  UnassignedAvatar,
} from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="#f4b860"/><stop offset="1" stop-color="#c8553d"/></linearGradient></defs><rect width="40" height="40" fill="url(#g)"/><circle cx="20" cy="16" r="7" fill="#fff8"/><path d="M6 40a14 14 0 0 1 28 0" fill="#fff8"/></svg>',
)}`;

const BROKEN = "data:image/png;base64,AAAA";

const NAMES = [
  "Ada Lovelace",
  "Grace Hopper",
  "Katherine Johnson",
  "Margaret Hamilton",
  "Radia Perlman",
  "Hedy Lamarr",
  "Annie Easley",
  "Jean Bartik",
];

function Avatars(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="avatar-states" title="Picture, letter, failed picture, no letter, no one">
        <Stack gap={GAP.CONTROL}>
          {Object.values(AVATAR_SIZE).map((size) => (
            <Inline key={size} gap={GAP.CONTROL}>
              <Avatar name="Ada Lovelace" src={PICTURE} size={size} />
              <Avatar name="Ada Lovelace" size={size} />
              <Avatar name="Ada Lovelace" src={BROKEN} size={size} />
              <Avatar name="" size={size} />
              <UnassignedAvatar size={size} />
            </Inline>
          ))}
        </Stack>
      </CatalogSection>
      <CatalogSection
        id="avatar-squares"
        title="Square: picture, glyph, tiled glyph, GitHub's bot, letter"
      >
        <Stack gap={GAP.CONTROL}>
          {Object.values(AVATAR_SIZE).map((size) => (
            <Inline key={size} gap={GAP.CONTROL}>
              <Avatar name="Vercel" src={PICTURE} outline={AVATAR_OUTLINE.SQUARE} size={size} />
              <Avatar
                name="Agent"
                glyph={<TerminalIcon />}
                outline={AVATAR_OUTLINE.SQUARE}
                size={size}
              />
              <Avatar
                name={PRODUCT_NAME}
                glyph={<ProductMark />}
                outline={AVATAR_OUTLINE.SQUARE}
                size={size}
                tiled
              />
              <Avatar
                name={PRODUCT_NAME}
                glyph={<ProductMark small />}
                outline={AVATAR_OUTLINE.SQUARE}
                size={size}
                branded
              />
              <Avatar name="Vercel" outline={AVATAR_OUTLINE.SQUARE} size={size} />
            </Inline>
          ))}
        </Stack>
      </CatalogSection>
      <CatalogSection
        id="avatar-tiles"
        title="Tile: picture, letter, failed picture, edged and blank until loaded"
      >
        <Stack gap={GAP.CONTROL}>
          {Object.values(AVATAR_SIZE).map((size) => (
            <Inline key={size} gap={GAP.CONTROL}>
              <Avatar name="Acme" src={PICTURE} outline={AVATAR_OUTLINE.SQUARE} size={size} />
              <Avatar name="Acme" outline={AVATAR_OUTLINE.SQUARE} size={size} />
              <Avatar name="Acme" src={BROKEN} outline={AVATAR_OUTLINE.SQUARE} size={size} />
              <Avatar
                name=""
                src={PICTURE}
                outline={AVATAR_OUTLINE.SQUARE}
                size={size}
                edged
                blank
              />
              <Avatar name="" outline={AVATAR_OUTLINE.SQUARE} size={size} edged blank />
            </Inline>
          ))}
        </Stack>
      </CatalogSection>
      <CatalogSection id="avatar-hues" title="Hues">
        <Inline gap={GAP.CONTROL}>
          {NAMES.map((name) => (
            <Avatar key={name} name={name} size={AVATAR_SIZE.CARD} />
          ))}
        </Inline>
      </CatalogSection>
      <CatalogSection id="avatar-status" title="Online, away, busy">
        <Stack gap={GAP.CONTROL}>
          {[AVATAR_SIZE.ROW, AVATAR_SIZE.CARD, AVATAR_SIZE.PAGE].map((size) => (
            <Inline key={size} gap={GAP.CONTROL}>
              {Object.values(AVATAR_STATUS).map((status) => (
                <Avatar key={status} name="Ada Lovelace" size={size} status={status} />
              ))}
              <Avatar name="Ada Lovelace" src={PICTURE} size={size} status={AVATAR_STATUS.ONLINE} />
              <Avatar
                name="Acme"
                outline={AVATAR_OUTLINE.SQUARE}
                size={size}
                status={AVATAR_STATUS.ONLINE}
              />
            </Inline>
          ))}
        </Stack>
      </CatalogSection>
      <CatalogSection id="avatar-agents" title="Agents, and one at work">
        <Inline gap={GAP.CONTROL}>
          {["planner", "reviewer", "triage"].map((id) => (
            <Avatar key={id} name={id} kind={AVATAR_KIND.AGENT} size={AVATAR_SIZE.CARD} />
          ))}
          <Avatar name="tester" kind={AVATAR_KIND.AGENT} size={AVATAR_SIZE.CARD} working />
        </Inline>
      </CatalogSection>
      <CatalogSection id="avatar-group" title="A group past its limit">
        <Stack gap={GAP.CONTROL}>
          {[AVATAR_SIZE.STACK, AVATAR_SIZE.CARD].map((size) => (
            <AvatarGroup key={size} size={size} aria-label={`${NAMES.length} people`}>
              {NAMES.map((name) => (
                <Avatar key={name} name={name} />
              ))}
            </AvatarGroup>
          ))}
        </Stack>
      </CatalogSection>
      <CatalogSection id="avatar-names" title="Beside their names, narrow column">
        <div className="catalog-narrow">
          {NAMES.slice(0, 3).map((name, index) => (
            <Inline key={name} gap={GAP.ICON} wrap={false}>
              {index === 0 ? (
                <Avatar name={name} src={PICTURE} size={AVATAR_SIZE.ROW} decorative />
              ) : (
                <Avatar name={name} size={AVATAR_SIZE.ROW} decorative />
              )}
              <Text>{index === 2 ? `${name}, Director of Flight Research Operations` : name}</Text>
            </Inline>
          ))}
        </div>
      </CatalogSection>
    </>
  );
}

export const AVATARS_EXAMPLE: Example = { id: "avatars", title: "Avatars", Render: Avatars };
