# 前端清理记录（2026-12-06）

> 状态：🌿 · 对应审查：[`frontend-review-2026-12-06.md`](frontend-review-2026-12-06.md)
> 范围：`src/` 手写代码、`tests/`、样式表与相关文档；不改变任何视觉与交互行为
> 原则：同等效果 → 更少代码；删补丁而不是再覆一层；保留安全边界与性能机制

---

## 1. 本轮改动

### 1.1 删除的死代码

| 对象 | 行数 | 原因 |
|---|---:|---|
| `src/components/toolActivity.ts` + `tests/toolActivity.test.ts` | 234 + 44 | 旧「低噪音工具调用压缩」分类器，已被 `ActivityGroup` 的计数摘要取代，无生产引用 |
| `Icons.tsx` 7 个未引用 re-export | 7 | 导出扫描无消费者 |
| `rich-html/icons.ts#HOST_ICON_NAMES` | 2 | `HOST_ICONS` 已是唯一词表 |
| `uiExpression.ts#hashString` | 7 | 无消费者 |
| `format.ts` 5 个函数（`formatTokens`、`secondsBetween`、`formatRelative`、`formatList`、`sentenceCase`） | 72 | 生产代码无消费者；后三个仅测试自用 |
| `preferences.ts` 常量对 + `resolveTheme` | 15 | 常量无消费者；`env.scheme()` 已有同一逻辑 |
| `schema.ts#settingsSection` | 3 | 仅测试使用 |
| `status.ts#modeTone` | 10 | 无消费者（节点模式由 banner 直接展示 `modeReason`） |
| `core/settings/types.ts#PROTOCOLS`、`ModelSource` | 5 | 无消费者 |
| `types.ts` 窄化 `ModelSpec` / `ProviderView`、`MemoryTrust` | 18 | 仅为已删除的 `ChatStore.provider` 访问器服务；`ProviderView` 改为直接 re-export 生成类型 |
| 中文目录约 60 条旧词条（活动统计、相对时间、旧向导、旧状态） | ≈55 | 代码中已无对应消息；`tPlural` 测试改用仍在使用的 `Added {n} model.` 词条 |
| 4 条无元素命中的 CSS 规则 | ≈20 | `.settings-index`、`.settings-collapse-title`、`.settings-hero-title`、`.inline-ui-note` |

对应的测试同步删除或改写：`toolActivity.test.ts` 整体删除；`format.test.ts`、`i18n.test.ts`、`preferences.test.ts`、`settingsSchema.test.ts` 移除对被删函数的断言，保留对现存行为的覆盖。

### 1.2 结构调整

- **目录合并**：`src/settings/{providerForm,types}.ts` → `src/core/settings/{providerForm,types}.ts`。设置相关的 schema、偏好、编辑守卫、表单校验与 DTO 现在只在 `core/settings/`（逻辑）与 `scenes/settings/`（界面）两处。
- **Transcript 缓存归位**：`groupCache` / `approvalRows` 从模块级 Map 移入 `Transcript` 组件闭包；行对象身份仍在刷新间保持，但不再跨会话/跨测试泄漏。
- **删除死接口**：`ChatStore.provider` 访问器删除（`composerDisabled` 内部仍需 `provider()`，保留为私有函数）；`composerDisabledHint` 的不可达「运行中」分支删除，新增 `Loading…` 分支避免会话加载期误报「先选模型」。
- **不可达分支**：`ArtifactView` 外层 `Switch` 的 fallback 与首个 `Match` 相同且不可触发，删除。
- **渲染副作用**：`StackFrame` 的 `drawerRef` 回调从渲染期移到 `onMount`。
- **重复分支**：`RolesSection` 的 image / decision 状态推导合并为单一 surface 分支。
- **过防御**：`platform.openDirectory/openImages` 的 rethrow 包装、`env.queryParam` 的无效 try/catch、`ActivityGroup.prettyJson` 的无效 try/catch 删除。
- **注释**：`VirtualTranscript` 头注释中的旧组件名更正。

### 1.3 文档

- 新增本文件与 `frontend-review-2026-12-06.md`；
- `docs/README.md` 目录树与状态表按实际文件重写（删除已不存在的 4 份文档行，登记 `ui-v2-design.md` 与两份 12-06 文档）；
- `AGENT.md` 的产物面板路径更新为 `src/scenes/chat/ArtifactView.tsx`；
- `docs/80-roadmap/scope-additions.md` 的历史条目补充现存继任路径（`src/scenes/settings/*`、`src/app/*`）。

### 1.4 i18n 重做（稳定键 + 类型化双语目录）

