// Probe only: times named functions, hook callbacks and React's own phases.
const REACT = /ReactFabric-prod\.js$/u;
const REACT_FUNCTIONS = new Set([
  "performWorkOnRoot",
  "renderRootSync",
  "renderRootConcurrent",
  "commitRoot",
  "flushMutationEffects",
  "flushLayoutEffects",
  "flushSpawnedWork",
  "flushPassiveEffects",
]);
const HOOKS = new Set(["useMemo", "useEffect", "useLayoutEffect", "useInsertionEffect"]);
const OURS =
  /(apps[\\/]mobile[\\/]src|vespin[\\/]packages|packages[\\/][\w-]+[\\/]src|node_modules[\\/](@shopify[\\/]flash-list|expo-router|@expo[\\/]ui|@tanstack)[\\/])/u;
module.exports = ({ types: t, template }) => {
  const wrap = template.statement(
    "{ globalThis.__trB(ID); try { BODY } finally { globalThis.__trE(); } }",
    { placeholderPattern: /^(ID|BODY)$/u },
  );
  const time = (path, id) => {
    const node = path.node;
    if (node.generator || node.async || node.__timed) return;
    node.__timed = true;
    if (!t.isBlockStatement(node.body))
      node.body = t.blockStatement([t.returnStatement(node.body)]);
    const { directives } = node.body;
    node.body = wrap({ ID: id, BODY: node.body.body });
    node.body.directives = directives ?? [];
  };
  return {
    visitor: {
      Program: {
        exit(program, state) {
          const file = state.filename ?? "";
          if (/src[\\/]trace\.js$/u.test(file)) return;
          const short = file
            .replace(/^.*node_modules[\\/]/u, "")
            .replace(/^.*vespin[^\\/]*[\\/]/u, "");
          const react = REACT.test(file);
          if (!react && !OURS.test(file)) return;
          const ids = [];
          const idOf = (name) => {
            const id = program.scope.generateUidIdentifier("tr");
            ids.push(
              t.variableDeclarator(
                id,
                t.callExpression(
                  t.memberExpression(t.identifier("globalThis"), t.identifier("__trN")),
                  [t.stringLiteral(`${name}|${short}`)],
                ),
              ),
            );
            return t.identifier(id.name);
          };
          program.traverse({
            Function(path) {
              const { node, parent, parentPath } = path;
              const name =
                node.id?.name ?? (t.isVariableDeclarator(parent) ? parent.id.name : undefined);
              const top = path.getFunctionParent() === null;
              if (react) {
                if (
                  top &&
                  ["dispatchSetState", "dispatchReducerAction", "forceStoreRerender"].includes(name)
                ) {
                  time(
                    path,
                    t.callExpression(
                      t.memberExpression(t.identifier("globalThis"), t.identifier("__trS")),
                      [t.identifier("fiber"), t.stringLiteral(name)],
                    ),
                  );
                } else if (top && name === "renderWithHooks") {
                  time(
                    path,
                    t.callExpression(
                      t.memberExpression(t.identifier("globalThis"), t.identifier("__trC")),
                      [t.identifier("Component")],
                    ),
                  );
                } else if (top && REACT_FUNCTIONS.has(name)) time(path, idOf(name));
                return;
              }
              if (t.isCallExpression(parent) && parent.arguments[0] === node) {
                const callee = t.isMemberExpression(parent.callee)
                  ? parent.callee.property.name
                  : parent.callee.name;
                if (HOOKS.has(callee)) {
                  time(path, idOf(`${callee}@${node.loc?.start.line}`));
                  return;
                }
              }
              const simple = t.isBlockStatement(node.body) && node.body.body.length < 2;
              if (top && name !== undefined && !(simple && !/^(use)?[A-Z]/u.test(name)))
                time(path, idOf(name));
              void parentPath;
            },
          });
          if (react) {
            program.traverse({
              VariableDeclarator(path) {
                const { init } = path.node;
                if (
                  t.isMemberExpression(init) &&
                  t.isMemberExpression(init.object) &&
                  init.object.property.name === "fabricUIManager" &&
                  !init.__timed
                ) {
                  init.__timed = true;
                  path.node.init = t.callExpression(
                    t.memberExpression(t.identifier("globalThis"), t.identifier("__trW")),
                    [t.stringLiteral(`${init.property.name}|fabric`), init],
                  );
                }
              },
            });
          }
          if (ids.length > 0) program.node.body.unshift(t.variableDeclaration("var", ids));
        },
      },
    },
  };
};
