# Package acceptance

Use a clean checkout and the Node version recorded for the release. Build with the locked TypeScript compiler. The host checkout only needs the public commit pinned in `scripts/host-compatibility.mjs`. An installed consumer never needs that checkout.

```sh
npm ci --ignore-scripts
npm test
npm run verify:package -- --host ../fundlix
```

The verifier packs the current build, checks the file list and integrity, installs in an empty directory without lifecycle scripts, compiles and runs a typed consumer, and checks the offline CLI and errors. The optional host check runs the original Fundlix SEC command against synthetic responses, changing only the two imports in a disposable copy. This demonstrates compatibility, not adoption by the deployed product.

Before a public release, confirm the npm organization and publisher, vendor usage terms and the approved version. Track same-day NAV reconciliation separately in [the NAV issue](https://github.com/hpoenixf/fundlix-data/issues/7). This first release exposes the adapter for testing. It does not certify live HiThink coverage. Review the tracked files and lockfile. Remove the private guard only in an approved release change. Record the release commit, Node and npm versions, package integrity and GitHub release URL. Publish only the reviewed tarball. Never store tokens in Git or CI output.

After publication, run `node scripts/verify-package.mjs --registry --host ../fundlix` from that build. A fresh registry cache and the exact package version are required. The installed integrity must equal the local tarball before running any consumer. Check the official no-key command separately on a published business date. Update Fundlix through its own reviewed PR with an exact dependency and lockfile, rerun the CLI tests and keep the previous pin for rollback. Do not mark the registry or host migration complete from local checks alone.
