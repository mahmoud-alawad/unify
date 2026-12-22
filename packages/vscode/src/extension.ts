import * as vscode from "vscode";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  createUnify,
  detectConfig,
  starterConfig,
  fileExtension,
  type FormatterAdapter,
  type FormatterRange,
  type Unify,
} from "@unify/core";
import { createBundledAdapters } from "@unify/bundled";

function prettierExtensionDirs(): string[] {
  const extension = vscode.extensions.getExtension("esbenp.prettier-vscode");
  return extension ? [extension.extensionPath] : [];
}

const adapters: FormatterAdapter[] = createBundledAdapters({
  prettierExtensionDirs,
});

interface TemporaryFile {
  directory: string;
  file: string;
}

const instances = new Map<string, Unify>();
let output: vscode.OutputChannel;
let diagnostics: vscode.DiagnosticCollection;
let status: vscode.StatusBarItem;

function unifyFor(root: string): Unify {
  let instance = instances.get(root);
  if (!instance) {
    instance = createUnify({ cwd: root, adapters });
    instances.set(root, instance);
  }
  return instance;
}

async function makeTemporaryFile(
  document: vscode.TextDocument
): Promise<TemporaryFile> {
  const source = document.fileName;
  const suffix = fileExtension(source) || ".txt";
  const directory = await mkdtemp(join(dirname(source), ".unify-vscode-")).catch(
    () => mkdtemp(join(tmpdir(), "unify-vscode-"))
  );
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
  diagnostic.source = "Unify";
  diagnostics.set(document.uri, [diagnostic]);
  if (!notify) return;
  void vscode.window
    .showErrorMessage(`Unify: ${message}`, "Show Output")
    .then((choice) => {
      if (choice === "Show Output") output.show();
    });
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
  unify: Unify,
  file: string
): Promise<{
  adapter?: FormatterAdapter;
  name?: string;
  issues: string[];
  configured: boolean;
}> {
  const scan = await unify.scan(file);
  const match = scan.files.find(
    (entry) => resolve(entry.file) === resolve(file)
  );
  return {
    adapter: match
      ? unify.adapters.find((item) => item.name === match.formatter)
      : undefined,
    name: match?.formatter,
    issues: scan.issues.map((issue) => issue.message),
    configured: scan.config.path !== null,
  };
}

/**
 * A project without `.unifyrc.json` has not opted in to Unify, so resolution
 * issues are only hinted in the status bar and output, never reported as problems.
 */
function showUnconfigured(document: vscode.TextDocument, message: string): void {
  diagnostics.delete(document.uri);
  status.text = "$(symbol-misc) Unify: no config";
  status.tooltip = `${message}\nRun "Unify: Init" to create .unifyrc.json.`;
}

