import type { DemoMemberSeeded } from "@repo/service/demo/demo-member";
import { expect, test as memberTest } from "./member.js";

const SIGN_IN = { PATH: "/sign-in", MEMBER_PARAMETER: "member" } as const;

const SIGNED_IN_STATUS = 302;

export const test = memberTest.extend<{ signedIn: DemoMemberSeeded }>({
  signedIn: async ({ member, context }, use) => {
    const signIn = await context.request.get(SIGN_IN.PATH, {
      params: { [SIGN_IN.MEMBER_PARAMETER]: member.userId },
      maxRedirects: 0,
    });

    expect(signIn.status(), await signIn.text()).toBe(SIGNED_IN_STATUS);
    await use(member);
  },
});

export { expect };
