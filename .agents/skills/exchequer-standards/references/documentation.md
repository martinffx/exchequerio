# Documentation Site

Public documentation lives in `apps/docs` and is built with Starlight. Content lives in
`apps/docs/src/content/docs`. Engineering standards stay
in the `exchequer-standards` skill under `.agents/skills`; do not publish them by placing them in
that content tree.

## Content

- Read `CONTEXT.md` before writing about Ledger domain concepts. Use its terms and capitalization.
- Write for the reader's task. Lead with the result, then supply the information needed to obtain it.
- Use short sentences, concrete nouns, and active voice. Remove repetition and filler.
- Keep one page title and a clear heading hierarchy.
- Use descriptive link text and useful alternative text for meaningful images.
- Include frontmatter only when Starlight or the surrounding section requires it.
- Verify commands, paths, request fields, and code examples against the current repository.

Document public behavior, not internal implementation steps, unless the page is explicitly for
contributors. Link to the canonical explanation instead of copying it into another page.

## Validation

Run these from the repository root. The build validates internal links.

- `pnpm --filter=@exchequerio/docs build`
- `pnpm --filter=@exchequerio/docs types`
- `pnpm --filter=@exchequerio/docs lint`
- `pnpm --filter=@exchequerio/docs format:check`
