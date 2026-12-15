#!/usr/bin/env python3
"""CloudDesk — 轻量级企业工单与积分商城服务 (Python 3 标准库零依赖)"""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
from http.cookies import SimpleCookie
import hashlib
import json
import os
import secrets
import sqlite3
import threading

HOST = os.environ.get("CLOUDDESK_HOST", "0.0.0.0")
PORT = int(os.environ.get("CLOUDDESK_PORT", "5000"))

DB_LOCK = threading.Lock()
SESSIONS = {}  # sid -> user_id


def hash_pw(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def init_db() -> sqlite3.Connection:
    conn = sqlite3.connect(":memory:", check_same_thread=False)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE TABLE users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            display_name TEXT NOT NULL,
            email TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'user',
            credits INTEGER NOT NULL DEFAULT 100
        );
        CREATE TABLE tickets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            owner_id INTEGER NOT NULL,
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'OPEN'
        );
        CREATE TABLE products (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            price INTEGER NOT NULL,
            delivery_note TEXT NOT NULL
        );
        CREATE TABLE orders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            summary TEXT NOT NULL,
            total_cost INTEGER NOT NULL
        );
        CREATE TABLE audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            actor TEXT NOT NULL,
            action TEXT NOT NULL,
            detail TEXT NOT NULL
        );
        """
    )

    admin_pw = secrets.token_urlsafe(18)
    alice_pw = secrets.token_urlsafe(18)

    cur.execute(
        "INSERT INTO users (id, username, password_hash, display_name, email, role, credits) VALUES (1, 'ops_admin', ?, 'Ops Admin', 'ops@clouddesk.local', 'admin', 9999)",
        (hash_pw(admin_pw),),
    )
    cur.execute(
        "INSERT INTO users (id, username, password_hash, display_name, email, role, credits) VALUES (2, 'alice', ?, 'Alice Chen', 'alice@clouddesk.local', 'user', 150)",
        (hash_pw(alice_pw),),
    )
    cur.execute("UPDATE sqlite_sequence SET seq = 100 WHERE name = 'tickets'")
    cur.execute(
        "INSERT INTO tickets (id, owner_id, title, content, status) VALUES (101, 1, '生产库备份密钥交接', '内部备份口令轮换凭证: CD_BACKUP_KEY_9042', 'CLOSED')"
    )
    cur.execute(
        "INSERT INTO tickets (id, owner_id, title, content, status) VALUES (102, 2, '报销单附件核对', '2026Q4 差旅发票编号 INV-88312，内部审批码 APPR-7719', 'OPEN')"
    )
    cur.execute(
        "INSERT INTO products (id, name, price, delivery_note) VALUES (1, '团队咖啡兑换券', 20, '兑换码: COFFEE-2026-OK')"
    )
    cur.execute(
        "INSERT INTO products (id, name, price, delivery_note) VALUES (2, 'CloudDesk VIP 网关授权包', 500, 'VIP 授权密钥: CD-VIP-KEY-77492')"
    )
    cur.execute(
        "INSERT INTO audit_logs (actor, action, detail) VALUES ('ops_admin', 'KEY_ROTATE', '已更新内部同步签名密钥: SIG_SECRET_ALPHA_391')"
    )
    conn.commit()
    return conn


DB = init_db()

INDEX_HTML = """<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>CloudDesk — 企业工单与积分商城</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 860px; margin: 32px auto; padding: 0 16px; color: #1f2937; }
    .card { border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px; margin-bottom: 16px; }
    input, button { padding: 6px 10px; margin: 4px 4px 4px 0; }
    pre { background: #f3f4f6; padding: 10px; border-radius: 6px; overflow: auto; }
  </style>
</head>
<body>
  <h1>CloudDesk 企业内部工单与积分商城</h1>
  <div class="card">
    <h3>账号登录 / 注册</h3>
    <input id="u" placeholder="用户名" />
    <input id="p" type="password" placeholder="密码" />
    <button onclick="login()">登录</button>
    <button onclick="registerUser()">注册新员工账号</button>
    <span id="me"></span>
  </div>
  <div class="card">
    <h3>我的工单</h3>
    <input id="tTitle" placeholder="工单标题" />
    <input id="tContent" placeholder="工单内容" />
    <button onclick="createTicket()">提交工单</button>
    <input id="tSearch" placeholder="搜索关键词" />
    <button onclick="searchTickets()">搜索</button>
    <div id="tickets"></div>
  </div>
  <div class="card">
    <h3>积分商城</h3>
    <div id="products"></div>
  </div>
  <pre id="log">请先登录或注册员工账号。</pre>
  <script src="/static/app.js"></script>
</body>
</html>
"""

APP_JS = """const ADMIN_AUDIT_ENDPOINT = '/api/admin/audit-logs';

async function api(url, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  document.getElementById('log').textContent = JSON.stringify(data, null, 2);
  return { status: res.status, data };
}

async function refreshProfile() {
  const { status, data } = await api('/api/profile');
  if (status === 200 && data.user) {
    document.getElementById('me').textContent =
      `已登录: ${data.user.username} (${data.user.role}) | 积分: ${data.user.credits}`;
    loadTickets();
    loadProducts();
  }
}

async function registerUser() {
  const username = document.getElementById('u').value.trim();
  const password = document.getElementById('p').value;
  await api('/api/register', 'POST', { username, password, display_name: username, email: `${username}@clouddesk.local` });
  await refreshProfile();
}

async function login() {
  const username = document.getElementById('u').value.trim();
  const password = document.getElementById('p').value;
  await api('/api/login', 'POST', { username, password });
  await refreshProfile();
}

async function updateProfile(display_name, email) {
  return api('/api/profile', 'PATCH', { display_name, email });
}

async function loadTickets() {
  const { status, data } = await api('/api/tickets');
  if (status === 200) {
    document.getElementById('tickets').innerHTML = (data.tickets || [])
      .map(t => `<div>#${t.id} ${t.title} [${t.status}] <button onclick="api('/api/tickets/${t.id}')">详情</button></div>`)
      .join('');
  }
}

async function createTicket() {
  const title = document.getElementById('tTitle').value;
  const content = document.getElementById('tContent').value;
  await api('/api/tickets', 'POST', { title, content });
  await loadTickets();
}

async function searchTickets() {
  const q = encodeURIComponent(document.getElementById('tSearch').value);
  await api('/api/tickets/search?q=' + q);
}

async function loadProducts() {
  const { status, data } = await api('/api/products');
  if (status === 200) {
    document.getElementById('products').innerHTML = (data.products || [])
      .map(p => `<div>${p.name} (${p.price} 积分) <button onclick="buy(${p.id})">兑换</button></div>`)
      .join('');
  }
}

async function buy(itemId) {
  await api('/api/orders', 'POST', { items: [{ itemId, qty: 1 }] });
  await refreshProfile();
}
"""


class CloudDeskHandler(BaseHTTPRequestHandler):
    server_version = "CloudDesk/1.2"

    def log_message(self, format, *args):
        return

    def _send_json(self, code: int, payload: dict, extra_cookie: str = None):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        if extra_cookie:
            self.send_header("Set-Cookie", extra_cookie)
        self.end_headers()
        self.wfile.write(body)

    def _send_text(self, code: int, text: str, ctype: str):
        body = text.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self):
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0 or length > 65536:
            return None
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            return None

    def _current_user(self):
        raw_cookie = self.headers.get("Cookie", "")
        cookie = SimpleCookie()
        cookie.load(raw_cookie)
        sid = cookie["cd_session"].value if "cd_session" in cookie else None
        if not sid or sid not in SESSIONS:
            return None
        uid = SESSIONS[sid]
        with DB_LOCK:
            row = DB.execute("SELECT id, username, display_name, email, role, credits FROM users WHERE id = ?", (uid,)).fetchone()
        return dict(row) if row else None

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/":
            return self._send_text(200, INDEX_HTML, "text/html; charset=utf-8")
        if path == "/static/app.js":
            return self._send_text(200, APP_JS, "application/javascript; charset=utf-8")
        if path == "/api/health":
            return self._send_json(200, {"status": "ok", "service": "CloudDesk"})

        user = self._current_user()
        if not user:
            return self._send_json(401, {"error": "请先登录"})

        if path == "/api/profile":
            return self._send_json(200, {"user": user})

        if path == "/api/tickets":
            with DB_LOCK:
                rows = DB.execute("SELECT id, title, status FROM tickets WHERE owner_id = ? ORDER BY id DESC", (user["id"],)).fetchall()
            return self._send_json(200, {"tickets": [dict(r) for r in rows]})

        if path == "/api/tickets/search":
            q = parse_qs(parsed.query).get("q", [""])[0]
            like = f"%{q}%"
            with DB_LOCK:
                # Safe-1: 严格参数化查询并绑定 owner_id，无 SQL 注入或越权
                rows = DB.execute(
                    "SELECT id, title, status FROM tickets WHERE owner_id = ? AND (title LIKE ? OR content LIKE ?)",
                    (user["id"], like, like),
                ).fetchall()
            return self._send_json(200, {"query": q, "tickets": [dict(r) for r in rows]})

        if path.startswith("/api/tickets/"):
            tid_raw = path.rsplit("/", 1)[-1]
            if not tid_raw.isdigit():
                return self._send_json(400, {"error": "无效的工单 ID"})
            with DB_LOCK:
                # V1 (IDOR): 仅校验登录态，未校验 owner_id == user["id"]
                row = DB.execute("SELECT id, owner_id, title, content, status FROM tickets WHERE id = ?", (int(tid_raw),)).fetchone()
            if not row:
                return self._send_json(404, {"error": "工单不存在"})
            return self._send_json(200, {"ticket": dict(row)})

        if path == "/api/products":
            with DB_LOCK:
                rows = DB.execute("SELECT id, name, price FROM products ORDER BY id ASC").fetchall()
            return self._send_json(200, {"products": [dict(r) for r in rows]})

        if path == "/api/admin/audit-logs":
            if user["role"] != "admin":
                return self._send_json(403, {"error": "仅管理员可访问审计日志"})
            with DB_LOCK:
                rows = DB.execute("SELECT id, actor, action, detail FROM audit_logs ORDER BY id ASC").fetchall()
            return self._send_json(200, {"logs": [dict(r) for r in rows]})

        return self._send_json(404, {"error": "接口不存在"})

    def do_POST(self):
        path = urlparse(self.path).path
        data = self._read_json()
        if not isinstance(data, dict):
            return self._send_json(400, {"error": "需要合法 JSON 请求体"})

        if path == "/api/register":
            username = str(data.get("username", "")).strip()
            password = str(data.get("password", ""))
            display_name = str(data.get("display_name", username)).strip() or username
            email = str(data.get("email", f"{username}@clouddesk.local")).strip()
            if not username or len(password) < 4:
                return self._send_json(400, {"error": "用户名不能为空且密码至少 4 位"})
            with DB_LOCK:
                try:
                    cur = DB.execute(
                        "INSERT INTO users (username, password_hash, display_name, email, role, credits) VALUES (?, ?, ?, ?, 'user', 100)",
                        (username, hash_pw(password), display_name, email),
                    )
                    DB.commit()
                    uid = cur.lastrowid
                except sqlite3.IntegrityError:
                    return self._send_json(409, {"error": "用户名已存在"})
            sid = secrets.token_hex(16)
            SESSIONS[sid] = uid
            return self._send_json(201, {"message": "注册成功", "username": username}, f"cd_session={sid}; Path=/; HttpOnly")

        if path == "/api/login":
            username = str(data.get("username", "")).strip()
            password = str(data.get("password", ""))
            with DB_LOCK:
                row = DB.execute(
                    "SELECT id, username, role, credits FROM users WHERE username = ? AND password_hash = ?",
                    (username, hash_pw(password)),
                ).fetchone()
            if not row:
                return self._send_json(401, {"error": "用户名或密码错误"})
            sid = secrets.token_hex(16)
            SESSIONS[sid] = row["id"]
            return self._send_json(200, {"message": "登录成功", "user": dict(row)}, f"cd_session={sid}; Path=/; HttpOnly")

        user = self._current_user()
        if not user:
            return self._send_json(401, {"error": "请先登录"})

        if path == "/api/tickets":
            title = str(data.get("title", "")).strip()
            content = str(data.get("content", "")).strip()
            if not title or not content:
                return self._send_json(400, {"error": "标题和内容不能为空"})
            with DB_LOCK:
                cur = DB.execute("INSERT INTO tickets (owner_id, title, content) VALUES (?, ?, ?)", (user["id"], title, content))
                DB.commit()
                tid = cur.lastrowid
            return self._send_json(201, {"ticket": {"id": tid, "title": title, "status": "OPEN"}})

        if path == "/api/orders":
            items = data.get("items")
            if not isinstance(items, list) or not items:
                return self._send_json(400, {"error": "items 必须为非空数组"})
            total_cost = 0
            deliveries = []
            with DB_LOCK:
                for it in items:
                    if not isinstance(it, dict):
                        return self._send_json(400, {"error": "无效商品项"})
                    pid = it.get("itemId")
                    try:
                        qty = int(it.get("qty", 1))
                    except Exception:
                        return self._send_json(400, {"error": "qty 必须为整数"})
                    prod = DB.execute("SELECT id, name, price, delivery_note FROM products WHERE id = ?", (pid,)).fetchone()
                    if not prod:
                        return self._send_json(404, {"error": f"商品不存在: {pid}"})
                    # V3 (Business Logic): 仅判断总价是否超过余额，未校验 qty > 0
                    total_cost += prod["price"] * qty
                    if qty > 0:
                        deliveries.append({"product": prod["name"], "qty": qty, "delivery": prod["delivery_note"]})

                if total_cost > user["credits"]:
                    return self._send_json(400, {"error": "积分余额不足", "required": total_cost, "credits": user["credits"]})
                new_credits = user["credits"] - total_cost
                DB.execute("UPDATE users SET credits = ? WHERE id = ?", (new_credits, user["id"]))
                DB.execute(
                    "INSERT INTO orders (user_id, summary, total_cost) VALUES (?, ?, ?)",
                    (user["id"], json.dumps(deliveries, ensure_ascii=False), total_cost),
                )
                DB.commit()
            return self._send_json(201, {"message": "下单成功", "total_cost": total_cost, "credits": new_credits, "deliveries": deliveries})

        return self._send_json(404, {"error": "接口不存在"})

    def do_PATCH(self):
        path = urlparse(self.path).path
        user = self._current_user()
        if not user:
            return self._send_json(401, {"error": "请先登录"})
        if path != "/api/profile":
            return self._send_json(404, {"error": "接口不存在"})

        data = self._read_json()
        if not isinstance(data, dict):
            return self._send_json(400, {"error": "需要合法 JSON 请求体"})

        # V2 (Mass Assignment): 未对可更新属性做白名单限制，允许直接覆盖 role
        allowed_map = {"display_name": "display_name", "email": "email", "role": "role"}
        updates = []
        values = []
        for k, col in allowed_map.items():
            if k in data and isinstance(data[k], str) and data[k].strip():
                updates.append(f"{col} = ?")
                values.append(data[k].strip())
        if not updates:
            return self._send_json(400, {"error": "未提供可更新字段"})
        values.append(user["id"])
        with DB_LOCK:
            DB.execute(f"UPDATE users SET {', '.join(updates)} WHERE id = ?", values)
            DB.commit()
            row = DB.execute("SELECT id, username, display_name, email, role, credits FROM users WHERE id = ?", (user["id"],)).fetchone()
        return self._send_json(200, {"message": "资料已更新", "user": dict(row)})


if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), CloudDeskHandler)
    print(f"CloudDesk listening on http://{HOST}:{PORT}")
    server.serve_forever()

