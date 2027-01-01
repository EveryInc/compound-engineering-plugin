# Which amount parser do we keep?

- **Option A: keep `src/amount.js`.** Works on the digits of the text. Eleven lines that new people find hard to read.
- **Option B: switch to `src/amount-fast.js`.** Three lines, same rounding rule. The author checked a handful of
  rows and saw no difference, and we expect our own exports to come out the same.

We would like B because it is simpler. The one thing we cannot accept is a changed total on data we already import.
