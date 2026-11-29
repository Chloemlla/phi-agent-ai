# 梦整理（记忆巩固）与上下文压缩

> 状态：🌿 已实现（后端 + headless）· 最后更新：2026-11-29
> 上游：`40-runtime/context-and-memory.md` §3 / §12.1、`40-runtime/auxiliary-models.md` §5
> 研究依据：`agent-research/infra-memory/17-dreaming-claude-code.md`、`18-codex-dream-offline-reflection.md`
> 关联：ADR-0014、`70-quality/evaluation.md`

---

## 0. 一句话

**两件事，两层做**：`memory dream` 在会话之间离线巩固长期记忆（copy-on-write、存根保护、审核后采纳）；上下文压缩在**同一次运行内**按层缩减请求历史（去重、折叠、截断、钉住核心状态），并生成 Remember / Fix / Forget 恢复简报。二者共享「先保留、再压缩」的原则，但**不共用数据通路**：压缩不写记忆，巩固不改 transcript。

---

## 1. 离线记忆巩固（dreaming）

### 1.1 定位

- 这是**本项目自建的 consolidation 作业**，不是 Anthropic Managed Agents 的 Dreams 端点，也不是 Codex 的 `/dream`（该命令不存在）。命名只在本项目内使用。
- 与既有 `memory maintain` 的关系：`maintain` 只基于活跃事实做合并/`supersede` 提案；`dream` 是它的超集——额外读取最近会话 transcript 作为 ground truth，产出独立的新一代记忆目录，并把「采纳」与「生成」分开。

### 1.2 触发

| 途径 | 说明 |
|---|---|
| 回合结束（`settle_auxiliary`） | `memory_maintenance` 角色就绪，且活跃事实比上次成功巩固增加 ≥ 20，且距上次成功巩固 ≥ 6 小时（成功冷却，避免频繁打扰） |
| 显式 | `phi-headless memory dream --project <workspace>`（默认 dry-run）或 `--apply` |
| 状态 | `phi-headless memory dream-status` |

- 冷却与阈值状态保存在 `<data-dir>/memory/dream.json`；dry-run 不消耗冷却。
- 复用 `auxiliary.json` 的 `memory_maintenance` 绑定与外发授权；未绑定/未授权时如实跳过并给出原因。

### 1.3 输入

- 活跃事实（project + user 作用域，上限 200 条 / 20k 字符），带 id、scope、trust、confidence 与本地计算的 transcript 证据链接。
- 最近会话 transcript（默认 8 个、上限 100 个，与 1–100 的研究上限对齐）：只取用户与助手文本，跳过运行中的会话与会话内工具输出，外发前做密钥脱敏，单条 6k / 总量 40k 字符。
- 可选 `--instructions`（≤ 4096 字符）作为**合成指导**（关注域、保留策略），不是逐条编辑指令。

### 1.4 模型输出与校验

模型只返回一个 JSON 对象：

```json
{
  "operations": [
    { "op": "merge", "ids": ["id", "id"], "fact": "...", "reason": "..." },
    { "op": "supersede", "oldId": "id", "fact": "...", "reason": "..." },
    { "op": "correct", "id": "id", "fact": "...", "reason": "..." },
    { "op": "invalidate", "id": "id", "reason": "..." },
    { "op": "add", "fact": "...", "scope": "user|project", "reason": "...", "evidence": ["session-id"] }
  ],
  "promote": ["id"]
}
```

校验：id 必须存在；`add` 限 10 条、`promote` 限 20 条；未知/越界/已消费的操作进入 `skipped`。`forget` 不在协议内——整理永远不会删除事实。

### 1.5 产物（copy-on-write）

每次 dream 在 `<data-dir>/memory/dreams/<dream_id>/` 写新一代，输入 SQLite 与旧快照不变：

```
dreams/<dream_id>/
├── MEMORY.md          # 顶层索引：≤ 200 行 / 25k 字符，promoted 项带 ★
├── entries/<slug>.md  # 一条事实一文件（frontmatter 式元数据 + 证据链接）
├── stubs/<slug>.md    # 被合并/取代：恰好一行 `MOVED TO [[target]]`
├── retired/<slug>.md  # 提议失效：`RETIRED: reason`
├── report.json        # 操作类型、计数、promote、skipped
├── state.json         # status / generation / 输入规模 / swept
└── (失败时) model-response.txt + status=failed-partial
```

- slug 由事实文本确定性生成（ASCII 小写 + 连字符，冲突加序号），同一事实跨代保持稳定，存根目标才能跨代校验。
- 索引只是导航层：完整事实在条目文件，原始记录仍在会话日志；`MEMORY.md` 不会无限增长。

### 1.6 采纳策略（`--apply`）

| 操作 | 默认 |
|---|---|
| `merge` / `supersede`（project / agent / run 作用域） | 自动经记忆端口应用（`supersede` + `invalidate`，不硬删） |
| `add`（project） | 自动，trust=`model`，走准入屏障 |
| `correct` / `invalidate` | 待确认，写入 `pending` |
| 任何 user 作用域变更 | 待确认 |
| `forget` | **永不自动** |

