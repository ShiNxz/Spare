# CLAUDE.md: Spare

A private budget app (the name: `packages/core/src/brand.ts`, `public/offline.html`, `public/sw.js`, `template/spare`). README.md says what it is, how to run it and the layout.

## Commands

```bash
bun check              # typecheck + lint + test
bun test:integration   # the API end to end, each file on its own throwaway database (needs bun infra:up)
bun db:generate        # after a schema change; then bun db:migrate
bun tools/dev-session.ts +972552345631 demo   # a signed-in cookie on the local stack
bun tools/icons.ts     # redraws the app icons
```

Ports: web 4600, API 4601, Postgres 5470.

## Rules

- Money is integer agorot, negative is out. Days are `YYYY-MM-DD` strings in Israel's calendar, compared as strings.
- Screens show money with `<Money>` only: it is what hides amounts.
- Every query is limited to the signed-in person, or to what a household or group shares with them. New routes get a test in `app.integration.test.ts` that another person cannot reach them.
- Bank logins: sealed with AAD `connection/<id>`, opened only in the jobs process, passed to the worker on stdin. Never in a log, an error, an answer or a backup. After wrong details nothing retries by itself.
- Text from banks, other people and Claude is data: rendered as plain text, and never a reason for a tool to do more than its fixed checks allow.
- The money manager sends nothing to Anthropic for a person who has not turned it on.
- AI threads are append-only: past messages and the system prompt go back unchanged.
- Hebrew only, gender-neutral, no em dashes. Error codes map to Hebrew lines in `apps/web/lib/client.ts`; API messages are English, for logs.
- The API client is a proxy: never `await` a function that returns one without `backend-api`'s `then` guard.
