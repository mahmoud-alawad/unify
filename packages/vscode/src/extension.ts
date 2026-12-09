import * as vscode from "vscode";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  createUcf,
  fileExtension,
  type FormatterAdapter,
  type FormatterRange,
  type Ucf,
} from "@ucf/core";
import { PrettierAdapter } from "@ucf/adapter-prettier";
import {
  PhpCsFixerAdapter,
  PintAdapter,
  PhpcsAdapter,
} from "@ucf/adapter-php-tools";
import { RustfmtAdapter } from "@ucf/adapter-rustfmt";
import { GofmtAdapter } from "@ucf/adapter-gofmt";
import { RuffAdapter } from "@ucf/adapter-ruff";
import { ClangFormatAdapter } from "@ucf/adapter-clang-format";
import { JavaAdapter } from "@ucf/adapter-java";
import { RubyAdapter } from "@ucf/adapter-ruby";
import { SqlAdapter } from "@ucf/adapter-sql";
import { KotlinAdapter } from "@ucf/adapter-kotlin";

const adapters: FormatterAdapter[] = [
  new PrettierAdapter(),
  new PhpCsFixerAdapter(),
  new PintAdapter(),
  new PhpcsAdapter(),
  new RustfmtAdapter(),
  new GofmtAdapter(),
  new RuffAdapter(),
  new ClangFormatAdapter(),
  new JavaAdapter(),
  new RubyAdapter(),
  new SqlAdapter(),
  new KotlinAdapter(),
];

interface TemporaryFile {
  directory: string;
  file: string;
}

const instances = new Map<string, Ucf>();
let output: vscode.OutputChannel;
let diagnostics: vscode.DiagnosticCollection;
let status: vscode.StatusBarItem;

function ucfFor(root: string): Ucf {
  let instance = instances.get(root);
  if (!instance) {
    instance = createUcf({ cwd: root, adapters });
    instances.set(root, instance);
  }
  return instance;
}

async function makeTemporaryFile(
  document: vscode.TextDocument
): Promise<TemporaryFile> {
  const source = document.fileName;
  const suffix = fileExtension(source) || ".txt";
  const directory = await mkdtemp(join(dirname(source), ".ucf-vscode-"));
  const file = join(directory, `buffer${suffix}`);
  await writeFile(file, document.getText(), "utf8");
  return { directory, file };
}

/**
 * Show an error in the Problems panel. With `notify`, also raise a notification
 * so failures of an explicit format request are visible.
 */
function setDiagnostic(
  document: vscode.TextDocument,
  message: string,
  notify = false
): void {
  const diagnostic = new vscode.Diagnostic(
    new vscode.Range(0, 0, 0, 0),
    message,
    vscode.DiagnosticSeverity.Error
  );
  diagnostic.source = "UCF";
  diagnostics.set(document.uri, [diagnostic]);
  if (!notify) return;
  void vscode.window
    .showErrorMessage(`UCF: ${message}`, "Show Output")
    .then((choice) => {
      if (choice === "Show Output") output.show();
    });
}

function fullDocumentRange(document: vscode.TextDocument): vscode.Range {
  return new vscode.Range(
    document.positionAt(0),
    document.positionAt(document.getText().length)
  );
}

function minimalEdit(
  document: vscode.TextDocument,
  formatted: string
): vscode.TextEdit[] {
  const original = document.getText();
  let prefix = 0;
  while (
    prefix < original.length &&
    prefix < formatted.length &&
    original[prefix] === formatted[prefix]
  )
    prefix++;
  let suffix = 0;
  while (
    suffix < original.length - prefix &&
    suffix < formatted.length - prefix &&
    original[original.length - suffix - 1] ===
      formatted[formatted.length - suffix - 1]
  )
    suffix++;
  if (prefix === original.length && prefix === formatted.length) return [];
  const editRange = new vscode.Range(
    document.positionAt(prefix),
    document.positionAt(original.length - suffix)
  );
  return [
    vscode.TextEdit.replace(
      editRange,
      formatted.slice(prefix, formatted.length - suffix)
    ),
  ];
}

