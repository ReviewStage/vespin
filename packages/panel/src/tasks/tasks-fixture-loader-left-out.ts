import type * as TasksFixtureLoader from "./tasks-fixture-loader.js";

export const loadTasksFixture: typeof TasksFixtureLoader.loadTasksFixture = () => Promise.resolve();

export const handFixtureClient: typeof TasksFixtureLoader.handFixtureClient = () => () => undefined;

export const fixtureClient: typeof TasksFixtureLoader.fixtureClient = () => undefined;

export const loadedTasksFixture: typeof TasksFixtureLoader.loadedTasksFixture = () => undefined;

export const useTasksFixtureLanded: typeof TasksFixtureLoader.useTasksFixtureLanded = () => true;
