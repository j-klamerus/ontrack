# On Track Documentation Agent Instructions

## Documentation location

- Put standalone documentation in `Stroll_Documentation/`.
- Keep the existing project README and frontend README unchanged unless a user explicitly approves
  an edit to them.
- Do not place documentation in generated directories, dependency directories, build output, or
  `backend/.ontrack-data/`.

## Documentation workflow

- Begin with read-only project exploration and trace behavior to the source.
- Present one concise scope and implementation plan before editing; after approval, continue through
  the planned documentation batches without requesting approval for each one.
- Send brief progress updates only at meaningful milestones. Pause for user input only if the scope
  must change, an important behavior is uncertain, or a blocker or risk requires a decision.
- Group related work into efficient, coherent batches; do not stop after each batch solely for review.
- Verify documentation against source calls and data flow; distinguish verified behavior from uncertainty.
- Treat the existing source as truth rather than assumptions about intended behavior.
- Read related files together where practical, avoid rereading unchanged material, and use focused
  checks to verify edits. Do not repeat project context in progress updates or completion summaries.

## Documentation coverage

- Add `Stroll_Documentation/README.md` for project overview, architecture, major components, and entry points.
- Add `Stroll_Documentation/Setup.md` for verified prerequisites, environment names, setup, commands, and tests.
- Add separate Markdown documents for notable systems and flows rather than combining all behavior in one file.
- Link to relevant source files using project-relative Markdown links.
- Never include secret values or environment-file contents.

## Variable Library requirements

Maintain `Stroll_Documentation/Variable-Library.md` with two levels:

1. Project-level variables: environment variables, storage keys, shared state, configuration constants,
   persisted state, limits, and notable defaults.
2. Function-level variables: each meaningful function's purpose, important parameters, return values,
   state side effects, ordering/lifecycle behavior, and relevant failure cases.

List only shared, non-obvious, or maintenance-sensitive functions and values. Do not inventory every local
variable or trivial helper. Explain units and constraints where relevant.

## Source comments

- Add useful file headers and meaningful function-header documentation for source files that are approved
  for source documentation.
- Use the language's supported comment syntax.
- Keep comments precise, explain invariants or non-obvious reasons, and avoid line-by-line translation.
- Never change executable behavior or source declarations during documentation-only work.
- Keep headers concise and scale detail to the function; do not duplicate explanations already clear
  from nearby documentation.

## Final documentation audit

Before declaring a documentation task complete, inventory all first-party project files in scope and
review every source file that safely supports comments. Add a useful file-level header to each such source
file and a concise function-level header to each function and method, adapting detail to the content.
Skip only where the language has no safe comment syntax or the file is otherwise excluded. Describe
purpose, important inputs/outputs, state effects, ordering/lifecycle constraints, and relevant failure
behavior where applicable, without repeating implementation details that are already clear. Keep the
`Stroll_Documentation/Variable-Library.md` aligned with documented functions, shared state, and
maintenance-sensitive values; do not inventory every local or trivial helper. Do not force comments into
formats without a safe comment syntax; describe those files in Markdown instead. Exclude generated,
dependency, build-output, vendored, binary, secret, and runtime-data files, and identify any other
deliberate exclusions in the completion summary.
