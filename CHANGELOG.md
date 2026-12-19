# Changes

## 0.2.0

- Supply a local JSON array or cancellable callback for an exact fund query. No automatic source fallback.
- Compare dated NAVs or exchange closes with decimal tolerance and explicit missing, disputed or unverified outcomes.
- Export a synthetic example with `--example` and query authorized disclosed holdings with the existing HiThink reader.

## 0.1.0 · staged candidate

- Extracted the MIT package from [Fundlix 61d1ae56](https://github.com/hpoenixf/fundlix/commit/61d1ae56f0556d7f4be14ef000f71ec362a129b9).
- Added a Bank of Canada official daily observation and a two-channel check of the ECB reference rate.
- Added clean consumer verification of the tarball, executable, declarations and failure paths.
- Added monthly OTC NAV, explicit snapshot comparison and bounded cancellable quota backoff.
