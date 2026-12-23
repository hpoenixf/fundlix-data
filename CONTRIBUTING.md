# Contributing to Fundlix Data / 参与贡献

Pick an [open issue](https://github.com/hpoenixf/fundlix-data/issues?q=is%3Aissue%20is%3Aopen) and check its assignee, comments, and linked PRs before starting. Follow the instructions in that issue; if scope is unclear, comment there instead of duplicating in-progress work. / 先看 Issue 的负责人、留言和关联 PR；按题目说明推进，范围不明先留言，不重复开发。

## Open your PR from a fork / 从自己的 fork 提 PR

1. [Fork this repository](https://github.com/hpoenixf/fundlix-data/fork) to your own GitHub account. Sync an existing fork instead of making a new one. / [Fork 本仓库](https://github.com/hpoenixf/fundlix-data/fork) 到自己的账号；已有 fork 就同步，不必重建。
2. Create a branch in your fork and run the checks requested by the issue or this guide. / 在自己的 fork 开分支，按题目或本指南完成自测。
3. [Open a PR across forks](https://docs.github.com/en/pull-requests/how-tos/create-pull-requests/creating-a-pull-request-from-a-fork): base is `hpoenixf/fundlix-data:main`; compare is your fork branch. Link the issue and include your test results. / base 选上游 `hpoenixf/fundlix-data:main`，compare 选你自己的分支，并关联 Issue、贴上测试结果。

External code contributions normally use a fork; write access to this repository is not required. Reporting or reviewing does not require a fork. After merge, decide whether to keep yours. / 外部代码贡献默认走 fork，不需要原仓写权限。反馈或评审无需 fork；合并后是否保留由作者决定。

## What belongs in the product / 功能取舍

Name the investor and the question an existing capability cannot answer. Prioritize fund NAVs, disclosed holdings, benchmarks, and USD/HKD assets measured in RMB. An easy integration or a protocol test is not a reason to add a public tool; use an offline fixture for the test.

先说清哪类投资者遇到了什么问题、现有入口为什么解决不了。优先基金净值、披露持仓、基准，以及人民币投资者如何核对美元或港币资产。只为验证协议边界，用离线样例，不另加公开功能。

## Verify your change / 验证改动

Follow [Build from source](README.md#build-from-source), then run the focused offline case and `npm test`. Use synthetic fixtures, keep credentials and paid-provider responses out of Git, and distinguish offline test results from live source validation. Do not call a paid provider for a starter issue. / 按[从源码构建](README.zh-CN.md#从源码构建)准备环境，再跑定向离线测试和 `npm test`。只用合成数据，别提交凭据或受限原始响应；离线通过不代表真实数据源验收。新人题不调用付费数据源。
