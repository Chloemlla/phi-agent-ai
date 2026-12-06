# 前端静态审查（2026-12-06）

> 状态：🌿 · 范围：`src/` 手写代码（不含 `src/generated/`）、`tests/`、`index.html`、构建配置
> 方法：全量通读 + `tsc` / ESLint / bun test / vite build + 导出符号与 i18n 目录扫描 + CSS 选择器扫描
> 结论：UI v2 重构后的架构方向成立，主要债务集中在「重构遗留的死代码、三处 settings 目录、模块级缓存、文档一致性」。本轮已按本文清单完成清理，记录见
> [`frontend-cleanup-2026-12-06.md`](frontend-cleanup-2026-12-06.md)。

---

## 1. 架构现状

- `app/`：`nav.ts` 单一类型化页面栈与唯一 `back()`；`env.ts` 四个展示信号（frame / input / motion / scheme）与宿主能力；`prefs.ts` 本地缓存 + Bootstrap 对账。
- `frames/`：`SplitFrame`（≥760px）与 `StackFrame`（<760px）投影同一页面栈；场景实例由 `AppShell` 持有，换帧不重建编辑器。
- `scenes/`：chat（Transcript / Composer / ModelMenu / ContextMeter / ArtifactView）、sessions、settings 四个区块。
- `core/chat/`：`ChatProvider`（bootstrap / 会话资源 / 草稿 / 流状态）、`usePhiStream`、`sessionStream` 纯函数、`modelSelection`。
- `components/`：安全渲染层（Markdown 解析、RichHtml allowlist + 表达式、RichSandbox CSP iframe、InlineChart）与少量共享展示件。
- `bridge.ts` / `platform/index.ts`：命令与事件的唯一边界；Tauri 类型不外泄到领域/场景代码。

依赖方向正确：scene → core → bridge/platform；`components` 不依赖 `scenes`/`core`；`app` 只依赖 platform 与 core 的无状态工具。

---

## 2. 问题清单（25 项，均已在 2026-12-06 清理）

### 2.1 死代码与遗留导出

| # | 问题 | 证据 |
|---|---|---|
| 1 | `components/toolActivity.ts`（234 行）与 `tests/toolActivity.test.ts`（44 行）无任何生产引用；旧「活动压缩」分类器已被新版 `ActivityGroup` 取代 | 全仓 grep 仅自身与测试命中 |
| 2 | `Icons.tsx` 7 个无人使用的 re-export（ChevronsUpDown、CircleCheck、External、Lightbulb、Minus、Paperclip、Retry） | 导出扫描 |
| 3 | `rich-html/icons.ts` 的 `HOST_ICON_NAMES` 无消费者（词表以 `HOST_ICONS` 为事实源） | 导出扫描 |
| 4 | `uiExpression.ts` 的 `hashString` 无消费者 | 导出扫描 |
| 5 | `preferences.ts` 的 `THEME_PREFERENCES`、`SEND_KEY_PREFERENCES` 无消费者；`resolveTheme` 与 `env.scheme()` 重复实现，仅测试使用 | 导出扫描 + 实现对照 |
| 6 | `schema.ts` 的 `settingsSection()` 仅测试使用 | 导出扫描 |
| 7 | `format.ts` 的 `formatTokens`、`secondsBetween`、`formatRelative`、`formatList`、`sentenceCase` 无生产消费者（`formatRelative` 等仅测试使用） | 导出扫描 + grep |
| 8 | `status.ts` 的 `modeTone` 无消费者 | 导出扫描 |
| 9 | `core/settings/types.ts` 的 `PROTOCOLS`、`ModelSource` 无消费者 | 导出扫描 |
| 10 | `types.ts` 的窄化 `ModelSpec` / `ProviderView` 只为已被删除的 store 访问器服务；`MemoryTrust` 别名无消费者 | 消费者追踪 |
| 11 | `i18n.ts` 中文目录含约 60 条旧界面词条（活动统计、相对时间、旧供应商向导、旧状态文案），代码中已无对应消息 | 目录↔源码双向扫描；随后整体重做为稳定键双语目录（见清理记录 §1.4） |
| 12 | 样式中的死类：`.settings-index`、`.settings-collapse-title`、`.settings-hero-title`、`.inline-ui-note` 不再出现在任何元素上 | CSS 选择器↔源码扫描 |

### 2.2 架构与结构