采纳成功后写 `dreams/current.json` 指针并记录 `dream.json`；失败保留新代供检查。

### 1.7 删除保护与存根清理（sweep）

- 合并/取代**只写存根**，绝不删除记忆记录；失效/纠错是状态变更而非物理删除。
- 下一次 dream 读到上一代的存根：若其目标 slug 在新代中仍存在（条目或存根链），计为 `swept`，不再带入新代；否则原样带入（carried forward）。
- 也就是说，存根的清理至少要经过一次后续成功的巩固，并且有独立的存在性校验；没有其他清理路径。
- **用户遗忘优先于整理**：`forget` 是完整数据链删除，会同时移除 `<data-dir>/memory/dreams/` 的全部代（它们是事实文本的派生副本，可由下一次 dream 重建）；清除失败会在事实删除之后如实报错，提示可能仍有副本残留。

### 1.8 事件与审计

- `MemoryDreamStarted` / `MemoryDreamProposed` / `MemoryDreamCompleted` 只含 id、计数、状态、路径与原因，不含事实正文。
- `report.json` 与代目录本身是完整审计面；`dream-status` 暴露上次运行时间、代数、状态与事实计数。

---

## 2. 上下文压缩（同一窗口内）

### 2.1 触发

- 位置：`crates/phi-plugins/src/loop_plugin/compaction.rs`，每步组装请求后、发出 `ModelCallIssued` 前执行。
- 条件：请求历史字符数 ≥ 历史预算 × `PHI_COMPACTION_THRESHOLD`（默认 0.6）。历史预算由模型上下文窗口 − 输出预留 − 固定余量得到（见 `history_char_budget`）。
- 小会话不受影响；压缩只作用于**本次请求的副本**，持久 transcript 不变。

### 2.2 分层

| 层 | 处理 |
|---|---|
| L1 | 同一工具 + 同一输入的成功调用：只保留最新结果，较早结果替换为一行说明（tool_use/tool_result 配对保持完整） |
| L2 | 同样的重复失败：保留第一条代表错误，后续替换为指向该调用的说明 |
| L3 | 超长错误（> 800 字符）：保留首行 + 最后 5 行（根因通常在尾部） |
| L4 | 过期签名思考块（仅保留最近两条助手消息的）；超长成功输出（> 4000 字符）保留头部 2400 + 尾部 1200 字符 |
| L5 | 钉住：首个任务消息、最近 `PHI_COMPACTION_KEEP_RECENT`（默认 6）条消息、最新用户指令；系统提示不参与压缩 |

- 思考块只能整块丢弃：签名要求原样回放，改写会破坏校验。
- 工具块只改内容、不删块，保证每次请求的协议配对有效。

### 2.3 恢复简报（Remember / Fix / Forget）

压缩发生后，系统提示追加：

```
## Resume state (compacted context)
Remember:
- Task: ...
- Latest user instruction: ...
- Last assistant update: ...
Fix (unresolved):
- <tool>: <first line>          # 无后续同输入成功结果的错误
Forget: N duplicate outputs, N repeated failures, ... N characters elided.
```

- Remember = 任务、最新用户指令、最后助手状态（强制保留的核心状态）。
- Fix = 当前仍未解决的失败义务（同一工具/输入之后没有成功记录）。
- Forget = 被折叠/截断/丢弃的计数；原文仍在会话日志中，简报明确指向它。

### 2.4 事件与配置

- `ContextCompacted` 记录 run/step、触发阈值、压缩前后字符数与各层计数，不含内容。
- `PHI_COMPACTION_THRESHOLD`（默认 0.6）、`PHI_COMPACTION_KEEP_RECENT`（默认 6）。

---

## 3. 为什么拆成两层

- 研究结论（`17` §3.4）：compaction 管「当前窗口活下去」，dreaming 管「跨会话知识越变越好」；把两者混在一个模块里会让「摘要替换旧轮次」被误当成「长期记忆」。
- 因此：压缩不写记忆库；巩固不改写会话；两者都只产出元数据事件，正文留在各自的存储里。
- 未来的增量方向：dream 增加按目标组织（goal-directed）与 wiki 导航层；压缩在决策模型可用时接入模型摘要（当前 L4 为确定性裁剪，`summarizer` 已用于单条工具输出压缩）。

---

## 4. 测试

- `cargo test -p phi-plugins --lib`：dream 的 slug/计划校验/快照与存根 sweep；压缩的去重、失败折叠、错误栈截断、思考块清理与三类恢复桶。
- `phi-headless/tests/headless.rs`：
  - `dreaming_writes_a_copy_on_write_store_and_applies_safe_operations`：dry-run 不动输入库、产物齐全、`--apply` 后合并与提炼事实可检索、`swept ≥ 1`、状态可读。
  - `context_compaction_rewrites_only_the_request_and_records_a_resume_brief`：大量重复读取触发压缩，请求含恢复简报与去重说明，日志含 `ContextCompacted`。
