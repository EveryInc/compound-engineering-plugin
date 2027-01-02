# Get the document and classify it

## Find it

- **A path was given:** read it.
- **No path, interactive:** ask which document, or offer the most recent one under `<root>/plans/`.
- **No path, non-interactive:** output `Review failed: non-interactive mode requires a document path. Expected arguments: mode:non-interactive <path>` and stop.

Every path must be readable on disk before any reader is sent. Readers work from the filesystem, so a document that exists only on another branch fails all of them (issue #925). Where the file sits does not matter; it may be outside the checkout. If a path is unreadable, send nobody:

- **Interactive:** `Document(s) not found on disk: <paths>. Check out the branch containing them, use a worktree, or provide corrected readable paths before retrying the review.`
- **Non-interactive:** `Review failed: document(s) not found on disk: <paths>. Expected input: paths to readable files on disk; check out the branch containing them or provide corrected paths.`

## Classify it

Go by what the document contains, never by its path or a readiness label.

| Type | What it is | How to review it |
|---|---|---|
| `unified-requirements` | `artifact_contract: ce-unified-plan/v1` with a Product Contract and no implementation planning | The Product Contract. Missing implementation sections are expected. |
| `unified-plan` | The same contract with any implementation planning, even incomplete or blocked | The Product Contract and the implementation planning. A blocker or an old label hides nothing. |
| `requirements` | Any other document about what to build: actors, flows, acceptance examples, scope, success criteria | What to build and why. |
| `plan` | Any other document about how to build it: implementation units, files, technical decisions, sequencing, test scenarios | How to build it. |

When an older document is truly unclear, use `requirements`.

## Note what is already settled

- **Origin:** the document's `origin:` field, else `product_contract_source:<value>`, else `none`.
- **Settled decisions:** every Key Technical Decision or Product Contract Key Decision marked `session-settled:`, with its name, its class (`user-directed` or `user-approved`), and the alternative that was rejected, else `none`.

Give both to every local reader. They keep a reader from reopening what the user already decided.

## Reuse a finished review

When this session, or its saved run directory, already holds the complete reader returns and decisions for the same document, and neither the document nor the relevant source has changed in a way that matters, use them and go straight to settling. A summary is not enough. A different mode, or a request to deal with the existing findings, is not a new review. Send readers again when the evidence is incomplete or out of date, when the user asks for a fresh review, or when `depth:full` is passed and the saved review was lite; in that last case send only the challenge reader.

A reused or later review keeps the depth it had or goes deeper, never shallower.
