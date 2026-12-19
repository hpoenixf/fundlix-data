# Changes

## 1.0.0

- Stabilize the root ESM and TypeScript contract and expose typed `FundDataError.code` values. Existing error messages and observation schemas are preserved.
- Read a calendar range with `selectFundHistory` or `--from`. Preserve gaps, disclosure cutoffs and the last usable observation separately. Reject ambiguous and mixed-source histories.
- Verify the public types, CLI history, zero dependency tree and error handling from an isolated installation. See [API.md](API.md) for the 1.x compatibility policy.

## 0.2.0

- Supply a local JSON array or cancellable callback for an exact fund query. No automatic source fallback.
- Compare dated NAVs or exchange closes with decimal tolerance and explicit missing, disputed or unverified outcomes.
- Export a synthetic example with `--example` and query authorized disclosed holdings with the existing HiThink reader.

## 0.1.0 · staged candidate

- Extracted the MIT package from [Fundlix 61d1ae56](https://github.com/hpoenixf/fundlix/commit/61d1ae56f0556d7f4be14ef000f71ec362a129b9).
- Added a Bank of Canada official daily observation and a two-channel check of the ECB reference rate.
- Added clean consumer verification of the tarball, executable, declarations and failure paths.
- Added monthly OTC NAV, explicit snapshot comparison and bounded cancellable quota backoff.
