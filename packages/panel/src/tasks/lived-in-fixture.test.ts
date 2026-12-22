// @vitest-environment jsdom

import { PICTURE_COMMENTS, PICTURE_COMMENTS_PULL_REQUEST } from "@repo/demo/picture-comments";
import { LIVED_IN_MEDIA } from "@repo/demo/pictures";
import { LIVED_IN_REPOSITORY } from "@repo/demo/workspace";
import { TASKS_READ } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { RUN_PROFILE } from "@repo/host/app-state";
import { describe, expect, it, vi } from "vitest";
import { MEMBER_SHOT_ID } from "./agent-fixture.js";
import { livedInActAnswer, livedInTasksView } from "./lived-in-fixture.js";
import { LIVED_IN_TASKS } from "./lived-in-world.js";
import { fixtureActAnswer } from "./tasks-fixture.js";

const PROFILE = RUN_PROFILE.AGENT_TRANSCRIPT;

const OTHER_TASK = LIVED_IN_TASKS.find((task) => task.id !== PICTURE_COMMENTS.TASK_ID)?.id ?? "";

function openTask() {
  return livedInTasksView(PROFILE, { tasks: [], workspaces: [], listStatus: TASKS_READ.READY })
    .activeTaskId;
}

describe("an agent scene over the shared world", () => {
  it("opens on its own task, then follows the tasks the reader opens and closes", () => {
    expect(openTask()).toBe(PICTURE_COMMENTS.TASK_ID);

    livedInActAnswer(PROFILE, ACT_KIND.TASKS_SELECT, { taskId: OTHER_TASK });
    expect(openTask()).toBe(OTHER_TASK);

    livedInActAnswer(PROFILE, ACT_KIND.TASKS_CLOSE, undefined);
    expect(openTask()).toBeUndefined();
  });

  it("answers for its own task and leaves another task's agents alone", () => {
    const own = livedInActAnswer(PROFILE, ACT_KIND.AGENTS_LIST, {
      taskId: PICTURE_COMMENTS.TASK_ID,
    });

    expect(own?.answer).toMatchObject({ agents: [{ id: PICTURE_COMMENTS.AGENT_ID }] });

    expect(livedInActAnswer(PROFILE, ACT_KIND.AGENTS_LIST, { taskId: OTHER_TASK })).toBeUndefined();
  });

  it("shows the shared world's own pictures", () => {
    const [[pictureId, media] = ["", undefined]] = LIVED_IN_MEDIA;

    const read = livedInActAnswer(PROFILE, ACT_KIND.AGENTS_PICTURE, {
      agentId: PICTURE_COMMENTS.AGENT_ID,
      pictureId,
    });

    expect(media).toBeDefined();
    expect(read?.answer).toEqual({ contentType: media?.mediaType, base64: media?.base64 });
  });

  it("shows the scene's own screenshot", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
      "data:image/png;base64,c2hvdA==",
    );

    const read = livedInActAnswer(PROFILE, ACT_KIND.AGENTS_PICTURE, {
      agentId: PICTURE_COMMENTS.AGENT_ID,
      pictureId: MEMBER_SHOT_ID,
    });

    expect(read?.answer).toEqual({ contentType: "image/png", base64: "c2hvdA==" });
  });

  it("answers changes for its own pull request only", () => {
    const changes = (number: number) =>
      livedInActAnswer(PROFILE, ACT_KIND.PULL_REQUESTS_CHANGES, {
        workspaceId: "workspace-stage",
        repository: LIVED_IN_REPOSITORY.VESPIN,
        number,
      });

    expect(changes(PICTURE_COMMENTS_PULL_REQUEST.number)).toBeDefined();
    expect(changes(PICTURE_COMMENTS_PULL_REQUEST.number + 1)).toBeUndefined();
  });
});

describe("the tasks fixtures", () => {
  it.each([RUN_PROFILE.TASKS, RUN_PROFILE.TASKS_COMMENTS])(
    "%s marks its open task read",
    (profile) => {
      const read = fixtureActAnswer({ profile }, ACT_KIND.TASKS_MARK_READ, { taskId: OTHER_TASK });

      expect(read).toEqual({ answer: true });
    },
  );
});
