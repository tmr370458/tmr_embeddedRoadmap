import { defineConfig } from 'vitepress'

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
const SITE_NAME = '嵌入式全栈路线图'
const SITE_DESC = '从 51 单片机到嵌入式岗位要求，含电子设计竞赛专题的整合式学习路径'

const siteBase = siteUrl ? (siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`) : ''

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
  title: '嵌入式全栈路线图',
  description: '从 51 单片机到嵌入式岗位要求，含电子设计竞赛专题的整合式学习路径',
  // GitHub Pages 项目站点部署时由工作流传入 /repo/，本地与用户站点保持 /
  base,
  transformHead,
  head: [
    ['meta', { name: 'theme-color', content: '#0e7490' }],
    ['link', { rel: 'icon', type: 'image/svg+xml', href: `${base}logo.svg` }],
    ['link', { rel: 'apple-touch-icon', href: `${base}logo.svg` }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:site_name', content: '嵌入式全栈路线图' }],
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
      { text: '开始', link: '/start/' },
      { text: '路线图', link: '/roadmap/' },
      { text: '求职', link: '/job/' },
      { text: '资源库', link: '/resources/' },
      { text: '电赛', link: '/contest/' },
    ],
    sidebar: {
      '/start/': [
        {
          text: '开始',
          items: [
            { text: '这套资料是什么', link: '/start/' },
            { text: '怎么用', link: '/start/how-to-use' },
            { text: '环境准备', link: '/start/setup' },
            { text: '让搜索引擎收录', link: '/start/how-to-be-indexed' },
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
            { text: '电路与数电', link: '/roadmap/circuit' },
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
            { text: 'RTOS', link: '/roadmap/rtos' },
            { text: '底层机制', link: '/roadmap/low-level' },
            { text: '调试与排错', link: '/roadmap/debug' },
          ],
        },
        {
          text: '阶段 3 · 岗位对齐',
          items: [
            { text: '工程化能力', link: '/roadmap/engineering' },
            { text: '嵌入式 Linux', link: '/roadmap/embedded-linux' },
            { text: '岗位与面试', link: '/roadmap/interview' },
          ],
        },
      ],
      '/job/': [
        {
          text: '嵌入式入职',
          items: [
            { text: '总览与时间线', link: '/job/' },
            { text: '岗位地图与 JD 拆解', link: '/job/roles' },
            { text: 'JD 拆解实战', link: '/job/jd' },
          ],
        },
        {
          text: '共用底座',
          items: [
            { text: 'C 语言高频 50 题', link: '/job/base/c' },
            { text: '计算机基础', link: '/job/base/cs' },
            { text: '硬件基础', link: '/job/base/hardware' },
            { text: '调试能力', link: '/job/base/debug' },
            { text: '工程化能力', link: '/job/base/engineering' },
          ],
        },
        {
          text: 'MCU 方向',
          items: [
            { text: '方向入口', link: '/job/mcu/' },
            { text: '知识栈', link: '/job/mcu/stack' },
            { text: 'RTOS 专项', link: '/job/mcu/rtos' },
            { text: 'MCU 面试题', link: '/job/mcu/questions' },
          ],
        },
        {
          text: 'Linux 方向',
          items: [
            { text: '方向入口', link: '/job/linux/' },
            { text: '知识栈', link: '/job/linux/stack' },
            { text: '驱动专项', link: '/job/linux/driver' },
            { text: 'Linux 面试题', link: '/job/linux/questions' },
          ],
        },
        {
          text: '投递与实战',
          items: [
            { text: '项目模板与电赛改写', link: '/job/projects' },
            { text: '电赛改简历 · 完整示范', link: '/job/contest-rewrite' },
            { text: '简历与投递', link: '/job/resume' },
            { text: '手撕与笔试', link: '/job/coding' },
            { text: '模拟面试', link: '/job/mock' },
            { text: '面试实战', link: '/job/interview' },
            { text: '公司与赛道', link: '/job/companies' },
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
      message: '内容整合自公开网络资源，版权归各原作者所有',
      copyright: '仅作学习索引与路径编排使用',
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
