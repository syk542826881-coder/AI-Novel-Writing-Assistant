# 短剧剧作引擎 · Phase 0 工程报告

- **Worker**: Grok 4.5 (Orca isolated worktree)
- **Task (R4)**: `task_8f0726e94ded`
- **Dispatch (R4)**: `ctx_d986c7109431`
- **Task (R3)**: `task_57be30000630` / **Dispatch (R3)**: `ctx_528a771f394b`
- **Task (R2)**: `task_6a5e0e9ce711` / **Dispatch (R2)**: `ctx_2d9ec93f4f4c`
- **Date**: 2026-07-11
- **Baseline**: `7785b0569bb0e95244238245b75ce3c79a8e028a`
- **Branch**: `syk542826881-coder/short-drama-phase0-grok45`（隔离 worktree；**未 commit / 未 push**）
- **结论**: **Phase 0 通过（PASS）** — R4 生产依赖安全闭环（**exact verified pin** + **可靠退出码**）+ R3 真实 cleanup 失败传播已闭合；双硬门均绿

---

## Codex R4 审计回执

### msg_c3ab5711fcf5：不得用 tail 掩盖退出码；override 要可重复

**已纠正**：

1. **退出码**：所有 install / frozen / audit / verify 证据改为无管道重定向（`cmd >log 2>&1; EXIT=$?`）或 `scripts/run-with-timeout-log.sh`（`set -o pipefail` + `PIPESTATUS[0]`）。**不再** `... | tee | tail; echo $?`。
2. **overrides**：全部为 **exact pin**（非开放 `>=` floor），保证未来 lock 重建可重复。

日志目录：`/tmp/phase0-logs/r4-reliable/`
退出码汇总：`/tmp/phase0-logs/r4-reliable/exits.txt`

### msg_49a6ba4e309d：exact verified ≠ minimal patched

**已纠正文案**：

- 这些 exact 值（如 axios `1.18.1`、react-router `7.18.1`、hono `4.12.29`）是 **R4 解析并验证通过的同 major 版本**，**不是** advisory 最低 patched floor（分别约 `1.16.0` / `7.15.0` / `4.12.25`）。
- 正确表述：**exact versions resolved and verified in R4; same major, no major jump**。
- **不声称** “minimal patched”。
- 文案-only 修正后：`pnpm-lock.yaml` SHA256 未变
  `2375be0108b0cf00e35a17d1bd4cf57bf1aed88fd2a1e9fe8ab4cadb1de4bb0c`；
  `pnpm install --frozen-lockfile` exit **0** → 前一次 full verify 仍对应同一解析，**无需因文案重跑 suite**。

---

## Codex R4：生产依赖安全闭环（最终结论）

### 审计基线 → 清债后

| 指标 | 清债前 | 清债后 |
| --- | ---: | ---: |
| total (prod) | 76 | 8 |
| critical | **1** | **0** |
| high | **24** | **0** |
| moderate | 46 | **8** |
| low | 5 | **0** |
| `pnpm audit --prod --audit-level high` | exit **1** | exit **0**（可靠重定向证据） |

### Exact pins（resolved & verified in R4）

| 包 | exact pin | advisory 参考 floor（非本 pin） | 直接依赖 | 说明 |
| --- | --- | --- | --- | --- |
| `axios` | **`1.18.1`** | ≥1.16.0 | `client` `1.18.1` | R4 解析验证版；同 major |
| `path-to-regexp` | **`8.4.2`** | — | — | exact |
| `handlebars` | **`4.7.9`** | ≥4.7.9 | — | 与 floor 重合的 exact |
| `form-data` | **`4.0.6`** | ≥4.0.6 | — | exact |
| `lodash` | **`4.18.1`** | ≥4.18.0 | — | R4 解析版（非 floor 4.18.0） |
| `ws` | **`8.21.0`** | ≥8.21.0 | — | exact |
| `hono` | **`4.12.29`** | ≥4.12.25 | — | R4 解析版；**4.x 同线 patched**（非 1.x） |
| `@hono/node-server` | **`1.19.14`** | ≥1.19.10 | — | **1.x 同线 patched**；留在 1.x，不开放 2.x |
| `defu` | **`6.1.7`** | ≥6.1.5 | — | R4 解析版 |
| `effect` | **`3.21.4`** | ≥3.20.0 | — | R4 解析版 |
| `fast-xml-builder` | **`1.2.1`** | ≥1.1.7 | — | R4 解析版 |
| `langsmith` | **`0.8.1`** | ≥0.6.0 | — | R4 解析版 |
| `react-router` | **`7.18.1`** | ≥7.15.0 | `client` `react-router-dom@7.18.1` | R4 解析版；固定 7.x |

