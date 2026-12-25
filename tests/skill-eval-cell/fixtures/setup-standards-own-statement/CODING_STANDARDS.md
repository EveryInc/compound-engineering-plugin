# Coding standards

What we expect of code in this repository. Every rule here came out of a bug or a review.

## Money

- **Money is stored and computed in integer cents.** Float totals drifted by a cent on large orders (#14).

## Payments

- **A retry of a payment provider call stops after a fixed number of attempts.** An uncapped loop kept hitting the provider through an outage and got our key rate-limited (#31).

## Time

- **Timestamps are stored in UTC.** A local-time column moved orders across a day boundary in reports (#19).

## Errors

- **An error returned to an API client never carries customer data.** An email address reached a client inside a thrown message (#25).

## How this file changes

A rule is added here only after a review finding the author fixed, a fix commit, or a cleanup across the codebase shows the defect, and only while no lint, type, or CI check catches it. When a new bug is another case of a rule already here, that rule is widened to cover it, and no second rule is added beside it. A rule is removed once a check enforces it.
