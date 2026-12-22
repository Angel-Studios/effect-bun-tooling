import { describe, expect, it } from 'bun:test';
import { Cause, Data, Effect, Exit, Result, Schema } from 'effect';
import { expectCauseFailureTag, expectFailureTag, expectLeftTag, expectTag } from '../src/tagged';

class FooError extends Data.TaggedError('FooError')<{ readonly foo: string }> {}
class BarError extends Data.TaggedError('BarError')<{ readonly bar: number }> {}
class BazError extends Schema.TaggedError<BazError>()('BazError', {
  baz: Schema.Boolean,
}) {}

type MyError = FooError | BarError;

describe('expectTag', () => {
  it('returns the narrowed member on a tag match (member-specific field is typed)', () => {
    const err: MyError = new FooError({ foo: 'hello' });
    const narrowed = expectTag(err, 'FooError');

    expect(narrowed.foo).toBe('hello');
  });

  it('narrows correctly within a union (excludes the non-matching arm)', () => {
    const err: MyError = new BarError({ bar: 7 });
    expect(expectTag(err, 'BarError').bar).toBe(7);
  });

  it('works on a Schema.TaggedError (the instanceOfSchema target class)', () => {
    const err = new BazError({ baz: true });
    expect(expectTag(err, 'BazError').baz).toBe(true);
  });

  it('throws loudly on a tag mismatch, naming both the expected and actual tag', () => {
    const widen = (e: MyError): MyError => e;
    const err = widen(new BarError({ bar: 5 }));
    expect(() => expectTag(err, 'FooError')).toThrow(/expected a value tagged "FooError"/);

    expect(() => expectTag(err, 'FooError')).toThrow(/BarError/);
  });
});

describe('expectFailureTag', () => {
  it('narrows the typed failure of a failing Exit', () => {
    const exit = new FooError({ foo: 'boom' }).pipe(Effect.fail, Effect.runSyncExit);
    const err = expectFailureTag(exit, 'FooError');
    expect(err.foo).toBe('boom');
  });

  it('throws when the Exit SUCCEEDED', () => {
    const okExit: Exit.Exit<number, FooError> = Exit.succeed(42);
    expect(() => expectFailureTag(okExit, 'FooError')).toThrow(/it SUCCEEDED/);
  });

  it('throws when the Cause carried a defect rather than a typed failure', () => {
    const dieExit: Exit.Exit<number, FooError> = Effect.runSyncExit(Effect.die('kaboom'));
    expect(() => expectFailureTag(dieExit, 'FooError')).toThrow(/no.*typed failure/);
  });

  it('throws on a tag mismatch inside the failing Exit', () => {
    const exit: Exit.Exit<number, MyError> = new BarError({ bar: 1 }).pipe(Effect.fail, Effect.runSyncExit);
    expect(() => expectFailureTag(exit, 'FooError')).toThrow(/expected a value tagged "FooError"/);
  });
});

describe('expectCauseFailureTag', () => {
  it('narrows the typed failure of a Cause', () => {
    const cause: Cause.Cause<FooError> = Cause.fail(new FooError({ foo: 'cz' }));
    expect(expectCauseFailureTag(cause, 'FooError').foo).toBe('cz');
  });

  it('throws when the Cause is a defect', () => {
    const cause: Cause.Cause<FooError> = Cause.die('nope');
    expect(() => expectCauseFailureTag(cause, 'FooError')).toThrow(/no.*typed failure/);
  });
});

describe('expectLeftTag', () => {
  it('narrows the Failure of a Result', () => {
    const failure: Result.Result<number, FooError> = Result.fail(new FooError({ foo: 'lz' }));
    expect(expectLeftTag(failure, 'FooError').foo).toBe('lz');
  });

  it('throws when the Result is a Success', () => {
    const success: Result.Result<number, FooError> = Result.succeed(9);
    expect(() => expectLeftTag(success, 'FooError')).toThrow(/received a Success/);
  });
});
