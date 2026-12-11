// 64-bit binary floating point, Go's math/big.Float at precision 64: OPA's NumberToFloat parses a decimal
// text into one (a new big.Float takes precision 64 on SetString), every operation rounds to nearest, ties
// to even, at that precision, and FloatToNumber prints the shortest decimal that reads back to the same
// value (Text('g', -1), 'f' when the value is an integer).
//
// A float is {neg, mant, exp}: value = (-1)^neg * mant * 2^exp, mant 0 (zero) or 2^63 <= mant < 2^64.
// The exponent is unbounded here; Go's is an int32, which no case in this design reaches.

import { InternalError } from '../../core/errors.js';
import { decimalOf } from '../../core/number.js';

const MANT_MIN = 1n << 63n;
const MANT_MAX = (1n << 64n) - 1n;

/** Bits in a positive bigint. */
function bitLength(n) {
  return n.toString(2).length;
}

/** num/den (positive bigints) rounded to the nearest integer, ties to even. */
function roundQuotient(num, den) {
  const q = num / den;
  const r = num % den;
  const twice = r * 2n;
  if (twice > den) return q + 1n;
  if (twice === den && q % 2n === 1n) return q + 1n;
  return q;
}

/** mant rounded to 64 bits (ties to even) with its exponent; a zero result is +0, as Go's Add/Sub give. */
function normalize(mant, exp, neg) {
  if (mant === 0n) return { neg: false, mant: 0n, exp: 0n };
  let m = mant;
  let e = exp;
  const bits = bitLength(m);
  if (bits > 64) {
    const shift = bits - 64;
    const dropped = m & ((1n << BigInt(shift)) - 1n);
    const half = 1n << BigInt(shift - 1);
    m >>= BigInt(shift);
    e += BigInt(shift);
    if (dropped > half || (dropped === half && m % 2n === 1n)) m += 1n;
    if (m > MANT_MAX) {
      m = MANT_MIN;
      e += 1n;
    }
  } else if (bits < 64) {
    const shift = 64 - bits;
    m <<= BigInt(shift);
    e -= BigInt(shift);
  }
  return { neg, mant: m, exp: e };
}

/** num/den (positive bigints) as a float, rounded to nearest, ties to even. */
function rationalToFloat(num, den, neg) {
  const bn = bitLength(num);
  const bd = bitLength(den);
  let e;
  if (bn >= bd) e = num >= den << BigInt(bn - bd) ? bn - bd : bn - bd - 1;
  else e = num << BigInt(bd - bn) >= den ? bn - bd : bn - bd - 1;
  const k = 63 - e;
  let m;
  if (k >= 0) m = roundQuotient(num << BigInt(k), den);
  else m = roundQuotient(num, den << BigInt(-k));
  let exp = BigInt(e) - 63n;
  if (m === 1n << 64n) {
    m = MANT_MIN;
    exp += 1n;
  }
  return { neg, mant: m, exp };
}

/** The float of a RegoNumber: its decimal text parsed at 64-bit precision, ties to even. */
export function floatFromNumber(n) {
  const d = decimalOf(n);
  // A zero keeps its sign: Go's SetString("-0.0") is a negative zero, and
  // -0.0 / 5 is -0 while -0.0 / -5 is 0.
  if (d.sign === 0) return { neg: n.text.startsWith('-'), mant: 0n, exp: 0n };
  const shift = d.exp - BigInt(d.digits.length);
  const digits = BigInt(d.digits);
  if (shift >= 0n) return rationalToFloat(digits * 10n ** shift, 1n, d.sign < 0);
  return rationalToFloat(digits, 10n ** -shift, d.sign < 0);
}

/** The float of a decimal given as its digit string and decimal-point position. */
function floatFromDigits(digits, dp, neg) {
  const shift = BigInt(dp - digits.length);
  const num = BigInt(digits);
  if (shift >= 0n) return rationalToFloat(num * 10n ** shift, 1n, neg);
  return rationalToFloat(num, 10n ** -shift, neg);
}

/** Whether `f` is zero. */
export function floatIsZero(f) {
  return f.mant === 0n;
}

/** -1, 0 or 1 as |a| is below, equal to or above |b| (both normalized). */
function compareMagnitude(a, b) {
  if (a.exp !== b.exp) return a.exp < b.exp ? -1 : 1;
  if (a.mant === b.mant) return 0;
  return a.mant < b.mant ? -1 : 1;
}

/** The sum, rounded at 64 bits; a zero sum is +0. */
export function floatAdd(a, b) {
  if (a.mant === 0n) return b.mant === 0n ? { neg: false, mant: 0n, exp: 0n } : b;
  if (b.mant === 0n) return a;
  if (a.neg === b.neg) {
    const e = a.exp < b.exp ? a.exp : b.exp;
    return normalize((a.mant << (a.exp - e)) + (b.mant << (b.exp - e)), e, a.neg);
  }
  const cmp = compareMagnitude(a, b);
  if (cmp === 0) return { neg: false, mant: 0n, exp: 0n };
  const big = cmp > 0 ? a : b;
  const small = cmp > 0 ? b : a;
  const e = big.exp < small.exp ? big.exp : small.exp;
  return normalize((big.mant << (big.exp - e)) - (small.mant << (small.exp - e)), e, big.neg);
}

/** The difference, rounded at 64 bits; a zero difference is +0. */
export function floatSub(a, b) {
  return floatAdd(a, { neg: !b.neg, mant: b.mant, exp: b.exp });
}

