import { EDIT_HISTORY_READ } from "@repo/features/manager-chat-view";
import {
  AVATAR_OUTLINE,
  Badge,
  BUTTON_SIZE,
  COMMENT_ELEMENT,
  COMMENT_PIN_LOOK,
  Comment,
  CommentPin,
  CommentQuote,
  CommentThread,
  CommentThreadFold,
  CommentThreadMessage,
  CommentThreadReplies,
  CommentThreadStatus,
  EditedMark,
  GAP,
  LAYOUT_ELEMENT,
  MediaCommentSurface,
  MediaCommentThumb,
  MoreButton,
  QuietWords,
  STATUS_TONE,
  Stack,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="#f4b860"/><stop offset="1" stop-color="#c8553d"/></linearGradient></defs><rect width="40" height="40" fill="url(#g)"/><circle cx="20" cy="16" r="7" fill="#fff8"/><path d="M6 40a14 14 0 0 1 28 0" fill="#fff8"/></svg>',
)}`;

const MINUTE = 60_000;

function Comments(): React.JSX.Element {
  const now = Date.now();

  return (
    <>
      <CatalogSection id="comment-thread" title="A thread">
        <div className="catalog-frame">
          <Stack as={LAYOUT_ELEMENT.UL} gap={GAP.BLOCK}>
            <Comment
              as={COMMENT_ELEMENT.LI}
              author={{ name: "Ada Lovelace", id: "user-ada", picture: PICTURE }}
              at={now - 3 * 60 * MINUTE}
              now={now}
              trailing={<Badge tone={STATUS_TONE.COMPLETE}>Resolved</Badge>}
            >
              Can the retry wait for the queue to drain first?
            </Comment>
            <Comment
              as={COMMENT_ELEMENT.LI}
              author={{
                name: "Fix the flaky spec",
                id: "agent-flaky",
                outline: AVATAR_OUTLINE.SQUARE,
                glyph: <GLYPH.AGENT />,
              }}
              at={now - 40 * MINUTE}
              now={now}
              unread="Unread"
              trailing={
                <MoreButton thing="Comment" size={BUTTON_SIZE.COMPACT} onClick={() => {}} />
              }
            >
              Yes. It waits on the drain now, and the spec passed ten runs in a row.
            </Comment>
            <Comment
              as={COMMENT_ELEMENT.LI}
              author={{ name: "Grace Hopper", id: "user-grace" }}
              at={now - 5 * MINUTE}
              now={now}
            >
              Nice, merging once CI is green.
            </Comment>
            <Comment
              as={COMMENT_ELEMENT.LI}
              author={{ name: "Ada Lovelace", id: "user-ada", picture: PICTURE }}
              said="resolved this"
              at={now - 2 * MINUTE}
              now={now}
            />
          </Stack>
        </div>
      </CatalogSection>
      <CatalogSection id="comment-thread-card" title="A thread on one card">
        <div className="catalog-frame">
          <CommentThread title="Comment" count="2 messages" messages={2}>
            <CommentThreadMessage
              author={{ name: "Ada Lovelace", id: "user-ada", picture: PICTURE }}
              at={now - 3 * 60 * MINUTE}
              now={now}
            >
              Can the retry wait for the queue to drain first?
            </CommentThreadMessage>
            <CommentThreadMessage
              author={{ name: "Grace Hopper", id: "user-grace" }}
              at={now - 40 * MINUTE}
              now={now}
            >
              Yes. It waits on the drain now.
            </CommentThreadMessage>
            <CommentThreadStatus at={now - 2 * MINUTE} now={now}>
              Ada Lovelace resolved this
            </CommentThreadStatus>
          </CommentThread>
          <CommentThreadFold>
            <CommentThreadMessage
              author={{ name: "Grace Hopper", id: "user-grace" }}
              at={now - 5 * MINUTE}
              now={now}
            >
              Nice, merging once CI is green.
            </CommentThreadMessage>
            <CommentThreadReplies>2 replies</CommentThreadReplies>
          </CommentThreadFold>
        </div>
      </CatalogSection>
      <CatalogSection id="comment-pin" title="Pinned to what they are on">
        <div className="catalog-frame">
          <Stack gap={GAP.BLOCK}>
            <CommentPin
              author={{ name: "Ada Lovelace", id: "user-ada", picture: PICTURE }}
              count={1}
              label="1 comment"
              preview="Can the retry wait for the queue to drain first?"
              open={false}
              onPress={() => undefined}
              onHover={() => undefined}
            />
            <CommentPin
              author={{ name: "Ada Lovelace", id: "user-ada", picture: PICTURE }}
              count={2}
              label="2 comments, unread"
              preview="Replied: the queue drains first now."
              open={false}
              unread
              onPress={() => undefined}
              onHover={() => undefined}
            />
            <CommentPin
              author={{
                name: "Fix the flaky spec",
                id: "agent-flaky",
                outline: AVATAR_OUTLINE.SQUARE,
                glyph: <GLYPH.AGENT />,
              }}
              count={3}
              label="3 comments"
              preview="Rerunning the spec on WebKit."
              open
              onPress={() => undefined}
              onHover={() => undefined}
            />
            <CommentPin
              author={{ name: "Grace Hopper", id: "user-grace" }}
              count={2}
              label="2 comments in your review"
              preview="Say who the invite goes to."
              open={false}
              look={COMMENT_PIN_LOOK.HELD}
              onPress={() => undefined}
              onHover={() => undefined}
            />
            <CommentPin
              look={COMMENT_PIN_LOOK.DRAFT}
              label="Draft comment"
              preview="Split the totals by team?"
              open={false}
              onPress={() => undefined}
              onHover={() => undefined}
            />
          </Stack>
        </div>
      </CatalogSection>
      <CatalogSection id="media-comment-surface" title="Pinned regions on images and videos">
        <div className="catalog-frame relative">
          <MediaCommentSurface
            media={null}
            picking={false}
            regions={[
              {
                id: "sample-region",
                region: { x: 0.2, y: 0.2, width: 0.4, height: 0.3 },
                open: false,
                pointed: false,
                label: "Open thread",
                pin: (
                  <CommentPin
                    author={{ name: "Ada Lovelace", id: "user-ada", picture: PICTURE }}
                    count={1}
                    label="1 comment"
                    preview="Tighten spacing here."
                    open={false}
                    onPress={() => undefined}
                    onHover={() => undefined}
                  />
                ),
              },
            ]}
            onPick={() => undefined}
            onRegionPress={() => undefined}
          />
        </div>
      </CatalogSection>
      <CatalogSection id="media-comment-thumb" title="Cropped thumbnail of a media comment region">
        <div className="catalog-frame">
          <Stack gap={GAP.BLOCK}>
            <MediaCommentThumb
              src={PICTURE}
              region={{ x: 0.2, y: 0.15, width: 0.6, height: 0.5 }}
              show={{ label: "Show on image", onShow: () => undefined }}
            />
            <MediaCommentThumb src={PICTURE} region={{ x: 0.5, y: 0.4, width: 0, height: 0 }} />
          </Stack>
        </div>
      </CatalogSection>
      <CatalogSection id="comment-quote" title="What a comment is on, folded to three lines">
        <div className="catalog-frame">
          <Stack gap={GAP.BLOCK}>
            <CommentQuote words="single-use link" />
            <CommentQuote
              words="Docker keeps its images and volumes on the sandbox's root disk, and a sandbox is remade from the image after every idle, so Supabase, MinIO, and the rest are pulled and seeded again on every wake. Moving Docker's data onto the agent's drive, which survives a stop, is a small change."
              show={{ label: "Show on the page", onShow: () => undefined }}
            />
            <CommentQuote words="The invite expires after seven days." struck />
          </Stack>
        </div>
      </CatalogSection>
      <CatalogSection
        id="comment-edited"
        title="An edited comment: its (edited) mark follows the time and lists each version's editor, a deleted version included"
      >
        <div className="catalog-frame">
          <Comment
            author={{ name: "Grace Hopper", id: "user-grace" }}
            at={now - 20 * MINUTE}
            now={now}
            edited={
              <EditedMark
                history={{
                  by: "Grace Hopper",
                  current: {
                    text: "Reusing memberships keeps removal simple. Ship it.",
                    writtenAt: now - 5 * MINUTE,
                    by: "grace",
                  },
                  onOpen: () => {},
                  read: {
                    state: EDIT_HISTORY_READ.READ,
                    versions: [
                      {
                        text: "",
                        writtenAt: now - 10 * MINUTE,
                        by: "review-bot[bot]",
                        deleted: { by: "grace" },
                      },
                      {
                        text: "Reusing memberships keeps removal simple.",
                        writtenAt: now - 20 * MINUTE,
                        by: "grace",
                      },
                    ],
                  },
                }}
              />
            }
          >
            Reusing memberships keeps removal simple. Ship it.
          </Comment>
        </div>
      </CatalogSection>
      <CatalogSection id="comment-draft" title="A pending comment, with no time">
        <div className="catalog-frame">
          <Comment
            author={{ name: "Grace Hopper", id: "user-grace" }}
            status={<QuietWords>Pending</QuietWords>}
            trailing={<MoreButton thing="Comment" size={BUTTON_SIZE.COMPACT} onClick={() => {}} />}
          >
            Pending review comment.
          </Comment>
        </div>
      </CatalogSection>
    </>
  );
}

export const COMMENTS_EXAMPLE: Example = {
  id: "comments",
  title: "Comments",
  Render: Comments,
};
