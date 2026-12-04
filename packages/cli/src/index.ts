#!/usr/bin/env node
import { extname, resolve } from "node:path";
import { stat } from "node:fs/promises";
import { FormatterRegistry, scanFiles } from "@ucf/core";
import { PrettierAdapter } from "@ucf/adapter-prettier";

const VERSION = "0.1.0";

function printHelp(): void {
  console.log(`Universal Code Formatter v${VERSION}

Usage:
  ucf <command> [path]

Commands:
  init              Create a starter .ucfrc.json
  list              List registered formatter adapters
  scan [path]       Detect supported files in a workspace
  format [path]     Format supported files in a workspace
  check [path]      Check whether supported files are formatted
  doctor            Check runtime prerequisites
  --version         Print version
  --help            Show this help
`);
}

async function collectTargetFiles(target: string, adapter: PrettierAdapter): Promise<string[]> {
  const absolute = resolve(target);
  const info = await stat(absolute);
  if (info.isFile()) {
    return await adapter.supportsFile(absolute, process.cwd()) ? [absolute] : [];
  }
  const candidates = await scanFiles({ cwd: absolute });
  const supported: string[] = [];
  for (const file of candidates) {
    if (await adapter.supportsFile(file, process.cwd())) supported.push(file);
  }
  return supported;
}

async function main(): Promise<void> {
  const [command = "--help", target = "."] = process.argv.slice(2);
  if (command === "--help" || command === "help") return printHelp();
  if (command === "--version" || command === "-v") {
    console.log(VERSION);
    return;
  }

  const registry = new FormatterRegistry();
  const prettier = new PrettierAdapter();
  registry.register(prettier);

  if (command === "list") {
    for (const adapter of registry.list()) {
      console.log(`${adapter.name}  (file types discovered from installed Prettier parsers)`);
      console.log(`  Languages: automatic parser detection, including configured plugins`);
    }
    return;
  }

  if (command === "doctor") {
    console.log("UCF runtime");
    console.log(`  Node.js: ${process.version}`);
    console.log(`  Platform: ${process.platform} ${process.arch}`);
    console.log(`  Prettier: ${await prettier.isAvailable(process.cwd()) ? "available" : "not found"}`);
    console.log("  SVG plugin: optional (@prettier/plugin-xml)");
    console.log("  Twig plugin: optional (@zackad/prettier-plugin-twig)");
    console.log("  Blade plugin: optional (@shufo/prettier-plugin-blade)");
    if (!(await prettier.isAvailable(process.cwd()))) process.exitCode = 1;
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
            html: { formatter: "prettier" },
            css: { formatter: "prettier" },
            scss: { formatter: "prettier" },
            javascript: { formatter: "prettier" },
            typescript: { formatter: "prettier" },
            svg: { formatter: "prettier" },
            json: { formatter: "prettier" },
            twig: { formatter: "prettier" },
            blade: { formatter: "prettier" }
          },
          ignore: ["node_modules/**", "vendor/**", "dist/**", "build/**"]
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
    console.log("Created .ucfrc.json");
    return;
  }

  if (command === "scan" || command === "format" || command === "check") {
    const absolute = resolve(target);
    const files = await collectTargetFiles(target, prettier);
    if (command === "scan") {
      console.log(`Found ${files.length} supported files in ${absolute}`);
      for (const file of files) {
        const extension = file.toLowerCase().endsWith(".blade.php") ? "blade.php" : extname(file).slice(1);
        console.log(`  ${extension}  ${file}`);
      }
      return;
    }

    if (!(await prettier.isAvailable(process.cwd()))) {
      console.error('Prettier is not installed. Run "pnpm add -D prettier" in your project.');
      process.exitCode = 1;
      return;
    }

    const result = command === "format"
      ? await prettier.format(files, { cwd: process.cwd(), mode: "write", write: true })
      : await prettier.check(files, { cwd: process.cwd(), mode: "check" });

    if (command === "format") {
      console.log(`Formatted ${result.formattedFiles.length} file(s); ${result.unchangedFiles.length} unchanged.`);
    } else if (result.success) {
      console.log(`All ${result.unchangedFiles.length} file(s) are formatted.`);
    } else {
      console.error(`Needs formatting: ${result.formattedFiles.length} file(s).`);
    }

    for (const error of result.errors) {
      console.error(`${error.file ? error.file + ": " : ""}${error.message}`);
    }
    if (!result.success) process.exitCode = 1;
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
