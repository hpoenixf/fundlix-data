# Package acceptance

Use a clean checkout and the Node version recorded for the release. Build with the locked TypeScript compiler. The host checkout only needs the public commit pinned in `scripts/host-compatibility.mjs`. An installed consumer never needs that checkout.

```sh
npm ci --ignore-scripts
npm test
npm run verify:package -- --host ../fundlix
```

The verifier packs the current build, checks the file list and integrity, installs in an empty directory without lifecycle scripts, compiles and runs a typed consumer, and checks the offline CLI and errors. The optional host check runs the original Fundlix SEC command against synthetic responses, changing only the two imports in a disposable copy. This demonstrates compatibility, not adoption by the deployed product.

Before a public release, confirm the npm organization and publisher, vendor usage terms and the approved version. Track same-day NAV reconciliation separately in [the NAV issue](https://github.com/hpoenixf/fundlix-data/issues/7). The public adapter does not certify live HiThink coverage. Review the tracked files and lockfile. Follow [the protected tag process](NPM-PUBLISHING.md). Record the release commit, Node and npm versions, package integrity and GitHub release URL. Publish only the reviewed tarball. Never store tokens in Git or CI output.

After publication, run `node scripts/verify-package.mjs --registry --host ../fundlix` from that build. A fresh registry cache and the exact package version are required. The installed integrity must equal the local tarball before running any consumer. Check the official no-key command separately on a published business date. Update Fundlix through its own reviewed PR with an exact dependency and lockfile, rerun the CLI tests and keep the previous pin for rollback. Do not mark the registry or host migration complete from local checks alone.

## Manager disclosure check on 2026-12-19

The [E Fund CSI 300 feeder A page](https://www.efunds.com.cn/fund/110020.shtml) identifies OTC share class A, code 110020. Its [rolling one-year chart](https://cdn.efunds.com.cn/market/2.0/110020_1y.js) and the [Q3 report](https://cdn.efunds.com.cn/owch/data/bulletin/20261027/易方达沪深300交易型开放式指数发起式证券投资基金联接基金2026年第3季度报告.pdf) are two disclosures by the same manager. Section 2 identifies the share classes. Section 3.1, page 5 reports the 2026-09-30 unit NAV in CNY per share. The report was issued on 2026-10-27.

A local read of the chart as text and the A column of the report agreed at four decimal places, with an absolute difference of zero. The September history contained 21 dated observations across 30 calendar days. Using 2026-09-30 as the knowledge cutoff withheld the report value and the chart value with unknown disclosure date. Report SHA-256 was `0663f6f2362d8f50655a754e0fc0447f8308cb5377f8a5f02a9135bb284adff2`. The chart window moves. No downloaded history, vendor credential, or report is redistributed.

This checks the date and class against a manager document. It does not establish independent vendor agreement. The separately licensed HiThink comparison remains open in [#7](https://github.com/hpoenixf/fundlix-data/issues/7). The no-key FX check is a separate test of three official endpoints. The ECB and Bundesbank distribute the same fixing.
