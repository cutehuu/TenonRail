(function () {
  'use strict';
  var metaBar = document.getElementById('metaBar');
  var stepList = document.getElementById('stepList');
  var logBox = document.getElementById('logBox');
  var actions = document.querySelector('.actions');
  actions.querySelector('h2').textContent = '发版入口';
  var toolbar = actions.querySelector('.btn-row');
  toolbar.replaceChildren();
  var refresh = document.createElement('button');
  refresh.type = 'button';
  refresh.className = 'btn primary';
  refresh.textContent = '刷新状态';
  toolbar.appendChild(refresh);
  var checkbox = document.getElementById('optBundles');
  if (checkbox) checkbox.closest('label').hidden = true;
  actions.querySelector('.hint').textContent = '发版由鲁班锁中控台启动';
  document.querySelector('h1').textContent = '鲁班锁 · 发版状态';
  document.querySelector('.hero .sub').textContent = '读取本机发版状态和结果';
  document.querySelector('.log-head h2').textContent = '运行回执';

  function refreshMeta() {
    fetch('/api/meta').then(function (r) { return r.json(); }).then(function (m) {
      metaBar.textContent = '状态 ' + (m.state || '空闲') + ' · 本地修订 ' + (m.localRevision || '—');
      actions.querySelector('.hint').textContent = m.consoleCommand;
      stepList.replaceChildren();
      var progress = m.progress || [];
      (m.running ? progress.filter(function (s) { return s.status === 'running'; }) : progress).forEach(function (s) {
        var li = document.createElement('li');
        var badge = document.createElement('span');
        badge.className = 'badge ' + s.status;
        badge.textContent = s.status;
        li.appendChild(badge);
        li.appendChild(document.createTextNode(s.id));
        stepList.appendChild(li);
      });
      logBox.textContent = m.runId ? '运行 ' + m.runId : '尚无运行回执';
    }).catch(function (e) { metaBar.textContent = '无法读取发版状态 ' + e.message; });
  }
  refresh.addEventListener('click', refreshMeta);
  document.getElementById('clearLog').addEventListener('click', function () { logBox.textContent = ''; });
  refreshMeta();
})();