async function resolveFormatter(
  ucf: Ucf,
  file: string
): Promise<{ adapter?: FormatterAdapter; name?: string; issues: string[] }> {
  const scan = await ucf.scan(file);
  const match = scan.files.find(
    (entry) => resolve(entry.file) === resolve(file)
  );
  return {
    adapter: match
      ? ucf.adapters.find((item) => item.name === match.formatter)
      : undefined,
    name: match?.formatter,
    issues: scan.issues.map((issue) => issue.message),
  };
}

async function formatDocument(
  document: vscode.TextDocument
): Promise<vscode.TextEdit[]> {
  const folder = vscode.workspace.getWorkspaceFolder(document.uri);
  if (
    !folder ||
    !vscode.workspace.getConfiguration("ucf").get<boolean>("enable", true)
  ) {
    output.appendLine(
      `${document.fileName}: skipped (${folder ? "ucf.enable is false" : "file is not inside a workspace folder"}).`
    );
    return [];
  }
  let temporary: TemporaryFile | undefined;
  try {
    temporary = await makeTemporaryFile(document);
    const ucf = ucfFor(folder.uri.fsPath);
    const resolved = await resolveFormatter(ucf, temporary.file);
    if (resolved.issues.length) {
      const message = resolved.issues.join("\n");
      setDiagnostic(document, message, true);
      output.appendLine(`${document.fileName}: ${message}`);
      return [];
    }
    if (!resolved.adapter) {
      diagnostics.delete(document.uri);
      output.appendLine(`${document.fileName}: no formatter resolved.`);
      status.text = "$(symbol-misc) UCF: no formatter";
      status.tooltip =
        "No UCF formatter is configured or available for this file.";
      return [];
    }
    output.appendLine(
      `${document.fileName}: formatting with ${resolved.name} (workspace ${folder.uri.fsPath}).`
    );
    status.text = `$(check) UCF: ${resolved.name}`;
    status.tooltip = `Formatter selected by UCF: ${resolved.name}`;
    const result = await ucf.format(temporary.file);
    if (!result.success) {
      const message =
        result.errors.map((error) => error.message).join("\n") ||
        "The selected formatter could not format this document.";
      setDiagnostic(document, message, true);
      output.appendLine(`${document.fileName}: ${message}`);
      return [];
    }
    const formatted = await readFile(temporary.file, "utf8");
    diagnostics.delete(document.uri);
    output.appendLine(
      `${document.fileName}: ${formatted === document.getText() ? "already formatted" : "applied formatting"}.`
    );
    if (formatted === document.getText()) return [];
    return [vscode.TextEdit.replace(fullDocumentRange(document), formatted)];
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setDiagnostic(document, message, true);
    output.appendLine(`${document.fileName}: ${message}`);
    return [];
  } finally {
    if (temporary)
      await rm(temporary.directory, { recursive: true, force: true }).catch(
        () => undefined
      );
  }
}

async function formatRange(
  document: vscode.TextDocument,
  range: vscode.Range
): Promise<vscode.TextEdit[]> {
  const folder = vscode.workspace.getWorkspaceFolder(document.uri);
  if (
    !folder ||
    !vscode.workspace.getConfiguration("ucf").get<boolean>("enable", true)
  )
    return [];
  let temporary: TemporaryFile | undefined;
  try {
    temporary = await makeTemporaryFile(document);
    const ucf = ucfFor(folder.uri.fsPath);
    const resolved = await resolveFormatter(ucf, temporary.file);
    if (resolved.issues.length) {
      const message = resolved.issues.join("\n");
      setDiagnostic(document, message, true);
      output.appendLine(`${document.fileName}: ${message}`);
      return [];
    }
    if (!resolved.adapter?.formatRange) return [];
    const offsets: FormatterRange = {
      startOffset: document.offsetAt(range.start),
      endOffset: document.offsetAt(range.end),
    };
    const result = await resolved.adapter.formatRange(temporary.file, offsets, {
      cwd: folder.uri.fsPath,
      mode: "write",
    });
    if (!result.success) {
      const message =
        result.errors.map((error) => error.message).join("\n") ||
        "Range formatting failed.";
      setDiagnostic(document, message, true);
      output.appendLine(`${document.fileName}: ${message}`);
      return [];
    }
    const formatted = await readFile(temporary.file, "utf8");
    if (formatted === document.getText()) return [];
    diagnostics.delete(document.uri);
    return minimalEdit(document, formatted);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setDiagnostic(document, message, true);
    output.appendLine(`${document.fileName}: ${message}`);
    return [];
  } finally {
    if (temporary)
      await rm(temporary.directory, { recursive: true, force: true }).catch(
        () => undefined
      );
  }
}

