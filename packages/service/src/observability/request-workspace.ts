import { Context, Effect, Option, References, type Tracer } from "effect";

const WORKSPACE_SPAN_ATTRIBUTE = "workspace.id";

export class RequestWorkspace extends Context.Service<
  RequestWorkspace,
  { readonly span: Tracer.Span; workspaceId: Option.Option<string> }
>()("@repo/service/RequestWorkspace") {}

const laterLogsAnnotated = (workspaceId: string) =>
  Effect.withFiber<void>((fiber) => {
    fiber.setContext(
      Context.add(fiber.context, References.CurrentLogAnnotations, {
        ...fiber.getRef(References.CurrentLogAnnotations),
        workspaceId,
      }),
    );

    return Effect.void;
  });

export const workspaceAnnotated = /* @__PURE__ */ Effect.fnUntraced(function* (
  workspaceId: string,
) {
  const request = yield* Effect.serviceOption(RequestWorkspace);

  if (Option.isSome(request)) {
    request.value.workspaceId = Option.some(workspaceId);
    request.value.span.attribute(WORKSPACE_SPAN_ATTRIBUTE, workspaceId);
  }

  yield* Effect.annotateCurrentSpan(WORKSPACE_SPAN_ATTRIBUTE, workspaceId);
  yield* laterLogsAnnotated(workspaceId);
});
