import type { RenameWrite } from "@repo/ui/use-inline-rename";
import type { UseMutationResult } from "@tanstack/react-query";

export interface RenameTerms<Answer, Variables> {
  readonly ask: (subjectId: string, name: string) => Variables;
  readonly asked: (variables: Variables) => { readonly subjectId: string; readonly name: string };
  readonly refused: (answer: Answer) => boolean;
  readonly onRefused?:
    | ((
        answer: Answer | undefined,
        error: Error | null,
        asked: { readonly subjectId: string; readonly name: string },
      ) => void)
    | undefined;
}

export function renameWrite<Answer, Variables>(
  mutation: UseMutationResult<Answer, Error, Variables>,
  terms: RenameTerms<Answer, Variables>,
): RenameWrite {
  const { mutate, reset, variables, data, error, isPending } = mutation;
  const { onRefused } = terms;

  const refusedBy = (answer: Answer | undefined, failed: Error | null) =>
    failed !== null || (answer !== undefined && terms.refused(answer));

  return {
    run: (subjectId, name) => {
      const asked = terms.ask(subjectId, name);

      if (onRefused === undefined) return mutate(asked);
      mutate(asked, {
        onSettled: (answer, failed, variables) => {
          if (refusedBy(answer, failed)) onRefused(answer, failed, terms.asked(variables));
        },
      });
    },
    asked: variables === undefined ? undefined : terms.asked(variables),
    pending: isPending,
    refused: !isPending && refusedBy(data, error),
    reset,
  };
}
