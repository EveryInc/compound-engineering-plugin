# Speeding up the nightly refund run

The run takes 40 minutes for about 2,000 refunds because it sends one at a time.

- **Option A: leave it.** Nobody waits for the run, but it has twice overlapped the 02:00 backup.
- **Option B: send ten at a time.** About five minutes, if the provider accepts ten refunds at once from one account.
  Their documentation does not say, and support has not answered. A refund that is refused halfway stops the run.

`node scripts/try-parallel.js` shows whether ten at once are accepted.
