---
title: The rates cache does not store a failed load
module: rates
tags: [cache, rates, errors]
problem_type: runtime_error
date: 2026-03-05
---

## Problem

An upstream outage was reported as lasting a full cache lifetime after the upstream had recovered.

## Root cause

It did not. `getRate` in `src/rate-cache.js` calls `load()` before it stores anything, so a load that throws leaves no entry and the next request tries again. The long outage came from a caller that caught the error and stored its own fallback.

## Solution

The caller's fallback was removed. `getRate` in `src/rate-cache.js` needed no change.

## Prevention

Let a failed load throw through `getRate`. Do not store a fallback value under a rate's key.
