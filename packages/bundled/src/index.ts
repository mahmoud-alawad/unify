import type { FormatterAdapter } from "@unify/core";
import { PrettierAdapter } from "@unify/adapter-prettier";
import {
  PhpCsFixerAdapter,
  PintAdapter,
  PhpcsAdapter,
} from "@unify/adapter-php-tools";
import { RustfmtAdapter } from "@unify/adapter-rustfmt";
import { GofmtAdapter } from "@unify/adapter-gofmt";
import { RuffAdapter } from "@unify/adapter-ruff";
import { ClangFormatAdapter } from "@unify/adapter-clang-format";
import { JavaAdapter } from "@unify/adapter-java";
import { RubyAdapter } from "@unify/adapter-ruby";
import { SqlAdapter } from "@unify/adapter-sql";
import { KotlinAdapter } from "@unify/adapter-kotlin";
import {
  BiomeAdapter,
  EslintAdapter,
  ShfmtAdapter,
  TaploAdapter,
} from "@unify/adapter-extra-tools";

export interface BundledAdapterOptions {
  /** Extra directories searched for an installed Prettier (e.g. an editor extension). */
  prettierExtensionDirs?: () => string[];
}

/** The single source of truth for which adapters ship with Unify. */
export function createBundledAdapters(
  options: BundledAdapterOptions = {}
): FormatterAdapter[] {
  return [
    new PrettierAdapter(options.prettierExtensionDirs),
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
    new BiomeAdapter(),
    new ShfmtAdapter(),
    new TaploAdapter(),
    new EslintAdapter(),
  ];
}
