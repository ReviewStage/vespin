import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import {
  confirmingHold,
  desktopQuit,
  LEAVE,
  LEAVE_ANSWER,
  type LeaveQuestion,
  leaveGate,
  leaveQuestion,
  QUIT_STAGE,
  unsavedWorkHolders,
} from "./quit.js";

interface Asked {
  readonly question: LeaveQuestion;
  readonly answer: (leave: boolean) => void;
}

function composedQuit(holdFirst?: () => boolean) {
  const panel = Symbol("panel");
  const unsavedWork = unsavedWorkHolders<symbol>(() => false);
  const atStake = () => ({ unsavedWork: unsavedWork.holding() });
  const asked: Asked[] = [];

  const askFirst = leaveGate({
    atStake,
    ask: (question) =>
      new Promise<boolean>((answer) => {
        asked.push({ question, answer });
      }),
  });

  const quit = desktopQuit();

  if (holdFirst) quit.holdWhile(holdFirst);
  let quitAgain = 0;
  quit.holdWhile(
    confirmingHold({
      standing: () => leaveQuestion(LEAVE.QUIT, atStake()) !== undefined,
      confirm: () => askFirst(LEAVE.QUIT),
      again: () => {
        quitAgain += 1;
      },
    }),
  );

  return {
    quit,
    askFirst,
    asked,
    quitsAgain: () => quitAgain,
    tell: (holding: boolean) => unsavedWork.tell(panel, holding),
  };
}

function returnPresses(question: LeaveQuestion): string | undefined {
  return question.buttons[question.defaultId];
}

const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

it("a quit with unsaved description words asks first, with Cancel what Return and Esc press, and quits only once told to", async () => {
  const { quit, asked, quitsAgain, tell } = composedQuit();
  tell(true);

  assert.equal(quit.held(), true);
  assert.equal(asked.length, 1);
  const [first] = asked;
  assert.ok(first !== undefined);
  const { question, answer } = first;
  assert.equal(question.message, "Quit Vespin?");
  assert.equal(question.detail, "Edits that haven't saved will be lost.");
  assert.equal(returnPresses(question), "Cancel");
  assert.equal(question.cancelId, question.defaultId);
  assert.equal(question.buttons[LEAVE_ANSWER], "Quit");

  assert.equal(quit.held(), true);
  assert.equal(asked.length, 1);

  answer(false);
  await settled();
  assert.equal(quitsAgain(), 0);
  assert.equal(quit.stage(), QUIT_STAGE.STANDING);

  assert.equal(quit.held(), true);
  asked[1]?.answer(true);
  await settled();
  assert.equal(quitsAgain(), 1);
  assert.equal(quit.held(), false);
});
