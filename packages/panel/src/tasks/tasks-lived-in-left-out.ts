import type * as LivedInFixture from "./lived-in-fixture.js";

export const isLivedIn: typeof LivedInFixture.isLivedIn = () => false;

export const livedInTasksView: typeof LivedInFixture.livedInTasksView = (_profile, list) => list;

export const livedInAppState: typeof LivedInFixture.livedInAppState = (state) => state;

export const livedInActAnswer: typeof LivedInFixture.livedInActAnswer = () => undefined;
