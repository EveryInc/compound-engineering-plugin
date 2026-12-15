# Greenfield ideation

Read this when Phase 0.3 classified the run as greenfield, before Phase 0.4 and before any grounding dispatch. It applies on top of whichever path the mode selected: the software references, or `references/universal-ideation.md`.

An improvement run chooses changes to a thing that is already defined, so evidence about that thing is what makes an idea good. A greenfield run chooses what should exist. On such a run an idea is good when someone would want the thing it describes, and evidence decides which claims about that thing are true.

Each section below changes one part of the selected path and says what it replaces or adds. Where a rule here and a rule on the path disagree, the rule here wins on a greenfield run. Everything this file does not name stays as the path defines it, including the grounding and verifier agents and their model tiers, tactical's dials and waiver, per-frame volume, the basis requirement, and the survivor count.

## Grounding

**Replaces** pain points and leverage points (on the elsewhere path, user-named pain points and opportunity hooks) with the five roles below. Each grounding prompt that asks for those two things asks for the five roles in their place and carries their definitions. The Codebase context or Topic context section of the consolidated summary uses the five roles as headings. The rest of that section's shape, and the summary's other sections, stay.

The roles:

- **Requirements** — what the thing must be or use: what the user stated, and any project rule that binds new work. A directive file the user named stays under User-named references, and each rule in it counts as a Requirement.
- **Preferences** — what the user said interests them or is worth trying. An idea may set a preference aside.
- **Capabilities** — what the user or the repo brings that a new thing could be built from (hardware, data, an engine, an audience, a skill), with the known limits of each. How an existing product does things is a Capability, not a Requirement.
- **Openings** — unmet wants, existing behaviors, and phenomena a new thing could be built around.
- **Unknowns** — facts a concept in this space would likely depend on that nothing here establishes.

A quality the user asked for, such as fun, ambitious, or beautiful, is neither a Requirement nor a Preference. It is what the ranking judges. A request about the run's output, such as how many ideas to return, is neither as well; Phase 0.5 has already read it.

In the planning summary passed to the web researcher, say that a new thing is being invented, so the researcher looks for what has become possible and what is unmet as well as what exists. Its output format is unchanged.

The Requirements are the only binding list for generation; only breaking a Requirement puts an idea out. Do not read a Preference, or a failure found in prior art, as the problem to solve, because every idea then becomes an answer to it. On the software path, when the Generation section dispatches an agent, the `<constraints>` block is filled as the path defines. Its rule that anything violating the block is out becomes: only the listed Requirements bind, and a Preference may be set aside.

## Axes

**Replaces** Phase 1.5. A greenfield run writes no axis list before it generates.

An axis list names the parts of a subject that already exists, so that separate generators cover all of it. Here nothing exists to divide, and a list of dimensions written before any idea limits every idea to the orchestrator's first reading of the prompt. Record `Decomposition skipped — greenfield` under `Topic axes`. Everything the path does only when an axis list exists is skipped with it: the axis instruction, the per-idea axis field, the axis-coverage check, and axis spread in the ranking. The spread check in the Generation section does that work from the ideas themselves.

## Frames

**Replaces** Pain and friction, Inversion, and Leverage, which each start from a defined thing to change. Cross-domain analogy, Assumption-breaking, and Constraint-flipping stay as defined. The three frames below tend toward a `reasoned:` basis. Any later step that picks a frame picks from these six.

- **Desired experience** — what would someone vividly remember and want again? Start from the person and the moment, then find the thing that produces it.
- **Unique capability** — what can these Capabilities do, alone or together, that little else can? Start there.
- **Human behavior** — what existing ritual, desire, or social habit could become something far more compelling? Start from what people already do without being asked.

Every pass of the Generation section follows this rule: "Honor every Requirement, and treat the rest of the grounding as material to build from, not as the problem to solve." On the software path the quoted rule takes the place of the ambition charter's last sentence ("Anchor every idea in specific entries from the grounding."). The rest of the charter governs every pass and goes to any agent that section dispatches, with "your frame" left out for an agent that has none. On the non-software path the quoted rule joins that path's generation rules.

