import type * as LivedInFixture from "./lived-in-fixture.js";

export const drawsCast: typeof LivedInFixture.drawsCast = () => false;

export const livedInReader: typeof LivedInFixture.livedInReader = () => undefined;

export const livedInTasksView: typeof LivedInFixture.livedInTasksView = (_profile, list) => list;

export const livedInAppState: typeof LivedInFixture.livedInAppState = (state) => state;

export const livedInActAnswer: typeof LivedInFixture.livedInActAnswer = () => undefined;
