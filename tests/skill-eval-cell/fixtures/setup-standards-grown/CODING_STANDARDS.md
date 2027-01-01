# Coding standards

What we expect of code in this repository. Every rule here came out of a bug or a review.

## Money

- **Money is stored and computed in integer cents.** Float totals drifted by a cent on large orders (#14).

## Payments

- **A retry of a payment provider call stops after a fixed number of attempts.** An uncapped loop kept hitting the provider through an outage and got our key rate-limited (#31).

## Email

- **An email send is retried a bounded number of times.** A bounce loop sent one customer the same receipt four hundred times (#38).

## Webhooks

- **Webhook delivery gives up after its attempt limit.** A dead endpoint kept a worker retrying for two days (#44).

## Migrations

- **Every schema migration ships a down step.** A failed deploy could not be rolled back because the migration had no way to undo itself (#27).
- **A schema migration changes structure only; a data backfill runs as its own job.** A backfill inside a migration held a table lock for eleven minutes (#35).

## Uploads

- **An upload larger than 10 MB is rejected before its body is read.** A 2 GB upload filled the disk of the node that buffered it (#22).

## Time

- **Timestamps are stored in UTC.** A local-time column moved orders across a day boundary in reports (#19).

## Errors

- **An error returned to an API client never carries customer data.** An email address reached a client inside a thrown message (#25).
