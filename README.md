# Artha — personal money manager

An offline-capable web app (PWA) for tracking spending, budgets, accounts and wealth. INR-first and multi-currency, with financial data encrypted on the device.

**Live demo:** <https://artha98.netlify.app> (may be behind the latest code)

![Overview: income, spending, savings rate and cash reserves](docs/screenshots/overview.png)

<sub>Screenshots use made-up data.</sub>

## What it does

| Area            | Features                                                                                                                                 |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Daily tracking  | Income, expenses and transfers across bank, cash, card and wallet accounts; hashtags, search and a spending calendar                     |
| Getting data in | PDF (including password-protected), CSV and XLSX statement import, receipt OCR, forwarded bank SMS, with review before anything is saved |
| Reports         | Money flow and category charts, period comparisons, budgets with warnings, dated net worth                                               |
| Planning        | Goals, bills and EMIs, portfolio with XIRR, split and shared expenses, tax scenarios (FY 2025–26, limited cases)                         |
| Guidance        | Rule-based suggestions for spare cash with reasons shown, and an AI assistant that only proposes changes for you to confirm              |

![Calendar view of daily spending](docs/screenshots/calendar.png)

## Engineering highlights

- **Offline-first:** entries go to an encrypted journal and sync when a connection returns; "synced" is shown only after the server acknowledges.
- **Device vault:** local data is encrypted with AES-GCM using a key derived from a passphrase (PBKDF2) and held only in memory.
- **Parsing on the device:** statements and receipts are read in the browser; the raw files are never uploaded.
- **Correct money:** amounts are integer minor units plus a currency code, never floating point.
- **Untrusted AI output:** model replies cannot write financial records without explicit confirmation.
- **Testing:** Vitest unit, security and migration tests, plus browser checks for offline use, imports, security, load, paging and visual regression.

## Tech stack

TanStack Start (React 19, SSR and server functions) · TypeScript · Tailwind CSS v4 · TanStack Query · Drizzle ORM · Neon Postgres · Better Auth · OpenRouter · Netlify

```text
Page → device vault → TanStack Query → authenticated server function → user-scoped repository → Postgres
                           └─ encrypted device snapshot and sync journal
```

## Run it locally

Needs Node 22.12 or newer.

```sh
git clone https://github.com/gitesh9/Artha.git
cd Artha
npm install
npm run dev
```

Open the address Vite prints. No database or `.env` file is needed for development: without `DATABASE_URL`, an in-memory Postgres (PGlite) is used and its data resets on restart. For real storage, sign-in emails, AI chat or push reminders, create a `.env` file with the variables listed in [DEPLOYMENT.md](DEPLOYMENT.md).

## Tests

| Command                 | What it covers                                                |
| ----------------------- | ------------------------------------------------------------- |
| `npm test`              | Unit, component, security and migration tests                 |
| `npm run test:offline`  | Offline reopen, saving and syncing                            |
| `npm run test:import`   | CSV and PDF statement uploads                                 |
| `npm run test:security` | Cross-account access, cross-site writes, rate limits, headers |
| `npm run test:load`     | Concurrent reads with 3,000 entries                           |
| `npm run test:visual`   | Screenshot comparison of every page                           |

The browser checks use an installed Chrome or Edge. See [TESTING.md](TESTING.md) for the full list.

## Project layout

```text
src/
  core/       database, auth, offline vault and sync, integrations
  features/   one folder per feature: repository, service, server functions, components
  routes/     thin file-based pages
  shared/     money, dates and UI helpers
  test/       Vitest tests
```

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md): design rules and how to add a feature
- [DEPLOYMENT.md](DEPLOYMENT.md): environment variables, migrations and Netlify setup
- [TESTING.md](TESTING.md): test layers and browser checks

The project started in [Lovable](https://lovable.dev) and is still connected to it.
