# L038-arith — Arithmetic

Arithmetic: `+ - * / %` and unary minus, exact over arbitrary-precision numbers, set difference, the text
of a result. Weight 5, layer `builtins`, wave 2. Parents: L015-compare, L014-collections.
Reference: OPA v1.23.0 `topdown/arithmetic.go` over `math/big`.

## What it does

`src/builtins/arith.js` registers the five builtins `plus`, `minus`, `mul`, `div`, `rem` (retiring them
from L005-eval's `SIMPLE_BUILTINS` stopgap) and exports `add(a, b)`, `subtract(a, b)`, `multiply(a, b)`,
`divide(a, b)` for later leaves. `src/builtins/arith/float64.js` is the 64-bit float used when the
operands are not both integers.

## The ladder

Each operation runs in the narrowest representation that holds its operands exactly, as OPA's
`arithOp.eval` does:

1. **Small ints**: both operands are integers in the int32 window, so a product fits an int64.
2. **Big ints** (`+`, `-`, `*` only): exact `BigInt` arithmetic, however many digits.
3. **Floats**: a 64-bit binary float (`{neg, mant, exp}`, mantissa in `[2^63, 2^64)`), every operation
   rounded to nearest, ties to even.

Division is exact on integers only when the divisor divides the dividend and the dividend is nonzero;
anything else — including big integers and a zero dividend — is a float quotient. Modulo exists only
for integers: `7.0 % 2` is 1 and `1e3 % 7` is 6, because `7.0` and `1e3` are integer values, while
`2.5 % 0.5` is undefined (strict: `rem: modulo on floating-point number`). `minus` on two sets is
their difference; on two numbers, their difference. Unary minus is the parser folding `-<number>` into
a negative literal and desugaring `-x` as `minus(0, x)`; the builtin itself always takes two operands.

## The text of a result

A computed number prints as Go's `FloatToNumber` prints it: the shortest decimal that reads back to
the same 64-bit float (`Text('g', -1)`, `'f'` when the value is an integer).

- Shortest means the decimal **nearest** the value, ties to even — not the floor. `0.3 - 0.1` is
  `0.20000000000000000002`, `10 / 3` is `3.3333333333333333333`; the floor decimals
  `0.20000000000000000001` and `3.3333333333333333332` read back too, but Go does not print them.
- An integer-valued float prints its shortest `'f'` text, not its full integer:
  `123456789012345678901234567890 / 10` is `12345678901234567890000000000`.
- When the value sits just below a power of ten, the shortest decimal rounds up across it:
  `1e-30 / 1e30` is `1e-60`, `1e30 / 1e-30` is `1e60`.
- A zero keeps its sign: `-0.0 / 5` is `-0`, `-0.0 / -5` is `0`, `0 / -5` is `-0`.

## Files

- `src/builtins/arith.js` — the five builtins, the ladder, set difference, error texts.
- `src/builtins/arith/float64.js` — 64-bit floats: parsing, `+ - * /`, shortest-decimal text.
- `test/L038-arith.js` — expectations are OPA v1.23.0's, compared as raw result text.
- `docs/leaves/L038-arith.md` — this file.

## Verification

- `node --test test/L038-arith.js`: 7 tests pass.
- Against the OPA v1.23.0 binary (`opa eval --format json`): 66 targeted queries, 41 extra
  float-text edge cases, and 11 signed-zero cases all agree; the one remaining disagreement in the
  probe batteries is `[1] - 2`, where OPA's type checker rejects the query (`rego_type_error`) — that
  is the type-check stage's domain, not this leaf's.
- Full example run: `node tools/run.mjs --tree <campaign> --cases <campaign>/examples` — the L038
  public examples that fail do so only through other leaves (`not`, virtual docs, interpolation);
  see `log.md`.