原设计以英文原文作为消息 id，存在四个硬问题：改文案即断翻译；同一英文词在不同语境无法区分（记忆的 `System` 被渲染成主题的「跟随系统」，`Active` 混用）；`t(key: string)` 没有类型检查，拼错静默回退英文；`schema.ts` / 状态表里的动态 key 无法静态验证。

新设计：

- `src/i18n/catalog.ts`：稳定点分 id → `[English, Chinese]` 并排；`MessageKey` / `PluralKey` 从表推导，缺任一语言或拼错都编译失败；复数分组在 `pluralMessages`。
- `src/i18n/index.ts`：`t(key, args)` 与 `tPlural(key, count, args)`；英文按 `Intl.PluralRules` 选 one/other，中文单形式。`tArgs` 删除。
- 设置 schema、角色注册表、状态标签、会话时间分组、starter prompts 全部持有 `MessageKey`，不再内嵌英文。
- 新增目录测试：每项双语非空、每个 id 都被源码引用（无死词条）、`catalog.ts` 之外不得出现中文。
- 顺带修正旧 key 造成的误译：记忆 trust 的 `System` → 「系统」；记忆状态 `Active` → 「有效」。

迁移覆盖 34 个文件、约 390 条单数消息与 3 组复数消息，行为与布局不变。

### 1.5 角色编辑器生命周期与模型拉取面板

三个角色详情（生图 / 决策 / 辅助角色）各自重复 load → apply → busy → catch 的骨架。抽出 `src/scenes/settings/roleEditor.ts`（40 行）统一负责：

- mount 时读取状态并应用 draft，暴露 `loading` / `error` / `reload`；
- `run(action)` 统一 busy 标志与错误 toast，保存、解绑走同一路径。

`RoleDetail.tsx` 850 → 804 行。

供应商编辑器的实时模型拉取拆为 `ModelFetchSheet.tsx`（223 行）：抓取、目录补全、搜索、勾选与计数全部由面板自己持有，`ProviderEditor` 只保留保存与模型草稿合并，832 → 642 行。顺带修正旧逻辑的一个瑕疵：此前默认勾选“已有模型”，按钮却显示会实际去重为 0 的 “Add N models”；现在默认勾选新增模型、计数只算可新增项。该面板已纳入视觉矩阵（`provider-fetch`）。

### 1.6 Transcript 行投影

- 行投影抽为 `src/scenes/chat/transcriptRows.ts`（256 行）：行类型、分组、审批行、stream/run 标记与全部缓存；`Transcript.tsx` 573 → 353 行，只保留滚动与渲染。新增 `tests/transcriptRows.test.ts`（7 条测试）覆盖 tool_result 配对、活动分组、追加刷新、审批行原位更新与 run 分类。
- 活动分组缓存按**完整 item 签名**命中：旧的“长度 + 末项 key”比较在理论上会漏掉中间变化并保留陈旧分组；行 key 仍锚定首项，展开状态在流式追加时保持。
- `userText` 改为单遍 `flatMap`，去掉 filter + map 的双重类型判断。

### 1.7 测试与视觉工具精简

测试必要性审查后只删除低价值项：删除静态 settings schema 断言（4 条）、纯归一化的 preferences 断言（2 条），并合并展示层的重复用例（RichHtml send 按钮、tilde fence、artifact helper）。安全（RichHtml/uiExpression）、竞态（chatState/usePhiStream）、导航（nav）、应用集成（frontendBoundaries）与行投影测试全部保留。测试 116 → 106 条。

视觉工具从 1,393 → 1,099 行：场景从 10 个收敛为 5 个（empty / transcript / providers / provider-fetch / settings），截图矩阵 25 → 15 张；`server.mjs` 并入 `cdp.mjs`，测量脚本去掉一次性诊断字段，只保留视口、关键容器、溢出与滚动容器报告。

---

## 2. 回归覆盖

清理后全部通过：

```bash
bun run typecheck      # 0 error
bun run lint           # 0 error（21 条 solid/reactivity 警告为既有可接受噪音）
bun run test           # 106 pass / 0 fail（14 个文件，431 个断言）
bun run build          # vite build 成功
bun run format:check   # Prettier 通过
```

测试数量：115 → 104（删除 `toolActivity` 死功能 11 条）→ 106（保留安全/竞态/集成/行投影覆盖，删除或合并 10 条低价值断言）。当前 106 tests / 431 断言。手写前端（`src/` 非 generated + `tests/` + CSS）19,434 行；其中**交付源码**（`src/` 非 generated）17,496 行，相对 HEAD 的 21,116 行净减 3,620；测试 1,938 行。视觉工具 `tests/visual/`（1,099 行）属于测试基础设施，单独计，不计入应用代码行数。

