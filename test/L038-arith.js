// L038-arith: `+ - * / %` and unary minus, exact over arbitrary-precision numbers, set difference, and
// the text of a result (DESIGN.md "Leaves", OPA v1.23.0 topdown/arithmetic.go). Expected outcomes are
// OPA v1.23.0's, checked against `opa eval --format json`. Number texts are compared raw: parsing them
// through a double first would round the float results this leaf is about.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts) => rego({ query, ...opts });

function expect(query, value) {
  assert.equal(
    run(query),
    `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(query)},"value":true}]}]`,
  );
}

function builtinError(query, code, message) {
  assert.throws(() => rego({ query, strict: true }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

test('integers are exact, however large', () => {
  expect('x := 1+2', '3');
  expect('x := 2-5', '-3');
  expect('x := -2147483648-1', '-2147483649');
  expect('x := 99999999999999999999+1', '100000000000000000000');
  expect('x := 1e100+1', `1${'0'.repeat(99)}1`);
  expect('x := 99999999999999999999*3', '299999999999999999997');
  expect('x := 0-(3+2)', '-5');
  expect('x := -5', '-5');
  expect('x := -0.5', '-0.5');
  expect('x := -7/2', '-3.5');
});

test('floats round at 64-bit precision', () => {
  expect('x := 0.1+0.2', '0.3');
  expect('x := 0.3-0.1', '0.20000000000000000002');
  expect('x := 1.1*3', '3.3000000000000000002');
  expect('x := 10/3', '3.3333333333333333333');
  expect('x := 1/3', '0.33333333333333333334');
  expect('x := 1/7', '0.14285714285714285714');
  expect('x := 2/3', '0.6666666666666666667');
  expect('x := 5/3', '1.6666666666666666666');
  expect('x := 123.456+0.001', '123.457');
  expect('x := 2.5*4', '10');
  expect('x := 6/2.0', '3');
  expect('x := 6/2', '3');
  expect('x := 1e-30/1e30', '1e-60');
  expect('x := 1e30/1e-30', `1${'0'.repeat(60)}`);
  expect('x := 1e-308/10', '1e-309');
});

test('division is exact on ints only when the divisor divides', () => {
  expect('x := 99999999999999999999/3', '33333333333333333334');
  expect('x := 123456789012345678901234567890/10', '12345678901234567890000000000');
  expect('x := 10000000000/5', '2000000000');
  expect('x := 9223372036854775807/7', '1317624576693539401');
  expect('x := 18446744073709551615/3', '6148914691236517205');
  expect('x := 9999999999999999999/3', '3333333333333333333');
  expect('x := 9000000000000000000/3', '3000000000000000000');
  expect('x := 0/5', '0');
  expect('x := 0/-5', '-0');
});

test('modulo only on integers', () => {
  expect('x := 7%2', '1');
  expect('x := 7.0%2', '1');
  expect('x := 1e3%7', '6');
  expect('x := 5%2.0', '1');
  expect('x := 4%2.0', '0');
  expect('x := -7%3', '-1');
  expect('x := 7%-3', '1');
  assert.equal(run('x := 2.5%0.5'), '[]');
  builtinError('x := 1.1%1', 'eval_builtin_error', 'rem: modulo on floating-point number');
  builtinError('x := 2.5%0.5', 'eval_builtin_error', 'rem: modulo on floating-point number');
});

test('minus on two sets is their difference', () => {
  expect('x := {1,2,3}-{2}', '[1,3]');
  expect('x := {1,2,3}-{2,3}', '[1]');
  expect('x := {1,2,3}-{1,2,3}', '[]');
});

test('a zero keeps its sign', () => {
  expect('x := -0.0/5', '-0');
  expect('x := -0.0/-5', '0');
  expect('x := 0.0/-5', '-0');
  expect('x := 0*-1.5', '-0');
});

test('errors are undefined without strict, thrown with strict', () => {
  assert.equal(run('x := 1/0'), '[]');
  builtinError('x := 1/0', 'eval_builtin_error', 'div: divide by zero');
  assert.equal(run('x := {1}-1'), '[]');
  builtinError('x := {1}-1', 'eval_type_error', 'minus: operand 2 must be set but got number');
  assert.equal(run('x := 1-{1}'), '[]');
  builtinError('x := 1-{1}', 'eval_type_error', 'minus: operand 2 must be number but got set');
});