/** The product, rounded at 64 bits; a zero product takes the xor of the signs. */
export function floatMul(a, b) {
  if (a.mant === 0n || b.mant === 0n) return { neg: a.neg !== b.neg, mant: 0n, exp: 0n };
  return normalize(a.mant * b.mant, a.exp + b.exp, a.neg !== b.neg);
}

/** The quotient, rounded at 64 bits (b is nonzero); a zero quotient takes the xor of the signs. */
export function floatDiv(a, b) {
  if (a.mant === 0n) return { neg: a.neg !== b.neg, mant: 0n, exp: 0n };
  const q = rationalToFloat(a.mant, b.mant, a.neg !== b.neg);
  return { neg: q.neg, mant: q.mant, exp: q.exp + a.exp - b.exp };
}

/** Whether `f` is an integer. */
function floatIsInt(f) {
  if (f.mant === 0n) return true;
  if (f.exp >= 0n) return true;
  return f.mant % (1n << -f.exp) === 0n;
}

/** The decimal-point position of a nonzero non-integer float: digits before the point. */
function decimalPoint(f) {
  const k = -f.exp;
  if (f.mant >= 1n << k) return (f.mant >> k).toString().length;
  let t = Math.max(1, Math.floor((Number(k) - 63) * 0.3010299956639812) + 1);
  const scale = 1n << k;
  while (f.mant * 10n ** BigInt(t) < scale) t += 1;
  while (t > 1 && f.mant * 10n ** BigInt(t - 1) >= scale) t -= 1;
  return 1 - t;
}

/** value x 10^m as {num, den} of positive bigints (m may be negative). */
function scaledValue(f, m) {
  const ten = 10n ** BigInt(m >= 0 ? m : -m);
  if (f.exp >= 0n) {
    const whole = f.mant << f.exp;
    return m >= 0 ? { num: whole * ten, den: 1n } : { num: whole, den: ten };
  }
  const scale = 1n << -f.exp;
  return m >= 0 ? { num: f.mant * ten, den: scale } : { num: f.mant, den: scale * ten };
}

/** Whether two floats are the same value. */
function sameFloat(a, b) {
  return a.neg === b.neg && a.mant === b.mant && a.exp === b.exp;
}

/** The shortest digits that read back to `f`, with their decimal-point position, or null past 40 digits. */
function shortestDigits(f, dp) {
  for (let d = 1; d <= 40; d += 1) {
    const scaled = scaledValue(f, d - dp);
    // Go's shortest text is the d-digit decimal nearest the value, ties to even:
    // the floor decimal reads back too, but it is not the one Go prints.
    const q = roundQuotient(scaled.num, scaled.den);
    if (q >= 10n ** BigInt(d)) {
      // Rounded up past the d-digit grid: the value is 10^dp, whose shortest
      // digits are "1" at the next point position; the d-digit neighbour may
      // also read back and is shorter still.
      const below = q - 1n;
      if (sameFloat(floatFromDigits(below.toString(), dp, f.neg), f)) return { digits: below.toString(), dp };
      if (sameFloat(floatFromDigits('1', dp + 1, f.neg), f)) return { digits: '1', dp: dp + 1 };
      continue;
    }
    const digits = q.toString();
    if (sameFloat(floatFromDigits(digits, dp, f.neg), f)) return { digits, dp };
  }
  return null;
}

/** Digits and a decimal point as Go's 'g' writes them: an exponent below -4 or from 6 up. */
function formatDigits(digits, dp, neg) {
  const sign = neg ? '-' : '';
  const exp10 = dp - 1;
  if (exp10 < -4 || exp10 >= 6) {
    const mantissa = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    const expText = `${exp10 < 0 ? '-' : '+'}${String(Math.abs(exp10)).padStart(2, '0')}`;
    return `${sign}${mantissa}e${expText}`;
  }
  if (dp <= 0) return `${sign}0.${'0'.repeat(-dp)}${digits}`;
  return `${sign}${digits.slice(0, dp)}.${digits.slice(dp)}`;
}

/** Go's Text('g', -1) of `f` ('f' when it is an integer): the text a computed number prints as. */
export function floatText(f) {
  if (f.mant === 0n) return f.neg ? '-0' : '0';
  if (floatIsInt(f)) {
    // Text('f', -1) is the shortest decimal too, not the full integer:
    // 123456789012345678901234567890 / 10 prints 12345678901234567890000000000.
    const whole = f.exp >= 0n ? f.mant << f.exp : f.mant >> -f.exp;
    const dp = whole.toString().length;
    const shortest = shortestDigits(f, dp);
    if (shortest === null) throw new InternalError('no shortest decimal for a float');
    return formatInteger(shortest.digits, shortest.dp, f.neg);
  }
  const dp = decimalPoint(f);
  const shortest = shortestDigits(f, dp);
  if (shortest === null) throw new InternalError('no shortest decimal for a float');
  return formatDigits(shortest.digits, shortest.dp, f.neg);
}

/** Digits and a decimal point as Go's 'f' writes them: no exponent, plain decimal. */
function formatInteger(digits, dp, neg) {
  const sign = neg ? '-' : '';
  if (digits.length >= dp) {
    if (digits.length === dp) return `${sign}${digits}`;
    return `${sign}${digits.slice(0, dp)}.${digits.slice(dp)}`;
  }
  return `${sign}${digits}${'0'.repeat(dp - digits.length)}`;
}
