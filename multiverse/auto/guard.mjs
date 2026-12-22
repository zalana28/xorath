import { parse } from "acorn";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
export const hash = (value) => createHash("sha256").update(value).digest("hex");
const parseModule = (s) =>
  parse(s, { sourceType: "module", ecmaVersion: 2024 });
const methods = ["min", "max", "round", "ceil", "floor", "abs"];
function safe(node, names, depth = 0) {
  assert(depth <= 16);
  const visit = (n) => safe(n, names, depth + 1);
  switch (node.type) {
    case "Literal":
      assert(Number.isFinite(node.value) && Math.abs(node.value) <= 1e9);
      break;
    case "Identifier":
      assert(names.includes(node.name));
      break;
    case "ConditionalExpression":
      visit(node.test);
      visit(node.consequent);
      visit(node.alternate);
      break;
    case "UnaryExpression":
      assert(["+", "-", "!"].includes(node.operator));
      visit(node.argument);
      break;
    case "BinaryExpression":
      assert(
        ["+", "-", "*", "/", "%", ">", "<", ">=", "<=", "===", "!=="].includes(
          node.operator,
        ),
      );
      visit(node.left);
      visit(node.right);
      break;
    case "CallExpression": {
      const f = node.callee;
      assert(
        f.type === "MemberExpression" &&
          !f.computed &&
          f.object.type === "Identifier" &&
          f.object.name === "Math" &&
          methods.includes(f.property.name),
      );
      assert(node.arguments.length >= 1 && node.arguments.length <= 6);
      node.arguments.forEach(visit);
      break;
    }
    default:
      throw Error("Unsupported expression " + node.type);
  }
}
export function inspect(source) {
  assert(source.length <= 2048);
  const program = parseModule(source);
  assert.equal(program.body.length, 1);
  const d = program.body[0];
  assert(
    d.type === "ExportNamedDeclaration" &&
      d.declaration?.type === "FunctionDeclaration",
  );
  const f = d.declaration;
  assert(
    !f.async &&
      !f.generator &&
      f.params.length >= 1 &&
      f.params.length <= 8 &&
      f.params.every((p) => p.type === "Identifier" && p.name !== "Math"),
  );
  const names = f.params.map((p) => p.name);
  assert(f.body.body.length === 1 && f.body.body[0].type === "ReturnStatement");
  const expr = f.body.body[0].argument;
  safe(expr, names);
  return { name: f.id.name, names, start: expr.start, end: expr.end };
}
export function patch(source, reply) {
  const { start, end } = inspect(source);
  const match = reply.match(/\breturn[ \t]+([^;\n`]+)/);
  if (!match) throw Error("Return statement required");
  const result = source.slice(0, start) + match[1].trim() + source.slice(end);
  inspect(result);
  return result;
}
export async function failures(source, cases) {
  const { name, names } = inspect(source);
  const fn = (
    await import("data:text/javascript," + encodeURIComponent(source))
  )[name];
  assert(cases.length > 0);
  const errors = [];
  for (const [args, expected] of cases) {
    assert(
      args.length === names.length &&
        args.every(Number.isFinite) &&
        Number.isFinite(expected),
    );
    const actual = fn(...args);
    if (actual !== expected) errors.push({ args, expected, actual });
  }
  return errors;
}
