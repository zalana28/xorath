import { parse } from "acorn";
import { inspect, patch } from "./guard.mjs";
// Lift arithmetic into a numerator/denominator pair. Preserve the final rounding site.
function fraction(node, text) {
  const raw = (n) => text.slice(n.start, n.end);
  if (
    node.type !== "BinaryExpression" ||
    !["+", "-", "*", "/"].includes(node.operator)
  )
    return [raw(node), "1"];
  const [a, b] = fraction(node.left, text),
    [c, d] = fraction(node.right, text);
  const mul = (x, y) =>
    x === "1" ? y : y === "1" ? x : "(" + x + " * " + y + ")";
  if (node.operator === "*") return [mul(a, c), mul(b, d)];
  if (node.operator === "/") return [mul(a, d), mul(b, c)];
  return [
    "(" + mul(a, d) + " " + node.operator + " " + mul(c, b) + ")",
    mul(b, d),
  ];
}
export function* variants(source, proposal) {
  inspect(proposal);
  yield { code: proposal, rule: "model" };
  const root = parse(proposal, { sourceType: "module", ecmaVersion: 2024 })
    .body[0].declaration.body.body[0].argument;
  if (root.type !== "CallExpression" || root.arguments.length !== 1) return;
  const inner = root.arguments[0];
  const [top, bottom] = fraction(inner, proposal);
  const emit = (name, expr) =>
    patch(source, "return Math." + name + "(" + expr + ");");
  if (bottom !== "1")
    yield {
      code: emit(root.callee.property.name, top + " / " + bottom),
      rule: "defer division",
    };
  for (const name of ["ceil", "round", "floor", "abs"]) {
    yield {
      code: emit(name, proposal.slice(inner.start, inner.end)),
      rule: "rounding operator",
    };
    if (inner.type === "BinaryExpression" && inner.operator === "*") {
      const { left, right } = inner;
      for (const [a, b] of [
        [left, right],
        [right, left],
      ]) {
        const arg = proposal.slice(a.start, a.end),
          term = proposal.slice(b.start, b.end);
        yield {
          code: patch(
            source,
            "return Math." + name + "(" + arg + ") * (" + term + ");",
          ),
          rule: "move rounding boundary",
        };
      }
    }
  }
}
