/**
 * Globals the shell provides to a client bundle.
 *
 * The bundle is a classic script served as-is, so it has no module system of its
 * own: the shell exposes one registration hook on `window`, and its frozen
 * module table is reached through the `require` the factory receives.
 */

interface Window {
  __ModuleLoader__: {
    load(registration: { id: string; factory: (require: (id: string) => any) => any }): void;
  };
}
