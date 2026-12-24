import { File, Paths } from "expo-file-system";
import { hostStateRootIn } from "../host/expo-file-system.js";
import { type StubAnswer, stubAuthFetch } from "../host/stub-auth-server.js";
import { busyAccountAnswers } from "./busy-account-answers.js";

const ANSWERS = `${hostStateRootIn(Paths.document.uri)}/busy-account`;

const UNANSWERED_HEADER = "x-busy-account-unanswered";

function answerFile(name: string): File {
  return new File(`file://${ANSWERS}/${name}`);
}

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

export function busyAccountAt(origin: string): StubAnswer {
  const network = globalThis.fetch;

  return (request) => {
    const url = new URL(request.url);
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
