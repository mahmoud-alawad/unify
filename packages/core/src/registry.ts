import type { FormatterAdapter } from "./types.js";

export class FormatterRegistry {
  private readonly adapters = new Map<string, FormatterAdapter>();

  register(adapter: FormatterAdapter): void {
    if (this.adapters.has(adapter.name)) {
      throw new Error(
        `Formatter adapter "${adapter.name}" is already registered.`
      );
    }
    this.adapters.set(adapter.name, adapter);
  }

  get(name: string): FormatterAdapter | undefined {
    return this.adapters.get(name);
  }

  list(): FormatterAdapter[] {
    return [...this.adapters.values()];
  }

  findByExtension(extension: string): FormatterAdapter[] {
    const normalized = extension.toLowerCase();
    return this.list().filter((adapter) =>
      adapter.extensions.some((item) => item.toLowerCase() === normalized)
    );
  }
}