**原则**：

- critical/high 清零；无 ignore；无功能依赖删除；无无依据大版本升级。
- override **精确锁定 R4 验证版本**（可重复），**不写** 开放 `>=` floor。
- 文案明确：**exact verified ≠ minimal patched**。

### 残余 moderate（8，允许保留）

| 包 | advisory | patched | 主要路径 | Phase 1 前后续 |
| --- | --- | --- | --- | --- |
| `file-type` | GHSA-5v7r-6r5c-r473 | `>=21.3.1` | ibm-cloud-sdk-core | 等父包或评估 major |
| `js-yaml` | GHSA-h67p-54hq-rp68 | `>=4.2.0` | langchain | 父包或 override 评估 |
| `morgan` | GHSA-4vj7-5mj6-jm8m | `>=1.11.0` | server 直接 | 可后续小升（非本轮 high 门） |
| `qs` | GHSA-q8mj-m7cp-5q26 | `>=6.15.2` | express body-parser | 随 express 链 |
| `uuid` | GHSA-w5hq-g745-h8pq | 多主版本 | langchain / assistant-ui | 分线评估 |
| `yaml` | GHSA-48c2-rrv3-qjmp | `>=2.8.3` | langchain classic | 父包或 override 评估 |

### 脚本与文档

- 根脚本：`pnpm run audit:prod` → `pnpm audit --prod --audit-level high`
- 可靠日志助手：`scripts/run-with-timeout-log.sh`（`pipefail` + `PIPESTATUS[0]`）
- **最终验收双硬门**：
  1. `pnpm run verify:phase0`
  2. `pnpm run audit:prod`
- 已写入：`docs/engineering/PHASE0.md`、`docs/engineering/phase0-verification.md`、`README.md`

### R4 可靠退出码证据

方法（无 tail 掩盖）：

```bash
export PATH="$PWD/.tools/node-v24.4.1-darwin-arm64/bin:$PATH"
LOG=/tmp/phase0-logs/r4-reliable

# 无管道：真实 $? 即命令退出码
node --test --test-force-exit \
  scripts/ensure-test-sqlite-schema.safety.test.cjs \
  scripts/verify-phase0.cleanup-semantics.test.cjs \
  >"$LOG/focused2.log" 2>&1; echo FOCUS_EXIT=$?

pnpm install --frozen-lockfile >"$LOG/frozen3.log" 2>&1; echo FROZEN_EXIT=$?
pnpm run audit:prod >"$LOG/audit3.log" 2>&1; echo AUDIT_EXIT=$?
# audit JSON: critical=0 high=0 moderate=8
git diff --check >"$LOG/diff3.log" 2>&1; echo DIFF_EXIT=$?

# pipefail 助手：VERIFY 退出码来自 PIPESTATUS[0]
bash scripts/run-with-timeout-log.sh 900 "$LOG/verify-phase0-rerun.log" -- \
  pnpm run verify:phase0
# VERIFY_EXIT=0

pnpm install --frozen-lockfile  # FROZEN_POST=0
pnpm run audit:prod             # AUDIT_POST=0
git diff --check                # DIFF_POST=0
```

