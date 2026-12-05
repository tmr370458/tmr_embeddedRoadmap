# 嵌入式全栈路线图

一个**索引 + 编排**型的嵌入式学习文档站。不转载他人教程，只回答三件事：学什么、按什么顺序、学到什么程度算够。

覆盖范围：C 语言与电路地基 → 51 / STM32 → 通信协议 / RTOS / 底层机制 → 工程化 / 嵌入式 Linux / 面试，另有电子设计竞赛专题。

## 本地运行

```bash
pnpm install
pnpm dev      # http://localhost:5173
```

## 构建

```bash
pnpm build    # 输出到 docs/.vitepress/dist
pnpm preview
```

## 目录结构

```
docs/
├── .vitepress/config.mts   # 站点配置、侧边栏、搜索
├── .vitepress/theme/       # 自定义样式（栏目入口卡片）
├── index.md                # 首页
├── start/                  # 使用说明与环境准备
├── roadmap/                # 阶段 0–3 的学习路径
├── resources/              # 中英文资源索引、手册、硬件
└── contest/                # 电子设计竞赛专题
    ├── control/            # 知识地图（感知/决策/执行/调试）
    ├── cases/              # 按年份拆解的案例
    ├── modules-code/       # 9 组可运行模块代码
    └── drills/             # 训练题库与迷你赛
```

## 新增一页

1. 在对应目录建 `.md`
2. 在 `docs/.vitepress/config.mts` 的 `sidebar` 里加一条链接
3. 跑 `pnpm dev` 确认

## 写作约定

每篇尽量按四段式组织，读者能快速判断要不要读：

1. 要解决的问题
2. 前置知识
3. 学习材料（带难度标记）
4. 验收项目

资源标记：🟢 入门 / 🟡 进阶 / 🔴 硬核 / 🎬 视频 / 📕 书 / ⚠️ 有过时内容。

## 维护脚本

- `pnpm check:links`：扫描 `docs/**/*.md` 里的全部外链并检测可达性。
  - 可加参数缩小范围，如 `node tools/check_links.mjs contest`。
  - GitHub 仓库链接改走 GitHub API 判定，避免网页端 502/限流误报。
  - 403 / 429 / 5xx 与超时记为 ⚠️「需人工确认」，不算失效；404 才算真异常。
- `docs/.vitepress/data/changelog.mts`：首页「最近更新」的数据源，每次发内容在最前面加一条即可。
- `python tools/fix_punct.py [--write]`：把中文句子里的半角 `, ; : ? !` 和半角括号统一成全角，跳过代码与链接。
- `python tools/fix_quotes.py [--write]`：把中文段落里成对的 `"..."` 换成 `“...”`。
- `python tools/lint_punct.py`：检查遗留的半角标点，CI 构建前会跑一次。
- `python tools/check_docs.py`：检查内部断链、侧边栏里没有对应页面的入口、以及缺少 `description` 的页面，CI 构建前会跑一次。
- `python3 tools/indexnow_push.py "$SITE_URL"`：部署后把 sitemap 里的全部 URL 主动推给 IndexNow（Bing、Yandex）。key 文件在 `docs/public/<32位key>.txt`，新增页面无需改动。
- 每页的 `description` 写在 frontmatter 里，会被 `config.mts` 的 `transformHead` 注入成 `meta description`、`og:*`、`twitter:*`、`canonical` 和 JSON-LD；没有写则退回站点级简介。新增页面记得补一句 60–80 字的摘要。
- `tools/gen_og.py`：生成分享卡片 `docs/public/og-image.png`（1200×630）。改了站点标题或主色后重跑。
- `SITE_URL` 环境变量：部署时由工作流注入（如 `https://<user>.github.io/<repo>/`），用于生成 `sitemap.xml` 和绝对地址的 `og:image`。本地不设则不生成 sitemap。
- Mermaid 图由 `docs/.vitepress/theme/Mermaid.vue` 在浏览器端按需加载，不再进入主包；写 ` ```mermaid ` 代码块即可，无需额外配置。
- 原理图用内联 `<svg class="fig">`，样式见 `custom.css` 的 `.fig` 系列，`fill`/`stroke` 全用 `currentColor` 和主题变量，自动适配深色模式。
- 访问统计在 `theme/VisitStats.vue`，用 abacus 免费计数接口，站点总量与本页阅读量分开计。换命名空间（`NS` 常量）即可从零重新计数；接口不可用时整块自动隐藏。

## 部署

静态站点，产物在 `docs/.vitepress/dist`，任意平台可托管。

### GitHub Pages（推荐）

工作流已配好：`.github/workflows/deploy.yml`。

1. 在 GitHub 新建仓库，把本项目推上去（`main` 或 `master` 分支）
2. 仓库 **Settings → Pages → Build and deployment → Source** 选 **GitHub Actions**
3. 之后每次 push 自动构建发布

`base` 路径由工作流自动判断：

- 仓库名形如 `<user>.github.io` → 部署在根路径 `/`
- 其他仓库名 → 自动使用 `/<repo>/`，不需要手改配置

### 自定义域名

1. 在 `docs/public/` 下新建 `CNAME` 文件，内容写你的域名（不带 `https://`）
2. 域名 DNS 添加 CNAME 指向 `<user>.github.io`
3. 仓库 Settings → Pages → Custom domain 填同一个域名，勾选 Enforce HTTPS

自定义域名是根路径部署，工作流里的 `DOCS_BASE` 需要改成 `/`。

### Cloudflare Pages / Vercel

| 平台 | 构建命令 | 输出目录 |
| --- | --- | --- |
| Cloudflare Pages | `pnpm build` | `docs/.vitepress/dist` |
| Vercel | `pnpm build` | `docs/.vitepress/dist` |

两者都部署在根路径，不需要设置 `DOCS_BASE`。

### 本地验证部署产物

```bash
pnpm build
pnpm preview     # http://localhost:4173
```

## 版权

站内只做索引与链接编排，教程、手册、视频的版权归原作者所有。
