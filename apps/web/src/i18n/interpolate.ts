export type Vars = Record<string, string | number>;

/**
 * Replaces {name} placeholders, and {name:one|many} by the word that fits the number. Unknown
 * placeholders are left visible so they get noticed.
 */
export function interpolate(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(
    /\{(\w+)(?::([^|}]*)\|([^}]*))?\}/g,
    (m, k: string, one?: string, many?: string) => {
      if (!(k in vars)) return m;
      return one === undefined ? String(vars[k]) : Number(vars[k]) === 1 ? one : many!;
    },
  );
}
