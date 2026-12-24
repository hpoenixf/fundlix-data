---
name: fund-nav-research
description: Check a confirmed OTC fund share class against a dated unit NAV and a fund manager disclosure using Fundlix Data.
---

1. Confirm the full vendor identifier, OTC venue, share class, currency and requested valuation date with the user or their approved source. Never guess the suffix, substitute a feeder's target ETF or equate adjusted NAV with cumulative NAV.
2. Only use an already authorized local host. Do not sign up, pay, ask for a key in chat, log responses, or send licensed data to a model. If permission is absent, use the offline sample and label it synthetic.
3. On the authorized host, use the project where Fundlix Data is already installed, or install it into a dedicated project with `npm install --save-exact --ignore-scripts @fundlix/data`. In a POSIX shell run `./node_modules/.bin/fundlix-data hithink-month --live VERIFIED_THSCODE CLASS CURRENCY`. Inspect the latest dated unit NAV and monthly list locally. For an exact date use `./node_modules/.bin/fundlix-data hithink-nav --live VERIFIED_THSCODE CLASS YYYY-MM-DD CURRENCY`. On Windows, invoke the installed CLI from the same project with `npx --no-install fundlix-data` and the same arguments. A gap must stay missing, even on a weekend.
4. Open the manager disclosure for that same class and date. Compare currency per share at its displayed precision. Record provenance, valuation date, retrieval time, unknown publication date, request-only identity, precision and any discrepancy within the permitted local scope. If the manager or provider cannot be verified, report that gap. Never treat a snapshot alone as a dated observation.

## Offline rehearsal

In an empty directory with Node and npm, install `npm install --save-exact --ignore-scripts @fundlix/data@1.7.0`. For an unpublished checkout, build and install its local tarball instead. Run `./node_modules/.bin/fundlix-data --example > sample.json` in a POSIX shell, then `./node_modules/.bin/fundlix-data --input sample.json`. Verify the synthetic SSE 510300 unit NAV on 2028-02-29, CNY per share, share class null, disclosed 2028-03-01, source synthetic:unit-nav. This synthetic ETF sample cannot establish an OTC share class. Change only query.on to 2028-03-02 and require missing.

For a host requesting structured access, configure `./node_modules/.bin/fundlix-data-mcp` with no flags using its absolute path from the project (Windows may use `npx --no-install fundlix-data-mcp` from that project), query_data on fund-observations.sample and the same two queries. Verify the same source, dates and missing result. Do not enable network access for this exercise. Stop the process and remove its host configuration to revoke access. A shell-only user can keep the CLI without registering MCP.