async function updateStatus(
  editor: vscode.TextEditor | undefined
): Promise<void> {
  if (!editor || editor.document.isUntitled) {
    status.text = "$(symbol-misc) UCF";
    status.tooltip = "Universal Code Formatter";
    return;
  }
  const folder = vscode.workspace.getWorkspaceFolder(editor.document.uri);
  if (!folder) return;
  try {
    const ucf = ucfFor(folder.uri.fsPath);
    const resolved = await resolveFormatter(ucf, editor.document.fileName);
    if (resolved.issues.length) {
      status.text = "$(warning) UCF: config";
      status.tooltip = resolved.issues.join("\\n");
      setDiagnostic(editor.document, status.tooltip);
      return;
    }
    diagnostics.delete(editor.document.uri);
    status.text = resolved.name
      ? `$(check) UCF: ${resolved.name}`
      : "$(symbol-misc) UCF: no formatter";
    status.tooltip = resolved.name
      ? `Formatter selected by UCF: ${resolved.name}`
      : "No formatter detected for this file.";
  } catch (error) {
    status.text = "$(warning) UCF: config";
    status.tooltip = error instanceof Error ? error.message : String(error);
    setDiagnostic(editor.document, status.tooltip);
    output.appendLine(`${editor.document.fileName}: ${status.tooltip}`);
  }
}

const appliedEnvironment = new Set<string>();

/** Apply `ucf.environment` to the extension host so formatter tools (java, ktfmt, ...) can find their runtimes. */
function applyEnvironment(): void {
  for (const key of appliedEnvironment) delete process.env[key];
  appliedEnvironment.clear();
  const values = vscode.workspace
    .getConfiguration("ucf")
    .get<Record<string, string>>("environment", {});
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";
  for (const [key, value] of Object.entries(values)) {
    process.env[key] = value.replaceAll("${workspaceFolder}", root);
    appliedEnvironment.add(key);
  }
}

export function activate(context: vscode.ExtensionContext): void {
  applyEnvironment();
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("ucf.environment")) applyEnvironment();
    })
  );
  output = vscode.window.createOutputChannel("Universal Code Formatter");
  output.appendLine("UCF activated.");
  diagnostics = vscode.languages.createDiagnosticCollection("ucf");
  status = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    20
  );
  status.command = "ucf.showDiagnostics";
  status.show();

  context.subscriptions.push(output, diagnostics, status);
  context.subscriptions.push(
    vscode.commands.registerCommand("ucf.showDiagnostics", () => output.show())
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("ucf.formatDocument", () =>
      vscode.commands.executeCommand("editor.action.formatDocument")
    )
  );

  const selectors: vscode.DocumentSelector = [
    { scheme: "file" },
    { scheme: "untitled" },
  ];
  context.subscriptions.push(
    vscode.languages.registerDocumentFormattingEditProvider(selectors, {
      provideDocumentFormattingEdits: (document) => formatDocument(document),
    })
  );
  context.subscriptions.push(
    vscode.languages.registerDocumentRangeFormattingEditProvider(selectors, {
      provideDocumentRangeFormattingEdits: (document, range) =>
        formatRange(document, range),
    })
  );
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      void updateStatus(editor);
    })
  );
  void updateStatus(vscode.window.activeTextEditor);
}

export function deactivate(): void {
  instances.clear();
}