When issue-tracker intent is also active, the issue themes go into Openings and do not become frames.

## Per-idea contract

**Replaces** the summary and why-it-matters fields of the selected path's contract with the five fields below, which carry the same content in separate parts. The title, basis, and meeting-test fields stay. Word each for the subject. For a game the moment is a player's decision and what is at stake; for a venture it is a customer and what they do today.

- **promise** — the one thing this concept gives someone that they do not have now.
- **moment** — one concrete scene in which someone experiences the promise.
- **mechanism** — what produces the moment, specifically enough that a reader could tell this idea from its neighbor.
- **pull** — why someone would choose it again or care how it turns out. Omit when neither applies.
- **boldest assumption** — the claim this version of the concept cannot survive being false.

The basis stays required and must support the mechanism or the promise. Evidence that the user wants a fun game supports the brief, not the claim that this game is fun.

## Generation

**Replaces** the path's ideation fleet, at every depth. The orchestrator writes the candidates itself, in the thread that holds the grounding, and dispatches no generator unless `go deep` is active.

What a concept adds depends on what is already on the list. Generators that cannot see each other's ideas return the same salient ones, which is the problem an axis list solves on an improvement run. A single thread sees its whole list, so it can place each new idea away from the others. Agents stay where a separate context helps: grounding, which keeps research out of this thread, and verification, which needs a reader who did not write the ideas.

Generate in six passes, one per frame, each at the path's per-frame volume. A requested total covers these six passes and divides across them as the path says; a minimum such as "at least 10" is a floor on survivors and leaves generation alone. In repo mode each pass has the path's per-agent budget of verification reads. Read any user-supplied research dossier before the first pass, because its gist in the grounding is not evidence.

1. **Run the passes in this order:** Desired experience, Human behavior, Unique capability, Cross-domain analogy, Assumption-breaking and reframing, Constraint-flipping. The first two start from people and not from prior art, so they go first.
2. **Every idea differs from everything already on the candidate list** in what it promises or in how it works. A new setting or a new surface on a listed idea is the same idea.
3. **After each of the first five passes, run the spread check on the whole candidate list so far.** Name any trait that more than half the candidates share and that no Requirement demands. A set of game concepts might all be played outdoors on foot. Such a trait is a default the brief did not require, and a stated Preference that most ideas follow counts as one. Keep a trait list: each such trait, with the ideas that reverse it. A trait stays on the trait list for the rest of the run.
4. **Each later pass gives at least two of its ideas to reversing traits on the trait list**, starting with the traits that have the fewest reversals. One idea may reverse several. The rest of the pass follows its frame, so the frame and not the trait list decides most of what a pass produces.
5. **After the sixth pass, look at the trait list once more without adding a trait to it.** For a trait that fewer than two candidates reverse, write one batch of 3-5 ideas against it, using whichever frame fits each idea. Write at most two such batches and run no check after them. Name any trait still short in the rejection summary as a gap.
6. **When the run has a scratch directory, rewrite its raw-candidates file after each pass and after each later step that changes the list.** The file holds the whole current candidate list, each idea marked with its frame or other source, and the trait list, so a long run survives a compacted context. A developed version from the Development pass is marked as replacing its original. A failed write is a warning and the run goes on. This takes the place of the path's own raw-candidates checkpoint.

The path's cross-cutting synthesis and focus weighting then apply to this list. Its merge has little left to do, and its instruction to spread ideas across named dimensions is skipped, because step 4 of this section does that work.

**Under `go deep`**, also dispatch two generators on the ceiling tier once grounding has returned. Each receives the grounding, the path's generation rules as the Frames section changes them, and the per-idea contract, and none of the candidates. Each is asked for about ten whole concepts with no frame assigned, in addition to any requested total. In repo mode each has the path's `go deep` read budget. Their value is that they have not seen the list, so where the host can run one of them on a model from a different provider, do that. Add what they return to the list after the sixth pass and before step 5, dropping any that step 2 would not admit. If one fails, go on without it and say so in the deliverable. The path's other `go deep` effects are unchanged.

