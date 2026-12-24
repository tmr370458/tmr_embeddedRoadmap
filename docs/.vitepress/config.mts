import { defineConfig } from 'vitepress'
import fs from 'node:fs'
import path from 'node:path'
import { aiInfraBook, aiInfraBookSidebar } from './data/ai-infra-book.mts'

const rawBase = process.env.DOCS_BASE || '/'
const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`
// 部署时由工作流传入真实站点地址；本地不设则不生成 sitemap。
const siteUrl = process.env.SITE_URL || ''
// sitemap 用相对 URL 解析，hostname 必须带上子路径，否则项目站点会丢 /repo/ 前缀。
const hostname = siteUrl ? (siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`) : ''

// 社交平台抓取图片要求绝对 URL，本地预览时才退回相对路径。
const ogImagePath = `${base}og-image.png`
const ogImage = siteUrl ? new URL(ogImagePath, siteUrl).toString() : ogImagePath

// 每页用 frontmatter.description 覆盖站点级描述；缺省时退回站点介绍。
// 同时把 og:url / canonical 指到当前页，避免分享出去全是首页信息。
const SITE_NAME = 'AI Infra 知识库'
const SITE_DESC =
  '《深入理解 AI Infra：量化分析与系统设计》的在线知识库，覆盖模型负载、芯片系统、推理优化、分布式训练与端边云协同'

