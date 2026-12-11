// L038-arith: Arithmetic: `+ - * / %` and unary minus, exact over arbitrary-precision numbers, set difference,
// the text of a result. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/arithmetic.go runs in the narrowest representation that holds the operands exactly: an int in
// the int32 window (so a product fits an int64), then a big.Int, then a big.Float at 64-bit precision.
// Division is exact on ints only when the divisor divides the dividend (and the dividend is nonzero);
// anything else, including a zero dividend, is a float quotient. Modulo exists only on integers. `minus` on
// two sets is their difference. The float half is ./arith/float64.js. This module also retires the five names
// from L005-eval's SIMPLE_BUILTINS stopgap (as L015-compare did for the six comparisons), so the evaluator's
// builtin-table path calls the functions below.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { defineBuiltin } from '../core/registry.js';
import { num, toBigInt } from '../core/number.js';
import { builtinError, operandOf, operandTypeError } from '../core/operands.js';
import { isNumber, isSet, setOf } from '../core/value.js';
import { floatAdd, floatDiv, floatFromNumber, floatIsZero, floatMul, floatSub, floatText } from './arith/float64.js';

const NAMES = ['plus', 'minus', 'mul', 'div', 'rem'];
for (const name of NAMES) SIMPLE_BUILTINS.delete(name);

/** `n` as a bigint when its text is a plain integer in the int32 window, else null (OPA's smallInt). */
function smallIntOf(n) {
  if (!/^-?(?:0|[1-9][0-9]*)$/.test(n.text)) return null;
  const i = BigInt(n.text);
  return i >= -2147483648n && i <= 2147483647n ? i : null;
}

/** Both operands checked as numbers, with their small-int forms (null when either is not one). */
function checkedPair(name, a, b) {
  operandOf(name, 1, a, 'number');
  operandOf(name, 2, b, 'number');
  return [smallIntOf(a), smallIntOf(b)];
}

/** The number result of `intOp` on ints, else of `floatOp` on 64-bit floats. */
function compute(name, a, b, intOp, floatOp) {
  const [x, y] = checkedPair(name, a, b);
  if (x !== null && y !== null) return num(intOp(x, y));
  const ix = toBigInt(a);
  const iy = toBigInt(b);
  if (ix !== null && iy !== null) return num(intOp(ix, iy));
  return num(floatText(floatOp(floatFromNumber(a), floatFromNumber(b))));
}

// add(a, b): the RegoNumber a + b.
export function add(a, b) {
  return compute('plus', a, b, (x, y) => x + y, floatAdd);
}

// subtract(a, b): the RegoNumber a - b.
export function subtract(a, b) {
  return compute('minus', a, b, (x, y) => x - y, floatSub);
}

// multiply(a, b): the RegoNumber a * b.
export function multiply(a, b) {
  return compute('mul', a, b, (x, y) => x * y, floatMul);
}

// divide(a, b): the RegoNumber a / b; throws div's errors.
export function divide(a, b) {
  const [x, y] = checkedPair('div', a, b);
  if (x !== null && y !== null) {
    if (y === 0n) throw builtinError('div', 'divide by zero');
    if (x !== 0n && x % y === 0n) return num(x / y);
  }
  const fb = floatFromNumber(b);
  if (floatIsZero(fb)) throw builtinError('div', 'divide by zero');
  return num(floatText(floatDiv(floatFromNumber(a), fb)));
}

defineBuiltin('plus', { fn: ([a, b]) => add(a, b) });
defineBuiltin('mul', { fn: ([a, b]) => multiply(a, b) });
defineBuiltin('div', { fn: ([a, b]) => divide(a, b) });
defineBuiltin('rem', {
  fn: ([a, b]) => {
    const [x, y] = checkedPair('rem', a, b);
    if (x !== null && y !== null) {
      if (y === 0n) throw builtinError('rem', 'modulo by zero');
      return num(x % y);
    }
    const ix = toBigInt(a);
    const iy = toBigInt(b);
    if (ix !== null && iy !== null) {
      if (iy === 0n) throw builtinError('rem', 'modulo by zero');
      return num(ix % iy);
    }
    throw builtinError('rem', 'modulo on floating-point number');
  },
});
defineBuiltin('minus', {
  fn: ([a, b]) => {
    if (isNumber(a) && isNumber(b)) return subtract(a, b);
    if (isSet(a) && isSet(b)) return setOf(a.values().filter((v) => !b.has(v)));
    if (!isNumber(a) && !isSet(a)) throw operandTypeError('minus', 1, a, 'number', 'set');
    if (isNumber(b)) throw operandTypeError('minus', 2, b, 'set');
    throw operandTypeError('minus', 2, b, 'number');
  },
});
