# AI Infra 知识库

把李博杰《深入理解 AI Infra：量化分析与系统设计》v1.0 的 12 章、100 节内容，整理成可搜索、可跳读的 VitePress 知识库，并通过 GitHub Actions 自动发布到 GitHub Pages。

当前仓库同时保留原有的嵌入式路线图与 AI Infra 补充讲义；新知识库位于 `/ai-infra/book/`，首页、搜索与导航均以知识库为主入口。

## 内容结构

- **12 个章首页**：概览、本章目录与跨节导航
- **100 个正文页**：按原书章、节重新排版，保留练习、“谬误与陷阱”与本章小结
- **原书图示**：495 幅图、133 组表格、290 组显示公式，以高清 PNG 嵌入
- **知识库导览**：三部分结构和四条角色阅读路径
- **检索能力**：VitePress 本地全文搜索、侧栏章节目录、深色模式与移动端目录

## 本地运行

```bash
pnpm install
pnpm dev
```

构建与预览：

```bash
pnpm build
pnpm preview
```

质量检查：

```bash
pnpm check
python tools/build_ai_infra_kb.py "C:/Users/Lenovo/Downloads/AI-Infra-Book.pdf"
```

## 从 PDF 重新生成

生成脚本默认读取 `~/Downloads/AI-Infra-Book.pdf`：

```bash
python tools/build_ai_infra_kb.py
```

也可以显式传入 PDF：

```bash
python tools/build_ai_infra_kb.py "path/to/AI-Infra-Book.pdf"
```

脚本会：

1. 按原书字体层级识别章、节、小节、正文、代码、脚注和图表题注；
2. 去掉页眉、页码和脚注，并按视觉行重新合并中文段落；
3. 从 PDF 裁出图示、表格、显示公式并输出到 `docs/public/ai-infra-book/`；
4. 在 `docs/ai-infra/book/` 生成章首页与正文页；
5. 在 `docs/.vitepress/data/ai-infra-book.mts` 生成首页与侧栏共用的导航数据；
6. 从 `tools/templates/ai_infra_book_index.md` 复制知识库导览页。

PDF 原稿本身不提交到仓库；维护者需要在本地提供同一版本的 PDF 才能重新生成。

## 目录

```text
docs/
├── .vitepress/
│   ├── config.mts             # 站点配置、搜索、侧栏、SEO
│   ├── theme/                 # 知识库样式与页面组件
│   └── data/ai-infra-book.mts # 自动生成的章节目录数据
├── ai-infra/
│   ├── book/                  # 12 章知识库（生成产物）
│   ├── gpu.md                 # 补充讲义：GPU 与 CUDA
│   ├── operators.md           # 补充讲义：算子优化
│   ├── training.md            # 补充讲义：分布式训练
│   └── inference.md           # 补充讲义：推理服务
├── public/ai-infra-book/      # 图示、表格与公式图片
├── index.md                   # 知识库首页
├── roadmap/ …                 # 旧版嵌入式内容
└── contest/ …                 # 旧版电赛内容

tools/
├── build_ai_infra_kb.py       # PDF → Markdown + 图片 + 导航
├── templates/ai_infra_book_index.md
├── check_docs.py              # 内部链接、侧栏与 frontmatter 检查
├── lint_punct.py              # 中文标点检查
└── check_links.mjs            # 外链检查
```

## GitHub Pages 部署

工作流位于 `.github/workflows/deploy.yml`，推送到 `master` 分支后自动构建并发布。

首次启用时，在仓库依次进入：

1. **Settings → Pages**
2. **Build and deployment → Source**
3. 选择 **GitHub Actions**

项目站点地址由仓库名自动推导：

```text
https://<user>.github.io/<repo>/
```

当前仓库对应地址：

```text
https://tmr370458.github.io/tmr_embeddedRoadmap/
```

工作流会自动注入 `DOCS_BASE` 和 `SITE_URL`，无需手动修改路径。自定义域名时，将 `docs/public/CNAME` 写入域名，并把工作流中的 `DOCS_BASE` 改为 `/`。

## 版权与来源

知识库基于用户提供的《深入理解 AI Infra：量化分析与系统设计》v1.0（李博杰，2026-10-01）整理，仅用于学习、检索与阅读；正文、图示、公式、表格与练习的著作权归原作者所有。

原书前言列出的配套仓库为 [bojieli/ai-infra-book](https://github.com/bojieli/ai-infra-book)，包含实验、量化计算、论文资料与硬件参数表。
