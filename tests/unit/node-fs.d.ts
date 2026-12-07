/**
 * The one Node API the unit tests need (the golden fixture writer). Declared here instead of
 * loading Node's types, which would also let browser code under src/ use Node globals.
 */
declare module 'node:fs' {
  export function writeFileSync(path: URL, data: string): void;
}
