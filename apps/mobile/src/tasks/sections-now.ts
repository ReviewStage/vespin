import type { TaskSection, TaskSections } from "@repo/features/task-section-wire";
import { NO_TASK_SECTIONS } from "@repo/features/task-sections-model";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { appState } from "../host/use-app-state.js";

export function selectReadSections(state: AppStateSnapshot): TaskSections {
  return state.tasks.taskSections ?? NO_TASK_SECTIONS;
}

export function sectionsNow(): TaskSections {
  const state = appState.now();

  return state === undefined ? NO_TASK_SECTIONS : selectReadSections(state);
}

export function sectionNow(section: TaskSection): TaskSection {
  return sectionsNow().sections.find((each) => each.id === section.id) ?? section;
}
