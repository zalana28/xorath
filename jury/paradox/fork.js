const records = JSON.parse(document.querySelector("#records").textContent);
const branches = Array.from(document.querySelectorAll(".branch"));
const cells = Array.from(document.querySelectorAll("tbody tr"));
const paths = document.querySelectorAll(".paths path");
const comparison = document.querySelector("#compare");
const winner = records.findIndex((r) => r.won);
const other = records.findIndex(
  (r) => !r.won && r.rows === records[winner].rows,
);
function select(index) {
  const r = records[index];
  for (const [i, button] of branches.entries()) {
    button.setAttribute("aria-pressed", String(i === index));
    paths[i].classList.toggle("picked", i === index && !r.won);
  }
  const count = r.rows + " rows";
  document.querySelector("#vm").textContent = "VM " + index;
  document.querySelector("#result").textContent =
    count + (r.won ? " · Port " + r.port : " · Rejected");
  document.querySelector(".outcome").toggleAttribute("data-bad", !r.won);
  document.querySelector("#verdict").textContent = r.reason;
  document.querySelector("#selected").textContent = "VM " + index;
  for (const [i, row] of cells.entries()) {
    const actual = r.codes[i],
      bad = actual !== records[winner].codes[i];
    row.cells[2].textContent = bad ? actual + " ×" : String(actual);
    row.cells[2].classList.toggle("mismatch", bad);
  }
  comparison.textContent = "Compare VM " + (r.won ? other : winner);
  comparison.onclick = () => select(r.won ? other : winner);
  document.querySelector("#inspect").href = "replay/#forks-" + index;
}
branches.forEach((button, i) => {
  button.onclick = () => select(i);
});
select(winner);
