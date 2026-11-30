/**
 * busy-account-server.ts -- the rig's busy account as the stub sign-in meets it under `-busyAccount true` beside `-authServer stub` (`busy-account-answers.ts`): answered in the app over the files the rig lays in its Documents, or, where the launch names `-busyAccountOrigin`, by the rig's own process on the Mac (`tools/busy-account/serve.ts`), so answering lands on no thread of the app's.
 */

import { File, Paths } from "expo-file-system";
import { busyAccountAnswers } from "./busy-account-answers.js";
import { hostStateRootIn } from "./expo-file-system.js";
import { type StubAnswer, stubAuthFetch } from "./stub-auth-server.js";

/** The seed's answers, beside the local copy under the host's state root. */
const ANSWERS = `${hostStateRootIn(Paths.document.uri)}/busy-account`;

/** The header the rig's process answers with where the busy account has no answer, so the stub's own answers the request. */
const UNANSWERED_HEADER = "x-busy-account-unanswered";

/** The answers' file `name` in the app's Documents. */
function answerFile(name: string): File {
  return new File(`file://${ANSWERS}/${name}`);
}

/** The busy account answered in the app, over the files the rig laid in its Documents. */
export const busyAccountAnswer: StubAnswer = busyAccountAnswers({
  text: (name) => {
    const file = answerFile(name);

    return file.exists ? file.text() : Promise.resolve(undefined);
  },
  textSync: (name) => {
    const file = answerFile(name);

    return file.exists ? file.textSync() : undefined;
  },
  write: (name, text) => answerFile(name).writeSync(text),
});

/**
 * The busy account answered by the rig's process at `origin`, each request
 * sent there as it was asked over the network the app had before the stub
 * stood, and answered by the stub's own where the process has no answer
 * for it.
 */
export function busyAccountAt(origin: string): StubAnswer {
  const network = globalThis.fetch;

  return (request) => {
    const url = new URL(request.url);
    // Note that the stub's own answers a copy whose body was never read, since sending the request reads its body and a read body cannot be read again.
    const unread = request.clone();

    return (async () => {
      const body =
        request.method === "GET" || request.method === "HEAD"
          ? undefined
          : await request.arrayBuffer();

      const answer = await network(`${origin}${url.pathname}${url.search}`, {
        method: request.method,
        headers: request.headers,
        ...(body === undefined ? undefined : { body }),
      });

      return answer.headers.has(UNANSWERED_HEADER) ? stubAuthFetch(unread) : answer;
    })();
  };
}
