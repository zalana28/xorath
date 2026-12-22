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
export function statement(i, expr) {
  assert(
    typeof expr === "string" &&
      expr.length <= 128 &&
      !expr.includes("//") &&
      !expr.includes("/*") &&
      !expr.includes("*/") &&
      /^[a-zA-Z0-9 +*/()._-]+$/.test(expr) &&
      !/--|\/\*|\*\//.test(expr),
  );
  const tokens = expr.match(/[a-zA-Z_][a-zA-Z0-9_]*/g) || [];
  const allowed = [
    ...jobs[i][1].split(", "),
    "ceil",
    "ceiling",
    "floor",
    "round",
  ];
  assert(tokens.every((t) => allowed.includes(t.toLowerCase())));
  return "UPDATE payments SET " + jobs[i][0] + " = " + expr + ";";
}
export function compile(p) {
  assert(p.length === 4);
  return {
    fee: moduleText(0, p[0]),
    total: moduleText(1, p[1]),
    sql: [statement(0, p[2]), statement(1, p[3])],
  };
}
export const expected = (amount, rebate) => {
  const fee = Math.trunc((amount + 99) / 100);
  return [fee, amount + fee - rebate];
};
export async function checkPart(i, expr) {
  const j = i % 2;
  const sql = i >= 2;
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(schema);
    const fn = sql
      ? null
      : (
          await import(
            "data:text/javascript," + encodeURIComponent(moduleText(j, expr))
          )
        )[jobs[j][0]];
    const insert = db.prepare("INSERT INTO payments VALUES(?,?,?,?,?)");
    const edit = sql ? db.prepare(statement(j, expr)) : null;
    const cases = [];
    for (const n of [
      1, 2, 49, 99, 100, 101, 199, 200, 201, 9999999, 203948, 777, 1201, 5000,
      10,
    ]) {
      const rebate = n % 7,
        [fee, total] = expected(n, rebate);
      const id = cases.length + 1;
      insert.run(id, n, rebate, j ? fee : 0, 0);
      cases.push({ n, rebate, fee, total });
    }
    if (edit) edit.run();
    const rows = db.prepare("SELECT * FROM payments ORDER BY id").all();
    for (const [k, c] of cases.entries()) {
      const got = sql
        ? rows[k][jobs[j][0]]
        : j
          ? fn(c.n, c.fee, c.rebate)
          : fn(c.n);
      assert.equal(
        got,
        j ? c.total : c.fee,
        "Wrong result for " +
          JSON.stringify({
            amount: c.n,
            rebate: c.rebate,
            got,
            expected: j ? c.total : c.fee,
          }),
      );
    }
  } finally {
    db.close();
  }
}
