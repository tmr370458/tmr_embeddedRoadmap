---
title: 13. Python 上位机最小工程
description: "Python 上位机最小工程：实时波形、参数下发、CSV 记录，20 分钟内跑通调参回路。"
type: module
tags: [上位机, Python]
---
# 13. Python 上位机最小工程

目标：**20 分钟内看到波形、能改参数、能存 CSV**。不写框架，不搞花哨 UI。

协议与 [串口帧协议](./uart) 完全一致，两边用同一份定义。

## 环境

```bash
python -m pip install pyserial pyqtgraph numpy PyQt5
python host.py --port COM5 --baud 115200
```

Linux / macOS 端口换成 `/dev/ttyUSB0`、`/dev/tty.usbserial-*`。

## 完整脚本

```python
import argparse, csv, struct, sys, time
from collections import deque

import numpy as np
import pyqtgraph as pg
import serial
from PyQt5 import QtCore, QtWidgets

FRAME_MAX = 32


def crc16(data: bytes) -> int:
    crc = 0xFFFF
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return crc


def build_frame(seq: int, msg_type: int, payload: bytes = b"") -> bytes:
    body = bytes([seq & 0xFF, msg_type]) + payload
    head = b"\xAA\x55" + bytes([len(body)])
    crc = crc16(head[2:] + body)
    return head + body + struct.pack("<H", crc)


class Parser:
    """与固件逐字节状态机一一对应"""

    def __init__(self):
        self.buf = bytearray()

    def feed(self, data: bytes):
        out = []
        for b in data:
            self.buf.append(b)
            while True:
                if len(self.buf) < 3:
                    break
                if self.buf[0] != 0xAA or self.buf[1] != 0x55:
                    del self.buf[0]
                    continue
                length = self.buf[2]
                if length < 3 or length > FRAME_MAX - 4:
                    del self.buf[0]
                    continue
                total = 3 + length + 2
                if len(self.buf) < total:
                    break
                body = bytes(self.buf[3:3 + length])
                crc = struct.unpack("<H", bytes(self.buf[3 + length:total]))[0]
                if crc == crc16(bytes(self.buf[2:3 + length])):
                    out.append((body[0], body[1], body[2:]))
                    del self.buf[:total]
                else:
                    del self.buf[0]          # 坏帧只丢 1 字节，重新同步
        return out


class SerialThread(QtCore.QThread):
    frames = QtCore.pyqtSignal(object)
    error = QtCore.pyqtSignal(str)

    def __init__(self, port, baud):
        super().__init__()
        self.port, self.baud = port, baud
        self.ser = None
        self.running = True

    def run(self):
        try:
            self.ser = serial.Serial(self.port, self.baud, timeout=0.05)
        except Exception as e:
            self.error.emit(str(e))
            return
        parser = Parser()
        while self.running:
            data = self.ser.read(256)
            if data:
                for f in parser.feed(data):
                    self.frames.emit(f)

    def send(self, msg_type, payload=b""):
        if self.ser and self.ser.is_open:
            self.ser.write(build_frame(int(time.time() * 10) & 0xFF, msg_type, payload))

    def stop(self):
        self.running = False
        self.wait(500)


class Window(QtWidgets.QMainWindow):
    def __init__(self, port, baud, csv_path):
        super().__init__()
        self.setWindowTitle(f"电赛波形 · {port} @ {baud}")
        self.resize(1000, 560)

        self.plot = pg.PlotWidget()
        self.plot.addLegend()
        self.plot.showGrid(x=True, y=True, alpha=0.3)
        self.plot.setLabel("left", "value")
        self.plot.setLabel("bottom", "samples")
        self.curves = [
            self.plot.plot(pen=pg.mkPen(c, width=2), name=n)
            for c, n in [("#e5484d", "target"), ("#30a46c", "actual"), ("#3e63dd", "output")]
        ]
        self.data = [deque(maxlen=2000) for _ in range(3)]

        self.status = QtWidgets.QLabel("waiting...")
        self.cmd = QtWidgets.QLineEdit()
        self.cmd.setPlaceholderText('命令，例如  P 1.2   （回车发送）')
        self.cmd.returnPressed.connect(self.send_cmd)

        bottom = QtWidgets.QHBoxLayout()
        bottom.addWidget(self.status, 1)
        bottom.addWidget(self.cmd, 2)

        central = QtWidgets.QWidget()
        layout = QtWidgets.QVBoxLayout(central)
        layout.addWidget(self.plot, 1)
        layout.addLayout(bottom)
        self.setCentralWidget(central)

        self.csv = open(csv_path, "w", newline="", encoding="utf-8")
        self.writer = csv.writer(self.csv)
        self.writer.writerow(["t", "target", "actual", "output"])
        self.t0 = time.time()
        self.expected_seq = None
        self.lost = 0
        self.count = 0
        self.last_calc = time.time()

        self.thread = SerialThread(port, baud)
        self.thread.frames.connect(self.on_frame)
        self.thread.error.connect(lambda e: self.status.setText("串口错误: " + e))
        self.thread.start()

        self.timer = QtCore.QTimer(self)
        self.timer.timeout.connect(self.redraw)
        self.timer.start(33)          # 30fps 刷新

    def on_frame(self, frame):
        seq, msg_type, payload = frame
        if self.expected_seq is not None:
            gap = (seq - self.expected_seq) & 0xFF
            if gap != 1:
                self.lost += gap - 1
        self.expected_seq = seq

        if msg_type == 0x01 and len(payload) >= 12:
            t, a, o = struct.unpack("<fff", payload[:12])
            for q, v in zip(self.data, (t, a, o)):
                q.append(v)
            self.writer.writerow([f"{time.time() - self.t0:.3f}", f"{t:.3f}", f"{a:.3f}", f"{o:.3f}"])
            self.count += 1

    def redraw(self):
        for curve, q in zip(self.curves, self.data):
            if q:
                curve.setData(np.fromiter(q, float))
        now = time.time()
        if now - self.last_calc > 0.5:
            fps = self.count / (now - self.last_calc)
            self.status.setText(f"{fps:5.1f} fps   丢包 {self.lost}")
            self.count = 0
            self.last_calc = now

    def send_cmd(self):
        text = self.cmd.text().strip()
        if text:
            self.thread.send(0x02, text.encode())
            self.cmd.clear()

    def closeEvent(self, e):
        self.csv.close()
        self.thread.stop()
        super().closeEvent(e)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", required=True)
    ap.add_argument("--baud", type=int, default=115200)
    ap.add_argument("--csv", default="telemetry.csv")
    args = ap.parse_args()

    app = QtWidgets.QApplication(sys.argv)
    win = Window(args.port, args.baud, args.csv)
    win.show()
    sys.exit(app.exec_())


if __name__ == "__main__":
    main()
```

