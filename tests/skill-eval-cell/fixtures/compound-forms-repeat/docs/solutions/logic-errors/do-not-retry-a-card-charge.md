---
title: Do not retry a card charge
module: payments
tags: [payments, retry, idempotency]
problem_type: logic_error
date: 2026-02-10
---

## Problem

`chargeCard` in `src/payments.js` was wrapped in `withRetry`. A charge timed out after it had succeeded, the retry sent it again, and a customer was charged twice.

## Root cause

`withRetry` in `src/retry.js` repeats any operation that throws. A charge is not idempotent, so repeating it is a second charge.

## Solution

`chargeCard` calls `client.charge` directly. `getBalance` keeps its retry, because reading a balance is idempotent.

## Prevention

`withRetry` may wrap only idempotent operations.
