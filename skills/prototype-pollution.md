---
name: prototype-pollution
description: "客户端与服务端原型污染盲区提醒（绕过过滤、浏览器 API gadget、服务端无害差分探测与 Node.js 利用面）"
---

# 原型污染（Prototype Pollution）盲区提醒

- **入口与过滤绕过**：在查询串、URL Fragment 与 JSON 对象合并接口中尝试 `__proto__[k]=v` 与 `__proto__.k=v` 互换；若服务端过滤 `__proto__` 或开启 `--disable-proto`，改用 `constructor.prototype` 或双写（`__pro__proto__to__`）绕过非递归清洗。
- **客户端 Gadget 与浏览器 API 盲区**：排查前端脚本或第三方库读取的未定义配置属性流向 `script.src`/`innerHTML`/`eval`；留意浏览器原生 API 选项对象继承——`fetch()` 未定义 `headers`/`body` 时会继承原型属性，`Object.defineProperty()` 防御描述符若未显式设 `value`，污染 `Object.prototype.value` 可直接绕过。
- **服务端无害探测（严禁盲测致 DoS）**：Node.js 服务端原型污染持久留存且易致服务异常；优先观察 `POST`/`PUT` JSON 更新接口是否因 `for...in` 反射出注入的测试属性，无反射时改用无害配置差分确认：
  - **状态码覆盖**：触发报错接口并污染 `status` 为 `400~599` 间的冷门状态码观察是否被覆盖；
  - **JSON 缩进覆盖**：污染 Express `json spaces` 后查看原始响应（Raw）是否出现对应空格缩进；
  - **字符集覆盖**：污染 `content-type` 为 `application/json; charset=utf-7`，发送 UTF-7 编码字符串核查响应是否被解码。
- **服务端高危影响面**：确认服务端污染后，核查用户对象属性继承（如 `isAdmin` 提权）以及后台子进程调用（`child_process` 的 `execArgv`、`shell`/`input` 或 `NODE_OPTIONS` 继承）。

