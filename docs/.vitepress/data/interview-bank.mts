export interface InterviewQuestion {
  id: string
  role: 'mcu' | 'linux' | 'shared'
  topic: string
  level: 1 | 2 | 3
  q: string
  a: string
  follow: string[]
  bonus: string
}

// 手工维护：抽题用的是这一份，和 /job/*/questions 页面的文字保持同步。
// level 3 = 一面必问，2 = 二面常见，1 = 加分项。
export const bank: InterviewQuestion[] = [
  {
    id: 'mcu-01',
    role: 'mcu',
    topic: '中断',
    level: 3,
    q: '讲一下 Cortex-M 的中断响应全过程。',
    a: `外设置位挂起 → NVIC 比较抢占优先级 → 硬件自动压栈 8 个寄存器（R0-R3、R12、LR、PC、xPSR）→ 从向量表取 ISR 地址 → 执行 ISR → 出栈恢复。
出栈时如果还有更高优先级在等待，不回到被打断的代码，直接跳过去执行，这叫尾链（tail-chaining），省掉一次完整的出入栈。`,
    follow: ['压栈为什么只压这 8 个？', 'MSP 和 PSP 分别在什么时候用？', '尾链优化省掉了什么？'],
    bonus: '能说出 AAPCS 规定 R0-R3、R12 是调用者保存，硬件只负责这一部分，R4-R11 由编译器在函数入口保存。',
  },
  {
    id: 'mcu-02',
    role: 'mcu',
    topic: 'DMA',
    level: 3,
    q: '串口用 DMA 接收，为什么有时候读到的数据是旧的？',
    a: `DMA 绕过 Cache 直接读写内存。
接收方向：DMA 把新数据写进内存，但 CPU 的 Cache 里还是旧副本，CPU 读到的是旧值 → 接收前需要 invalidate。
发送方向：CPU 写的数据还在 Cache 里没落到内存，DMA 读到的是旧内容 → 发送前需要 clean。
更彻底的办法是把 DMA 缓冲放到非 Cache 区（链接脚本或 MPU 配置）。`,
    follow: ['只 clean 不 invalidate 会怎样？', '双缓冲为什么能避免覆盖？', '半传输中断有什么用？'],
    bonus: '能说出「只 clean 不 invalidate」会导致接收到的数据被 Cache 里的旧值覆盖回去。',
  },
  {
    id: 'mcu-03',
    role: 'mcu',
    topic: 'RTOS',
    level: 3,
    q: '优先级反转是怎么发生的？怎么解决？',
    a: `L 持锁运行 → H 就绪抢占 → H 等锁阻塞 → M 就绪抢占 L → L 拿不到 CPU 无法释放锁 → H 被 M 间接拖住。
优先级最高的任务反而最后完成。
解法：互斥量带优先级继承——L 持锁期间临时提升到 H 的优先级，尽快跑完临界区释放锁。
注意只有互斥量有继承，二值信号量没有。保护共享资源必须用互斥量。`,
    follow: ['继承能解决死锁吗？', '优先级天花板和继承的区别？', '链式反转怎么处理？'],
    bonus: '能说出「继承只解决反转，不解决死锁」，并说明嵌套多层锁会让继承链变复杂。',
  },
  {
    id: 'mcu-04',
    role: 'mcu',
    topic: 'RTOS',
    level: 3,
    q: 'FreeRTOS 怎么在 O(1) 内找到最高优先级任务？',
    a: `两级结构：就绪链表数组 pxReadyTasksLists[] + 优先级位图。
位图每个 bit 对应一个优先级，调度时用 CLZ（Count Leading Zeros）找最高置位，直接索引到对应链表取表头。
查找开销与任务数量无关，所以是 O(1)。`,
    follow: ['不用位图会怎样？', '时间片和抢占是什么关系？', '同优先级任务怎么轮转？'],
    bonus: '能说出 configUSE_PORT_OPTIMISED_TASK_SELECTION 关掉后会退化成循环查找，优先级上限也被限制在 32。',
  },
  {
    id: 'mcu-05',
    role: 'mcu',
    topic: '通信',
    level: 3,
    q: 'I2C 从设备把 SDA 拉低不放，总线死锁了怎么恢复？',
    a: `现象：SCL 被从机拉低，主机发不出时钟，传输永远等不到 ACK。
恢复步骤：主机切成 GPIO 模式，手动输出 9 个以上 SCL 脉冲，让从机把剩余字节发完、释放 SDA；再发一个 STOP 条件；最后重新初始化 I2C 外设。
预防：加超时、传输失败后复位外设、上电时检查总线电平。`,
    follow: ['为什么会死锁？', '硬件上怎么降低概率？', '软件复位外设够不够？'],
    bonus: '能说出「从机在等第 9 个时钟的 ACK 时被复位，就会一直拉着 SDA」，这是死锁最常见的原因。',
  },
  {
    id: 'mcu-06',
    role: 'mcu',
    topic: 'Bootloader',
    level: 3,
    q: 'Bootloader 跳转到 App 之前要做什么？',
    a: `1. 关中断、关外设（SysTick、DMA）
2. 检查 App 区首地址的栈顶值是否合法（落在 RAM 范围）
3. 取 App 的复位向量，设置 MSP
4. 设置 VTOR 指向 App 的向量表
5. 清理 Bootloader 用过的 RAM 区（可选但推荐）
6. 通过函数指针跳到 App 的 Reset_Handler`,
    follow: ['不设 VTOR 会怎样？', '跳转后中断进不去是为什么？', '怎么防止跳到半包固件？'],
    bonus: '能说出「不重映射 VTOR，中断还是会进 Bootloader 的向量表」，这是跳转后最常见的问题。',
  },
  {
    id: 'mcu-07',
    role: 'mcu',
    topic: 'ADC',
    level: 2,
    q: 'ADC 采样值一直在跳，怎么定位？',
    a: `先分清是噪声还是配置问题。
1. 短接输入端到地，看零点是否稳定 → 判断是前端还是 ADC 本身
2. 看采样时间是否太短（高阻信号源需要更长采样时间）
3. 看参考电压是否干净，VDDA 有没有去耦
4. 看是否和 PWM、开关电源同频干扰 → 改采样时刻或加 RC 滤波
5. 软件上做中值 + 滑动平均，或过采样提升有效位`,
    follow: ['过采样为什么能提升分辨率？', '采样时间和信号源阻抗什么关系？', '中值滤波适合什么噪声？'],
    bonus: '能说出「先测零点、再测满量程」这个二分法，比一上来就加滤波更有效。',
  },
  {
    id: 'mcu-08',
    role: 'mcu',
    topic: '低功耗',
    level: 2,
    q: '休眠电流比手册高十倍，怎么查？',
    a: `逐个排除：
1. 调试器还连着（SWD 会漏电）→ 拔掉重测
2. 某个外设时钟没关 → 逐个关，看电流台阶
3. GPIO 悬空或上下拉冲突 → 未用引脚设模拟输入
4. 没用 tickless → 每秒被 tick 唤醒
5. Flash / 稳压器没进低功耗模式
6. 板上有别的器件在耗电（LED、LDO 静态电流）
方法：串一个电流表，配合分段注释代码，看每一步的电流变化。`,
    follow: ['怎么测微安级电流？', '唤醒延迟和功耗怎么权衡？', 'tickless 的原理？'],
    bonus: '能说出用「分段断电法」而不是靠猜，并知道要拔掉调试器才是真实功耗。',
  },
  {
    id: 'linux-01',
    role: 'linux',
    topic: '系统编程',
    level: 3,
    q: 'fork 之后发生了什么？',
    a: `子进程得到父进程地址空间的副本，采用写时复制（COW）：页表复制，物理页共享且标只读，任一方写入才触发缺页、真正复制。
子进程继承：文件描述符表（共享文件偏移）、信号处理方式、环境变量。
不继承：父进程的锁、定时器、未处理的挂起信号。
fork 在子进程返回 0，父进程返回子进程 PID。`,
    follow: ['COW 有什么代价？', 'fork 之后 fd 的偏移是共享的吗？', 'vfork 和 fork 的区别？'],
    bonus: '能说出「fork 后父子共享文件偏移，所以两个进程交替写同一个 fd 会互相覆盖」。',
  },
  {
    id: 'linux-02',
    role: 'linux',
    topic: '系统编程',
    level: 3,
    q: 'select、poll、epoll 的区别？',
    a: `select：fd_set 位图，上限 1024，每次调用要把集合从用户态拷到内核态，返回后还要遍历找就绪的，O(n)。
poll：pollfd 数组，没有 1024 限制，但同样是每次全量拷贝 + 遍历。
epoll：内核维护红黑树 + 就绪链表，epoll_ctl 注册一次，epoll_wait 只返回就绪的 fd，O(1) 到 O(就绪数)。
epoll 两种触发：LT（水平，没处理完会一直通知）、ET（边缘，只通知一次，必须一次读到 EAGAIN）。`,
    follow: ['ET 模式为什么要配非阻塞？', 'epoll 一定比 select 快吗？', '什么场景用 LT？'],
    bonus: '能说出「连接数少且都很活跃时，select/poll 反而更简单，epoll 的优势在大量空闲连接」。',
  },
  {
    id: 'linux-03',
    role: 'linux',
    topic: '驱动',
    level: 3,
    q: '写一个字符设备驱动，需要哪几块？',
    a: `四块：
1. 设备号：alloc_chrdev_region 动态分配 dev_t
2. cdev：cdev_init + cdev_add，绑定 file_operations
3. file_operations：实现 open/read/write/ioctl/release，用户态数据必须走 copy_to_user / copy_from_user
4. 模块入口出口：module_init / module_exit，卸载时反序释放
设备节点可以用 class_create + device_create 自动生成。`,
    follow: ['为什么不能直接 memcpy 用户指针？', 'ioctl 命令码怎么定义？', '阻塞读怎么实现？'],
    bonus: '能说出 ioctl 用 _IOR / _IOW 宏，命令码里编入数据大小，32/64 位混用时会天然报错。',
  },
  {
    id: 'linux-04',
    role: 'linux',
    topic: '驱动',
    level: 3,
    q: '设备树里有节点，但 probe 没被调用，怎么查？',
    a: `按顺序查五件事：
1. compatible 字符串是否一字不差（大小写、连字符）
2. 驱动是否真的加载了（lsmod、dmesg | grep 驱动名）
3. 节点 status 是不是 disabled
4. 依赖的 pinctrl / clocks / regulator 是否 ready（可能返回 -EPROBE_DEFER）
5. reg 地址、中断号是否和硬件手册一致
看 /proc/device-tree 确认运行时树里节点真的存在。`,
    follow: ['-EPROBE_DEFER 是什么？', 'of_match_table 怎么匹配？', '怎么确认驱动注册成功？'],
    bonus: '能说出「-EPROBE_DEFER 不是错误，是依赖未就绪稍后重试」，很多 probe 失败日志里就是它。',
  },
  {
    id: 'linux-05',
    role: 'linux',
    topic: '并发',
    level: 3,
    q: '自旋锁和互斥量怎么选？',
    a: `自旋锁：忙等，不能睡眠，可以在中断上下文用，适合极短临界区、多核同步。
互斥量：睡眠等待，不能在中断里用，适合可能阻塞的操作。
中断和进程都会访问同一数据时，用 spin_lock_irqsave：既防多核并发，又关本地中断防重入。
单核上 spin_lock 实际退化成关抢占，不是真自旋。`,
    follow: ['spin_lock 和 spin_lock_irqsave 差什么？', 'copy_to_user 能在自旋锁里调用吗？', '为什么中断里不能睡眠？'],
    bonus: '能说出「copy_to_user 可能触发缺页而睡眠，所以不能在自旋锁和中断里调用」。',
  },
  {
    id: 'linux-06',
    role: 'linux',
    topic: '调试',
    level: 3,
    q: '内核 oops 了，你怎么定位到代码行？',
    a: `1. 完整保存 oops 输出，重点看 PC、LR、Call Trace、Modules linked in
2. 确定出错的是内核还是某个模块
3. 用 addr2line -e vmlinux -f -i <地址> 反查源码行
4. 没有 vmlinux 时用 System.map 找最近符号，再结合源码推断
5. 判断类型：空指针、野指针、越界、use-after-free
平时要打开 CONFIG_DEBUG_INFO 并保存带符号的内核。`,
    follow: ['KASAN 能帮什么忙？', '没有符号表怎么办？', '怎么判断是 use-after-free？'],
    bonus: '能说出「oops 之后内核可能已经不可信，要先保存现场再重启」，而不是直接重启。',
  },
  {
    id: 'linux-07',
    role: 'linux',
    topic: 'BSP',
    level: 2,
    q: '板子上电到内核启动，中间发生了什么？',
    a: `1. 片内 BootROM 根据启动引脚选择介质，加载 SPL / 一级引导
2. SPL 初始化 DDR、时钟，加载完整 U-Boot 到内存
3. U-Boot 初始化串口、网口，读环境变量，加载内核镜像和设备树到内存
4. 传参（bootargs）并跳转到内核入口
5. 内核解压、建立页表、初始化内存管理
6. 解析设备树、初始化各子系统、挂载根文件系统
7. 启动 init 进程，进入用户态`,
    follow: ['bootargs 里常配什么？', 'SPL 为什么必须存在？', '内核卡在某一步怎么定位？'],
    bonus: '能说出「earlycon 和 initcall_debug 是查启动卡死最直接的两个手段」。',
  },
  {
    id: 'linux-08',
    role: 'linux',
    topic: 'BSP',
    level: 2,
    q: '交叉编译出来的程序在板子上跑不起来，提示 No such file or directory。',
    a: `这个报错九成不是「文件不存在」，而是「动态链接器不存在」。
排查：
1. file 看架构对不对（ARM / AArch64）
2. readelf -l 看 interpreter 路径，板子上有没有这个 ld-linux
3. ldd 看依赖库是否齐全、版本是否匹配
4. 检查 sysroot 是否和目标机根文件系统一致
5. 静态链接或把库一起部署过去验证`,
    follow: ['sysroot 是什么？', '动态库版本不匹配怎么处理？', '静态链接有什么代价？'],
    bonus: '能说出「No such file or directory 指向的是 ELF interpreter，不是可执行文件本身」，这是最经典的误导性报错。',
  },
  {
    id: 'shared-01',
    role: 'shared',
    topic: 'C 语言',
    level: 3,
    q: 'volatile 的作用是什么？什么时候必须用？',
    a: `告诉编译器这个变量可能被程序之外的东西改变，每次访问都要真正读内存，不能缓存到寄存器、不能优化掉、不能重排相关访问。
必须用的场景：
1. 中断和主循环共享的标志
2. 硬件寄存器映射的地址
3. 多线程共享但用原子/锁保护的变量（配合使用，volatile 本身不保证原子性）
不能说「volatile 能解决并发」，它不提供原子性和内存序。`,
    follow: ['volatile 能替代锁吗？', 'const volatile 什么场景？', '编译器可能怎么优化掉它？'],
    bonus: '能说出「volatile 保证的是可见性，不是原子性」，这是最常见的错误认知。',
  },
  {
    id: 'shared-02',
    role: 'shared',
    topic: 'C 语言',
    level: 3,
    q: '结构体对齐规则是什么？怎么减小体积？',
    a: `规则：每个成员相对结构体起始地址的偏移，必须是该成员大小的整数倍（或编译器指定的对齐值）；结构体总大小要是最大成员对齐值的整数倍。
减小体积：把成员按大小从大到小排列，减少填充；必要时用 #pragma pack(1)，但会带来非对齐访问性能损失，某些架构上直接触发异常。
位域可以进一步压缩，但跨编译器布局不保证一致，不适合做通信协议。`,
    follow: ['为什么要对齐？', 'pack(1) 的代价？', '位域能用来解析协议吗？'],
    bonus: '能说出「对齐是为了单次总线访问完成读写」，非对齐访问在 Cortex-M0 上会直接 HardFault。',
  },
  {
    id: 'shared-03',
    role: 'shared',
    topic: 'C 语言',
    level: 3,
    q: '手写一个环形缓冲区，说明满和空怎么区分。',
    a: `关键是用 head/tail 加一个 size 计数，或者留一个空位。
留空位法：head == tail 表示空，(head + 1) % N == tail 表示满，牺牲一个槽位换取无锁判断。
计数法：额外维护 count，读写都可判断，适合单生产者单消费者。
单生产者单消费者时，head 只由写方改、tail 只由读方改，配合内存屏障可以做到无锁。`,
    follow: ['多生产者怎么办？', '为什么需要内存屏障？', '缓冲区满了丢新数据还是丢旧数据？'],
    bonus: '能说出「丢新还是丢旧取决于业务：传感器数据丢旧、命令丢新」。',
  },
  {
    id: 'shared-04',
    role: 'shared',
    topic: 'C 语言',
    level: 3,
    q: '从 .c 到可执行文件，中间经历了什么？',
    a: `四步：
1. 预处理：展开宏、包含头文件、条件编译 → .i
2. 编译：词法/语法/语义分析，生成汇编 → .s
3. 汇编：汇编器翻译成机器码，生成可重定位目标文件 → .o
4. 链接：合并段、符号解析、重定位，生成可执行文件
链接阶段常见错误：undefined reference（只声明没定义）、multiple definition（头文件里定义了变量）。`,
    follow: ['undefined reference 怎么查？', '静态库和动态库链接顺序有影响吗？', 'map 文件看什么？'],
    bonus: '能说出「静态库要放在依赖它的目标文件后面，否则链接器不会回头再找」。',
  },
  {
    id: 'shared-05',
    role: 'shared',
    topic: '调试',
    level: 3,
    q: '设备偶发死机，你怎么定位？',
    a: `先分类，再取证：
1. 复位类：读复位原因寄存器，看是看门狗、掉电还是 HardFault
2. 异常类：抓 HardFault 现场（LR、PC、PSP），反查 map 文件
3. 内存类：查栈水位、堆剩余趋势、越界写
4. 并发类：查临界区、共享变量保护、中断嵌套
5. 硬件类：查电源纹波、时钟、复位脚干扰
手段：错误日志存 Flash、看门狗复位前保存现场、长时间压测复现。`,
    follow: ['HardFault 怎么反查？', '没有日志怎么办？', '怎么证明修好了？'],
    bonus: '能说出「先加现场保存再谈修复」，没有现场的死机只能靠猜。',
  },
  {
    id: 'shared-06',
    role: 'shared',
    topic: '项目',
    level: 2,
    q: '讲一个你做过的最难的项目，难点在哪？',
    a: `四段式回答：
1. 背景与约束（规模、时间、资源限制）
2. 我负责的部分（明确边界，别把团队成果说成自己的）
3. 一个具体难点：现象 → 排查过程 → 候选方案 → 为什么选这个
4. 量化结果（误差、耗时、成功率、功耗）
难点要选「别人也会遇到」的，不要选「只有我这块板子坏了」。`,
    follow: ['如果重做一次会怎么改？', '这个方案有什么代价？', '你怎么验证的？'],
    bonus: '能主动说出方案的代价和遗留问题，比只讲成功更有说服力。',
  },
  {
    id: 'shared-07',
    role: 'shared',
    topic: '项目',
    level: 2,
    q: '你的项目指标是怎么测的？',
    a: `说清三件事：测量工具、测量方法、样本量。
例：稳态误差用编码器 1ms 采样、上位机记录 60 秒、去掉启动段后取均方根；超调量取阶跃响应的峰值与目标值之差。
如果指标是估的，就直说「这是估算，实际没有精确测」，比编一个数字安全得多。`,
    follow: ['为什么取 60 秒？', '测量本身有误差吗？', '怎么排除人为因素？'],
    bonus: '能说出「指标的可信度取决于测量方法」，并主动指出自己测量的局限。',
  },
  {
    id: 'shared-08',
    role: 'shared',
    topic: '开放题',
    level: 1,
    q: '如果让你把一个现有产品的功耗降低一半，你会怎么做？',
    a: `先测量再优化，不要先改代码。
1. 建立功耗预算表：各模块、各状态的电流 × 占空比
2. 找最大的那一项，通常是无线发射、屏幕、常开传感器
3. 三个方向：降低占空比（采样更少）、缩短唤醒时间（更快进休眠）、降低静态电流（关外设、换器件）
4. 每次只改一处，实测验证，记录数据
5. 最后算平均电流和电池寿命，和预期对比`,
    follow: ['怎么算电池寿命？', '唤醒时间怎么优化？', '哪些优化会牺牲功能？'],
    bonus: '能说出「功耗优化是预算管理，不是玄学」，并给出「测量 → 定位 → 单变量验证」的闭环。',
  },
]
