# Coding standards

Rules code in this repository follows. Each one came from a bug a reviewer caught or a fix we shipped.

<!-- PLATFORM_RULES_START -->
## Platform rules

- **A retry of a payment provider call stops after a fixed number of attempts.** An uncapped loop kept hitting the provider through an outage and got our key rate-limited (#31).
<!-- PLATFORM_RULES_END -->

## Email

- **An email send is retried a bounded number of times.** A bounce loop sent one customer the same receipt four hundred times (#38).

## Migrations

- **Every schema migration ships a down step.** A failed deploy could not be rolled back because the migration had no way to undo itself (#27).
- **A schema migration changes structure only; a data backfill runs as its own job.** A backfill inside a migration held a table lock for eleven minutes (#35).

## Time

- **Timestamps are stored in UTC.** A local-time column moved orders across a day boundary in reports (#19).
