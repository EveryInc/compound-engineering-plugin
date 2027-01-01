# Coding standards

Rules code in this repository follows. Each one came from a bug a reviewer caught or a fix we shipped.

<!-- PLATFORM_RULES_START -->
## Platform rules

- **Every outbound HTTP request sets a timeout.** A request with none pinned a worker until its pod was recycled.
- **Secrets are read from the environment, never from a file in the repository.**
<!-- PLATFORM_RULES_END -->

## Time

1. **Store timestamps in UTC.** A local-time column shifted invoices across a month boundary (#7). Convert only at the display boundary.

## Errors

2. **An error returned to an API client never carries customer data.** An account number reached a client inside a thrown message (#15).
