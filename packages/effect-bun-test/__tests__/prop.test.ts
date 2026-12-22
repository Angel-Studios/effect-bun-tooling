import { Arbitrary, Context, Duration, Effect, Fiber, Layer, Schema } from 'effect';
import * as TestClock from 'effect/testing/TestClock';
import { type API, describe, expect, it, layer, makeMethods, type TestContext } from '../src/index';

// Effect 4.2 removed `effect/testing/FastCheck` and `Schema.toArbitrary` in
// favor of the native `effect/Arbitrary` module. Every `prop` form goes through
// `Arbitrary.schema` / `Arbitrary.all` / `Arbitrary.checkEffect`. None of it is
// visible to `tsc` alone: a bridge that silently skipped cases or dropped
// falsifications would still typecheck and report as a passing test.

const captureRegisteredTest = (
  register: (methods: ReturnType<typeof makeMethods>) => void,
): (() => unknown) => {
  let captured: ((ctx: TestContext) => unknown) | undefined;
  const collector = ((_name: string, second: unknown, third?: unknown): void => {
    captured = (typeof second === 'function' ? second : third) as (ctx: TestContext) => unknown;
  }) as unknown as API;
  register(makeMethods(collector));
  if (captured === undefined) {
    throw new Error('Expected register callback to register a test');
  }
  const fn = captured;
  return () =>
    fn({
      signal: new AbortController().signal,
      onTestFinished() {},
      onTestFailed() {},
    });
};

describe('prop — array form', () => {
  it.prop('derives values from a Schema', [Schema.String, Schema.Finite], ([s, n]) => {
    expect(typeof s).toBe('string');
    expect(Number.isFinite(n)).toBe(true);
  });

  it.prop('accepts a native Arbitrary', [Arbitrary.Constant('fixed')], ([s]) => {
    expect(s).toBe('fixed');
  });

  it.prop(
    'mixes a Schema and a native Arbitrary in one list',
    [Schema.String, Arbitrary.Constant(42)],
    ([s, n]) => {
      expect(typeof s).toBe('string');
      expect(n).toBe(42);
    },
  );

  it.prop('accepts a boolean predicate return value', [Schema.String], ([s]) => typeof s === 'string');
});

describe('prop — record form', () => {
  it.prop('derives values from a Schema', { name: Schema.String, age: Schema.Finite }, ({ name, age }) => {
    expect(typeof name).toBe('string');
    expect(Number.isFinite(age)).toBe(true);
  });

  it.prop(
    'derives a composite Schema, not just the scalars',
    { point: Schema.Struct({ x: Schema.Finite, y: Schema.Finite }), flag: Schema.Boolean },
    ({ point, flag }) => {
      expect(typeof point.x).toBe('number');
      expect(typeof point.y).toBe('number');
      expect(typeof flag).toBe('boolean');
    },
  );

  it.prop(
    'mixes a Schema and a native Arbitrary in one record',
    { tag: Arbitrary.Constant('ok'), value: Schema.Int },
    ({ tag, value }) => {
      expect(tag).toBe('ok');
      expect(Number.isInteger(value)).toBe(true);
    },
  );
});

describe('prop — Effect-returning forms', () => {
  it.effect.prop('it.effect.prop runs the body as an Effect on TestClock', { s: Schema.String }, ({ s }) =>
    Effect.gen(function* () {
      const fiber = yield* Effect.sleep(Duration.seconds(5)).pipe(Effect.forkChild);
      yield* TestClock.adjust(Duration.seconds(5));
      yield* Fiber.join(fiber);
      expect(typeof s).toBe('string');
    }),
  );

  let closedScopes = 0;

  it.scoped.prop(
    'it.scoped.prop closes a Scope per generated case',
    [Schema.Int],
    ([n]) =>
      Effect.gen(function* () {
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            closedScopes += 1;
          }),
        );
        expect(Number.isInteger(n)).toBe(true);
      }),
    { arbitrary: { runs: 4, seed: 1 } },
  );

  it('proves it.scoped.prop closed one scope per run', () => {
    expect(closedScopes).toBe(4);
  });

  it.live.prop('it.live.prop runs the body as an Effect', { n: Schema.Finite }, ({ n }) =>
    Effect.sync(() => {
      expect(typeof n).toBe('number');
    }),
  );

  it.scopedLive.prop(
    'it.scopedLive.prop provides a live Scope per case',
    { flag: Schema.Boolean },
    ({ flag }) =>
      Effect.gen(function* () {
        yield* Effect.addFinalizer(() => Effect.void);
        expect(typeof flag).toBe('boolean');
      }),
    { arbitrary: { runs: 3, seed: 2 } },
  );
});

