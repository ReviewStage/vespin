import { PRODUCT_NAME } from "@repo/features/product-name";
import { inviteesOf } from "@repo/features/workspace-invitation-wire";
import { SETUP_AUDIENCE, type SetupAudience, setupSteps } from "@repo/settings";
import {
  AuthPage,
  AuthStepFoot,
  BUTTON_VARIANT,
  Button,
  ChoiceList,
  type ChoiceOption,
  EMAIL_CHIP_STATE,
  type EmailChip,
  EmailChipsField,
  FormField,
  MARK_PROVIDER,
  ProductMark,
  ProviderButton,
  TEXT_FIELD_TYPE,
  TextField,
} from "@repo/ui";
import { useState } from "react";
import { CATALOG_FAILURE } from "../catalog-failure";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const OPEN_APP = { label: `Open ${PRODUCT_NAME}`, href: "#" } as const;

const IGNORE = () => undefined;

const AUDIENCES: readonly ChoiceOption<SetupAudience>[] = [
  { value: SETUP_AUDIENCE.ME, label: "Just me" },
  { value: SETUP_AUDIENCE.TEAM, label: "With my team" },
];

function Mark(): React.JSX.Element {
  return (
    <span className="catalog-auth-mark">
      <ProductMark />
    </span>
  );
}

function ProviderChoices(): React.JSX.Element {
  return (
    <>
      <ProviderButton provider={MARK_PROVIDER.GOOGLE} name="Google" onPress={() => undefined} />
      <ProviderButton provider={MARK_PROVIDER.GITHUB} name="GitHub" onPress={() => undefined} />
    </>
  );
}

function WelcomeStep(): React.JSX.Element {
  const [audience, setAudience] = useState<SetupAudience>(SETUP_AUDIENCE.ME);

  return (
    <AuthPage
      mark={<Mark />}
      exit={{ label: "Sign out", onPress: IGNORE }}
      title={`Welcome to ${PRODUCT_NAME}`}
      foot={
        <AuthStepFoot
          at={1}
          total={setupSteps(audience).length}
          next={{ label: "Continue", onPress: IGNORE }}
        />
      }
    >
      <ChoiceList
        legend="Who you'll use it with"
        options={AUDIENCES}
        value={[audience]}
        onChange={([chosen]) => {
          if (chosen !== undefined) setAudience(chosen);
        }}
      />
    </AuthPage>
  );
}

function TeamFields(): React.JSX.Element {
  const [name, setName] = useState("Acme");
  const [typed, setTyped] = useState("");

  const [chips, setChips] = useState<readonly EmailChip[]>([
    {
      id: "dana@acme.dev",
      words: "Dana Ruiz",
      typed: "Dana Ruiz <dana@acme.dev>",
      state: EMAIL_CHIP_STATE.DRAFT,
    },
    {
      id: "theo@acme.dev",
      words: "theo@acme.dev",
      typed: "theo@acme.dev",
      state: EMAIL_CHIP_STATE.DRAFT,
    },
    {
      id: "sam@gmail",
      words: "sam@gmail",
      typed: "sam@gmail",
      state: EMAIL_CHIP_STATE.BAD,
      reason: "Not an email address",
    },
  ]);

  return (
    <>
      <FormField label="Workspace name">
        {(control) => <TextField field={control} value={name} onChange={setName} />}
      </FormField>
      <FormField label="Invite people" optional>
        {(control) => (
          <EmailChipsField
            field={control}
            chips={chips}
            typed={typed}
            onTyped={setTyped}
            placeholder="name@example.com"
            onAdd={(words) => {
              const named = new Set(inviteesOf(words).map((one) => one.email.toLowerCase()));
              setChips((now) => [
                ...now,
                ...inviteesOf(words)
                  .filter((one) => !now.some((chip) => chip.id === one.email.toLowerCase()))
                  .map((one) => ({
                    id: one.email.toLowerCase(),
                    words: one.name ?? one.email,
                    typed: one.typed,
                    state: one.invitable ? EMAIL_CHIP_STATE.DRAFT : EMAIL_CHIP_STATE.BAD,
                    reason: one.invitable ? undefined : "Not an email address",
                  })),
              ]);

              return chips.flatMap((chip) => (named.has(chip.id) ? [chip.id] : []));
            }}
            onRemove={(id) => setChips((now) => now.filter((chip) => chip.id !== id))}
          />
        )}
      </FormField>
    </>
  );
}

function EmailForm(): React.JSX.Element {
  const [email, setEmail] = useState("someone@acme-corporation.example");

  return (
    <>
      <FormField label="Work email" description={`${PRODUCT_NAME} sends a sign-in link to it.`}>
        {(control) => (
          <TextField
            field={control}
            type={TEXT_FIELD_TYPE.EMAIL}
            value={email}
            onChange={setEmail}
          />
        )}
      </FormField>
      <Button variant={BUTTON_VARIANT.PRIMARY}>Send the link</Button>
    </>
  );
}

function AuthPages(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="auth-landing" title="Landing, on its way, settled, and failed">
        <div className="catalog-screens">
          <div className="catalog-screen catalog-screen-phone">
            <AuthPage mark={<Mark />} title="Connecting GitHub…" />
          </div>
          <div className="catalog-screen catalog-screen-phone">
            <AuthPage
              mark={<Mark />}
              title="GitHub is connected to your workspace"
              description="Everyone in the workspace can use it. You can close this tab."
              action={OPEN_APP}
            />
          </div>
          <div className="catalog-screen catalog-screen-phone">
            <AuthPage
              mark={<Mark />}
              title={`${PRODUCT_NAME} could not reach Notion`}
              description="Try again in a moment."
              action={OPEN_APP}
            />
          </div>
        </div>
      </CatalogSection>
      <CatalogSection
        id="auth-steps"
        title="A step of several, first, skippable, and with a way out at the top right"
      >
        <div className="catalog-screens">
          <div className="catalog-screen catalog-screen-phone">
            <WelcomeStep />
          </div>
          <div className="catalog-screen">
            <AuthPage
              mark={<Mark />}
              title="Connect GitHub"
              foot={<AuthStepFoot at={3} total={4} onBack={IGNORE} onSkip={IGNORE} />}
              exit={{ label: "Sign out", onPress: IGNORE }}
            >
              <ProviderChoices />
            </AuthPage>
          </div>
          <div className="catalog-screen catalog-screen-phone">
            <AuthPage
              mark={<Mark />}
              title="New workspace"
              foot={
                <AuthStepFoot
                  at={2}
                  total={5}
                  onBack={IGNORE}
                  next={{ label: "Create", onPress: IGNORE }}
                />
              }
            >
              <TeamFields />
            </AuthPage>
          </div>
        </div>
      </CatalogSection>
      <CatalogSection id="auth-narrow" title="Phone width, a form, long words, an error">
        <div className="catalog-screens">
          <div className="catalog-screen catalog-screen-phone">
            <AuthPage
              mark={<Mark />}
              title="Join acme-corporation-engineering-platform"
              description="Sign in with the provider your workspace administrator connected."
              error={{
                words: "The provider refused the request. Try again, or ask an administrator.",
                failure: CATALOG_FAILURE,
              }}
            >
              <ProviderChoices />
            </AuthPage>
          </div>
          <div className="catalog-screen catalog-screen-phone">
            <AuthPage mark={<Mark />} title="Sign in with email">
              <EmailForm />
            </AuthPage>
          </div>
        </div>
      </CatalogSection>
    </>
  );
}

export const AUTH_PAGE_EXAMPLE: Example = {
  id: "auth-page",
  title: "Auth page",
  Render: AuthPages,
};
