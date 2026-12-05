#!/usr/bin/env node
import { extname, dirname, resolve } from "node:path";
import { stat } from "node:fs/promises";
import { FormatterRegistry, scanFiles, type FormatterAdapter, type FormatResult } from "@ucf/core";
import { PrettierAdapter } from "@ucf/adapter-prettier";
import { PhpCsFixerAdapter } from "@ucf/adapter-php-cs-fixer";
import { RustfmtAdapter } from "@ucf/adapter-rustfmt";
import { GofmtAdapter } from "@ucf/adapter-gofmt";
import { RuffAdapter } from "@ucf/adapter-ruff";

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

async function supports(adapter: FormatterAdapter, file: string, cwd: string): Promise<boolean> {
  try {
    if (adapter.supportsFile) return await adapter.supportsFile(file, cwd);
    const extension = extname(file).toLowerCase();
    return adapter.extensions.some((item) => item.toLowerCase() === extension);
  } catch {
    // An unavailable adapter must not prevent other formatters from discovering files.
    return false;
  }
}

async function collectTargetFiles(target: string, adapters: readonly FormatterAdapter[], cwd: string): Promise<Map<FormatterAdapter, string[]>> {
  const absolute = resolve(target);
  const info = await stat(absolute);
  const candidates = info.isFile() ? [absolute] : await scanFiles({ cwd: absolute });
  const result = new Map<FormatterAdapter, string[]>();
  for (const adapter of adapters) {
    const matches: string[] = [];
    for (const file of candidates) if (await supports(adapter, file, cwd)) matches.push(file);
    if (matches.length) result.set(adapter, matches);
  }
  return result;
}

function reportResult(command: "format" | "check", result: FormatResult): void {
  if (command === "format") console.log(`Formatted ${result.formattedFiles.length} file(s); ${result.unchangedFiles.length} unchanged.`);
  else if (result.success) console.log(`All ${result.unchangedFiles.length} file(s) are formatted.`);
  else console.error(`Needs formatting: ${result.formattedFiles.length} file(s).`);
  for (const error of result.errors) console.error(`${error.file ? error.file + ": " : ""}${error.message}`);
}

async function main(): Promise<void> {
  const [command = "--help", target = "."] = process.argv.slice(2);
  if (command === "--help" || command === "help") return printHelp();
  if (command === "--version" || command === "-v") { console.log(VERSION); return; }

  const registry = new FormatterRegistry();
  const prettier = new PrettierAdapter();
  const phpCsFixer = new PhpCsFixerAdapter();
  const rustfmt = new RustfmtAdapter();
  const gofmt = new GofmtAdapter();
  const ruff = new RuffAdapter();
  registry.register(prettier);
  registry.register(phpCsFixer);
  registry.register(rustfmt);
  registry.register(gofmt);
  registry.register(ruff);
  const adapters = registry.list();

  if (command === "list") {
    for (const adapter of adapters) console.log(`${adapter.name}  (${adapter.extensions.length ? adapter.extensions.join(", ") : "dynamic file detection"})`);
    return;
  }
  if (command === "doctor") {
    console.log("UCF runtime");
    console.log(`  Node.js: ${process.version}`);
    console.log(`  Platform: ${process.platform} ${process.arch}`);
    console.log(`  Prettier: ${await prettier.isAvailable(process.cwd()) ? "available" : "not found"}`);
    console.log(`  PHP-CS-Fixer: ${await phpCsFixer.isAvailable(process.cwd()) ? "available" : "not found (optional)"}`);
    console.log(`  rustfmt: ${await rustfmt.isAvailable(process.cwd()) ? "available" : "not found (optional; install with rustup component add rustfmt)"}`);
    console.log(`  gofmt: ${await gofmt.isAvailable(process.cwd()) ? "available" : "not found (optional; install the Go toolchain)"}`);
    console.log(`  Ruff: ${await ruff.isAvailable(process.cwd()) ? "available" : "not found (optional; install with python -m pip install ruff)"}`);
    console.log("  SVG plugin: optional (@prettier/plugin-xml)");
    console.log("  Twig plugin: optional (@zackad/prettier-plugin-twig)");
    console.log("  Blade plugin: optional (@shufo/prettier-plugin-blade)");
    return;
  }

  if (command === "init") {
    const { writeFile, access } = await import("node:fs/promises");
    const path = resolve(".ucfrc.json");
    try { await access(path); console.error("A .ucfrc.json file already exists."); process.exitCode = 1; return; }
    catch { /* Create the starter configuration. */ }
    const config = { languages: { html: { formatter: "prettier" }, css: { formatter: "prettier" }, scss: { formatter: "prettier" }, javascript: { formatter: "prettier" }, typescript: { formatter: "prettier" }, svg: { formatter: "prettier" }, json: { formatter: "prettier" }, twig: { formatter: "prettier" }, blade: { formatter: "prettier" }, php: { formatter: "php-cs-fixer" }, rust: { formatter: "rustfmt" }, go: { formatter: "gofmt" }, python: { formatter: "ruff" } }, ignore: ["node_modules/**", "vendor/**", "dist/**", "build/**"] };
    await writeFile(path, JSON.stringify(config, null, 2) + "\n", "utf8");
    console.log("Created .ucfrc.json");
    return;
  }

  if (command === "scan" || command === "format" || command === "check") {
    const absolute = resolve(target);
    const info = await stat(absolute);
    const cwd = info.isDirectory() ? absolute : dirname(absolute);
    const byAdapter = await collectTargetFiles(target, adapters, cwd);
    if (command === "scan") {
      let count = 0;
      for (const [adapter, files] of byAdapter) for (const file of files) {
        count++;
        const extension = file.toLowerCase().endsWith(".blade.php") ? "blade.php" : extname(file).slice(1);
        console.log(`  ${extension} [${adapter.name}]  ${file}`);
      }
      console.log(`Found ${count} supported file(s) in ${absolute}`);
      return;
    }
    let success = true;
    for (const [adapter, files] of byAdapter) {
      if (!(await adapter.isAvailable(cwd))) { console.error(`Formatter "${adapter.name}" is unavailable for ${files.length} file(s).`); success = false; continue; }
      const result = command === "format" ? await adapter.format(files, { cwd, mode: "write", write: true }) : await adapter.check(files, { cwd, mode: "check" });
      reportResult(command, result);
      if (!result.success) success = false;
    }
    if (!success) process.exitCode = 1;
    return;
  }
  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exitCode = 1;
}

main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
