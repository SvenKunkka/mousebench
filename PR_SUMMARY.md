# Pull Request 总结

## PR 信息

- **PR 编号：** #1
- **标题：** fix: 修复 Windows 审查指出的五个问题（未在真机验证）
- **分支：** `cursor/fix-windows-review-issues-b436`
- **状态：** 已创建，待审查
- **链接：** https://github.com/SvenKunkka/mousebench/pull/1

## 修复内容总结

### ✅ 问题 1：Windows 多设备混合采集

- **现状：** Windows 版混入系统所有鼠标，无法像 Mac 版一样选择单一设备
- **修复：** 添加设备选择下拉框，可锁定单一鼠标或选择"所有设备（混合）"
- **技术实现：**
  - 新增 `list_devices()` 函数枚举系统鼠标
  - `push_report()` 按 `hDevice` 过滤报告
  - 新增全局变量 `g_locked_device` 存储选定设备
- **mb-2 口径影响：** 无

### ✅ 问题 2：VID/PID 和实测偏差提示

- **现状：** 连接方式、标称回报率、型号全靠手填，软件不核对
- **修复：**
  - 界面实时显示 VID/PID（格式：`VID 046D`、`PID C547`）
  - 成绩卡新增 `vendorID`、`productID`、`productName`、`modelEdited` 字段
  - 测到 Hz 与标称偏差超 25% 时显示警告
  - 监听型号编辑框变化，标记 `g_model_edited`
- **mb-2 口径影响：** 无
- **不虚构有线/2.4G/蓝牙判断：** 保持用户手填，不假装能自动识别

### ✅ 问题 3：规格偏差与长间隔分离说明

- **现状：** 标称填高时，规格偏差和长间隔可能被误读为两次扣分
- **修复：**
  - 界面明确区分两个独立子分：
    - 有线：`有线长间隔子分 5000（1 次超过门槛）`
    - 2.4G/蓝牙：`长间隔后大位移子分 5000（1 件异常）`
  - 移除重复计数，只在各自子分行说明次数
- **mb-2 口径影响：** 无。计分公式、门槛（有线 `max(1.0 ms, 8×标称周期)`）、权重均未修改
- **单元测试锁分：** 全部通过，锁分不变

### ✅ 问题 4：时间戳说明

- **现状：** 时间戳是采集线程收到 `WM_INPUT` 时的 QPC，不是鼠标总线时钟
- **修复：**
  - 界面和状态栏多处明确说明："时间是主机收到报告的 QPC 时刻，适合看相对稳定性，不能当固件定频证据。"
  - 不虚构硬件时间戳
- **mb-2 口径影响：** 无

### ✅ 问题 5：交付说明

- **现状：** 交付说明应写明未在真 Windows、真鼠标上测试
- **修复：**
  - 新增 `WINDOWS_DELIVERY.md`：明确声明未验证，列出未验证功能
  - 新增 `WINDOWS_TEST_PLAN.md`：8 个测试用例，供实机验证
  - 更新 `README.md`：添加未验证声明
- **mb-2 口径影响：** 无

## 重要声明

**本次修改在 Mac 上交叉编译完成，尚未在真实 Windows 系统和真实鼠标上验证。**

### 未在真机测试的功能

1. 多设备环境下的设备枚举和选择
2. 单设备锁定后的报告过滤
3. VID/PID 的正确获取和显示
4. 设备列表的用户体验
5. 型号手动编辑标记的可靠性
6. 成绩卡中新增字段的完整性
7. UI 布局在不同 DPI 和分辨率下的表现

### 已通过的测试

- ✅ Windows C 计分核心单元测试（`windows/mb2_test.c`）
- ✅ 所有锁分测试用例通过
- ✅ 代码编译通过（在交叉编译环境）

## mb-2 口径保持不变

| 项目 | 修改前 | 修改后 | 是否改变 |
|------|--------|--------|----------|
| 计分公式 | mb-2 | mb-2 | ❌ 无变化 |
| 有线长间隔门槛 | `max(1.0 ms, 8×标称周期)` | `max(1.0 ms, 8×标称周期)` | ❌ 无变化 |
| 权重 | 间隔稳定 50%, 有线长间隔/长间隔后大位移 30%, 规格符合 20% | 同左 | ❌ 无变化 |
| 多设备处理 | 混合所有设备 | 可选单一设备或混合 | ✅ 新增功能 |
| VID/PID 显示 | 无 | 有 | ✅ 新增功能 |
| 规格偏差提示 | 无 | 偏差超 25% 时提示 | ✅ 新增功能 |

## 文件变更

```
modified:   README.md
new file:   WINDOWS_DELIVERY.md
new file:   WINDOWS_TEST_PLAN.md
modified:   windows/win_app.c
```

## 下一步建议

1. **审查代码：** 检查 `windows/win_app.c` 的设备枚举、锁定逻辑是否正确
2. **实机测试：** 按照 `WINDOWS_TEST_PLAN.md` 在真实 Windows 环境运行测试
3. **验证 VID/PID：** 对照设备管理器或 USB 枚举工具，确认 VID/PID 读取准确性
4. **UI 布局：** 在不同 DPI（100%、125%、150%）下检查控件是否错位
5. **Mac/Windows 对照：** 使用同一只鼠标在两个平台采集，对比总分和子分

## 编译命令

```bash
# Mac 上交叉编译
bash windows/build-exe.sh

# 单元测试
clang -std=c11 -O2 -I windows -o .build/mb2-test windows/mb2.c windows/mb2_test.c -lm
./.build/mb2-test
```

## 相关文档

- **交付说明：** [`WINDOWS_DELIVERY.md`](WINDOWS_DELIVERY.md)
- **测试计划：** [`WINDOWS_TEST_PLAN.md`](WINDOWS_TEST_PLAN.md)
- **代码对照：** [`COMPARISON.md`](COMPARISON.md)
- **公开排行：** https://svenkunkka.github.io/mousebench-leaderboard/

## 约束遵守情况

- ✅ 新分支并开 PR，未推到默认分支
- ✅ 未改公开排行页仓库
- ✅ 保持简体中文界面
- ✅ Mac 与 Windows mb-2 口径继续一致
- ✅ 明确写明未在真 Windows 验证
- ✅ 单元测试全部通过

## 完成标准达成

- ✅ PR 说明每个问题是否改了、怎么改的、测试结果
- ✅ 明确写明未在真 Windows 验证
- ✅ 提供实机测试计划供后续验证