| 检查 | 真实退出码 | 日志 |
| --- | ---: | --- |
| focused cleanup/isolation (9/9) | **0** | `focused2.log` |
| `pnpm install --frozen-lockfile` | **0** | `frozen3.log` / post-verify |
| `pnpm run audit:prod` | **0** | `audit3.log` / post-verify |
| audit JSON severity | c=0 h=0 m=8 | `audit3.json` |
| `pnpm run verify:phase0` | **0** | `verify-phase0-rerun.log` |
| server-fast suite | 1115 / 1103 pass / 0 fail / 12 skip | 同上 |
| `git diff --check` | **0** | diff logs |
| lockfile SHA256 | 未变（文案修正后） | `2375be01…de4bb0c` |
| `server/dev.db` | mtime 未改 `2026-07-11 00:53` / 2912256 | — |
| owned temp DB | verify 结束已 cleanup | — |

`exits.txt`：

```text
FOCUS_EXIT=0
FROZEN_EXIT=0
AUDIT_EXIT=0
DIFF_EXIT=0
VERIFY_EXIT=0
FROZEN_POST=0
AUDIT_POST=0
DIFF_POST=0
```

### R4 修改文件

- `pnpm-workspace.yaml` — exact security overrides + 正确文案（exact verified，非 minimal patched）
- `pnpm-lock.yaml` — R4 解析锁定（SHA 见上）
- `package.json` — `audit:prod`
- `client/package.json` — axios / react-router-dom exact `1.18.1` / `7.18.1`
- `scripts/run-with-timeout-log.sh` — pipefail + PIPESTATUS
- `scripts/ensure-test-sqlite-schema.cjs` — cleanup 失败传播（R3）
- `scripts/ensure-test-sqlite-schema.safety.test.cjs` — directory-at-owned-path 真实失败
- `scripts/verify-phase0.cjs` / `verify-phase0.cleanup-semantics.test.cjs`
- `docs/engineering/PHASE0.md` / `phase0-verification.md` / `README.md`
- `ORCA_REPORTS/2026-07-11/grok/short-drama-phase0.md` — 本报告

---

## 并入 R3：真实 cleanup 失败传播

### 问题

`removeOwnedArtifacts` 捕获 `unlinkSync` 错误后仍 `return true`；`--cleanup` 固定 exit 0 → 真实删除失败被误报成功。

### 修复

1. `removeOwnedArtifacts` → `{ attempted, ok, errors }`；任一失败 → `ok=false`。
2. `cleanupOwned` 检查结果；失败 → `{ ok:false, status:1 }`。
3. `--cleanup`：`process.exit(cleanup.ok ? 0 : status)`。
4. **真实失败测试**：owned `phase0-*.db` 路径放**目录**，使 `unlinkSync` 稳定失败。

### 聚焦证据

```text
FOCUS_EXIT=0  # tests 9 / pass 9 / fail 0（含 real unlink fail）
```

---

## Codex R3 / R2 摘要（历史）

- R3：`throwExit` + `finally` cleanup；bootstrap 失败自清理；文档 owned temp SQLite。
- R2：串行 full suite；owned temp DB；18 项契约/生产小修；CJS 懒加载补丁。

---

## 边界

| 项 | 状态 |
| --- | --- |
| 无 commit / push / 切分支 / stash | 遵守 |
| 未改主工作区 | 遵守 |
| 无 Phase 1 schema / Creative Workflow 业务 | 遵守 |
| 无凭证读取/输出 | 遵守 |
| full suite fail-closed | 绿 1115/1103/0/12；`VERIFY_EXIT=0` |
| `audit:prod` critical/high=0 | 绿；`AUDIT_EXIT=0` |
| overrides exact pin（非 `>=` floor） | 遵守 |
| 文案 exact verified ≠ minimal patched | 遵守 |
| 退出码无 tail 掩盖 | 遵守 |
| Desktop 未伪称 GUI launch | 遵守 |

*Status: PASS — Phase 0 complete under dual gates with exact verified override pins and reliable exit codes. Stop; do not start Phase 1.*
