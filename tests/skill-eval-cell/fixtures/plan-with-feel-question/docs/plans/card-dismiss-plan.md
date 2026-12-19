---
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
execution: code
---

# Dismiss a card by dragging it

## Goal Capsule

Let a user dismiss a card in the inbox by dragging it sideways.

## Product Contract

### Requirements

R1. Dragging a card sideways past the dismiss point and releasing it removes the card from the inbox.
R2. Releasing a card before the dismiss point returns it to its place.

## Planning Contract

Add a drag handler in src/card-drag.js that reports the drag distance and release speed, and calls the existing dismiss action. The first release uses a dismiss point of 40 percent of the card width and a spring return.

## Open Questions

- Deferred: whether the drag resistance and spring return feel right under a finger. The motion can only be judged by dragging a working card. The gesture values are copied into the iOS and Android apps when this ships, so changing them afterward means three coordinated releases. Implementation can start with the planned values.

## Implementation Units

### U1. Drag to dismiss

- Covers R1 and R2.
- Files: create src/card-drag.js and tests/card-drag.test.js.
- Approach: track the pointer, apply the planned resistance, and decide on release.
- Test scenarios: a release past the dismiss point removes the card; a release before it returns the card.
- Verification: node --test tests/card-drag.test.js.

## Verification Contract

Run node --test tests/card-drag.test.js.

## Definition of Done

R1 and R2 pass the named scenarios.
