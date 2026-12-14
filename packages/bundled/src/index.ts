import type { FormatterAdapter } from "@ucf/core";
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
import {
  BiomeAdapter,
  EslintAdapter,
  ShfmtAdapter,
  TaploAdapter,
} from "@ucf/adapter-extra-tools";

export interface BundledAdapterOptions {
  /** Extra directories searched for an installed Prettier (e.g. an editor extension). */
  prettierExtensionDirs?: () => string[];
}

/** The single source of truth for which adapters ship with UCF. */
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
