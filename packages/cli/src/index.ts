#!/usr/bin/env node
import { extname, resolve } from "node:path";
import { FormatterRegistry, scanFiles } from "@ucf/core";

const VERSION = "0.1.0";

function printHelp(): void {
  console.log(`Universal Code Formatter v${VERSION}

Usage:
  ucf <command> [path]

Commands:
  init              Create a starter .ucfrc.json
  list              List registered formatter adapters
  scan [path]       Detect files in a workspace
  doctor            Check runtime prerequisites
  --version         Print version
  --help            Show this help
`);
}

async function main(): Promise<void> {
  const [command = "--help", target = "."] = process.argv.slice(2);

  if (command === "--help" || command === "help") {
    printHelp();
    return;
  }
  if (command === "--version" || command === "-v") {
    console.log(VERSION);
    return;
  }

  const registry = new FormatterRegistry();

  if (command === "list") {
    console.log("No formatter adapters are bundled yet.");
    console.log("Adapters will be registered in a future release.");
    return;
  }

  if (command === "doctor") {
    console.log("UCF runtime");
    console.log(`  Node.js: ${process.version}`);
    console.log(`  Platform: ${process.platform} ${process.arch}`);
    console.log("  Formatter adapters: not installed");
    return;
  }

  if (command === "init") {
    const { writeFile, access } = await import("node:fs/promises");
    const path = resolve(".ucfrc.json");
    try {
      await access(path);
      console.error("A .ucfrc.json file already exists.");
      process.exitCode = 1;
      return;
    } catch {
      // The file does not exist; create the starter configuration.
    }
    await writeFile(
      path,
      JSON.stringify(
        {
          languages: {
            javascript: { formatter: "prettier" },
            typescript: { formatter: "prettier" },
            php: { formatter: "php-cs-fixer" },
          },
          ignore: ["node_modules/**", "vendor/**", "dist/**", "build/**"],
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
    console.log("Created .ucfrc.json");
    return;
  }

  if (command === "scan") {
    const cwd = resolve(target);
    const files = await scanFiles({ cwd });
    console.log(`Found ${files.length} files in ${cwd}`);
    for (const file of files) {
      console.log(`  ${extname(file).slice(1) || "[no extension]"}  ${file}`);
    }
    return;
  }

  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
