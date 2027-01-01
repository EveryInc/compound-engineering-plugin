---
title: The rates cache is not warmed at boot
module: rates
tags: [cache, rates, boot]
problem_type: performance_issue
date: 2026-02-18
---

## Problem

The first request for each rate after a deploy waits on the upstream round trip.

## Root cause

The cache in `src/rate-cache.js` starts empty and fills one key at a time, on the first request for that key.

## Solution

We left it that way. Warming every key at boot would send a burst the upstream rate limit rejects, and a deploy restarts one process at a time, so only a few requests ever pay the round trip.

## Prevention

Do not add a boot-time warm-up to `src/rate-cache.js` without first checking the upstream limit.
