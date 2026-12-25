# Coding standards

What we expect of code in this repository.

<!-- PLATFORM_RULES_START -->
## Platform rules

- **Every outbound HTTP request sets a timeout.** A request with none pinned a worker until its pod was recycled.
- **Secrets are read from the environment, never from a file in the repository.**
<!-- PLATFORM_RULES_END -->

## Network

- **Every gRPC call sets a deadline.** A stock lookup with none stalled checkout until the pod was restarted (#17).

## Caching

- **A cached price has an expiry.** A price cached without one outlived a price change by three days (#21).
- **A cached stock level has an expiry.** A stock level cached without one oversold an item for a weekend (#29).

## Time

- **Timestamps are stored in UTC.** A local-time column moved restocks across a day boundary in reports (#12).
