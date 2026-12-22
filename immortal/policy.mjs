import assert from "node:assert/strict";
import { parse } from "acorn";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
export const digest = (x) =>
  createHash("sha256")
    .update(typeof x === "string" ? x : JSON.stringify(x))
    .digest("hex");
export const jobs = [
  [
    "fee",
    "amount",
    "Charge one cent for each started block of 100 cents of amount. Always round UP. Examples 99 gives 1, 101 gives 2, 200 gives 2.",
  ],
  [
    "total",
    "amount, fee, rebate",
    "The customer pays the amount plus the fee minus the rebate. Example 100, 4, 3 gives 101.",
  ],
];
export const schema =
  "CREATE TABLE payments (id INTEGER PRIMARY KEY, amount INTEGER NOT NULL, rebate INTEGER NOT NULL, fee INTEGER NOT NULL, total INTEGER NOT NULL) STRICT";
export function moduleText(index, expr) {
  const [name, args] = jobs[index];
  assert(
    typeof expr === "string" &&
      expr.length <= 128 &&
      !expr.includes("//") &&
      !expr.includes("/*") &&
      !expr.includes("*/") &&
      /^[\w +*/().,-]+$/.test(expr),
  );
  const tree = parse("(" + expr + ")", { ecmaVersion: 2024 });
  assert.equal(tree.body.length, 1);
  function check(n, depth) {
    assert(depth < 12);
    if (n.type === "Literal")
      return assert(
        Number.isSafeInteger(n.value) && n.value >= 0 && n.value <= 100000,
      );
    if (n.type === "Identifier")
      return assert(args.split(", ").includes(n.name));
    if (
      n.type === "BinaryExpression" &&
      ["+", "-", "*", "/"].includes(n.operator)
    ) {
      check(n.left, depth + 1);
      check(n.right, depth + 1);
      return;
    }
    assert(
      n.type === "CallExpression" &&
        n.callee.type === "MemberExpression" &&
        !n.callee.computed &&
        n.callee.object.name === "Math" &&
        ["ceil", "floor", "round"].includes(n.callee.property.name) &&
        n.arguments.length === 1,
    );
    check(n.arguments[0], depth + 1);
  }
  check(tree.body[0].expression, 0);
  return (
    "export function " + name + "(" + args + ") {\n  return " + expr + ";\n}\n"
  );
}
// The compiler owns the predicate. Proposals may only supply arithmetic.
export function statement(i, expr) {
  assert(
    typeof expr === "string" &&
      expr.length <= 128 &&
      /^[a-zA-Z0-9 +*/().,_-]+$/.test(expr) &&
      !/--|\/\*|\*\/|\/\//.test(expr),
    "SQL arithmetic only",
  );
  const allowed = [
    ...jobs[i][1].split(", "),
    "ceil",
    "ceiling",
    "floor",
    "round",
  ];
  assert(
    (expr.match(/[a-zA-Z_][a-zA-Z0-9_]*/g) || []).every((t) =>
      allowed.includes(t.toLowerCase()),
    ),
    "Unapproved column or function",
  );
  let depth = 0;
  for (const c of expr) {
    if (c === "(") depth++;
    if (c === ")") depth--;
    assert(
      depth >= 0 && depth < 14 && (c !== "," || depth > 0),
      "Parentheses or comma",
    );
  }
  assert.equal(depth, 0);
  const col = jobs[i][0];
  const query =
    "UPDATE payments SET " +
    col +
    " = (" +
    expr +
    ") WHERE id IN (SELECT id FROM damaged) AND " +
    col +
    " IS NOT (" +
    expr +
    ")";
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(schema + "; CREATE TEMP TABLE damaged(id INTEGER PRIMARY KEY)");
    db.prepare(query);
  } finally {
    db.close();
  }
  return query;
}
export function compile(p) {
  assert.equal(p.length, 4);
  return {
    code: { fee: moduleText(0, p[0]), total: moduleText(1, p[1]) },
    sql: [statement(0, p[2]), statement(1, p[3])],
  };
}
export function extract(i, reply) {
  const text = reply
    .trim()
    .replace(/^```\w*\s*/, "")
    .replace(/\s*```$/, "")
    .replace(/^`([^`]+)`$/, "$1")
    .trim();
  if (i < 2) return text.match(/return\s+([^;\n]+)/)?.[1].trim();
  return text
    .split(/[;\n]/)[0]
    .trim()
    .replace(/^(?:UPDATE payments SET )?\w+\s*=\s*/i, "")
    .replace(/^`([^`]+)`$/, "$1");
}
