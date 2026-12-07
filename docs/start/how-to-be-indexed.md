---
title: 怎么让搜索引擎收录
description: "站点是静态页面，能不能被搜到，只取决于三件事：能被爬、有 sitemap、有外链。前两件已经配好，剩下的是提交和等待。"
type: guide
stage: 0
tags: [搜索, 收录, 运营]
---
# 怎么让搜索引擎收录

站点是静态页面，能不能被搜到，只取决于三件事：**能被爬、有 sitemap、有外链**。前两件已经配好，剩下的是提交和等待。

## 现状

- `sitemap.xml` 每次构建自动生成，包含全部页面，已在 `robots.txt` 里声明
- 每个页面有独立的 `title`、`description`，分享卡片 `og:image` 是绝对地址
- 线上已验证 `sitemap.xml`、`robots.txt` 返回 200

## 主动提交（建议都做一遍，十分钟）

| 平台 | 入口 | 说明 |
| --- | --- | --- |
| Google | [Search Console](https://search.google.com/search-console) | 添加「网址前缀」资源，验证后提交 sitemap；Google 收录最快 |
| Bing | [Bing Webmaster](https://www.bing.com/webmasters) | 提交 sitemap 后通常几天内开始收录；可顺手导入 Google Search Console 的数据 |
| 百度 | [百度搜索资源平台](https://ziyuan.baidu.com/) | 国内访问主要靠它；GitHub Pages 在国内偶尔慢，收录会滞后 |
| 360 / 搜狗 | 各自站长平台 | 可选，收益不大 |

**验证方式**：三个平台都选「HTML 标签」或「网址前缀」最省事。Bing 可以直接用 Google Search Console 的账号导入站点，省掉验证步骤。

**提交优先级**：Google → Bing → 百度。GitHub Pages 的 IP 在国内不稳定，百度抓取会明显慢于前两家。

提交时填的 sitemap 地址是：

```text
https://tmr370458.github.io/tmr_embeddedRoadmap/sitemap.xml
```text

验证方式选 HTML 标签最省事：平台给你一段 `<meta>`，加进 `docs/.vitepress/config.mts` 的 `head` 数组，推送后点验证。

## 通常要等多久

这里说的是**新站第一次被收录**，不是排名：

| 平台 | 开始收录 | 收录大部分页面 |
| --- | --- | --- |
| Bing | 1–7 天 | 1–3 周 |
| Google | 3–14 天 | 2–6 周 |
| 百度 | 2–8 周 | 1–3 个月，且不稳 |

新域名没有外链，前几周基本只有首页被抓。这是正常的，不是你配错了。

## 让它快一点

1. **发外链**：在掘金、CSDN、知乎、B 站简介、GitHub README 里放站点链接。搜索引擎靠外链发现新站，这一步比提交 sitemap 更有效。
2. **GitHub 仓库加描述和 topic**：仓库页本身权重不低，`embedded`、`stm32`、`nuedc` 这类 topic 会带来长尾流量。
3. **每篇页面写清 `description`**：72 页已各自带一句摘要，搜索结果的标题和描述都来自这里。
4. **别频繁改 URL**：`cleanUrls: true` 已经固定了 `/xxx` 形式，之后不要改目录名。

## 已经自动做的

- **逐页 canonical 与结构化数据**：每个页面都有 `<link rel="canonical">` 和 JSON-LD，避免重复内容判定，也方便搜索结果显示为技术文章。
- **404 页 noindex**：错误页不会被收录，不占索引配额。
- **sitemap 全量覆盖**：71 个页面全部声明在 `sitemap.xml`，`robots.txt` 指向它。
- **访问统计已上线**：首页页脚显示「本站访问 / 本页阅读」，用 abacus 免费接口，不需要注册。

## IndexNow 为什么用不了

IndexNow 要求 key 文件放在**域名根目录**（`https://tmr370458.github.io/<key>.txt`）。本站是 GitHub Pages 的项目站点，根目录只能放 `tmr370458.github.io` 那个仓库的内容，而本仓库挂在 `/tmr_embeddedRoadmap/` 子路径下，接口会报 `UserForbiddedToAccessSite`。

想启用 IndexNow 只有三条路：

1. 建一个 `tmr370458.github.io` 仓库放 key 文件（根站内容会被这个仓库接管，需谨慎）
2. 换自定义域名，key 放域名根目录
3. 放弃 IndexNow，靠 Bing / Google 站长平台提交 sitemap

当前选择第 3 条。

## 怎么确认收录了

在搜索引擎里搜：

```text
site:tmr370458.github.io/tmr_embeddedRoadmap
```text

有结果就是收录了，数量就是被收录的页面数。也可以用 Search Console 的「网址检查」看单个页面状态。

## 一个常见误解

「提交了 sitemap 就会立刻被搜到」是不对的。sitemap 只是告诉爬虫有哪些页面，**抓不抓、什么时候抓、排不排**都由平台决定。内容质量、外链、更新频率才是决定因素。
