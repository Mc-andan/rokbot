export const ADMIN_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>RokBot Host Admin</title>
  <style>
    :root {
      --bg: #f6f7f9; --card: #ffffff; --fg: #111827; --muted: #6b7280;
      --border: #e5e7eb; --accent: #111827; --accent-fg: #ffffff; --blue: #2563eb;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0f1115; --card: #181c23; --fg: #f3f4f6; --muted: #9ca3af;
        --border: #2a303c; --accent: #f3f4f6; --accent-fg: #111827;
      }
    }
    * { box-sizing: border-box; }
    body { margin: 0; font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: var(--bg); color: var(--fg); }
    header { display: flex; justify-content: space-between; align-items: center; padding: 14px 24px; border-bottom: 1px solid var(--border); background: var(--card); }
    main { max-width: 920px; margin: 24px auto; padding: 0 16px; display: grid; gap: 16px; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 18px; }
    h1, h2 { margin: 0 0 10px; font-weight: 600; }
    h1 { font-size: 16px; }
    h2 { font-size: 15px; }
    .row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
    input, select { padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--fg); }
    button { padding: 8px 14px; border-radius: 8px; border: 0; background: var(--accent); color: var(--accent-fg); cursor: pointer; font-weight: 500; }
    button.secondary { background: transparent; border: 1px solid var(--border); color: var(--fg); }
    .code { font: 22px/1.2 ui-monospace, monospace; letter-spacing: 0.2em; padding: 10px 14px; background: var(--bg); border: 1px dashed var(--border); border-radius: 10px; display: inline-block; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); font-size: 13px; }
    .muted { color: var(--muted); }
    .hidden { display: none; }
  </style>
</head>
<body>
  <header>
    <h1>RokBot Host Admin</h1>
    <div class="row">
      <a href="/web/" class="muted" style="text-decoration:none">Open Web UI &rarr;</a>
      <button id="logoutBtn" class="secondary hidden">Log out</button>
    </div>
  </header>
  <main>
    <section id="authCard" class="card">
      <h2 id="authTitle">Admin Sign In</h2>
      <form id="authForm" class="row">
        <input id="username" placeholder="Username" value="admin" required />
        <input id="password" type="password" placeholder="Password" required />
        <button type="submit" id="authSubmit">Sign In</button>
      </form>
      <p id="authError" class="muted" style="color:#ef4444"></p>
    </section>

    <div id="dashboard" class="hidden" style="display:grid;gap:16px">
      <section class="card">
        <h2>Pair New Device (5-min one-time code)</h2>
        <div class="row">
          <button id="genCodeBtn">Generate 6-Digit Code</button>
          <div id="codeBox" class="code hidden"></div>
        </div>
      </section>

      <section class="card">
        <h2>Diagnostics</h2>
        <div id="diagBox" class="muted">Loading...</div>
      </section>

      <section class="card">
        <h2>Users</h2>
        <form id="newUserForm" class="row" style="margin-bottom:10px">
          <input id="newUsername" placeholder="username" required />
          <input id="newUserPass" type="password" placeholder="password" required />
          <select id="newUserRole"><option value="member">member</option><option value="admin">admin</option></select>
          <button type="submit">Create User</button>
        </form>
        <table><thead><tr><th>Username</th><th>Role</th></tr></thead><tbody id="usersBody"></tbody></table>
      </section>

      <section class="card">
        <h2>Paired Devices</h2>
        <table><thead><tr><th>Name</th><th>Platform</th><th>Status</th><th></th></tr></thead><tbody id="devicesBody"></tbody></table>
      </section>
    </div>
  </main>
  <script>
    const api = async (path, opts = {}) => {
      const res = await fetch('/admin/api' + path, {
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'x-rokbot-csrf': '1', ...(opts.headers || {}) },
        ...opts,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
      return data;
    };

    let initialized = true;
    async function boot() {
      const st = await api('/session');
      initialized = st.initialized;
      document.getElementById('authTitle').textContent = initialized ? 'Admin Sign In' : 'First-Run Admin Setup';
      document.getElementById('authSubmit').textContent = initialized ? 'Sign In' : 'Complete Setup';
      if (st.authenticated) {
        document.getElementById('authCard').classList.add('hidden');
        document.getElementById('dashboard').classList.remove('hidden');
        document.getElementById('logoutBtn').classList.remove('hidden');
        await refresh();
      } else {
        document.getElementById('authCard').classList.remove('hidden');
        document.getElementById('dashboard').classList.add('hidden');
        document.getElementById('logoutBtn').classList.add('hidden');
      }
    }

    async function refresh() {
      const [diag, users, devices] = await Promise.all([api('/diagnostics'), api('/users'), api('/devices')]);
      document.getElementById('diagBox').textContent =
        'Version: ' + diag.hostVersion + ' | Node: ' + diag.nodeVersion +
        ' | Demo LLM: ' + (diag.demoLlm ? 'enabled' : 'off') +
        ' | Active devices: ' + diag.activeDevices;
      document.getElementById('usersBody').innerHTML = users.users
        .map(u => '<tr><td>' + u.username + '</td><td>' + u.role + '</td></tr>').join('');
      document.getElementById('devicesBody').innerHTML = devices.devices
        .map(d => '<tr><td>' + d.deviceName + '</td><td>' + d.platform + '</td><td>' + (d.revokedAtMs ? 'revoked' : 'active') + '</td><td>' +
          (d.revokedAtMs ? '' : '<button class="secondary" onclick="revokeDev(\\'' + d.id + '\\')">Revoke</button>') + '</td></tr>').join('');
    }

    window.revokeDev = async (id) => { await api('/devices/' + encodeURIComponent(id) + '/revoke', { method: 'POST' }); await refresh(); };

    document.getElementById('authForm').onsubmit = async (e) => {
      e.preventDefault();
      document.getElementById('authError').textContent = '';
      try {
        await api(initialized ? '/login' : '/setup', {
          method: 'POST',
          body: JSON.stringify({ username: document.getElementById('username').value, password: document.getElementById('password').value }),
        });
        await boot();
      } catch (err) {
        document.getElementById('authError').textContent = err.message;
      }
    };

    document.getElementById('logoutBtn').onclick = async () => { await api('/logout', { method: 'POST' }); await boot(); };
    document.getElementById('genCodeBtn').onclick = async () => {
      const r = await api('/pairing-keys', { method: 'POST', body: '{}' });
      const box = document.getElementById('codeBox');
      box.textContent = r.code;
      box.classList.remove('hidden');
    };
    document.getElementById('newUserForm').onsubmit = async (e) => {
      e.preventDefault();
      await api('/users', {
        method: 'POST',
        body: JSON.stringify({
          username: document.getElementById('newUsername').value,
          password: document.getElementById('newUserPass').value,
          role: document.getElementById('newUserRole').value,
        }),
      });
      document.getElementById('newUsername').value = '';
      document.getElementById('newUserPass').value = '';
      await refresh();
    };
    boot();
  </script>
</body>
</html>`;
