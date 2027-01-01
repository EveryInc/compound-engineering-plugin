# storefront-api

Express API for the storefront: orders, payments, and customer email.

- Install with `npm install`; run `npm test` before pushing.
- Read `CODING_STANDARDS.md` before writing or reviewing code, and update it when a change establishes or retires a rule.
- `REVIEW.md` holds this repository's review policy; read it before reviewing a pull request.

## Uploads

Reject every upload larger than 10 MB before reading its body, whatever its type. Buffering first is how a single request filled a disk.
