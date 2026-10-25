#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const BUDGET_BYTES = 24000;
const rootDir = process.cwd();

function findRuleFiles(dir, fileList = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        entry.name === "node_modules" ||
        entry.name === ".next" ||
        entry.name === ".git"
      ) {
        continue;
      }
      findRuleFiles(fullPath, fileList);
    } else if (entry.isFile() || entry.isSymbolicLink()) {
      if (entry.name === "AGENTS.md" || entry.name === "CLAUDE.md") {
        fileList.push(fullPath);
      }
    }
  }
  return fileList;
}

const ruleFiles = findRuleFiles(rootDir);
let failed = false;

console.log("Checking agent rule file sizes (budget: 24,000 bytes)...\n");

for (const filePath of ruleFiles) {
  const relPath = path.relative(rootDir, filePath);
  const stats = fs.statSync(filePath);
  const size = stats.size;
  const pct = ((size / BUDGET_BYTES) * 100).toFixed(1);

  if (path.basename(filePath) === "AGENTS.md") {
    if (size > BUDGET_BYTES) {
      console.error(
        `❌ FAIL: ${relPath} is ${size} bytes (${pct}% of budget) - EXCEEDS ${BUDGET_BYTES} bytes!`
      );
      failed = true;
    } else {
      console.log(
        `✅ PASS: ${relPath} is ${size} bytes (${pct}% of budget, ${BUDGET_BYTES - size} bytes remaining)`
      );
    }
  } else {
    console.log(
      `ℹ️  INFO: ${relPath} is ${size} bytes (${pct}% of 24 KB reference)`
    );
  }
}

console.log("");
if (failed) {
  console.error(
    "Rule size check failed! Antigravity truncates AGENTS.md at 24,000 bytes."
  );
  process.exit(1);
} else {
  console.log("All AGENTS.md rule files are strictly within budget.");
}
