/**
 * The slice of React the settings page uses.
 *
 * These declarations exist only for `tsc -p tsconfig.client.json`: the real
 * `react` is never installed in this repository, because the shell's frozen
 * module table supplies it at runtime. Typing the hooks as `any`-ish is the
 * point — the value of this pass is catching mistakes in the page's own data
 * flow, not re-deriving React's types.
 */

export function useState<S>(initial: S | (() => S)): [S, (next: S | ((previous: S) => S)) => void];

export function useEffect(effect: () => void | (() => void), dependencies?: readonly unknown[]): void;

export function useCallback<T extends (...args: any[]) => any>(callback: T, dependencies?: readonly unknown[]): T;

export function useMemo<T>(factory: () => T, dependencies?: readonly unknown[]): T;

export function useRef<T>(initial: T): { current: T };