| # | 问题 | 说明 |
|---|---|---|
| 13 | `src/settings/` 只剩 `providerForm.ts` 与 `types.ts`，与 `core/settings/`、`scenes/settings/` 三处分立 | 目录职责混乱，已合并进 `core/settings/` |
| 14 | `Transcript.tsx` 的 `groupCache` / `approvalRows` 是模块级可变 Map | 跨会话、跨测试实例泄漏；已移入组件生命周期 |
| 15 | `ChatStore.provider` 访问器无消费者；`composerDisabledHint` 中「运行中」分支在 UI 上不可达，且文案描述的是模型切换而非发送禁用 | 死接口 + 误导文案；已删除 / 改为 `Loading…` 分支 |
| 16 | `ArtifactView` 外层 `Switch` 的 `fallback` 与首个 `Match` 完全相同，且不可达 | 已删除 fallback |
| 17 | `StackFrame` 在渲染期调用 `props.drawerRef(openDrawer)`（渲染副作用，触发 solid/reactivity 警告） | 已移入 `onMount` |
| 18 | `RolesSection.statusFor` 的 image 与 decision 分支逐行重复 | 已合并为单一 surface 分支 |
| 19 | `VirtualTranscript` 头注释仍引用已删除的 `Conversation` 组件 | 已更正为 `Transcript` |

### 2.3 过防御与低价值代码

| # | 问题 | 说明 |
|---|---|---|
| 20 | `platform.openDirectory/openImages` 的 `catch → rethrow new Error(String(...))` 包装不改变错误语义 | 已删除包装 |
| 21 | `env.queryParam` 对 `new URLSearchParams(string)` 的 try/catch 不可能触发 | 已删除 |
| 22 | `ActivityGroup.prettyJson` 对已解析的 JSON 值再包 try/catch | 已删除 |

### 2.4 文档一致性

| # | 问题 | 说明 |
|---|---|---|
| 23 | `AGENT.md` 指向前端产物面板 `src/components/ArtifactPanel.tsx`，该文件已由 `src/scenes/chat/ArtifactView.tsx` 取代 | 已更新 |
| 24 | `docs/README.md` 仍列着已删除的 4 份 70-quality 文档，同时又引用了从未落盘的 2 份 12-06 文档；`60-frontend/form-factor-refactor-plan.md` 不存在，`ui-v2-design.md` 未登记 | 已按实际文件重写目录与状态表 |
| 25 | `docs/80-roadmap/scope-additions.md` 的「主要位置」仍指向重构前的 `src/settings/*`、`src/components/Runbar.tsx` 等路径 | 已更新为现存继任路径（历史叙述保留） |

---

## 3. 保留的复杂度（不要为了行数简化）

这些复杂度是功能与安全本体的复杂度，简化会改变行为或削弱边界：

- `RichHtml` + `rich-html/*` 的 allowlist、属性校验、表达式文法与节点/深度预算：安全边界，模型输出不可信。
- `RichSandbox` 的 CSP 文档、token 注入与高度测量：渲染隔离面，另有 1 MB 产物预览共用。
- `VirtualTranscript` 的测量式窗口化：长会话（>80 行）的 DOM 上限与焦点保持。
- `StackFrame` / `Stack` 的 scroll-snap、scroll-driven 动画与惰性同步：手势体验的载体。
- `SplitFrame` 的 View Transitions 分类与降级：动画失败必须回退到即时更新。
- `usePhiStream` 的调用级流缓冲与 120ms 合并刷新：与后端「一次调用一条助手消息」的协议对齐。

## 4. 残留风险与后续顺序

1. **体积**：`ProviderEditor.tsx`（≈840 行）与 `RoleDetail.tsx`（850 行，三个角色详情共享加载/保存骨架）仍是最大的场景文件；下一步可在不改交互的前提下提取角色编辑骨架。
2. **样式体量**：`chat.css`（1872 行）最大。任何删除都必须先做多 DPR 截图测量（见用户既定规则），本轮只删除了无元素命中的死选择器。
3. **运行时视觉回归**：基线已于 2026-12-06 补齐（`bun run visual` + `bun run visual:measure`，真实 App + 假 bridge，无浏览器自动化依赖）；后续 CSS/布局改动必须先跑基线与测量。
4. **i18n 动态键**：目录扫描只能验证字面量；`t(spec.title)` 一类动态用法依赖 `schema.ts` / 状态映射中的常量，新增动态键时需人工确认目录。
5. **ESLint solid/reactivity 警告（21 条）**：均为事件回调或测试桩中读取信号，属可接受噪音；保持零 error 即可。

## 5. 验收建议

```bash
bun run typecheck      # 0 error
bun run lint           # 0 error
bun run test           # 104 pass（清理后）
bun run build          # vite build 成功
bun run format:check   # Prettier 通过
```

真实观感（桌面 1440×900 与移动 390×844、明暗主题、减少动效）建议在桌面壳中人工过一遍主路径：空会话 → 发送 → 流式 → 工具活动 → 审批 → 产物 → 设置四个区块 → 构建切换。
