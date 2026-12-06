export interface ChangelogItem {
  date: string
  title: string
  desc: string
  url: string
  tag?: string
}

// 手工维护：每次合并或发布内容时在最前面加一条即可。
export const changelog: ChangelogItem[] = [
  {
    date: '2026-12-06',
    title: '新增模拟面试组件与电赛改写完整示范',
    desc: '24 道题的随机抽题器：按方向与难度筛选、计时、先答后看、三档自评与错题统计；另加三道控制类电赛题目的完整改写范例，含简历四行、10 分钟讲稿与深挖 20 问。',
    url: '/job/mock',
    tag: '求职',
  },
  {
    date: '2026-12-06',
    title: '补三块专项：RTOS、Linux 驱动、JD 拆解实战',
    desc: '新增 RTOS 调度与同步专项、Linux 字符设备到设备树的驱动专项、六大赛道真实 JD 逐句拆解，共 22 页；导航与方向入口同步接入。',
    url: '/job/',
    tag: '求职',
  },
  {
    date: '2026-12-06',
    title: '求职板块重构为 MCU / Linux 双方向',
    desc: '新增 5 页共用底座（C 语言 50 题、计基、硬件、调试、工程化）、两套知识栈与面试题、公司与赛道，共 19 页；首页与导航改为双入口。',
    url: '/job/',
    tag: '求职',
  },
  {
    date: '2026-12-06',
    title: '新增嵌入式求职板块，内容重心转向入职',
    desc: '新增 6 页求职专题：JD 反推与能力盘点、简历写法、项目包装、高频面试题、手撕代码、投递与面试流程。原「岗位与面试」改为入口页，首页新增求职导航。',
    url: '/job/',
    tag: '求职',
  },
  {
    date: '2026-12-05',
    title: '全站补页面描述，分享卡片与搜索摘要按页生成',
    desc: '72 页各有一句独立 description，og:title / og:description / canonical / 结构化数据都指向当前页，404 标记 noindex；新增断链与孤儿入口检查（tools/check_docs.py）并接入 CI。另补 2019 案例的自测与延伸阅读。',
    url: '/start/how-to-be-indexed',
    tag: '站点',
  },
  {
    date: '2026-12-05',
    title: '补 2016 / 2018 省赛案例，真题精讲增至 18 道',
    desc: '新增自动循迹小车与无线充电小车两个完整案例页，另补 2011 帆板、2011 自由摆平板、2013 四旋翼、2017 视觉跟踪四道精讲。',
    url: '/contest/cases/2018',
    tag: '电赛',
  },
  {
    date: '2026-12-05',
    title: '首页底部加访问统计',
    desc: '显示本站访问量与本页阅读量，同一次打开只计一次；另补 robots.txt 和搜索引擎收录指南。',
    url: '/start/how-to-be-indexed',
    tag: '站点',
  },
  {
    date: '2026-12-05',
    title: '关键页面补原理图',
    desc: 'PID 闭环与串级、串口接收状态机、互补滤波、电机链路、内存布局等 6 张图，跟随深浅色主题自动变色。',
    url: '/contest/modules-code/pid',
    tag: '内容',
  },
  {
    date: '2026-12-05',
    title: '全站中文标点统一',
    desc: '正文里的半角逗号、冒号、问号、引号和括号统一改为全角，代码块与链接不受影响，并加入 CI 检查。',
    url: '/start/how-to-use',
    tag: '内容',
  },
  {
    date: '2026-12-05',
    title: '首屏体积减半，标签页支持多条件筛选',
    desc: 'mermaid 改为按需加载，主包从 665KB 降到约 166KB；标签索引可同时按年份、难度、阶段过滤。',
    url: '/contest/tags',
    tag: '性能',
  },
  {
    date: '2026-12-05',
    title: '新增站点 404、sitemap 与分享卡片',
    desc: '搜索收录更完整，微信 / X 分享能看到标题图和简介，「更新于」时间也修正为真实提交时间。',
    url: '/',
    tag: '站点',
  },
  {
    date: '2026-12-05',
    title: '资源库改为可筛选列表',
    desc: '36 条资源按语言、类型、阶段、难度四维过滤，附难度徽章。',
    url: '/resources/',
    tag: '资源',
  },
  {
    date: '2026-12-05',
    title: '路线图补「常见坑」表',
    desc: '10 个知识页加入现象 / 根因 / 处理三列，覆盖点灯、串口、RTOS、Linux 等高发问题。',
    url: '/roadmap/',
    tag: '路线图',
  },
  {
    date: '2026-12-05',
    title: '新增调试排错与综合项目页',
    desc: 'HardFault 与 CFSR 解读、GDB、map 文件、栈溢出，以及三个递进项目。',
    url: '/roadmap/debug',
    tag: '路线图',
  },
  {
    date: '2026-12-03',
    title: '控制类代码模块扩到 15 组',
    desc: '新增 PID、滤波、串口帧协议、上位机、OLED 菜单、电源与 ADC。',
    url: '/contest/modules-code/',
    tag: '电赛',
  },
  {
    date: '2026-12-03',
    title: '真题库补到 2001–2025',
    desc: '14 道精讲，含 2025 国赛控制类与省赛题目入口。',
    url: '/contest/problems',
    tag: '电赛',
  },
  {
    date: '2026-12-03',
    title: '案例库 10 页全部完成',
    desc: '2015–2025 按年份整理，每页含机械、标定、控制架构与踩坑。',
    url: '/contest/cases/',
    tag: '电赛',
  },
]
