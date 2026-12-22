# Spare

A private budget app: it reads your bank and card accounts, finds the automatic payments by itself (how much, to whom, when, every month and year) and says what will be left at the end of the month. Hebrew only. A website that installs as an app (PWA).

## Run it here

Needs Bun 1.4.4, Node 22.22.2 or newer, and Postgres 18 binaries (`bun infra:up` keeps its data in `.data/pg`).

```bash
bun install
bun run setup
bun infra:up
bun db:migrate
bun dev
```

Web on http://localhost:4600, API on 4601, Postgres on 5470. In development no SMS is sent: the code is printed by the API and is always 123456. "נתוני הדגמה" in the onboarding fills a year of made-up data. Reading a real bank also needs Chrome or Chromium: put its path in `CHROMIUM_PATH`.

## Layout

- `apps/web` - Next: the screens, and the proxy that forwards `/api` to the API, so there is one origin.
- `apps/api` - Elysia: `app.ts` is the API, `jobs.ts` is the background process (banks, supermarket prices, daily round, the money manager's review, notifications).
- `packages/core` - the logic with no I/O: finding automatic payments, the forecast, budgets, splitting, alerts, sealing.
- `packages/db` - Drizzle schema and migrations. The API applies them when it starts in production.
- `packages/banks` - reads one bank in a Node process of its own.
- `packages/supermarkets` - the official price files, per branch.
- `packages/verifly` - SMS codes.
- `template/spare` - the Seylo template.

## Checks

```bash
bun run lint
bun run typecheck
bun run test
bun run test:integration
```

## Production on Seylo

Three images (`apps/web/Dockerfile`, `apps/api/Dockerfile`, `apps/api/jobs.Dockerfile`), all built from the repository root, pushed as `<registry>-web`, `<registry>-api` and `<registry>-jobs`. The template creates them with Postgres and generates the keys. You fill in the Verifly token, and an Anthropic key if you want the money manager.

- The address must be https: the API refuses to start in production without it.
- Keep a copy of `SEAL_KEYS` somewhere safe. A database backup without it cannot open the saved bank logins.
- To rotate it, put the new key first and keep the old one, for the API and the jobs both: `k2:new,k1:old`. When the jobs start, and every 6 hours, they move the saved logins to the first key and log `bank logins on an old seal key`. Once `left` is 0 in a round that started after both were updated (`moved` 0 too), remove the old key. `unreadable` logins open with no key you gave: their owners have to type the details again.
- If the old key leaked together with a copy of the database, rotating does not help that copy: change the passwords at the banks too.
- Anyone who reaches the address can sign up with an Israeli number (`SIGNUP_COUNTRIES` opens others). Each person sees only their own data and what others share with them.
- SMS and Claude have daily limits (`.env.example`). Set a monthly spend limit on the Anthropic key too.

### The running one

Seylo project `Spare` on node `il-ra` (in Israel: banks may refuse addresses from abroad), built by hand from this repository's `main`, with no deploy on push. Services: `db` (Postgres 18, backed up every night, 14 kept), `api` (applies migrations when it starts), `jobs`, `web` (https://spare.lue.my). `api` and `jobs` need the same `BETTER_AUTH_SECRET`, `SEAL_KEYS`, `VERIFLY_TOKEN` and `ANTHROPIC_API_KEY`; the owner pastes them in Seylo, never through an agent. Deploy the API first, then the jobs, then the web.

## Limits worth knowing

- Bank logins are used through [israeli-bank-scrapers](https://github.com/eshaham/israeli-bank-scrapers). Banks change their sites, and using a login this way may be against their terms.
- Who has an account can be found out. The sign-in page says why a code was not sent (a country that is not open, too many new numbers today), and numbers with an account skip those limits. Each number found gets a real SMS, and one address can send 200 a day to such numbers. The clear reasons were kept on purpose.
- After wrong details the app stops and waits: repeated tries lock an account at the bank.
- Branch lists are read once a day from each chain's own portal. Some days a chain's file is missing there; then the last one it published comes from the [Open Israeli Supermarkets](https://www.kaggle.com/datasets/erlichsefi/israeli-supermarkets-2024) archive (CC BY-NC-SA, non-commercial use only).
- The money manager uses Claude Opus 5.6, which requires 30-day data retention at Anthropic. It is off until each person turns it on.
