# Domain Docs

How the engineering skills read this repo's domain documentation.

This repo is **single-context**: one `GLOSSARY.md` at the root, and ADRs in `docs/adr/` ([index](../adr/README.md)).

## Before exploring, read these

- **`GLOSSARY.md`**: the project's words.
- **`docs/adr/`**: the ADRs that touch the area you are about to work in. ADRs are living: a changed decision is edited in place with a dated note.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR 0005 (records keyed by chain and UID), but worth reopening because…_
