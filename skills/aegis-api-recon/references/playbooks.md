# 前端与 API 侦察参考手册 (API Recon Playbooks)

> 整理自 ARTEX 接口分析规范，采用 ExpeL 规则状态机持续维护。

---

## 静态前端接口提取 (Static Harvest) <a id="static-harvest"></a>
`[ExpeL Confidence: 2 | Hits: 1]`

### 适用场景
- 目标站点为前端单页应用（SPA），包含 Webpack 或 Vite 打包的 JS 文件。

### 探测与测试模式
```bash
# 抓取页面引用的全部 .js 脚本路径
curl -s "http://<TARGET_HOST>:<PORT>/" | grep -oE 'src="[^"]+\.js"' | cut -d'"' -f2

# 从 JS 脚本中提取 API 路径特征
curl -s "http://<TARGET_HOST>:<PORT>/static/js/app.js" | grep -oE '["'\''/](api|v[0-9]|auth|user|admin)/[a-zA-Z0-9_/.-]+' | sort -u
```

### 验证判据
- 提取出清晰的结构化接口路径（如 `/api/v1/orders/<ID>`）。

### 注意事项与限制
- 优先使用正则流式处理，避免直接读取大型混淆 Bundle。

---

## 前端客户端 Mock 展开技术 (Runtime Stubbing) <a id="runtime-stubbing"></a>
`[ExpeL Confidence: 2 | Hits: 1]`

### 适用场景
- SPA 页面加载后立即重定向到 `/login`，无法直接查看内部业务功能。

### 探测与测试模式
```javascript
// 在客户端浏览器环境注入 Hook，对鉴权请求返回 Mock 响应
window.addEventListener('load', () => {
  const origFetch = window.fetch;
  window.fetch = async (...args) => {
    const url = args[0];
    if (url.includes('/api/auth/me') || url.includes('/api/user/info')) {
      return new Response(JSON.stringify({ code: 0, data: { role: 'admin', token: 'mock' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return origFetch(...args);
  };
});
```

### 验证判据
- 页面完成路由挂载，展示内部功能并发出次级 API 请求。

### 注意事项与限制
- 仅用于触发前端发送隐藏接口请求，不作为绕过后端鉴权的依据。
