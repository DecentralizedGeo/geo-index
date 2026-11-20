# Coding standards

Implementers read this before writing code, and the `code-review` Standards axis checks every diff against it. Where a rule here and the review's smell baseline disagree, this file wins.

The spec and ticket you are working from are binding; these rules say how to stay inside them.

## Scope: YAGNI

A ticket is a **tracer bullet**: the thinnest code that makes its acceptance criteria pass at the spec's seams. Build that, and stop.

- **Every line answers a red test.** Production code exists because a test at one of the spec's seams needed it. Code no test reaches is speculative; delete it.
- **One caller, one concrete function.** An interface, base class, generic helper, registry, plugin point, config option or environment variable arrives with its second real caller, or when the spec or an ADR names it.
- **Out of scope means absent.** Work the spec defers or excludes stays out of the code entirely: no stubs, flags, placeholder routes or hook points for it.
- **Open choices are made late and small.** A choice the design leaves to the builder is made in the ticket that first needs it, as the simplest option that meets the spec, and recorded where the spec says.
- **Errors are the named ones.** Handle the failures the spec and ADRs name, each mapped to its documented code or response. Trust the types and parsers for every other state.
- **Dependencies are the spec's.** Libraries the spec names are approved. Any other package goes through `dependency-vetting`, and the commit message says why the standard library was not enough.
- **Edits stay in the ticket's area.** When the work seems to need a change outside it (another ticket's module, a shared contract, a merged migration), or the spec is silent on a question, stop and put the question in your report. The coordinator or the user decides.
- **Diff size is a signal.** A diff far larger than the acceptance criteria suggest means the ticket is over-built or mis-sized. Stop and report it.

## Contracts

Each contract has one source of truth.

- **Shared shapes change together.** When a contract is written once per language, a change to one side changes the other in the same commit, with tests on both sides.
- **Generated beats hand-written.** Where a contract document is generated from code, the code is the source; types and docs derive from it.
- **Domain knowledge lives where the ADRs put it.** Other components read it from its owner; they never keep a copy.
- **Names.** Identifiers use GLOSSARY.md terms with the glossary's meaning.

## Tests

- **Tests cross a seam.** Drive a seam the spec names and assert only what crosses it: never private functions, internal call order, or storage the interface does not expose.
- **Real collaborators.** Run the real database and the real internal components. Replace only external services, at their network boundary, plus any double the spec lists.
- **Recorded fixtures.** Inputs come from recorded real data in the repo.
- **Parallel-safe infrastructure.** Test setup reads ports and service names from the environment, so suites in separate worktrees run at the same time.
