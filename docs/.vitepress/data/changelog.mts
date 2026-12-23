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
    date: '2026-12-07',
    title: '新增 AI Infra 章节：GPU、算子、训练与推理',
    desc: '新增 AI Infra 总览、GPU 架构与 CUDA、算子开发与优化、分布式训练与通信、推理引擎与服务五页，覆盖线程模型、显存层级、GEMM、Softmax、Attention、NCCL、KV Cache、量化与服务指标。',
    url: '/ai-infra/',
    tag: 'AI Infra',
  },
  {
    date: '2026-12-07',
    title: '新增调试工具速查：学习资料与常用命令',
    desc: '集中整理 GDB、OpenOCD、J-Link、逻辑分析仪、示波器、perf、ftrace、strace、tcpdump/Wireshark、ASan/Valgrind 以及 nsys、ncu、compute-sanitizer、cuda-gdb 的官方资料、常用命令和练习标准。',
    url: '/roadmap/toolbox',
    tag: '调试',
  },
  {
    date: '2026-12-07',
    title: '阶段 3 补三页：工具链、系统编程、性能分析',
    desc: '新增交叉编译与工具链（三元组、sysroot、Buildroot/Yocto）、Linux 系统编程（进程线程、IPC、epoll、信号、守护进程）、性能分析（ftrace、perf、strace、内存问题），阶段 3 从 3 页扩到 6 页并重排为五个主题。',
    url: '/roadmap/toolchain',
    tag: '路线图',
  },
  {
    date: '2026-12-07',
    title: '补 CAN 与 Bootloader 两页，打通主线与电赛的双向引用',
    desc: '新增 CAN 总线（位定时、仲裁、错误处理、CAN FD）与 Bootloader/OTA（分区、跳转、校验、A/B 回滚、断点续传）；主线各页加「在电赛里怎么用」，模块库回指原理页；修 404 的 base 路径、补齐案例踩坑记录，校验脚本新增 frontmatter 与代码块检查。',
    url: '/roadmap/can',
    tag: '路线图',
  },
  {
    date: '2026-12-07',
    title: '站点回归纯技术：撤下求职板块，三篇专题并入路线图',
    desc: '删除求职与面试相关内容。RTOS 专项改为「RTOS 深入」，Linux 驱动专项改为「Linux 驱动开发」，C 语言 50 题改为「C 语言细节与陷阱」，全部去掉面试语气后并入路线图对应阶段；导航、首页与章节交叉链接同步更新。',
    url: '/roadmap/rtos-deep',
    tag: '路线图',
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
