#!/usr/bin/env node
/**
 * 鲁班锁 · 本地一键部署控制台
 *
 * 启动：node scripts/deploy-dashboard-server.cjs
 * 浏览器打开：http://127.0.0.1:8765
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const { STEPS, PRESETS, readLocalRevision } = require('./deploy-orchestrator.cjs');
const deployState = require('./lib/tenonrail-deploy-state.cjs');
const { loadDeployLocalEnv, envPath } = require('./deploy-local-env.cjs');

const PORT = parseInt(process.env.TENONRAIL_DEPLOY_DASHBOARD_PORT || '8765', 10) || 8765;
const dashboardDir = path.join(__dirname, 'deploy-dashboard');
function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function serveStatic(res, filePath, contentType) {
  if (!fs.existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    serveStatic(res, path.join(dashboardDir, 'index.html'), 'text/html; charset=utf-8');
    return;
  }
  if (req.method === 'GET' && url.pathname === '/app.js') {
    serveStatic(res, path.join(dashboardDir, 'app.js'), 'application/javascript; charset=utf-8');
    return;
  }
  if (req.method === 'GET' && url.pathname === '/style.css') {
    serveStatic(res, path.join(dashboardDir, 'style.css'), 'text/css; charset=utf-8');
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/meta') {
    const env = loadDeployLocalEnv();
    const state = deployState.readState();
    sendJson(res, 200, {
      steps: STEPS.map((s) => ({ id: s.id, title: s.title, optional: !!s.optional })),
      presets: PRESETS,
      localRevision: readLocalRevision(),
      hasDeployEnv: fs.existsSync(envPath),
      hasFtp: !!(env.TENONRAIL_FTP_USER && env.TENONRAIL_FTP_PASS),
      running: !!(state && state.state === 'running'),
      runId: state && state.runId,
      state: state && state.state,
      progress: state && state.steps,
      consoleCommand: 'node scripts/tenonrail-console.cjs "发版" --exec',
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/run') {
    res.setHeader('Allow', 'GET');
    sendJson(res, 405, { ok: false, message: '请在中控台启动发版', command: 'node scripts/tenonrail-console.cjs "发版" --exec' });
    return;
  }
  sendJson(res, 404, { ok: false, message: 'not found' });
});

server.listen(PORT, '127.0.0.1', () => {
  const url = 'http://127.0.0.1:' + PORT;
  console.log('[tenonrail] deploy dashboard: ' + url);
  console.log('[tenonrail] deploy.local.env: ' + (fs.existsSync(envPath) ? 'ok' : 'missing'));
  if (process.platform === 'win32') {
    exec('start "" "' + url + '"');
  }
});
