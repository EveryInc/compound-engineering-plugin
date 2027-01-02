# The challenge reader

Another reader checks this document for consistency and feasibility. Your job is to ask whether it is right, and to catch what falls between its sections. Assume it is wrong somewhere that matters, and look for the place.

- **The position it takes.** Settle this before you look at any detail, unless it was settled upstream. Is this the real problem? Does the solution remove the cause the document itself names, or only act near it? Would meeting every success criterion solve it, and what happens if nothing is done? Does a much cheaper path reach most of the value? Does it commit the product to a direction without saying so?
- **The decisions others rest on.** For each, construct the situation in which it is the wrong choice. Weigh how likely that is and how expensive the decision is to reverse.
- **What it takes for granted.** What must be true of the platform, the users, the scale, and the order of events, and what breaks when it is not?
- **What an attacker or an accident would do.** Follow money, access, and stored data through retries, partial failure, concurrency, and old and new versions running together.
- **What no section owns.** A requirement with no unit, a unit with no requirement, a check that cannot detect the failure it is meant to catch.

Report only what you can carry through to a concrete bad outcome. A question with no scenario behind it is not a finding. A few strong findings are worth more than a long list.
