// Merge the reviewers' final TSV decisions. Run only on explicit request.
import { readFileSync } from "node:fs";

const counts = new Map(["확인", "부분", "미해결", "미검증"].map((s) => [s, 0]));
const results = new Map();
const total = 71;

function fail(message) {
  console.error(message);
  process.exit(2);
}

for (const file of process.argv.slice(2)) {
  let input;
  try {
    input = readFileSync(file, "utf8");
  } catch {
    fail(`Cannot read ${file}`);
  }
  for (const [index, line] of input.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const fields = line.split("\t").map((field) => field.trim());
    const [key, label, verdict, evidence] = fields;
    const id = Number(key);
    if (fields.length !== 4 || !label || !evidence || !counts.has(verdict) ||
        !Number.isInteger(id) || String(id) !== key || id < 1 || id > total) {
      fail(`Invalid review at ${file}:${index + 1}`);
    }
    if (results.has(id)) fail(`Conflicting or duplicate decisions for #${id}`);
    results.set(id, fields.map((s) => s.replaceAll("|", "\\|")).join(" | "));
    counts.set(verdict, counts.get(verdict) + 1);
  }
}

const ids = Array.from({ length: total }, (_, i) => i + 1);
const missing = ids.filter((id) => !results.has(id));
if (missing.length) fail(`Missing checks: ${missing.join(", ")}`);

console.log("# RFP Manager 검증 결과\n");
console.log([...counts].map(([s, n]) => `${s} ${n}건`).join(" · "));
console.log("\n| 번호 | 항목 | 판정 | 근거 및 한계 |\n|---:|---|---|---|");
for (const id of ids) console.log(`| ${results.get(id)} |`);
if (counts.get("확인") !== total) process.exitCode = 1;
