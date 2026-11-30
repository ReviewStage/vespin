import { Effect } from "effect";
import type { HostedServiceOptions } from "./account-call.js";
import { askLiveRead, type HostedPoll, hostedCall } from "./hosted-call.js";
import { HOSTED_DEADLINE, type HostedClient, hostedClient } from "./hosted-link.js";
import type {
  InstalledSkillCreateRequest,
  InstalledSkillDraftRequest,
  InstalledSkillImportRequest,
  installedSkillRefusedDataSchema,
} from "./installed-skill-route-wire.js";
import {
  INSTALLED_SKILL_CALL_FAILURE,
  INSTALLED_SKILL_RENAMES,
  type InstalledSkillInstallParams,
} from "./installed-skill-view.js";
import type { InstalledSkillRefusal } from "./installed-skill-wire.js";
import type { AnyLiveRead, LiveReadAsked } from "./live-read.js";
import { HOSTED_API_ERROR } from "./service-wire.js";
import type { SkillForm } from "./skill-form.js";

/**
 * installed-skill-client.ts -- the window's side of the skills members install into the app, as the host asks the service for them.
 *
 * Every call is a procedure of the hosted contract
 * (`contract/installed-skills.ts`) carried by the one account call
 * (`hosted-link.ts`), so the bearer is read fresh per attempt and a 401 is
 * renewed and retried once. Each call answers what the service said or why
 * there is no answer (`hostedCall`), never a failure, because every caller
 * does the same with one: says why, and offers to try again. A skill's
 * files refused are answered by the store's reason, with its name where
 * the service said.
 * A draft, a preview, and an install read GitHub on the service before
 * they answer, so they wait as long as a Start does. Each write answers the
 * service's answer whole, the transaction it committed in among it, which
 * the host waits for on the skills it holds live (`INSTALLED_SKILLS_READ`).
 */

const UNANSWERED = { failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED } as const;

/** A skill's files refused, as `hostedCall` reads the refusal. */
interface FilesRefused {
  readonly failure: typeof HOSTED_API_ERROR.SKILL_FILES_REFUSED;
}

/** The skill a refusal names and why, as the service carried them. */
type SkillRefusedData = typeof installedSkillRefusedDataSchema.Type;

/** A skill's files refused, by the store's reason, as the window hears it. */
interface SkillRefused {
  readonly failure: InstalledSkillRefusal;
  readonly skillName?: string;
}

/**
 * A call's answer with a skill's files refused spelled by the store's
 * reason, as the window shipped hearing it, and unanswered where the
 * service gave none; every other answer as it stands.
 */
function spelledBySkill<Answer extends object>(
  answer: Answer,
): Exclude<Answer, FilesRefused> | SkillRefused | typeof UNANSWERED {
  if (!("failure" in answer) || answer.failure !== HOSTED_API_ERROR.SKILL_FILES_REFUSED) {
    // SAFETY: only a failure spelled as files refused is taken out, and this is none.
    return answer as Exclude<Answer, FilesRefused>;
  }

  // SAFETY: `hostedCall` carries files refused with the fields the refusal declares.
  const { skillName, skillRefusal } = answer as SkillRefusedData;

  if (skillRefusal === undefined) return UNANSWERED;

  return { failure: skillRefusal, ...(skillName === undefined ? undefined : { skillName }) };
}

/** The window's reads and writes of installed skills. */
export class HostedInstalledSkillClient {
  readonly #hosted: HostedClient;

  constructor(options: HostedServiceOptions) {
    this.#hosted = hostedClient({
      baseUrl: options.serviceBaseUrl,
      credential: options.credential,
      requestTimeoutMs: options.requestTimeoutMs,
    });
  }

  /** A declared live read sealed for following, or polled where `poll` asks (`askLiveRead`). */
  liveRead<Read extends AnyLiveRead>(read: Read, params: LiveReadAsked<Read>, poll?: HostedPoll) {
    return askLiveRead(this.#hosted.live, read, params, poll);
  }

  /** One skill read whole: its `SKILL.md` and every file's path and size. */
  read(skillId: string) {
    return hostedCall(
      this.#hosted.installedSkills.read,
      { id: skillId },
      { as: INSTALLED_SKILL_RENAMES },
    );
  }

  /** What a paste would install, read in the workspace whose GitHub installation reaches its source; nothing is written. */
  preview(workspaceId: string, text: string) {
    return Effect.map(
      hostedCall(
        this.#hosted.installedSkills.preview,
        { workspaceId, text },
        { as: INSTALLED_SKILL_RENAMES, deadline: HOSTED_DEADLINE.START },
      ),
      spelledBySkill,
    );
  }

  /** What a paste fills Create skill's form with, read in the workspace whose GitHub installation reaches its source; nothing is written. */
  draft(params: InstalledSkillDraftRequest) {
    return Effect.map(
      hostedCall(this.#hosted.installedSkills.draft, params, {
        as: INSTALLED_SKILL_RENAMES,
        deadline: HOSTED_DEADLINE.START,
      }),
      spelledBySkill,
    );
  }

  /** The skill a form makes, created in the scope asked. */
  create(params: InstalledSkillCreateRequest) {
    return Effect.map(
      hostedCall(this.#hosted.installedSkills.create, params, { as: INSTALLED_SKILL_RENAMES }),
      spelledBySkill,
    );
  }

  /** A skill the account manages written over from a form. */
  update(skillId: string, form: SkillForm) {
    return Effect.map(
      hostedCall(
        this.#hosted.installedSkills.update,
        { params: { id: skillId }, body: { form } },
        { as: INSTALLED_SKILL_RENAMES },
      ),
      spelledBySkill,
    );
  }

  /** The skills a paste makes, installed in the scope asked, all or none. */
  install(params: InstalledSkillInstallParams) {
    return Effect.map(
      hostedCall(this.#hosted.installedSkills.install, params, {
        as: INSTALLED_SKILL_RENAMES,
        deadline: HOSTED_DEADLINE.START,
      }),
      spelledBySkill,
    );
  }

  /** One skill's folder read from a Mac, installed in the scope asked under the name asked, else its own. */
  importFolder(params: InstalledSkillImportRequest) {
    return Effect.map(
      // Note that a folder's files run to megabytes, so its upload waits as long as a Start does.
      hostedCall(this.#hosted.installedSkills.importFolder, params, {
        as: INSTALLED_SKILL_RENAMES,
        deadline: HOSTED_DEADLINE.START,
      }),
      spelledBySkill,
    );
  }

  /** One skill removed with its files. */
  remove(skillId: string) {
    return hostedCall(
      this.#hosted.installedSkills.remove,
      { id: skillId },
      { as: INSTALLED_SKILL_RENAMES },
    );
  }
}
