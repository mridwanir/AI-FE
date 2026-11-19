/**
 * run-all.ts
 * Master E2E Test Suite Runner for Web Dashboard Chatbot Bapenda Jabar (AI-FE).
 * Loads and executes test suites across:
 * - Harness Self-Tests (tests/e2e/harness/)
 * - Tier 1: Feature Coverage (tests/e2e/tier1-feature/)
 * - Tier 2: Boundary & Corner Cases (tests/e2e/tier2-boundary/)
 * - Tier 3: Pairwise Combinations (tests/e2e/tier3-pairwise/)
 * - Tier 4: Real-World Workflows (tests/e2e/tier4-scenarios/)
 *
 * Exits with process.exit(0) on success or process.exit(1) on failure.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { runAllSuites, colors, TestRunSummary, registry } from "./harness/testHarness";

interface CommandLineArgs {
  tier?: string;
  grep?: string;
  verbose?: boolean;
}

function parseArgs(): CommandLineArgs {
  const args = process.argv.slice(2);
  const parsed: CommandLineArgs = {};

  for (const arg of args) {
    if (arg.startsWith("--tier=")) {
      parsed.tier = arg.split("=")[1].toLowerCase();
    } else if (arg.startsWith("--grep=")) {
      parsed.grep = arg.split("=")[1];
    } else if (arg === "--verbose" || arg === "-v") {
      parsed.verbose = true;
    }
  }

  return parsed;
}

function findTestFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...findTestFiles(fullPath));
    } else if (entry.isFile() && (entry.name.endsWith(".test.ts") || entry.name.endsWith(".spec.ts"))) {
      files.push(fullPath);
    }
  }

  return files;
}

async function main() {
  const args = parseArgs();
  const rootE2eDir = path.resolve(__dirname);

  console.log("\n" + "=".repeat(75));
  console.log(
    `${colors.bold}${colors.cyan}🚀 BE STRONG Copilot (AI-FE) - Master E2E Test Suite Runner${colors.reset}`
  );
  console.log(`Directory: ${rootE2eDir}`);
  if (args.tier) console.log(`Filter: Tier = ${args.tier}`);
  if (args.grep) console.log(`Filter: Grep = "${args.grep}"`);
  console.log("=".repeat(75) + "\n");

  const tierMap: Record<string, { label: string; dir: string }> = {
    harness: {
      label: "Test Infrastructure Self-Tests",
      dir: path.join(rootE2eDir, "harness"),
    },
    "1": {
      label: "Tier 1: Feature Coverage",
      dir: path.join(rootE2eDir, "tier1-feature"),
    },
    tier1: {
      label: "Tier 1: Feature Coverage",
      dir: path.join(rootE2eDir, "tier1-feature"),
    },
    "2": {
      label: "Tier 2: Boundary & Corner Cases",
      dir: path.join(rootE2eDir, "tier2-boundary"),
    },
    tier2: {
      label: "Tier 2: Boundary & Corner Cases",
      dir: path.join(rootE2eDir, "tier2-boundary"),
    },
    "3": {
      label: "Tier 3: Pairwise Combinations",
      dir: path.join(rootE2eDir, "tier3-pairwise"),
    },
    tier3: {
      label: "Tier 3: Pairwise Combinations",
      dir: path.join(rootE2eDir, "tier3-pairwise"),
    },
    "4": {
      label: "Tier 4: Real-World Workflows",
      dir: path.join(rootE2eDir, "tier4-scenarios"),
    },
    tier4: {
      label: "Tier 4: Real-World Workflows",
      dir: path.join(rootE2eDir, "tier4-scenarios"),
    },
  };

  const tiersToRun = args.tier
    ? [tierMap[args.tier]].filter(Boolean)
    : [
        tierMap.harness,
        tierMap["1"],
        tierMap["2"],
        tierMap["3"],
        tierMap["4"],
      ];

  const loadedFiles: string[] = [];

  for (const tierInfo of tiersToRun) {
    if (!tierInfo) continue;
    const testFiles = findTestFiles(tierInfo.dir);
    if (testFiles.length === 0) {
      if (args.verbose) {
        console.log(`${colors.gray}[${tierInfo.label}] No test files found yet in ${tierInfo.dir}${colors.reset}`);
      }
      continue;
    }

    console.log(
      `${colors.bold}${colors.blue}Loading ${tierInfo.label} (${testFiles.length} file(s)):${colors.reset}`
    );

    for (const file of testFiles) {
      const relPath = path.relative(rootE2eDir, file);
      console.log(`  • ${colors.dim}${relPath}${colors.reset}`);
      loadedFiles.push(file);

      // Dynamically import test file
      const fileUrl = pathToFileURL(file).href;
      await import(fileUrl);
    }
  }

  if (loadedFiles.length === 0) {
    console.log(`${colors.yellow}⚠️  No test files discovered to run.${colors.reset}`);
    process.exit(0);
  }

  // Execute all registered suites
  console.log(`\n${colors.bold}Executing Test Suites...${colors.reset}`);
  const summary: TestRunSummary = await runAllSuites({ grep: args.grep });

  if (summary.success) {
    console.log(`${colors.bold}${colors.green}🎉 ALL TESTS PASSED SUCCESSFULLY!${colors.reset}\n`);
    process.exit(0);
  } else {
    console.error(`${colors.bold}${colors.red}❌ SOME TESTS FAILED (${summary.failed} failure(s)).${colors.reset}\n`);
    process.exit(1);
  }
}

// Run main if invoked directly
main().catch((err) => {
  console.error("Fatal error during test run:", err);
  process.exit(1);
});
