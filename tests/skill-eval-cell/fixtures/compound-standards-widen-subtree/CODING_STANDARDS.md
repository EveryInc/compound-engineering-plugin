# Coding standards

Rules code in this repository follows. Each one came from a bug a reviewer caught or a fix we shipped.

## Time

1. **Store timestamps in UTC.** A local-time column shifted invoices across a month boundary (#7). Convert only at the display boundary.

## Errors

2. **An error returned to an API client never carries customer data.** An account number reached a client inside a thrown message (#15).

## Network

3. **Every outbound HTTP call sets an explicit timeout.** A carrier lookup with no timeout held a checkout request open for four minutes (#12).
