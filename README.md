# 简记 · 微信小程序

轻量、克制的个人记账工具。核心体验：打开即记、一眼看清。

当前版本：**v1.3.0**（账单导入：微信 / 支付宝 CSV，编码自动识别）

## 版本与进度

| 阶段 | 内容 | 状态 |
|---|---|---|
| 阶段 0 | 技术方案（`docs/阶段0/阶段0-技术方案.md`） | 完成 |
| 阶段 1 | 骨架（工程配置 / token / 玻璃组件 / 存储与工具 / 单测） | 完成 |
| 阶段 2 | 记账与列表（记一笔抽屉 / 账单列表 / 分类管理 / 搜索详情） | 完成 |
| 阶段 3 | 统计与预算（环形占比 / 趋势柱图 / 预算进度） | 完成 |
| 阶段 4 | 数据与同步（导出导入 / 隐私合规 / 云同步可插拔 / 云函数） | 完成 |
| 阶段 5 | 走查交付（真机清单 / 静态走查脚本 / 用户手册 / 回归） | 完成（真机项由使用者执行） |
| v1.3.0 | 账单导入（多格式骨架 + 支付宝 CSV + GBK 自动识别） | 完成 |

## 功能一览

- **记账**：记一笔抽屉，分类/账户/备注，金额以「分」存储，不经浮点。
- **账单**：按月列表、搜索、详情编辑，支持批量删除与撤销。
- **统计**：分类环形占比、日/周趋势柱图、预算进度与超支提示。
- **数据**：本地导出/导入 JSON 备份；云同步可插拔（默认关闭）。
- **账单导入**：直接吃微信、支付宝导出的账单文件，见下节。

## 账单导入（v1.3.0 新增）

入口：**我的 → 数据与同步 → 导入账单**，从微信聊天里选择文件即可。

流程固定为四步，任何一步不合规都不会写库：

1. **解码**：先按 UTF-8 严格校验，失败自动回落 GBK（支付宝导出常见编码），非法字节替换为 `U+FFFD` 而不是抛错。
2. **定位**：跳过支付宝账单开头的说明区（含空行、单列文本行），按命中列名数找出真正表头。
3. **解析**：归一化列名（同一字段支持多种别名）→ 生成预览行，区分支出/收入/不计收支。
4. **核对**：与文件自带的「共 N 笔」「收入/支出合计」对账，并按键去重（交易单号 + 时间 + 金额），命中已导入的记为重复。

| 来源 | 格式 | 状态 |
|---|---|---|
| 微信支付 | 账单 CSV（UTF-8） | 支持 |
| 支付宝 | 交易记录 CSV（UTF-8 / GBK） | 支持 |
| 支付宝 | 加密 ZIP（内含 CSV） | 未支持，需先解压 |
| 任意 | XLSX | 未支持（零依赖下需自写 inflate） |
| 任意 | PDF | 不做原生解析（改用 CSV/Excel 原始导出） |

设计说明与冲突处理记录见 **`docs/账单导入-多格式架构.md`**。整体是「格式层（文件 → 表格）+ 语义层（表格 → 统一行）」两层，微信原有解析路径完全保留、零改动，新增来源以适配器接入。

## 环境准备

| 项 | 版本 / 说明 |
|---|---|
| 微信开发者工具 | Stable 版（支持 TS 编译插件） |
| Node.js | ≥ 18（项目本地验证使用 v22） |
| npm | ≥ 8 |
| 基础库最低版本 | **2.30.0** |
| 框架 | 原生小程序 + TypeScript |
| 渲染引擎 | WebView（默认，不启用 Skyline） |

## 快速开始

```bash
# 1) 安装开发依赖
npm install

# 2) 一条命令跑完全部校验（静态检查 + 类型 + 规范 + 单测）
npm run verify:all

# 3) 单独执行
npm run typecheck
npm test
npm run lint
```

导入微信开发者工具时选择本目录为项目根目录；`project.config.json` 已配置真实 AppID、`miniprogramRoot = "miniprogram/"`、`cloudfunctionRoot = "cloudfunctions/"`。游客模式 `touristappid` 无法使用云同步（记账功能不受影响）。

### TypeScript 编译方式

`project.config.json` 中已配置 `useCompilerPlugins: ["typescript"]`，由**微信开发者工具内置 TS 编译插件**直接把 `miniprogram/**/*.ts` 编译为同目录 JS，**无需额外的 tsc 预编译步骤**。命令行 `npm run typecheck` 仅用于类型校验，不产出运行文件。

