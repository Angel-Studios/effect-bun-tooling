import type * as bt from 'bun:test';
import type * as Arbitrary from 'effect/Arbitrary';
import type * as Duration from 'effect/Duration';
import type * as Effect from 'effect/Effect';
import type * as Layer from 'effect/Layer';
import type * as Schema from 'effect/Schema';
import type * as Scope from 'effect/Scope';
import type * as TestClock from 'effect/testing/TestClock';

/**
 * The services an `it.effect` / `it.scoped` test runs on top of.
 *
 * Effect v4 removed `TestServices` and `TestContext`; the virtual-time services
 * a test needs are now exactly the `TestClock`. This alias keeps the harness's
 * public type surface stable across that change.
 */
export type TestServices = TestClock.TestClock;

export interface TestContext {
  readonly signal: AbortSignal;
  onTestFinished(fn: () => void | Promise<void>): void;
  onTestFailed(fn: () => void | Promise<void>): void;
}

export interface TestOptions {
  readonly timeout?: number;
  readonly retry?: number;
  readonly repeats?: number;
  readonly skip?: boolean;
  readonly only?: boolean;
  readonly todo?: boolean;
  readonly fails?: boolean;
}

export type API = TestCollectorCallable;

interface TestCollectorCallable {
  // biome-ignore-start lint/suspicious/noConfusingVoidType: `void | Promise<unknown>` is bun's own
  // signature and is load-bearing. A bare `void` return type triggers TypeScript's void-assignability
  // rule, which accepts a callback returning ANYTHING — including an Effect that bun never runs, so
  // the test passes with every assertion skipped. Inside a union that rule does not apply, so this is
  // the shape that rejects it. Splitting the union into overloads restores the hole.
  (name: string, fn: (ctx: TestContext) => void | Promise<unknown>, options?: number | TestOptions): void;
  (name: string, options: TestOptions, fn: (ctx: TestContext) => void | Promise<unknown>): void;
  // biome-ignore-end lint/suspicious/noConfusingVoidType: see above
}

export type ForFn<T> = (arg: T, ctx: TestContext) => unknown | Promise<unknown>;

export interface BunRegistrars {
  readonly skip: API;
  readonly only: API;
  readonly fails: API;
  readonly skipIf: (condition: unknown) => API;
  readonly runIf: (condition: unknown) => API;
  readonly each: typeof bt.it.each;
  readonly for: <T>(
    cases: ReadonlyArray<T>,
  ) => (
    name: string,
    optsOrFn: number | TestOptions | ForFn<T>,
    maybeFnOrOpts?: ForFn<T> | number | TestOptions,
  ) => void;
}

export type TestFunction<A, E, R, TestArgs extends Array<unknown>> = (
  ...args: TestArgs
) => Effect.Effect<A, E, R>;

export type Test<R> = <A, E>(
  name: string,
  self: TestFunction<A, E, R, [TestContext]>,
  timeout?: number | TestOptions,
) => void;

export type ArbitraryInput = Schema.Constraint | Arbitrary.Arbitrary<unknown>;

export type Arbitraries = ReadonlyArray<ArbitraryInput> | { readonly [K in string]: ArbitraryInput };

export type ArbitraryValue<A> =
  A extends Arbitrary.Arbitrary<infer T> ? T : A extends Schema.Constraint ? Schema.Schema.Type<A> : never;

export type PropValues<Arbs extends Arbitraries> = {
  -readonly [K in keyof Arbs]: ArbitraryValue<Arbs[K]>;
};

export type PropOptions =
  number | (TestOptions & { readonly arbitrary?: Arbitrary.CheckOptions | undefined });

export interface Tester<R> extends Test<R> {
  skip: Test<R>;
  skipIf: (condition: unknown) => Test<R>;
  runIf: (condition: unknown) => Test<R>;
  only: Test<R>;
  each: <T>(
    cases: ReadonlyArray<T>,
  ) => <A, E>(name: string, self: TestFunction<A, E, R, Array<T>>, timeout?: number | TestOptions) => void;
  fails: Test<R>;

  prop: <const Arbs extends Arbitraries, A, E>(
    name: string,
    arbitraries: Arbs,
    self: TestFunction<A, E, R, [PropValues<Arbs>, TestContext]>,
    timeout?: PropOptions,
  ) => void;
}

export interface MethodsNonLive<R = never, ExcludeTestServices extends boolean = false>
  extends API,
    BunRegistrars {
  readonly effect: Tester<(ExcludeTestServices extends true ? never : TestServices) | R>;
  readonly flakyTest: <A, E, R2>(
    self: Effect.Effect<A, E, R2>,
    timeout?: Duration.Input,
  ) => Effect.Effect<A, never, R2>;
  readonly scoped: Tester<(ExcludeTestServices extends true ? never : TestServices) | Scope.Scope | R>;
  readonly layer: <R2, E>(
    layer: Layer.Layer<R2, E, R>,
    options?: { readonly timeout?: Duration.Input },
  ) => {
    (f: (it: MethodsNonLive<R | R2, ExcludeTestServices>) => void): void;
    (name: string, f: (it: MethodsNonLive<R | R2, ExcludeTestServices>) => void): void;
  };

  // biome-ignore-start lint/suspicious/noConfusingVoidType: `boolean | void` allows both
  // assertion-only callbacks (`void`) and boolean-returning predicates (`boolean`), while
  // rejecting an `Effect` return at compile time for the same union reason as
  // `TestCollectorCallable` above.
  readonly prop: <const Arbs extends Arbitraries>(
    name: string,
    arbitraries: Arbs,
    self: (properties: PropValues<Arbs>, ctx: TestContext) => boolean | void,
    timeout?: PropOptions,
  ) => void;
  // biome-ignore-end lint/suspicious/noConfusingVoidType: see above
}

export interface Methods<R = never> extends MethodsNonLive<R> {
  readonly live: Tester<R>;
  readonly scopedLive: Tester<Scope.Scope | R>;
}
