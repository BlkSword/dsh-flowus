/**
 * The design-system primitives the shell's table supplies.
 *
 * The real package is an optional peer and is absent from some DSH releases —
 * the shell still maps the module id, so the page keeps working. Declaring the
 * shapes here keeps that optionality out of the typecheck.
 */

export const Button: (props: any) => any;

export const Input: (props: any) => any;

export const Tag: (props: any) => any;

export const StateDot: (props: any) => any;