## Development pass

**Adds** one step after the Generation section's last step and the cross-cutting synthesis, and before the verifier is dispatched. The orchestrator does it and dispatches nothing.

Choose up to three candidates whose promise is unusually strong and whose weakness is one of two kinds: a thin moment, mechanism, or pull, or a mechanism with a flaw that looks repairable. For each, write what is missing, or replace the flawed mechanism with a different one that keeps the promise. Keep the developed version only when it is stronger than the original. It then takes the original's place in the candidate list with its own basis and boldest assumption, and it is verified like any other candidate.

## Filtering and ranking

**Replaces** the scoring rubric, and changes how one kind of finding is used. The verifier and any other critic the path dispatches do everything the path asks of them. Their dispatch prompts also say the run is greenfield and carry the next two paragraphs.

For each weak or refuted verdict, the verifier says whether the problem is **false** or **unproven**. False means one of three things: evidence contradicts something the idea relies on; the basis is not what the idea says it is (a quote that is absent, prior art that is mischaracterized, an argument with a broken step); or the idea breaks a Requirement. Unproven means nothing contradicts the idea but nothing establishes it: untested demand, uncertain feasibility, unknown cost. A basis that is what it says it is, and still does not show that people would want the thing or that it can be built, is unproven and not false.

Unless tactical scope waived the meeting-test, the verifier judges it on the promise: would a team want to discuss this concept if it worked as described? A doubt about whether it would work, or whether anyone would want it, is unproven and is not a meeting-test failure.

Unproven is not a reason to reject on a greenfield run. Record it in the idea's downsides. When something false touches only part of the mechanism and the promise holds without that part, narrow the idea to what holds and say so in its downsides. Otherwise the path's rejection criteria apply, read against the new thing that was asked for. An idea that keeps every Requirement has not replaced the subject or left the stated context. A criterion about being a product improvement, or about being covered by existing workflows, does not apply. Cost rejects an idea only when the cost breaks a Requirement, such as a stated budget. An idea whose moment or mechanism is still missing after the development pass is too vague.

Rank survivors on these five together, in place of the path's rubric:

- strength of the promise
- distinctiveness of the mechanism
- upside if the concept works
- coherence and specificity of how it works
- fit with the brief, including the qualities the user asked for

A basis that supports its claim counts the same whatever its tag, so `direct:` does not outrank `reasoned:`. Being unproven or costly to build lowers a rank only when a Requirement is about proof or cost. Between comparable candidates, prefer the one that reverses a trait on the trait list. An idea keeps a place because it ranks, never because it is bold.

## Deliverable

**Changes** what four card fields and two sections carry, on the first write and on any later refine or merge. The file, format, sections, and other fields stay as the path defines them.

- **description** — the promise, then the moment, then the mechanism.
- **basis** — the field's label is "Why it could work", and the word "Basis" does not appear on the card. It holds what supports the mechanism or the promise, in plain sentences with no tag and no opening kind. A quote appears in quotation marks with its source, and prior art is named. Rank does not depend on the kind of basis here, so the card does not report it.
- **rationale** — the pull only. Omit the field when the idea has none.
- **downsides** — the boldest assumption, the cheapest thing that would test it, what was found unproven, and any other tradeoff.
- **Grounding Context** — keeps the role headings from the Grounding section above.
- **Topic Axes** — the skip line, then each trait on the trait list with the surviving ideas that reverse it, or "no surviving reversal".

The Phase 4.2 summary leaves the axis out of each survivor line and out of the counts line. After the top-pick sentence it names the boldest bet, the survivor with the largest upside if it works, in one more sentence. When the top pick is also the boldest bet, the top-pick sentence says so and no sentence is added.

A Phase 5.2 seed takes its basis from "Why it could work" and its why-it-matters from the promise, plus the pull when the card has one.