async function formatDocument(
  document: vscode.TextDocument
): Promise<vscode.TextEdit[]> {
  const folder = vscode.workspace.getWorkspaceFolder(document.uri);
  if (
    !folder ||
    !vscode.workspace.getConfiguration("unify").get<boolean>("enable", true)
  ) {
    output.appendLine(
      `${document.fileName}: skipped (${folder ? "unify.enable is false" : "file is not inside a workspace folder"}).`
    );
    return [];
  }
  const version = document.version;
  let temporary: TemporaryFile | undefined;
  try {
    temporary = await makeTemporaryFile(document);
    const unify = unifyFor(folder.uri.fsPath);
    const resolved = await resolveFormatter(
      unify,
      document.isUntitled ? temporary.file : document.fileName
    );
    if (resolved.issues.length) {
      const message = resolved.issues.join("\n");
      if (resolved.configured) setDiagnostic(document, message, true);
      else showUnconfigured(document, message);
      output.appendLine(`${document.fileName}: ${message}`);
      return [];
    }
    if (!resolved.adapter) {
      diagnostics.delete(document.uri);
      output.appendLine(`${document.fileName}: no formatter resolved.`);
      status.text = "$(symbol-misc) Unify: no formatter";
      status.tooltip =
        "No Unify formatter is configured or available for this file.";
      return [];
    }
    output.appendLine(
      `${document.fileName}: formatting with ${resolved.name} (workspace ${folder.uri.fsPath}).`
    );
    status.text = `$(check) Unify: ${resolved.name}`;
    status.tooltip = `Formatter selected by Unify: ${resolved.name}`;
    const result = await unify.format(temporary.file);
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
    if (document.version !== version) {
      output.appendLine(
        `${document.fileName}: document changed while formatting; discarded result.`
      );
      return [];
    }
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

async function formatRange(
  document: vscode.TextDocument,
  range: vscode.Range
): Promise<vscode.TextEdit[]> {
  const folder = vscode.workspace.getWorkspaceFolder(document.uri);
  if (
    !folder ||
    !vscode.workspace.getConfiguration("unify").get<boolean>("enable", true)
  )
    return [];
  const version = document.version;
  let temporary: TemporaryFile | undefined;
  try {
    temporary = await makeTemporaryFile(document);
    const unify = unifyFor(folder.uri.fsPath);
    const resolved = await resolveFormatter(
      unify,
      document.isUntitled ? temporary.file : document.fileName
    );
    if (resolved.issues.length) {
      const message = resolved.issues.join("\n");
      if (resolved.configured) setDiagnostic(document, message, true);
      else showUnconfigured(document, message);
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
    diagnostics.delete(document.uri);
    if (document.version !== version) return [];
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
    status.text = "$(symbol-misc) Unify";
    status.tooltip = "Unify";
    return;
  }
  const folder = vscode.workspace.getWorkspaceFolder(editor.document.uri);
  if (!folder) return;
  try {
    const unify = unifyFor(folder.uri.fsPath);
    const resolved = await resolveFormatter(unify, editor.document.fileName);
    if (resolved.issues.length && !resolved.configured) {
      showUnconfigured(editor.document, resolved.issues.join("\n"));
      return;
    }
    if (resolved.issues.length) {
      status.text = "$(warning) Unify: config";
      status.tooltip = resolved.issues.join("\n");
      setDiagnostic(editor.document, status.tooltip);
      return;
    }
    diagnostics.delete(editor.document.uri);
    status.text = resolved.name
      ? `$(check) Unify: ${resolved.name}`
      : "$(symbol-misc) Unify: no formatter";
    status.tooltip = resolved.name
      ? `Formatter selected by Unify: ${resolved.name}`
      : "No formatter detected for this file.";
  } catch (error) {
    status.text = "$(warning) Unify: config";
    status.tooltip = error instanceof Error ? error.message : String(error);
    setDiagnostic(editor.document, status.tooltip);
    output.appendLine(`${editor.document.fileName}: ${status.tooltip}`);
  }
}

/** Keys set from `unify.environment`, mapped to the value they replaced (undefined = was unset). */
const appliedEnvironment = new Map<string, string | undefined>();

/** Apply `unify.environment` to the extension host so formatter tools (java, ktfmt, ...) can find their runtimes. */
function applyEnvironment(): void {
  for (const [key, original] of appliedEnvironment) {
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
  }
  appliedEnvironment.clear();
  const values = vscode.workspace
    .getConfiguration("unify")
    .get<Record<string, string>>("environment", {});
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";
  for (const [key, value] of Object.entries(values)) {
    appliedEnvironment.set(key, process.env[key]);
    process.env[key] = value.replaceAll("${workspaceFolder}", root);
  }
}

async function initConfig(): Promise<void> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const folder =
    folders.length > 1
      ? await vscode.window.showWorkspaceFolderPick()
      : folders[0];
  if (!folder) {
    void vscode.window.showErrorMessage("Unify: open a folder first.");
    return;
  }
  const target = vscode.Uri.joinPath(folder.uri, ".unifyrc.json");
  const exists = await vscode.workspace.fs.stat(target).then(
    () => true,
    () => false
  );
  if (exists) {
    void vscode.window.showWarningMessage("Unify: .unifyrc.json already exists.");
    await vscode.window.showTextDocument(target);
    return;
  }
  const mode = await vscode.window.showQuickPick(
    [
      {
        label: "Autodetect",
        description: "Use project languages and frameworks",
        autodetect: true,
      },
      {
        label: "Starter",
        description: "All supported languages",
        autodetect: false,
      },
    ],
    { placeHolder: "How should .unifyrc.json be generated?" }
  );
  if (!mode) return;
  const detected = mode.autodetect
    ? await detectConfig(folder.uri.fsPath)
    : undefined;
  const config = detected?.config ?? starterConfig();
  await vscode.workspace.fs.writeFile(
    target,
    Buffer.from(JSON.stringify(config, null, 2) + "\n", "utf8")
  );
  instances.clear();
  await vscode.window.showTextDocument(target);
  if (detected) {
    void vscode.window.showInformationMessage(
      `Unify: configured ${detected.languages.join(", ") || "no languages"}${detected.frameworks.length ? ` (${detected.frameworks.join(", ")})` : ""}.`
    );
    for (const hint of detected.hints)
      void vscode.window.showWarningMessage(`Unify: ${hint}`);
  }
}

export function activate(context: vscode.ExtensionContext): void {
  applyEnvironment();
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("unify.environment")) applyEnvironment();
    })
  );
  output = vscode.window.createOutputChannel("Unify");
  output.appendLine("Unify activated.");
  diagnostics = vscode.languages.createDiagnosticCollection("unify");
  status = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    20
  );
  status.command = "unify.showDiagnostics";
  status.show();

  context.subscriptions.push(output, diagnostics, status);
  context.subscriptions.push(
    vscode.commands.registerCommand("unify.showDiagnostics", () => output.show())
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("unify.init", initConfig)
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("unify.formatDocument", () =>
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
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("unify"))
        void updateStatus(vscode.window.activeTextEditor);
    }),
    vscode.workspace.onDidSaveTextDocument((document) => {
      if (document.fileName.endsWith(".unifyrc.json")) {
        instances.clear();
        void updateStatus(vscode.window.activeTextEditor);
      }
    })
  );
  void updateStatus(vscode.window.activeTextEditor);
}

export function deactivate(): void {
  instances.clear();
}
