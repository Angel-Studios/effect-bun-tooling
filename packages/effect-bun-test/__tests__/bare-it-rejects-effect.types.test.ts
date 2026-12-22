import { Effect, Schema } from 'effect';
import { describe, expect, it } from '../src/index.ts';

describe('the bare it callable rejects an Effect at compile time', () => {
  it('accepts a synchronous body', () => {
    expect(1).toBe(1);
  });

  it('accepts a promise-returning body', () =>
    Promise.resolve().then(() => {
      expect(1).toBe(1);
    }));

  // An Effect returned from the bare `it` is never run by bun, so the case would pass with every
  // assertion skipped. If this stops erroring, the guard has regressed.
  it('refuses an Effect body', () =>
    // @ts-expect-error the bare callable accepts only void | Promise<unknown>
    Effect.gen(function* () {
      yield* Effect.void;
      expect(1).toBe(2);
    }));

  // Synchronous `it.prop` must likewise reject an Effect-returning callback at compile time.
  // Wrapped in a non-invoked thunk because `it.prop` also throws a TypeError at runtime when
  // given an Effect (covered by `__tests__/prop.test.ts`).
  it('refuses an Effect body in sync it.prop at compile time', () => {
    const _check = (): void => {
      it.prop(
        'refuses an Effect body in sync it.prop',
        [Schema.String],
        ([_s]) =>
          // @ts-expect-error synchronous it.prop accepts only boolean | void; use it.effect.prop for Effects
          Effect.void,
      );
    };
    expect(typeof _check).toBe('function');
  });
});
