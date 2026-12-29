import { Effect } from "effect";
import type { HostedServiceOptions } from "./account-call.js";
import { askLiveRead, type HostedPoll, hostedCall } from "./hosted-call.js";
import { HOSTED_DEADLINE, type HostedClient, hostedClient } from "./hosted-link.js";
import type {
  InstalledSkillCreateRequest,
  InstalledSkillDiscoverRequest,
  InstalledSkillDraftRequest,
  InstalledSkillLinkRequest,
  installedSkillInstallRequestSchema,
  installedSkillRefusedDataSchema,
} from "./installed-skill-route-wire.js";
import { INSTALLED_SKILL_CALL_FAILURE, INSTALLED_SKILL_RENAMES } from "./installed-skill-view.js";
import type { InstalledSkillRefusal } from "./installed-skill-wire.js";
import type { AnyLiveRead, LiveReadAsked } from "./live-read.js";
import { HOSTED_API_ERROR } from "./service-wire.js";
import type { SkillForm } from "./skill-form.js";

const UNANSWERED = { failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED } as const;

interface FilesRefused {
  readonly failure: typeof HOSTED_API_ERROR.SKILL_FILES_REFUSED;
}

type SkillRefusedData = typeof installedSkillRefusedDataSchema.Type;

interface SkillRefused {
  readonly failure: InstalledSkillRefusal;
  readonly skillName?: string;
}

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

export class HostedInstalledSkillClient {
  readonly #hosted: HostedClient;

  constructor(options: HostedServiceOptions) {
    this.#hosted = hostedClient({
      baseUrl: options.serviceBaseUrl,
      credential: options.credential,
      requestTimeoutMs: options.requestTimeoutMs,
    });
  }

  liveRead<Read extends AnyLiveRead>(read: Read, params: LiveReadAsked<Read>, poll?: HostedPoll) {
    return askLiveRead(this.#hosted.live, read, params, poll);
  }

  read(skillId: string) {
    return hostedCall(
      this.#hosted.installedSkills.read,
      { id: skillId },
      { as: INSTALLED_SKILL_RENAMES },
    );
  }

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

  draft(params: InstalledSkillDraftRequest) {
    return Effect.map(
      hostedCall(this.#hosted.installedSkills.draft, params, {
        as: INSTALLED_SKILL_RENAMES,
        deadline: HOSTED_DEADLINE.START,
      }),
      spelledBySkill,
    );
  }

  create(params: InstalledSkillCreateRequest) {
    return Effect.map(
      hostedCall(this.#hosted.installedSkills.create, params, { as: INSTALLED_SKILL_RENAMES }),
      spelledBySkill,
    );
  }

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

  install(params: typeof installedSkillInstallRequestSchema.Type) {
    return Effect.map(
      hostedCall(this.#hosted.installedSkills.install, params, {
        as: INSTALLED_SKILL_RENAMES,
        deadline: HOSTED_DEADLINE.START,
      }),
      spelledBySkill,
    );
  }

  discover(params: InstalledSkillDiscoverRequest) {
    return hostedCall(this.#hosted.installedSkills.discover, params, {
      as: INSTALLED_SKILL_RENAMES,
      deadline: HOSTED_DEADLINE.START,
    });
  }

  link(params: InstalledSkillLinkRequest) {
    return Effect.map(
      hostedCall(this.#hosted.installedSkills.link, params, {
        as: INSTALLED_SKILL_RENAMES,
        deadline: HOSTED_DEADLINE.START,
      }),
      spelledBySkill,
    );
  }

  remove(skillId: string) {
    return hostedCall(
      this.#hosted.installedSkills.remove,
      { id: skillId },
      { as: INSTALLED_SKILL_RENAMES },
    );
  }
}
