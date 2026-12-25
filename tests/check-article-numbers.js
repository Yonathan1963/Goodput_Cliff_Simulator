/* Checks the simulator against the numbers printed in Part 20.
   Run with: node tests/check-article-numbers.js */
"use strict";
const { run } = require("../js/engine.js");
let failed = 0, count = 0;
function check(name, value, digits, printed) {
  count++;
  const got = value.toFixed(digits);
  if (got !== printed) { failed++; console.log(`DIFFERENT  ${name}: article ${printed}, simulator ${got}`); }
}
/* Table 5: load, tokens per second, goodput, percent within target */
for (const [load, tok, good, share] of [[4, "1016", "4.0", "100"], [6, "1539", "6.1", "100"], [8, "2053", "7.9", "98"], [9, "2300", "5.9", "65"], [9.5, "2395", "0.3", "3"], [12, "2399", "0.1", "1"]]) {
  const r = run({ load });
  check(`Table 5, ${load} req/s, tokens`, r.tokens, 0, tok); check(`Table 5, ${load} req/s, goodput`, r.goodput, 1, good); check(`Table 5, ${load} req/s, share`, r.share * 100, 0, share);
}
/* Table 6: load, tokens and goodput with limit 64, then with limit 256 */
for (const [load, t64, g64, t256, g256] of [[8, "2053", "7.9", "2053", "8.1"], [10, "2396", "0.2", "2554", "9.9"], [11, "2398", "0.1", "2806", "10.1"], [12, "2399", "0.1", "3057", "5.5"], [14, "2399", "0.1", "3553", "0.1"]]) {
  const a = run({ load }), b = run({ load, batch: 256 });
  check(`Table 6, ${load}, 64, tokens`, a.tokens, 0, t64); check(`Table 6, ${load}, 64, goodput`, a.goodput, 1, g64);
  check(`Table 6, ${load}, 256, tokens`, b.tokens, 0, t256); check(`Table 6, ${load}, 256, goodput`, b.goodput, 1, g256);
}
/* Table 7: percent within target for the load that is left per replica.
   18 each gives 0.5 percent, which the article prints as 0, so this one is checked with one digit. */
for (const [load, digits, share] of [[4.8, 0, "100"], [7.2, 0, "100"], [18, 1, "0.5"]]) check(`Table 7, ${load} each`, run({ load }).share * 100, digits, share);
/* Table 14: the study check */
for (const [name, p, ttft, tpot, done, results, costDone, costGood] of [
  ["today", {}, "1.2", "29", "8.07", "7.5", "0.83", "0.88"],
  ["proposal", { load: 12, batch: 256, quality: 91 }, "0.4", "57", "12.03", "5.0", "0.55", "1.34"],
  ["better", { load: 10, batch: 256 }, "0.3", "40", "10.03", "9.4", "0.66", "0.71"]]) {
  const r = run(p);
  check(`Table 14, ${name}, TTFT`, r.ttft99, 1, ttft); check(`Table 14, ${name}, TPOT`, r.tpot99, 0, tpot); check(`Table 14, ${name}, completed`, r.done, 2, done);
  check(`Table 14, ${name}, good results`, r.results, 1, results); check(`Table 14, ${name}, cost completed`, r.costDone, 2, costDone); check(`Table 14, ${name}, cost good`, r.costGood, 2, costGood);
}
console.log(failed ? `${failed} of ${count} numbers differ.` : `All ${count} numbers match the article.`);
process.exit(failed ? 1 : 0);
