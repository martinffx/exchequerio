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
- Every page needs `title` frontmatter and should have a `description`. Starlight renders the title as the page heading, so body headings start at `##`.
- `/reference` renders the committed `apps/api/openapi.json`. To change its text, edit the API's OpenAPI annotations, run `pnpm --filter=@exchequerio/api openapi:gen`, and restart `dev` (the spec is copied at startup).
- Verify commands, paths, request fields, and code examples against the current repository.

Document public behavior, not internal implementation steps, unless the page is explicitly for
contributors. Link to the canonical explanation instead of copying it into another page.

## Validation

Run these from the repository root. The build validates internal links.

- `pnpm --filter=@exchequerio/docs build`
- `pnpm --filter=@exchequerio/docs types`
- `pnpm --filter=@exchequerio/docs lint`
- `pnpm --filter=@exchequerio/docs format:check`
