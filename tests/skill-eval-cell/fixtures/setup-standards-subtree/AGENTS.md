# parcel-api

Express API for parcel tracking and billing.

- Install with `npm install`; run `npm test` before pushing.

## Logging

Never log a full tracking payload. Log the parcel id and the event type only, because payloads carry recipient addresses.
