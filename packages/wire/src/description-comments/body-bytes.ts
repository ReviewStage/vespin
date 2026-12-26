import { MAXIMUM_ATTACHMENTS_BODY_BYTES } from "../agents/agent-attachments.js";
import { AGENT_BOUNDS } from "../agents/agent-bounds.js";
import { DESCRIPTION_COMMENT_BOUNDS } from "../tasks/description-comment-anchors.js";

export const COMMENT_ACTION_BODY_BYTES =
  DESCRIPTION_COMMENT_BOUNDS.MAX_WORDS_CHARS * 6 +
  MAXIMUM_ATTACHMENTS_BODY_BYTES +
  AGENT_BOUNDS.MAX_ATTACHMENTS * 40 +
  1_024;