class TagService extends Context.Service<TagService, { readonly label: string }>()('PropTest/TagService') {}

layer(Layer.succeed(TagService, { label: 'from-layer' }))('prop — inside layer()', (suite) => {
  suite.effect.prop(
    'it.effect.prop receives the block layer',
    { n: Schema.Int },
    ({ n }) =>
      Effect.gen(function* () {
        const svc = yield* TagService;
        expect(svc.label).toBe('from-layer');
        expect(Number.isInteger(n)).toBe(true);
      }),
    { arbitrary: { runs: 3, seed: 7 } },
  );

  suite.scoped.prop(
    'it.scoped.prop receives both the block layer and a Scope',
    [Schema.String],
    ([s]) =>
      Effect.gen(function* () {
        const svc = yield* TagService;
        yield* Effect.addFinalizer(() => Effect.void);
        expect(svc.label).toBe('from-layer');
        expect(typeof s).toBe('string');
      }),
    { arbitrary: { runs: 3, seed: 7 } },
  );
});

describe('prop options and determinism', () => {
  const firstRun: Array<number> = [];
  const secondRun: Array<number> = [];

  it.prop(
    'honors arbitrary.runs and arbitrary.seed (run 1)',
    [Schema.Int],
    ([n]) => {
      firstRun.push(n);
    },
    { arbitrary: { runs: 5, seed: 12345 } },
  );

  it.prop(
    'honors arbitrary.runs and arbitrary.seed (run 2)',
    [Schema.Int],
    ([n]) => {
      secondRun.push(n);
    },
    { arbitrary: { runs: 5, seed: 12345 } },
  );

  it('produces the exact requested run count and identical seeded sequence', () => {
    expect(firstRun).toHaveLength(5);
    expect(secondRun).toEqual(firstRun);
  });
});

describe('prop falsification and shrinking', () => {
  it.live('falsifies and shrinks when it.prop returns false', () =>
    Effect.gen(function* () {
      const run = captureRegisteredTest((m) => {
        m.prop('always false above 3', [Schema.Int], ([n]) => n <= 3, {
          arbitrary: { runs: 50, seed: 42 },
        });
      });

      const exit = yield* Effect.exit(Effect.tryPromise(() => Promise.resolve(run())));
      expect(exit._tag).toBe('Failure');
      if (exit._tag === 'Failure') {
        const rendered = String(exit.cause);
        expect(rendered).toContain('Property falsified');
        expect(rendered).toContain('Shrunk input: [4]');
        expect(rendered).toContain('Replay:');
      }
    }),
  );

  it.live('falsifies and shrinks when it.effect.prop fails with a typed Effect error', () =>
    Effect.gen(function* () {
      const run = captureRegisteredTest((m) => {
        m.effect.prop(
          'fails on non-empty string',
          { s: Schema.String },
          ({ s }) => (s.length > 0 ? Effect.fail('non-empty' as const) : Effect.void),
          { arbitrary: { runs: 50, seed: 42 } },
        );
      });

      const exit = yield* Effect.exit(Effect.tryPromise(() => Promise.resolve(run())));
      expect(exit._tag).toBe('Failure');
      if (exit._tag === 'Failure') {
        const rendered = String(exit.cause);
        expect(rendered).toContain('Property falsified');
        expect(rendered).toContain('non-empty');
        expect(rendered).toContain('Replay:');
      }
    }),
  );

  it.live('rejects an Effect returned from synchronous it.prop at runtime', () =>
    Effect.gen(function* () {
      const run = captureRegisteredTest((m) => {
        const sneakEffect = (() => Effect.void) as unknown as (props: [string]) => boolean;
        m.prop('sneaks an Effect', [Schema.String], sneakEffect, { arbitrary: { runs: 1, seed: 1 } });
      });

      const exit = yield* Effect.exit(Effect.tryPromise(() => Promise.resolve(run())));
      expect(exit._tag).toBe('Failure');
      if (exit._tag === 'Failure') {
        expect(String(exit.cause)).toContain('Use it.effect.prop');
      }
    }),
  );
});

// A property whose body never executes is the failure mode `tsc` cannot see,
// so one case counts its own invocations and asserts the count moved.
describe('prop actually runs the body', () => {
  let runs = 0;

  it.prop('the body is invoked once per generated case', [Schema.String], ([s]) => {
    expect(typeof s).toBe('string');
    runs += 1;
  });

  it('the counter proves the property body ran', () => {
    expect(runs).toBeGreaterThan(1);
  });
});