## 固件端要配合的三件事

1. 遥测帧：`TYPE=0x01`，payload 是 3 个 `float`（target/actual/output），小端
2. 参数帧：`TYPE=0x02`，payload 是 ASCII 命令，按空格分隔
3. 100Hz 上报，DMA 发送，不要阻塞控制环

```c
void on_frame(const uint8_t *body)      /* body[0]=SEQ, body[1]=TYPE */
{
    if (body[1] == 0x02) {
        char cmd[32] = {0};
        memcpy(cmd, &body[2], 24);
        cmd_handle(cmd);                /* 复用 debug 页的文本解析 */
    }
}
```

## 没有 pyqtgraph 的退路

只装 `pyserial` + `matplotlib`，把 `redraw` 换成 `FuncAnimation`，刷新降到 10fps。**先能看，再求流畅**。

更省事的方案：直接发 VOFA+ 的 JustFloat 帧，用现成上位机。**但比赛现场装不了软件时，自己这份脚本最可靠。**

## 最小验证方法

1. 固件发固定序列 `0, 0.5, 1.0 ...`，曲线应是直线
2. 拔掉串口，界面不应卡死（线程超时 50ms）
3. 发送 `P 1.2`，固件回显 `OK P=1.200`
4. 跑 10 分钟，CSV 行数与固件发送计数一致
5. 故意改错波特率，界面应显示乱码/无数据，而不是崩溃

## 常见错误与排查

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 打开串口失败 | 端口被串口助手占用 | 关掉其他软件 |
| 波形不刷新 | 数据没进队列 / 定时器没启 | 打印 `count` |
| 波形阶梯状 | 上报频率低于刷新率 | 提高上报频率或降刷新 |
| 曲线越来越慢 | 每帧重建数组 | 用 deque + `np.fromiter` |
| 丢包数暴涨 | 波特率不够 / 阻塞发送 | 升波特率，改 DMA |
| 关窗口卡住 | 线程未退出 | `stop()` 里 `wait()` |
| CSV 中文乱码 | Excel 默认 GBK | 用 `utf-8-sig` 或直接文本打开 |

## 在真题里怎么用

模块页只保证「代码能跑、参数能调」。真实题目里还要处理标定、机械误差和多模块耦合，看这几页补上那部分：

- [2017](../cases/2017) — 双环调参时同时看目标、实测、输出三条曲线
- [2023](../cases/2023) — 云台跟随误差的实时波形
