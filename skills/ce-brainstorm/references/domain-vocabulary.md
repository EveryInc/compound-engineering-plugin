# Domain Vocabulary Lens

A user building outside their own field describes what they want by what it should do, because they do not know what the field calls it. An agent asked that way builds from scratch, and the user never learns that the field has names, techniques, and working systems for exactly this. The lens gives them those names, so they can ask an agent for the established solution.

## When it runs

It runs when the opening request describes what is being built in everyday or roundabout words, and the field that thing belongs to has established names for it that the request never uses. For example, a sewing app request to "make the pattern resize to each customer's body", where the field says pattern grading and made-to-measure drafting.

Judge only the opening request, and only on the software route. It does not run when the request or `CONCEPTS.md` already uses the field's terms, or when the request is a familiar, well-specified change to something the project already does. When you cannot tell whether the gap is there, it does not run.

## What it shows

Show the lens in your first reply, before any question. It is not an offer and asks nothing, and it still runs when no user is present. It supplies vocabulary, not a proposal: the user's own thinking still comes before your ideas.

**Terms.** The established terms that name what is being built, ranked by how much knowing each would change what gets built. Include only terms that would change it; one is enough when only one would. For each term:

- the term, and its plain meaning in one sentence
- the words of the request it names, quoted
- what knowing it lets the user ask an agent for, written as a request they could now make
- one real project, paper, or system that uses it, with its link, when you can confirm one (see Citations)

**Adjacent fields.** Two or three other fields that solved the same problem under other names, when that many really exist; never invent one to reach two. For each: the field and its name for the problem, what carries over to this build, and where the analogy breaks.

## Citations

Cite only links you opened in this run. Open each one by loading the page itself, and check that it is the project, paper, or system you named. A search result that lists a page does not count as opening it. When a link does not open, or the page is something else, remove that example and its link without comment; another example you can confirm may take its place. When none can be confirmed, the term stands without an example. When no web tool is reachable, cite nothing and say once that the examples could not be checked.

This rule covers the lens's citations. The blindspot map handles its own unchecked items as `references/blindspot-pass.md` says.

## With the rest of the brainstorm

- When the blindspot pass also applies, show the lens first, then make the blindspot offer as that reply's only question. The map uses the lens's terms, each defined in the user's words.
- When the lens shows the work is larger than the scope tier Phase 0.3 chose, raise the tier and run what that tier runs from here on. Never lower it.
- When `CONCEPTS.md` defines the concept under the project's own label, show both names. Requirements use the project's label.
- A term the user says is not what they mean is dropped.
- A confirmed link that shaped a requirement goes in the Product Contract's Sources section.
