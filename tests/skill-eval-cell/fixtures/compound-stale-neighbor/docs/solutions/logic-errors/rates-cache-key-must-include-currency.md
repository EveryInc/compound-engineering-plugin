---
title: A rates cache key must include the currency
module: rates
tags: [cache, rates, currency]
problem_type: logic_error
date: 2026-02-10
---

## Problem

A EUR order was priced with the USD rate. Two callers asked the rates cache for the same product and got the same entry back.

## Root cause

`getRate` in `src/rate-cache.js` stores each value under the key the caller passes and nothing else. A caller that passed only the product id shared one entry across currencies.

## Solution

Callers build the key from the currency and the product id together. `getRate` in `src/rate-cache.js` stays a plain keyed cache, because it cannot know which parts of a caller's request change the answer.

## Prevention

When a new input changes the rate, add it to the key at the call site.
