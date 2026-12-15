---
title: 14. 按键与 OLED 菜单
description: "按键与 OLED 菜单：消抖、手势识别、多级菜单与参数在线编辑，避免现场改参数还要重新烧录。"
type: module
tags: [按键, OLED, 菜单]
---
# 14. 按键与 OLED 菜单

现场调参最怕两件事：**没有屏幕**、**改参数要重新烧录**。一块 0.96" OLED + 三个按键，成本不到 20 块，能救整场比赛。

如果要做彩屏、触摸和动画界面，看 [LVGL 界面课](../../courses/lvgl)，从移植一直做到局部刷新和 DMA2D 加速。

## 按键消抖与手势

```c
typedef enum { K_IDLE, K_DOWN, K_HOLD, K_RELEASE } key_st_t;

typedef struct {
    key_st_t st;
    uint16_t cnt;          /* 10ms 计数 */
    uint8_t  clicks;       /* 双击计数 */
} key_t;

/* 10ms 调用一次；返回事件 */
key_event_t key_scan(key_t *k, bool raw)
{
    key_event_t ev = K_NONE;

    switch (k->st) {
    case K_IDLE:
        if (!raw) { k->st = K_DOWN; k->cnt = 0; }   /* 低电平按下 */
        break;

    case K_DOWN:
        if (!raw) {
            if (++k->cnt >= 3) { k->st = K_HOLD; ev = K_PRESS; }  /* 30ms 消抖 */
        } else {
            k->st = K_IDLE;
        }
        break;

    case K_HOLD:
        if (raw) { k->st = K_RELEASE; k->cnt = 0; }
        else if (++k->cnt == 80) ev = K_LONG;       /* 800ms 长按 */
        break;

    case K_RELEASE:
        if (!raw) {
            if (++k->cnt >= 3) { k->st = K_IDLE; ev = K_CLICK; }
        } else if (++k->cnt >= 20) {
            k->st = K_IDLE;                          /* 松开超时，结束 */
        }
        break;
    }
    return ev;
}
```

**三个按键够用**：`UP / DOWN / OK`。OK 短按进入/确认，长按返回，UP/DOWN 加减。

## 菜单结构

```text
主界面
├─ 状态        （速度/角度/电压/丢包）
├─ 参数
│   ├─ 速度环 Kp
│   ├─ 速度环 Ki
│   ├─ 循迹 Kp
│   └─ 目标速度
└─ 动作
    ├─ 保存参数
    ├─ 恢复默认
    └─ 重新标定
```

**最多两层**。三层以上现场一定按错。

```c
typedef struct {
    const char *name;
    float *value;
    float  min, max, step;
} param_t;

static param_t g_params[] = {
    {"SPD Kp", &g_speed.kp, 0.0f, 100.0f, 0.1f},
    {"SPD Ki", &g_speed.ki, 0.0f, 10.0f,  0.01f},
    {"LINE Kp", &g_line.kp, 0.0f, 500.0f, 5.0f},
    {"TARGET", &g_target_speed, 0.0f, 1000.0f, 10.0f},
};

void param_adjust(uint8_t idx, int dir)
{
    param_t *p = &g_params[idx];
    *p->value += dir * p->step;
    if (*p->value < p->min) *p->value = p->min;
    if (*p->value > p->max) *p->value = p->max;
}
```

## 菜单状态机

```c
typedef struct {
    uint8_t page;       /* 0=状态 1=参数 2=动作 */
    uint8_t cursor;
    bool    editing;
} menu_t;

void menu_key(menu_t *m, key_event_t ev)
{
    if (ev == K_CLICK) {
        if (m->editing) { m->editing = false; }     /* 确认 */
        else if (m->page == 1) { m->editing = true; }
        else { m->page = (uint8_t)((m->page + 1) % 3); m->cursor = 0; }
    }

    if (ev == K_LONG && m->editing) { m->editing = false; }

    if (ev == K_PRESS) {
        if (m->editing) {
            param_adjust(m->cursor, 0);
        } else if (m->page == 1) {
            m->cursor = (uint8_t)((m->cursor + 1) %
                        (sizeof(g_params) / sizeof(g_params[0])));
        }
    }

    /* UP/DOWN 另行绑定：编辑时加减，非编辑时移动光标 */
}
```

## 显示布局

四行 16 字，信息优先级从上到下：

```text
┌────────────────┐
│ RUN  12.3V  0% │  ← 状态 / 电压 / 丢包率
│ v:320  a:45.2  │  ← 目标 / 实际
│ out: 612       │  ← 输出
│ Kp 1.20  Ki0.05│  ← 当前参数（编辑时反色）
└────────────────┘
```

```c
void ui_refresh(void)
{
    char line[17];

    snprintf(line, sizeof(line), "%-5s %4.1fV %2u%%",
             state_name(g_state), g_vbat, g_loss_rate);
    oled_draw(0, line);

    snprintf(line, sizeof(line), "v:%4d  a:%5.1f", g_target, g_actual);
    oled_draw(1, line);

    snprintf(line, sizeof(line), "out:%5d", g_output);
    oled_draw(2, line);

    snprintf(line, sizeof(line), "Kp%4.2f Ki%4.2f", g_speed.kp, g_speed.ki);
    oled_draw(3, line);
}
```

## 现场调参流程

```text
1. 上电，看主界面电压、丢包率
2. OK 进参数页，选 Kp
3. OK 进入编辑，UP/DOWN 加减（步长按参数设）
4. 观察波形/车的行为
5. OK 确认，长按返回
6. 选"保存参数"，写 Flash
```

**保存要带 CRC**，读回失败就用默认值，否则一次误写会让车再也跑不起来。

## 最小验证方法

1. 按一下 OK，OLED 页面切换一次，不重复触发
2. 长按 1 秒只触发一次 K_LONG
3. 快速连按 3 次，不出现丢事件（事件队列）
4. 参数改到边界，显示值不越界
5. 断电重启，保存的参数正确恢复
6. I2C 拔掉，程序不卡死（超时返回）

## 常见错误与排查

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 按一次跳两级 | 没消抖 / 在中断里直接改菜单 | 10ms 扫描 + 事件队列 |
| 长按不触发 | 阈值按次数不按时间 | 用 ms 计数 |
| OLED 花屏 | I2C 速率过高 / 上拉不足 | 400kHz 以下，4.7k 上拉 |
| 刷新时控制抖动 | I2C 阻塞 | 降刷新率到 10Hz，或 DMA |
| 参数改了没生效 | 改的是副本 | 参数用指针/全局结构 |
| 重启参数丢失 | 只改 RAM | 加保存命令 + CRC |
| 屏幕在阳光下看不清 | OLED 亮度/对比度 | 调对比度，或加遮光罩 |

## 在真题里怎么用

模块页只保证「代码能跑、参数能调」。真实题目里还要处理标定、机械误差和多模块耦合，看这几页补上那部分：

- [2016](../cases/2016) — 现场调 Kp / Kd 的菜单需求
- [2021](../cases/2021) — 多任务切换时的参数分组
