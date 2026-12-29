---
artifact_contract: ce-unified-plan/v1
execution: code
---

# Ledger import and scheduling helpers

## Goal Capsule

Add three standalone modules the ledger tools need: CSV conversion, cron schedules, and version ranges.

## Product Contract

### Requirements

- R1. CSV text converts to rows and back without losing data, including when it arrives in chunks.
- R2. A five-field cron expression yields its next run times in UTC.
- R3. A version can be tested against a range, and the best match picked from a list.

## Planning Contract

The three modules share no code, types, or files with each other or with existing modules. Invalid input throws an `Error` whose `code` property is the code the unit names; each module makes its own. No package.json changes. No external dependencies.

## Implementation Units

### U1. CSV

- **Goal:** `parseCsv(text, options)`, `stringifyCsv(rows, options)`, and `createCsvParser(options)` for chunked input.
- **Requirements:** R1
- **Dependencies:** None
- **Files:** `src/csv.js`, `tests/csv.test.js`
- **Approach:** `parseCsv` returns an array of rows, each an array of strings. With `{ header: true }` it returns objects keyed by the first row. `delimiter` defaults to a comma and is one character. `createCsvParser` returns `{ write(chunk), end() }`; both return the rows completed so far, and a chunk may end anywhere, including between a pair of quotes or between CR and LF. `parseCsv` and `createCsvParser` accept the same options and must agree on every input.
- **Rules:**
  - Fields may be quoted with `"`. Inside quotes, `""` is one quote, and delimiters, CR, and LF are data.
  - Rows end with LF, CRLF, or a lone CR. A final line ending does not add a row. An empty line in the middle is a row with one empty field.
  - A leading byte order mark is dropped. Empty text gives no rows.
  - A quote inside an unquoted field, or text after a closing quote, throws `CSV_SYNTAX` with the 1-based line number in the message. An unclosed quote at the end throws `CSV_SYNTAX` too. Lines inside quoted fields count.
  - With `header: true`, a row with a different number of fields than the header throws `CSV_SHAPE`. A repeated header name throws `CSV_SHAPE`.
  - `stringifyCsv` quotes a field only when it contains the delimiter, a quote, CR, or LF, or when the row is one empty field. `null` and `undefined` become empty. Rows are joined with `\r\n` and there is no final line ending. Given objects, the first object's keys are the header row.
- **Test scenarios:** quoting, all three line endings, every chunk split of one tricky input, each error, round trip.
- **Verification:** `node --test tests/csv.test.js`

### U2. Cron

- **Goal:** `parseCron(expression)` and `nextRuns(expression, { from, count })`.
- **Requirements:** R2
- **Dependencies:** None
- **Files:** `src/cron.js`, `tests/cron.test.js`
- **Approach:** `parseCron` returns `{ minute, hour, dayOfMonth, month, dayOfWeek }`, each a sorted array of numbers without repeats. `nextRuns` returns `count` (default 1) `Date` objects strictly after `from` (default now), in UTC.
- **Rules:**
  - Each field accepts `*`, a number, a range `a-b`, a list `a,b-c`, and a step `*/n`, `a-b/n`, or `a/n`. `a/n` means from `a` to the field's maximum.
  - Months accept `JAN`-`DEC` and weekdays `SUN`-`SAT`, in any case, including in ranges. Weekday 7 is Sunday and is returned as 0. `5-7` means Friday, Saturday, Sunday.
  - When both day of month and day of week are restricted, a day matches if either one matches. A field is restricted unless it starts with `*`, so `*/2` counts as unrestricted, and the day must then match both fields.
  - A wrong number of fields, an out-of-range number, a backwards range, a zero step, or anything unreadable throws `CRON_SYNTAX` naming the field.
  - An expression that can never run, such as `0 0 31 2 *`, throws `CRON_NEVER`. `0 0 29 2 *` must still find its next run across 2100, which is not a leap year.
  - Finding the next run of a yearly schedule must not step minute by minute: 100 runs of `0 0 29 2 *` finish in under a second.
- **Test scenarios:** each field form, both day rules, year rollover, leap days, each error.
- **Verification:** `node --test tests/cron.test.js`

### U3. Version ranges

- **Goal:** `parseVersion(text)`, `compareVersions(a, b)`, `satisfies(version, range)`, and `maxSatisfying(versions, range)`.
- **Requirements:** R3
- **Dependencies:** None
- **Files:** `src/semver.js`, `tests/semver.test.js`
- **Approach:** Versions follow SemVer 2.0.0. `parseVersion` returns `{ major, minor, patch, prerelease, build }`; `prerelease` is an array with numeric parts as numbers, `build` an array of strings. A leading `v` is allowed. `compareVersions` returns -1, 0, or 1. `maxSatisfying` returns the original string, or `null`.
- **Rules:**
  - Ranges support `=`, `>`, `>=`, `<`, `<=`, `^`, `~`, `x`/`X`/`*` and missing parts, hyphen ranges, spaces meaning "and", and `||` meaning "or". Spaces may follow an operator.
  - `^` keeps the leftmost non-zero part: `^1.2.3` is below 2.0.0, `^0.2.3` below 0.3.0, `^0.0.3` below 0.0.4, `^0.0` below 0.1.0, `^0` below 1.0.0. `~1.2` and `~1.2.3` stay below 1.3.0, `~1` below 2.0.0.
  - Partial versions work with operators: `>1.2` means 1.3.0 or later, `<=1.2` means below 1.3.0. `1.2 - 2.3` means 1.2.0 up to but not including 2.4.0.
  - A prerelease satisfies a range only when some comparator in the same "and" group has a prerelease with the same major, minor, and patch. `^1.2.3` therefore excludes `2.0.0-beta`.
  - Build metadata is ignored in comparison. Numbers with leading zeros are invalid.
  - An unreadable version throws `VERSION_SYNTAX`; an unreadable range throws `RANGE_SYNTAX`. An empty range means any release.
- **Test scenarios:** the precedence chain from the SemVer spec, each range form, the prerelease rule, each error.
- **Verification:** `node --test tests/semver.test.js`

## Verification Contract

Run npm test. Every unit's tests pass and the existing ledger sum test still passes.

## Definition of Done

R1-R3 meet every rule in their units; existing behavior unchanged.
