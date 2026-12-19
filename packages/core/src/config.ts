import { access, readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { UnifyConfig } from "./types.js";

export interface LoadedConfig {
  config: UnifyConfig;
  path: string | null;
}

export class UnifyConfigError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "UnifyConfigError";
  }
}

const CONFIG_NAMES = [".unifyrc.json"] as const;

function validateConfig(value: unknown, filePath: string): UnifyConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new UnifyConfigError(
      `Invalid Unify config at ${filePath}: expected a JSON object.`
    );
  }

  const input = value as Record<string, unknown>;
  const unknownKeys = Object.keys(input).filter(
    (key) => !["languages", "ignore"].includes(key)
  );
  if (unknownKeys.length) {
    throw new UnifyConfigError(
      `Invalid Unify config at ${filePath}: unknown top-level field(s): ${unknownKeys.join(", ")}.`
    );
  }

  const config: UnifyConfig = {};
  if (input.languages !== undefined) {
    if (
      !input.languages ||
      typeof input.languages !== "object" ||
      Array.isArray(input.languages)
    ) {
      throw new UnifyConfigError(
        `Invalid Unify config at ${filePath}: "languages" must be an object.`
      );
    }
    const languages: NonNullable<UnifyConfig["languages"]> = {};
    for (const [language, rawRule] of Object.entries(
      input.languages as Record<string, unknown>
    )) {
      if (!/^[a-z][a-z0-9_-]*$/i.test(language)) {
        throw new UnifyConfigError(
          `Invalid Unify config at ${filePath}: invalid language key "${language}".`
        );
      }
      if (!rawRule || typeof rawRule !== "object" || Array.isArray(rawRule)) {
        throw new UnifyConfigError(
          `Invalid Unify config at ${filePath}: languages.${language} must be an object.`
        );
      }
      const rule = rawRule as Record<string, unknown>;
      if (
        Object.keys(rule).some(
          (key) => !["formatter", "command", "args", "fix"].includes(key)
        )
      ) {
        throw new UnifyConfigError(
          `Invalid Unify config at ${filePath}: languages.${language} only supports "formatter", "command", "args" and "fix".`
        );
      }
      if (
        rule.fix !== undefined &&
        (!Array.isArray(rule.fix) ||
          rule.fix.some((item) => typeof item !== "string" || !item.trim()))
      ) {
        throw new UnifyConfigError(
          `Invalid Unify config at ${filePath}: languages.${language}.fix must be an array of non-empty strings.`
        );
      }
      const nonEmpty = (item: unknown) =>
        typeof item === "string" && item.trim() !== "";
      if (rule.command !== undefined) {
        if (rule.formatter !== undefined || !nonEmpty(rule.command)) {
          throw new UnifyConfigError(
            `Invalid Unify config at ${filePath}: languages.${language}.command must be a non-empty string and cannot be combined with "formatter".`
          );
        }
        if (
          rule.args !== undefined &&
          (!Array.isArray(rule.args) ||
            rule.args.some((item) => typeof item !== "string"))
        ) {
          throw new UnifyConfigError(
            `Invalid Unify config at ${filePath}: languages.${language}.args must be an array of strings.`
          );
        }
        languages[language.toLowerCase()] = {
          formatter: (rule.command as string).trim(),
          command: (rule.command as string).trim(),
          ...(rule.args ? { args: rule.args as string[] } : {}),
          ...(rule.fix
            ? { fix: (rule.fix as string[]).map((item) => item.trim()) }
            : {}),
        };
        continue;
      }
      if (rule.args !== undefined) {
        throw new UnifyConfigError(
          `Invalid Unify config at ${filePath}: languages.${language}.args requires "command".`
        );
      }
      if (!nonEmpty(rule.formatter)) {
        throw new UnifyConfigError(
          `Invalid Unify config at ${filePath}: languages.${language}.formatter must be a non-empty string.`
        );
      }
      languages[language.toLowerCase()] = {
        formatter: (rule.formatter as string).trim(),
        ...(rule.fix
          ? { fix: (rule.fix as string[]).map((item) => item.trim()) }
          : {}),
      };
    }
    config.languages = languages;
  }

  if (input.ignore !== undefined) {
    if (
      !Array.isArray(input.ignore) ||
      input.ignore.some((item) => typeof item !== "string" || !item.trim())
    ) {
      throw new UnifyConfigError(
        `Invalid Unify config at ${filePath}: "ignore" must be an array of non-empty strings.`
      );
    }
    config.ignore = input.ignore as string[];
  }
  return config;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** Find the nearest .unifyrc.json by walking from cwd toward the filesystem root. */
export async function findConfigFile(cwd: string): Promise<string | null> {
  let directory = resolve(cwd);
  while (true) {
    for (const name of CONFIG_NAMES) {
      const candidate = join(directory, name);
      if (await exists(candidate)) return candidate;
    }
    const parent = dirname(directory);
    if (parent === directory) return null;
    directory = parent;
  }
}

/** Load and validate Unify configuration. Missing configuration is a valid empty config. */
export async function loadConfig(options: {
  cwd: string;
  configPath?: string;
}): Promise<LoadedConfig> {
  const path = options.configPath
    ? isAbsolute(options.configPath)
      ? options.configPath
      : resolve(options.cwd, options.configPath)
    : await findConfigFile(options.cwd);
  if (!path) return { config: {}, path: null };

  let source: string;
  try {
    source = await readFile(path, "utf8");
  } catch (error) {
    throw new UnifyConfigError(
      `Cannot read Unify config at ${path}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch (error) {
    throw new UnifyConfigError(
      `Invalid JSON in Unify config at ${path}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
  return { config: validateConfig(parsed, path), path };
}