关键回归面（`tests/frontendBoundaries.test.ts` 等）：

- App 整体挂载、页面栈、设置导航与 frame 切换时编辑器实例/草稿身份保持；
- 供应商编辑器的未保存守卫、保存提交；
- 角色详情的脏检查、保存与离开守卫；
- 产物读取失败 → 局部重试 → 恢复；
- 记忆加载失败与空列表的区分、重试；
- 会话历史分批挂载、搜索命中旧会话；
- RichHtml 超限拒绝（解析前拦截）、同构表单独立状态与重挂载恢复、增量 Markdown 与全量解析一致、图表数据校验、长转录窗口化与焦点保持、图片加载失败局部化、生成图片节点身份稳定；
- 主题/动效信号与 `<html>` 属性、i18n（双语键一致、无死词条、中文仅在目录、复数与插值）、导航 back 语义、偏好归一化。

---

## 3. 有界渲染规则（bounded rendering）

这些上限是 UI 安全与稳定性的组成部分，修改前必须同时更新测试：

| 位置 | 边界 |
|---|---|
| `RichHtml` | 单块 ≤ 100,000 字符（超出只显示状态文案，解析前拦截） |
| `rich-html/allowlist` | 节点预算 `MAX_NODES`、深度 `MAX_DEPTH`、每个 `<template data-ui-each>` ≤ `MAX_EACH_ROWS`、发送文本 ≤ `MAX_SEND_CHARS`、状态缓存 ≤ `MAX_CACHED_STATES`（FIFO） |
| `rich-html/state` | 数据岛 JSON ≤ 20,000 字符；状态按块 `stateKey` 缓存，跨转录窗口化保持 |
| `InlineChart` | 400 行上限，缺值/非法值整表拒绝 |
| `RichSandbox` | 源 ≤ 100,000 字符；iframe 高度 72–2,400px；CSP 禁脚本、禁网络（仅 https 图片） |
| `ArtifactView` | 预览读取 ≤ 1 MB（`read_artifact`），超出显示截断说明 |
| `MessageImage` | 数据 URL 缓存 8 MB，LRU 逐出；进入视口 240px 才加载 |
| `VirtualTranscript` | > 80 行启用窗口化，overscan 3，底部吸附阈值 96px，焦点行 ±1 常驻 |
| `SessionList` | 初始 50 条，每次「显示更多」+50 |
| `ActivityGroup` | 展开状态 Map ≤ 200 条 |
| `usePhiStream` | 流文本 64ms 合并、刷新 120ms 合并；终态事件保留文本直到持久消息到达 |

---

## 4. 视觉基线

`tests/visual/` 用假 Tauri bridge 渲染真实 App，不引入浏览器自动化依赖：

```bash
bun run visual                 # 紧凑矩阵（5 个场景、桌面/移动、明暗、DPR、中文，15 张）
bun run visual -- --full      # 全矩阵
bun run visual -- --only transcript

bun run visual:measure -- --scenario transcript --width 390 --height 844
bun run visual:measure -- --scenario settings --width 1440 --height 900
```

截图写入 `.visual/shots/`（已忽略）；测量输出视口、关键容器尺寸、横向溢出元素与可滚动容器。基线驱动的第一个修复：390px 下 Workspace 表单行溢出 21px（`.list-row-field[data-stacked]` 子项未约束宽度），已修复并复测为零溢出。

## 5. 保留项

- `ProviderEditor.tsx`（642 行）与 `RoleDetail.tsx`（804 行）：模型拉取、角色生命周期已拆开；供应商的连接/凭据表单与草稿状态耦合，属于同一编辑器的内聚部分，继续拆只会搬运行数与 props，不再动。
- `chat.css`（1,872 行）等样式表：已按声明重复扫描合并（663 → 656 条规则，仅剩 1 组跨文件重复），视觉基线已就绪（`bun run visual`），没有更多可安全合并的重复；进一步压缩属于风格取舍而非清债。
- `Transcript` 行投影已拆为 `transcriptRows.ts` 并有单测；`ChatProvider`（470 行）按会话资源/草稿/动作拆分只改变文件边界、不减代码，保持现状。
- `RichHtml` / `RichSandbox` / `VirtualTranscript` / `Stack` 的复杂度：属于安全与性能本体，见审查文档 §3。
- ESLint 的 21 条 `solid/reactivity` 警告：均为事件回调、不可变 page props 或测试桩中的信号读取，保持零 error，不逐条压制。
- Rust 侧 `phi-i18n` 仍以英文原文为 id。与前端统一是跨栈改造，需同步 headless、CLI 与文档，不属于本轮前端清理。