const siteBase = siteUrl ? (siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`) : ''

// 已下线页面到新位置的映射。项目站点没有服务端重定向，
// 只能靠 404 之外的手段：这里生成 _redirects（Netlify/Cloudflare）并按需扩展。
const redirects: Array<[string, string]> = [
  ['/job/*', '/roadmap/'],
  ['/career/*', '/roadmap/'],
  ['/roadmap/interview', '/roadmap/'],
];

const transformHead = ({ pageData, siteData }) => {
  const fm = pageData.frontmatter || {}
  const title = pageData.title || siteData.title
  const fullTitle = title === SITE_NAME ? title : `${title} | ${SITE_NAME}`
  const desc = fm.description || SITE_DESC
  // cleanUrls 下真实地址没有 .md；index 页保留目录形式。
  const path = pageData.relativePath
    .replace(/\.md$/, '')
    .replace(/(^|\/)index$/, '$1')
  // siteBase 已带 /repo/ 前缀，直接拼接最稳，避免 new URL 把子路径吃掉。
  const url = siteBase ? `${siteBase}${path}` : ''

  const tags = [
    ['meta', { name: 'description', content: desc }],
    [
      'meta',
      {
        name: 'robots',
        content:
          pageData.isNotFound || pageData.relativePath === '404.md'
            ? 'noindex'
            : 'index,follow',
      },
    ],
    ['meta', { property: 'og:title', content: fullTitle }],
    ['meta', { property: 'og:description', content: desc }],
    ['meta', { name: 'twitter:title', content: fullTitle }],
    ['meta', { name: 'twitter:description', content: desc }],
  ]
  if (pageData.isNotFound || pageData.relativePath === '404.md') {
    return tags
  }
  if (url) {
    tags.push(['meta', { property: 'og:url', content: url }])
    tags.push(['link', { rel: 'canonical', href: url }])
    tags.push([
      'script',
      { type: 'application/ld+json' },
      JSON.stringify({
        '@context': 'https://schema.org',
        '@type': fm.type === 'case' ? 'TechArticle' : 'Article',
        headline: title,
        description: desc,
        inLanguage: 'zh-CN',
        url,
        isPartOf: {
          '@type': 'WebSite',
          name: SITE_NAME,
          url: siteBase,
        },
        ...(fm.tags ? { keywords: [].concat(fm.tags).join(',') } : {}),
      }),
    ])
  }
  return tags
}

const mermaidFence = (md) => {
  const fallback = md.renderer.rules.fence
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx]
    if (token.info.trim() === 'mermaid') {
      const graph = encodeURIComponent(token.content)
      return `<Mermaid graph="${graph}" />\n`
    }
    if (token.info.trim() === 'mmd') {
      const graph = encodeURIComponent(token.content)
      return `<Mermaid graph="${graph}" />\n`
    }
    return fallback(tokens, idx, options, env, self)
  }
}

export default defineConfig({
  lang: 'zh-CN',
  title: 'AI Infra 知识库',
  description:
    '《深入理解 AI Infra：量化分析与系统设计》的在线知识库，覆盖模型负载、芯片系统、推理优化、分布式训练与端边云协同',
  // GitHub Pages 项目站点部署时由工作流传入 /repo/，本地与用户站点保持 /
  base,
  transformHead,
  head: [
    ['meta', { name: 'theme-color', content: '#0e7490' }],
    ['link', { rel: 'icon', type: 'image/svg+xml', href: `${base}logo.svg` }],
    ['link', { rel: 'apple-touch-icon', href: `${base}logo.svg` }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:site_name', content: 'AI Infra 知识库' }],
    ['meta', { property: 'og:image', content: ogImage }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    ['meta', { name: 'twitter:image', content: ogImage }],
    ['meta', { name: 'author', content: 'TMR' }],
  ],
  sitemap: hostname
    ? {
        hostname,
        transformItems: (items) => items.filter((item) => !item.url.startsWith('404')),
      }
    : undefined,
  // robots.txt 里的 Sitemap 必须是绝对地址，且要跟着 SITE_URL 走，
  // 所以不能写死在 public/ 里，改为构建结束时生成。
  buildEnd(siteConfig) {
    const outDir = siteConfig.outDir
    const sitemapUrl = hostname ? `${hostname}sitemap.xml` : ''
    const robots = ['User-agent: *', 'Allow: /', '']
    if (sitemapUrl) robots.push(`Sitemap: ${sitemapUrl}`, '')
    fs.writeFileSync(path.join(outDir, 'robots.txt'), robots.join('\n'), 'utf-8')

    // 纯静态托管没有服务端重定向，这份文件对 Netlify / Cloudflare Pages 有效；
    // GitHub Pages 不支持，但留着不影响，也方便以后迁移。
    const lines = redirects.map(([from, to]) => `${from}  ${to}  301`)
    fs.writeFileSync(path.join(outDir, '_redirects'), lines.join('\n') + '\n', 'utf-8')
  },
  cleanUrls: true,
  lastUpdated: true,
  markdown: {
      // 全站没有数学公式，关掉可以少加载 260KB 的 katex。
      math: false,
    lineNumbers: true,
    languages: ['c', 'cpp', 'asm', 'bash', 'cmake', 'yaml', 'mermaid', 'ini', 'python'],
    config: mermaidFence,
  },
  vite: {
    optimizeDeps: {
      include: ['fastdom'],
    },
    resolve: {
      dedupe: ['mermaid'],
    },
  },
  themeConfig: {
    editLink: {
      pattern: 'https://github.com/tmr370458/tmr_embeddedRoadmap/edit/master/docs/:path',
      text: '在 GitHub 上编辑此页',
    },
    lastUpdated: {
      text: '更新于',
      formatOptions: { dateStyle: 'short', timeStyle: 'short' },
    },
    logo: '/logo.svg',
    outline: { level: [2, 3], label: '本页目录' },
    nav: [
      { text: '知识库', link: '/ai-infra/book/' },
      { text: '阅读路径', link: '/ai-infra/book/#reading-paths' },
      { text: '关键数字', link: '/ai-infra/book/ch01/s02' },
      { text: '嵌入式旧站', link: '/roadmap/' },
    ],
    sidebar: {
      '/ai-infra/book/': aiInfraBookSidebar,
      '/start/': [
        {
          text: '开始',
          items: [
            { text: '这套资料是什么', link: '/start/' },
            { text: '能力自测与起点建议', link: '/start/assessment' },
            { text: '怎么用', link: '/start/how-to-use' },
            { text: '环境准备', link: '/start/setup' },
            { text: '让搜索引擎收录', link: '/start/how-to-be-indexed' },
            { text: '全站页面索引', link: '/sitemap' },
          ],
        },
      ],
      '/roadmap/': [
        {
          text: '路线图',
          items: [{ text: '总览', link: '/roadmap/' }],
        },
        {
          text: '阶段 0 · 地基',
          items: [
            { text: 'C 语言', link: '/roadmap/c-language' },
            { text: 'C 语言细节与陷阱', link: '/roadmap/c-detail' },
            { text: '电路与数电', link: '/roadmap/circuit' },
            { text: '常用器件与典型电路', link: '/roadmap/components' },
          ],
        },
        {
          text: '阶段 1 · 单片机',
          items: [
            { text: '51 入门', link: '/roadmap/8051' },
            { text: 'STM32 外设', link: '/roadmap/stm32' },
            { text: '综合项目', link: '/roadmap/project' },
          ],
        },
        {
          text: '阶段 2 · 通信与系统',
          items: [
            { text: '通信协议', link: '/roadmap/protocols' },
            { text: 'CAN 总线', link: '/roadmap/can' },
            { text: '存储与文件系统', link: '/roadmap/storage' },
            { text: 'RTOS', link: '/roadmap/rtos' },
            { text: 'RTOS 深入', link: '/roadmap/rtos-deep' },
            { text: '低功耗设计', link: '/roadmap/low-power' },
            { text: '可靠性设计', link: '/roadmap/reliability' },
            { text: '信号处理与标定', link: '/roadmap/signal' },
            { text: '控制算法进阶', link: '/roadmap/control' },
            { text: '底层机制', link: '/roadmap/low-level' },
            { text: 'Bootloader 与 OTA', link: '/roadmap/bootloader' },
            { text: '调试与排错', link: '/roadmap/debug' },
          ],
        },
        {
          text: '阶段 3A · Linux 应用开发（必修）',
          items: [
            { text: 'Linux 系统编程', link: '/roadmap/system-programming' },
            { text: '网络与物联网接入', link: '/roadmap/network' },
            { text: '存储与 I/O（先读前两节）', link: '/roadmap/linux-storage' },
          ],
        },
        {
          text: '阶段 3B · 嵌入式 Linux 工程',
          items: [
            { text: '交叉编译与工具链', link: '/roadmap/toolchain' },
            { text: '嵌入式 Linux', link: '/roadmap/embedded-linux' },
            { text: 'Linux 驱动开发', link: '/roadmap/linux-driver' },
            { text: 'Bootloader 与 OTA', link: '/roadmap/bootloader' },
            { text: '初始化与启动优化', link: '/roadmap/systemd' },
          ],
        },
        {
          text: '阶段 3C · 内核深入（选修）',
          items: [
            { text: '内存管理', link: '/roadmap/linux-memory' },
            { text: '网络协议栈', link: '/roadmap/linux-netstack' },
            { text: '并发与内存模型', link: '/roadmap/concurrency' },
            { text: '内核同步', link: '/roadmap/kernel-sync' },
            { text: '存储与 I/O', link: '/roadmap/linux-storage' },
            { text: '安全与可信启动', link: '/roadmap/linux-security' },
          ],
        },
        {
          text: '阶段 3D · 工程实践',
          items: [
            { text: '工程化能力', link: '/roadmap/engineering' },
            { text: '系统架构与可测试性', link: '/roadmap/architecture' },
            { text: 'CI/CD 与 HIL', link: '/roadmap/ci-testing' },
            { text: '性能分析', link: '/roadmap/profiling' },
            { text: '调试工具速查', link: '/roadmap/toolbox' },
            { text: '故障排查专题', link: '/roadmap/troubleshooting' },
            { text: '实践项目', link: '/roadmap/practice-projects' },
          ],
        },
      ],
      '/ai-infra/': [
        {
          text: 'AI Infra 知识库',
          items: [
            { text: '学习路径与章节目录', link: '/ai-infra/book/' },
            { text: '前言：这本书怎么读', link: '/ai-infra/book/preface/' },
          ],
        },
        {
          text: '实战补充讲义',
          items: [
            { text: '补充讲义总览', link: '/ai-infra/' },
            { text: 'GPU 架构与 CUDA', link: '/ai-infra/gpu' },
            { text: '算子开发与优化', link: '/ai-infra/operators' },
            { text: '分布式训练与通信', link: '/ai-infra/training' },
            { text: '推理引擎与服务', link: '/ai-infra/inference' },
          ],
        },
      ],
      '/resources/': [
        {
          text: '资源库',
          items: [
            { text: '总览', link: '/resources/' },
            { text: '中文资源', link: '/resources/chinese' },
            { text: '英文资源', link: '/resources/english' },
            { text: '文档与手册', link: '/resources/docs' },
            { text: '硬件与工具', link: '/resources/hardware' },
          ],
        },
      ],
      '/courses/': [
        {
          text: '课程',
          items: [
            { text: '课程总览', link: '/courses/' },
            { text: 'STM32 外设课 · 10 讲', link: '/courses/stm32' },
            { text: '电机控制课 · 8 讲', link: '/courses/motor-control' },
            { text: '电源与 EMC 课 · 8 讲', link: '/courses/power-emc' },
            { text: 'RTOS 系统课 · 12 讲', link: '/courses/rtos' },
            { text: 'Bootloader 实战 · 8 讲', link: '/courses/bootloader' },
            { text: 'LVGL 界面课 · 8 讲', link: '/courses/lvgl' },
            { text: '无线协议栈课 · 8 讲', link: '/courses/wireless' },
            { text: 'Linux 系统课 · 16 讲', link: '/courses/linux' },
          ],
        },
      ],
      '/contest/': [
        {
          text: '电子设计竞赛 · 控制类',
          items: [
            { text: '总览', link: '/contest/' },
            {
              text: '知识地图',
              items: [
                { text: '四层总览', link: '/contest/control/' },
                { text: '感知层', link: '/contest/control/sensing' },
                { text: '决策层', link: '/contest/control/decision' },
                { text: '执行层', link: '/contest/control/actuation' },
                { text: '调试层', link: '/contest/control/debug' },
              ],
            },
            { text: '历年真题', link: '/contest/problems' },
            {
              text: '开源案例',
              items: [
                { text: '索引', link: '/contest/cases/' },
                { text: '2015 风力摆', link: '/contest/cases/2015' },
                { text: '2016 循迹小车', link: '/contest/cases/2016' },
                { text: '2017 滚球', link: '/contest/cases/2017' },
                { text: '2018 无线充电', link: '/contest/cases/2018' },
                { text: '2019 巡线 / 电磁炮', link: '/contest/cases/2019' },
                { text: '2020 省赛坡道小车', link: '/contest/cases/2020' },
                { text: '2021 送药小车', link: '/contest/cases/2021' },
                { text: '2022 省赛车类', link: '/contest/cases/2022' },
                { text: '2023 目标追踪', link: '/contest/cases/2023' },
                { text: '2024 自动行驶', link: '/contest/cases/2024' },
                { text: '2025 自行瞄准', link: '/contest/cases/2025' },
              ],
            },
          ],
        },
        {
          text: '能力建设',
          items: [
            {
              text: '代码模块库',
              items: [
                { text: '索引与接入顺序', link: '/contest/modules-code/' },
                { text: '1. 电机与底盘', link: '/contest/modules-code/motor' },
                { text: '2. 舵机与云台', link: '/contest/modules-code/servo' },
                { text: '3. IMU 姿态', link: '/contest/modules-code/imu' },
                { text: '4. 循迹', link: '/contest/modules-code/track' },
                { text: '5. 视觉对接', link: '/contest/modules-code/vision' },
                { text: '6. 瞄准与追踪', link: '/contest/modules-code/aim' },
                { text: '7. 平衡控制', link: '/contest/modules-code/balance' },
                { text: '8. 运动规划', link: '/contest/modules-code/motion' },
                { text: '9. 通信与调试', link: '/contest/modules-code/debug' },
                { text: '10. PID 专题', link: '/contest/modules-code/pid' },
                { text: '11. 滤波专题', link: '/contest/modules-code/filter' },
                { text: '12. 串口帧协议', link: '/contest/modules-code/uart' },
                { text: '13. Python 上位机', link: '/contest/modules-code/host' },
                { text: '14. 按键与 OLED', link: '/contest/modules-code/ui' },
                { text: '15. 电源与 ADC', link: '/contest/modules-code/power' },
              ],
            },
            { text: '器件选型对比', link: '/contest/selection' },
            { text: '模块清单', link: '/contest/modules' },
            { text: '必会清单', link: '/contest/must-know' },
            {
              text: '训练题库',
              items: [
                { text: '索引', link: '/contest/drills/' },
                { text: '定速与定点', link: '/contest/drills/speed-position' },
                { text: '定角与定姿', link: '/contest/drills/angle' },
                { text: '定轨迹', link: '/contest/drills/path' },
                { text: '4 小时迷你赛', link: '/contest/drills/mini-contest' },
                { text: '训练记录模板', link: '/contest/drills/record-template' },
              ],
            },
          ],
        },
        {
          text: '备赛',
          items: [
            { text: '备赛路线', link: '/contest/prepare' },
            { text: '术语表', link: '/contest/glossary' },
            { text: '常见问题', link: '/contest/faq' },
            { text: '标签索引', link: '/contest/tags' },
          ],
        },
      ],
    },
    socialLinks: [],
    footer: {
      message: `基于${aiInfraBook.author}《${aiInfraBook.title}》v1.0 结构化整理；原书版权归作者所有`,
      copyright: '知识库仅用于学习、检索与阅读',
    },
    search: {
      provider: 'local',
      options: {
        detailedView: true,
        translations: {
          button: {
            buttonText: '搜索文档',
            buttonAriaLabel: '搜索文档',
          },
          modal: {
            noResultsText: '没有找到结果',
            resetButtonTitle: '清除条件',
            footer: {
              selectText: '选择',
              navigateText: '切换',
              closeText: '关闭',
            },
          },
        },
      },
    },
    docFooter: { prev: '上一页', next: '下一页' },
    darkModeSwitchLabel: '主题',
    sidebarMenuLabel: '目录',
    returnToTopLabel: '回到顶部',
  },
});
