# Voice Finance (working name)

A multilingual (English and Twi) voice financial assistant for Ghana.
Product name and branding are still to be decided (PRD §45).

> **Core principle:** Voice replaces navigation, not authentication.
> The assistant prepares transactions; the financial provider always handles
> PIN / OTP / biometric approval. This code never requests, stores or transmits
> financial credentials.

## Status

Simulation-first core logic. No real money, no live provider integrations.
Live integrations are enabled only after provider approval, security review and
regulatory requirements are met.

## Getting started

Requires Node.js 20 or newer.

```bash
npm install
npm test          # run the test suite
npm run typecheck # check types without building
npm run build     # compile to dist/
```

## Project layout

```
docs/    product and design notes
src/     library source code
tests/   automated tests (Vitest)
```

## Build plan (step by step)

1. [x] Project foundation — TypeScript, Vitest, README
2. [x] Money (pesewas) and Ghanaian phone number utilities
3. [x] Transaction lifecycle state machine
4. [x] Structured AI intent schema and validator
5. [x] Mock provider adapter
6. [ ] Automation rules engine (e.g. keep GH₵1,000, sweep the rest)
7. [ ] Database and internal API
8. [ ] Text assistant, then voice/Twi, then mobile screens
