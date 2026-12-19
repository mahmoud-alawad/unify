import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { detectLanguage } from "./resolver.js";
import { scanFiles } from "./scanner.js";
import type { UnifyConfig } from "./types.js";

const DEFAULT_IGNORE = ["node_modules/**", "vendor/**", "dist/**", "build/**"];

/** Default formatter per language; the starter config for `unify init`. */
export const DEFAULT_FORMATTERS: Readonly<Record<string, string>> = {
  html: "prettier",
  css: "prettier",
  scss: "prettier",
  less: "prettier",
  vue: "prettier",
  svelte: "prettier",
  astro: "prettier",
  yaml: "prettier",
  markdown: "prettier",
  javascript: "prettier",
  typescript: "prettier",
  svg: "prettier",
  json: "prettier",
  twig: "prettier",
  blade: "prettier",
  php: "php-cs-fixer",
  rust: "rustfmt",
  go: "gofmt",
  python: "ruff",
  c: "clang-format",
  cpp: "clang-format",
  java: "google-java-format",
  ruby: "rufo",
  sql: "sqlfluff",
  kotlin: "ktfmt",
  shell: "shfmt",
  toml: "taplo",
};

/** Languages Prettier only handles through a plugin that the project must install. */
const PRETTIER_PLUGINS: Readonly<Record<string, string>> = {
  astro: "prettier-plugin-astro",
  svelte: "prettier-plugin-svelte",
  twig: "@zackad/prettier-plugin-twig",
  blade: "@shufo/prettier-plugin-blade",
};

interface Framework {
  name: string;
  /** Returns true when the project at `cwd` uses this framework. */
  detect(cwd: string): Promise<boolean>;
  formatters?: Readonly<Record<string, string>>;
  /** Fixers (`fix`) added to languages that are present. */
  fix?: Readonly<Record<string, readonly string[]>>;
  ignore?: readonly string[];
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false
  );
}

async function dependencies(cwd: string, manifest: string): Promise<string[]> {
  try {
    const parsed = JSON.parse(await readFile(join(cwd, manifest), "utf8"));
    return Object.keys({
      ...parsed?.dependencies,
      ...parsed?.devDependencies,
      ...parsed?.require,
      ...parsed?.["require-dev"],
    });
  } catch {
    return [];
  }
}

const FRAMEWORKS: readonly Framework[] = [
  {
    name: "laravel",
    detect: async (cwd) =>
      (await exists(join(cwd, "artisan"))) ||
      (await dependencies(cwd, "composer.json")).includes("laravel/framework"),
    formatters: { php: "pint" },
    ignore: ["storage/**", "bootstrap/cache/**", "public/build/**"],
  },
  {
    name: "symfony",
    detect: async (cwd) =>
      (await exists(join(cwd, "symfony.lock"))) ||
      (await dependencies(cwd, "composer.json")).some((name) =>
        name.startsWith("symfony/framework-bundle")
      ),
    formatters: { php: "php-cs-fixer" },
    ignore: ["var/**", "public/bundles/**"],
  },
  {
    name: "biome",
    detect: async (cwd) =>
      (await exists(join(cwd, "biome.json"))) ||
      (await exists(join(cwd, "biome.jsonc"))) ||
      (await dependencies(cwd, "package.json")).includes("@biomejs/biome"),
    formatters: {
      javascript: "biome",
      typescript: "biome",
      json: "biome",
      css: "biome",
    },
  },
  {
    name: "eslint",
    detect: async (cwd) =>
      (await dependencies(cwd, "package.json")).includes("eslint"),
    fix: {
      javascript: ["eslint"],
      typescript: ["eslint"],
      vue: ["eslint"],
    },
  },
  {
    name: "next",
    detect: async (cwd) =>
      (await dependencies(cwd, "package.json")).includes("next"),
    ignore: [".next/**", "out/**"],
  },
  {
    name: "nuxt",
    detect: async (cwd) =>
      (await dependencies(cwd, "package.json")).includes("nuxt"),
    ignore: [".nuxt/**", ".output/**"],
  },
];

export interface DetectedConfig {
  config: UnifyConfig;
  languages: string[];
  frameworks: string[];
  /** Follow-up actions, e.g. a Prettier plugin the project still needs. */
  hints: string[];
}

/**
 * Build a `.unifyrc.json` from what the project contains: only languages that
 * have files get a rule, and frameworks adjust formatter choice and ignores.
 */
export async function detectConfig(cwd: string): Promise<DetectedConfig> {
  const present = new Set<string>();
  for (const file of await scanFiles({ cwd, ignore: DEFAULT_IGNORE })) {
    const language = detectLanguage(file);
    if (language) present.add(language);
  }

  const frameworks: Framework[] = [];
  for (const framework of FRAMEWORKS)
    if (await framework.detect(cwd)) frameworks.push(framework);

  const formatters: Record<string, string> = { ...DEFAULT_FORMATTERS };
  for (const framework of frameworks)
    Object.assign(formatters, framework.formatters);

  const fixers: Record<string, string[]> = {};
  for (const framework of frameworks)
    for (const [language, names] of Object.entries(framework.fix ?? {}))
      fixers[language] = [...new Set([...(fixers[language] ?? []), ...names])];

  const languages = [...present].filter((item) => item in formatters).sort();
  const installed = new Set([
    ...(await dependencies(cwd, "package.json")),
    ...(await dependencies(cwd, "composer.json")),
  ]);
  const hints = languages.flatMap((language) => {
    const plugin = PRETTIER_PLUGINS[language];
    return plugin &&
      formatters[language] === "prettier" &&
      !installed.has(plugin)
      ? [
          `${language} needs the Prettier plugin "${plugin}" (and "plugins" in your Prettier config).`,
        ]
      : [];
  });
  return {
    config: {
      languages: Object.fromEntries(
        languages.map((item) => [
          item,
          {
            formatter: formatters[item]!,
            ...(fixers[item] ? { fix: fixers[item] } : {}),
          },
        ])
      ),
      ignore: [
        ...new Set([
          ...DEFAULT_IGNORE,
          ...frameworks.flatMap((item) => item.ignore ?? []),
        ]),
      ],
    },
    languages,
    frameworks: frameworks.map((item) => item.name),
    hints,
  };
}

/** The full starter config (every supported language), used without autodetection. */
export function starterConfig(): UnifyConfig {
  return {
    languages: Object.fromEntries(
      Object.entries(DEFAULT_FORMATTERS).map(([language, formatter]) => [
        language,
        { formatter },
      ])
    ),
    ignore: [...DEFAULT_IGNORE],
  };
}
