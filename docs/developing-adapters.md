# Developing a formatter adapter

Keep adapters thin: they translate Unify's common contract into the native CLI or API of an existing formatter.

## 1. Create a workspace package

Create `packages/adapters/<id>` with a package manifest, TypeScript config, `src/index.ts`, and Node test files. Depend on `@unify/core` through `workspace:*`.

## 2. Implement the contract

Implement `FormatterAdapter`:

- `name`: stable identifier used in `.unifyrc.json`.
- `languages` and `extensions`: supported language IDs and suffixes. Use empty arrays only when discovery is genuinely dynamic.
- `isAvailable(cwd)`: detect the project-local executable or command.
- `getVersion(cwd)`: return a useful version string when the formatter exposes one.
- `supportsFile(file, cwd)`: handle compound extensions or dynamic parser discovery.
- `format(files, options)`: format the files in place.
- `check(files, options)`: report files that would change without modifying originals.
- `formatRange(file, range, options)`: optional; implement only if the underlying formatter supports a reliable range operation.

Use `runProcess` from Core for external processes. Pass the executable and argument array separately; never interpolate file paths into a shell command. Forward `cwd`, `signal`, and `timeoutMs`. Report file-specific errors and preserve the external exit code where possible.

## 3. Check-mode requirements

A check operation must not modify the source. Prefer native dry-run/diff modes. If the formatter cannot expose formatted text, create a temporary copy in the same project context, format that copy, compare it with the original, and remove it in a `finally` block. Preserve the file extension so the formatter can infer its parser. Include a unified diff when formatted output is available.

## 4. Tests

Cover at least:

- supported and unsupported extensions;
- availability and version detection;
- successful format and check;
- unchanged and empty files;
- paths containing spaces;
- malformed input and non-zero exit codes;
- missing executable, timeout, and cancellation;
- check-mode source preservation;
- Windows and POSIX process invocation.

For portable process mocks, allow the executable and prefix arguments to be injected in the adapter constructor, then invoke a Node.js mock with `process.execPath`. This avoids shell scripts and `.cmd` shims in unit tests.

## 5. Register and document

- Add the adapter dependency and registration in `packages/cli`.
- Add its language mapping to `unify init`.
- Add or verify language detection in Core's resolver.
- Add installation, supported file, configuration, and limitation notes to `docs/adapters.md`.
- Add a CLI end-to-end fixture when the adapter can be selected without requiring the real formatter binary.
- Update README and TODO only after implementation and tests exist.
