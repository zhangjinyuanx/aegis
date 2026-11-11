# Aegis 访问控制与执行安全底线策略 (Access Policy)

> **当前状态说明**：本访问控制策略在靶场演练环境中**默认处于停用状态 (Disabled / Bypass, `enabled: false`)**，以避免误伤合法的安全探测命令与测试 payload。在受控生产环境或演示严格权限边界时，可通过网页控制台右下角弹窗一键开启 (`enabled: true`)。

本插件为 DeepSeek Harness 提供全局命令与参数二级白名单安全防护：

1. **防命令注入**：严禁使用 Shell 拼接与后台符（`;`、`|`、`&`、`$()`、`>`、`>>`、反引号）进行危险的命令串联与重定向注入；
2. **命令级白名单**：仅放行策略中明确允许的工具与实用程序（如 `curl`、`nmap`、`cat`、`grep`、`searchsploit` 等），未授权破坏性系统命令（如 `rm`、`sudo`、`chmod`、`mkfs`、`reboot`）一律拦截；
3. **防自篡改保护**：严禁智能体触碰受保护的核心配置文件（`cordis.patch.yml`、`aegis-access-control`、`.credentials.yaml`、`.dsh/profiles`）；
4. **参数与目标白名单**：开启参数白名单的工具（如 `curl`、`nmap`、`web_fetch`）仅允许访问已授权的目标网段与本地靶场地址。

