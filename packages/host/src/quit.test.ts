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

/**
 * The quit and every way out beside it, as main composes them: while a panel
 * holds unsaved words, a quit, a restart to update, and a sign-out ask first, with Cancel the default and
 * each thing that would be lost named; while nothing would be, none of them
 * asks; and the updater's own quit, behind a finished teardown, is never
 * held. Synthetic windows throughout.
 */

/** One question put, and the answer the developer gives it. */
interface Asked {
  readonly question: LeaveQuestion;
  readonly answer: (leave: boolean) => void;
}

/**
 * Main's quit over a panel that tells whether it holds unsaved work, with
 * every question asked kept for the test to answer and every quit asked
 * again counted.
 */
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

/** The label of the button Return presses. */
function returnPresses(question: LeaveQuestion): string | undefined {
  return question.buttons[question.defaultId];
}

/** Lets the question's answer reach whoever waits on it: every promise it settles runs before the next turn. */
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

  // A second quit while the sheet stands asks nothing more.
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