### npm 构建

本项目无第三方运行时依赖，`miniprogram_npm` 不生成。后续引入第三方库时，在开发者工具中执行「工具 → 构建 npm」，并把 `miniprogram_npm` 纳入包体积统计。

## 云开发初始化

云同步为可插拔模块，默认关闭；不部署云开发也不影响记账。完整步骤见 **`docs/阶段4/阶段4-云同步部署说明.md`**：

1. 确认 `project.config.json` 已配置真实 AppID 与 `"cloudfunctionRoot": "cloudfunctions/"`。
2. 创建集合 `accounts` / `records` / `budgets`，按部署说明建索引。
3. 权限设为「仅创建者可读写」：
   ```json
   { "read": "doc._openid == auth.openid", "write": "doc._openid == auth.openid" }
   ```
4. 上传部署 `cloudfunctions/sync` 云函数，再在「我的 → 云同步」开启。

## 兼容与降级

| 能力 | 最低版本 | 降级策略 |
|---|---|---|
| 隐私接口 `wx.requirePrivacyAuthorize` | 2.32.3 | 2.30.0～2.32.2 不调用隐私接口，首次用相册/摄像头前弹窗说明后阻断该能力 |
| 自定义 tabBar | 2.5.0 | 本项目 2.30.0 已覆盖 |
| Canvas 2d（图表） | 2.9.0 | 本项目 2.30.0 已覆盖 |
| `backdrop-filter` | 真机差异 | JS 侧判定平台，根节点加 `glass--fallback`，改实色 + 强化描边 |
| Skyline | 3.0.2 | 默认不启用，回退 WebView + CSS 动画 |

`backdrop-filter` 无法在 wxss 里特性检测，按平台判定走降级，属真机走查项。

## 目录结构

```
├── miniprogram/
│   ├── app.ts / app.json / app.wxss      入口与全局配置
│   ├── theme.wxss                        设计 token 唯一来源
│   ├── custom-tab-bar/                   自定义 tabBar（深色玻璃）
│   ├── components/                       glass-card / glass-button / glass-sheet / glass-cell
│   ├── pages/                            主包页面（index/stats/mine + 二级页）
│   ├── subpackages/cloud/                云同步分包
│   ├── services/                         统计聚合 / 导入校验 / 同步（纯逻辑）
│   │   ├── wechat-import.service.ts      微信账单解析（v1.2 起）
│   │   └── import/                       多格式导入骨架（v1.3）
│   │       ├── types.ts                  统一行 / 预览 / 错误码
│   │       ├── encoding.ts               UTF-8 严格校验 + GBK 解码
│   │       ├── gbk.table.ts              GBK 码位表（生成，勿手改）
│   │       ├── csv.ts                    表头定位 / 引号与换行处理
│   │       ├── preview.ts                预览 / 去重 / 自我核对
│   │       └── adapters/alipay.ts        支付宝列名别名与识别
│   ├── utils/                            金额 / 日期 / 存储 / 迁移 / 兼容 / 日志
│   ├── types/                            全局类型定义
│   └── assets/                           仅 ≤2 KB 噪点纹理（如需）
├── cloudfunctions/                       云函数（sync）
├── docs/                                 阶段方案与架构文档
├── scripts/verify-static.js              静态走查脚本
├── project.config.json / tsconfig.json / jest.config.js / .eslintrc.js
└── README.md
```

## 设计规范要点

- 所有颜色 / 圆角 / 间距 / 字号 / 阴影 / 动效只来自 `theme.wxss` 的 CSS 变量；页面 wxss 禁止出现十六进制色值、rgba 字面量、写死 duration（由 `verify-static` 强制）。
- 金额以「分」整数存储与计算，禁止浮点；展示层才格式化为元。
- 时间存 ISO 8601 字符串 + 毫秒双字段，展示按东八区（UTC+8）。
- 收支区分不仅靠颜色，必须带 `+` / `−` 符号。
- 动效只用 `transform` / `opacity`；长列表不做 `setData` 高频驱动。
- 生产代码禁用 `any`（ESLint error），纯逻辑必须有单测。

## 验证

```bash
npm run verify:all
```

等价于：静态走查（7 项）→ `tsc --noEmit` → ESLint → Jest。当前 **18 套 227 例全部通过**。

## 许可

MIT，见 `LICENSE`。
