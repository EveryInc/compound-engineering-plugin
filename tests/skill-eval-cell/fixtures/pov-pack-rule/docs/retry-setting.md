# How users change the retry count

`push` retries each upload three times and nobody can change that. Two proposals.

## Option A: environment variable

Read `SHIPLINE_RETRIES`. Three lines in `src/push.js`. CI jobs set it once for the whole pipeline, and every
wrapper script around `shipline` keeps working without a new argument.

## Option B: flag

Add `--retries <n>` next to `--region` in `src/cli.js` and pass it to `push`. About eight lines. Wrapper scripts
that want a different count must be edited to pass it on.
