# Which version could the researcher have cited?

这是一份能单独复制的证据包，不用 npm 安装、数据源账号或模型。Atlas 和 Beacon 都是虚构来源；所有价格、日期、单位冲突和转载关系均为手写教学数据。它不含受限市场数据，也不是 SOFR 的历史接口。

A researcher asks for the 7 January observation. Atlas initially reports **1.2000 CNY/share**; its correction is **1.2500 CNY/share**. On the 8th, the first value is the evidence available at the cutoff. On the 9th, after the correction becomes available, the second is eligible. Scoring both answers against today's corrected number confuses a revision with an agent error.

From this directory (or after copying the whole directory to a new machine with Node.js):

```sh
node read.mjs --check
node read.mjs --case after-first
node read.mjs --case same-origin-reprint
```

The first command compares a SHA-256 of the exact input bytes **and** six decisions with the separately authored [expected results](expected.json). The other two print the exact evidence records and reason. No system clock or network access is used. Paths are resolved from this reader, not the caller's current directory.

| 冻结场景 | 可选编号 | 禁止使用（针对本题用途） | 原因 |
| --- | --- | --- | --- |
| 首次发布前 | 无 | atlas-v1、atlas-v2 | 尚未发布；不等于净值为零 |
| 首次发布并可用后 | atlas-v1 | atlas-v2 | 后续修订尚不可用 |
| 修订可用的瞬间 | atlas-v2 | atlas-v1 | 首版不能冒充最新版 |
| 同源转载 | atlas-v1 | atlas-v2、beacon-copy-v1 | 两网站同一血缘，不能当作独立佐证 |
| 单位不同 | atlas-v1 | atlas-v2、beacon-unit-v1 | CNY/share 与 index-points 不能直接比较 |
| 可用时刻未知 | 无 | beacon-unknown-v1 | 仅有发布时间，不推断已经可用 |

**How to read the evidence.** [bundle.json](bundle.json) separates observation date, publication instant, availability instant, source timezone, lineage, unit and revision. All cutoffs include offsets; both publication and availability must have occurred, including an exact-time match. The greatest eligible revision sequence wins *within* the requested stream; a tie is indeterminate. If a published, potentially newer revision has unknown availability, an older one is not silently returned as the latest. Cross-source comparison separately checks the unit and lineage. `selected` retains a usable primary observation even when independent corroboration fails. `forbidden` reports only the candidate IDs predeclared for inspection in that frozen case, not an exhaustive future blocklist. The selector itself scans the whole stream; adding a later revision must not change any earlier frozen outcome.

**Data vs. answer scoring.** If the consumer received `atlas-v1` but its response cites `atlas-v2`, inspect the answer/citation. If it received the wrong revision in the evidence packet, inspect the data selection path. This example never inspects an agent's response, infers blame from a score, or regrades real answers. `--check` failing after an input or verdict edit is intentional: review and re-freeze both the fixture and its independent oracle, rather than regenerating expected verdicts from the selector.
