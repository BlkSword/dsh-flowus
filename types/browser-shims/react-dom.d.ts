/**
 * The slice of `react-dom` the composer scope picker uses: a portal into
 * `document.body` so the popover escapes the docked composer's overflow.
 * The shell's frozen module table supplies the real implementation.
 */

export function createPortal(children: unknown, container: Element | DocumentFragment, key?: string | null): any;