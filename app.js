(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  function div(cls) { var d = document.createElement('div'); d.className = cls || ''; return d; }

  var I = function (p) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + p + '</svg>'; };
  var ICONS = {
    close: I('<path d="M6 6l12 12M18 6L6 18"/>'),
    plus: I('<path d="M12 5v14M5 12h14"/>'),
    sliders: I('<path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
    trash: I('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3"/>'),
    menu: I('<path d="M4 7h16M4 12h16M4 17h16"/>'),
    clip: I('<path d="M20 11l-8.5 8.5a5 5 0 01-7-7L13 4a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-3-3L14 7"/>'),
    sun: I('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
    moon: I('<path d="M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z"/>'),
    copy: I('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 012-2h8"/>'),
    refresh: I('<path d="M20 11a8 8 0 00-14.5-4M4 4v4h4M4 13a8 8 0 0014.5 4M20 20v-4h-4"/>'),
    send: I('<path d="M12 19V5M5 12l7-7 7 7"/>'),
    stop: '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:currentColor;stroke:none"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>'
  };
  function icons(root) {
    (root || document).querySelectorAll('[data-icon]').forEach(function (el) {
      if (!el.dataset.done) { el.innerHTML = ICONS[el.dataset.icon] || ''; el.dataset.done = '1'; }
    });
  }

  /* ---------- характер ---------- */
  var SLIDERS = [['humor', 'Юмор'], ['sarcasm', 'Сарказм'], ['profanity', 'Мат'], ['intelligence', 'Интеллектуальность'], ['friendliness', 'Дружелюбие']];
  var PRESETS = [
    { name: 'Классика', humor: 75, sarcasm: 60, profanity: 30, intelligence: 80, friendliness: 55, verbosity: 'normal' },
    { name: 'Вежливый хулиган', humor: 65, sarcasm: 25, profanity: 0, intelligence: 80, friendliness: 85, verbosity: 'normal' },
    { name: 'Токсик', humor: 80, sarcasm: 95, profanity: 75, intelligence: 85, friendliness: 10, verbosity: 'brief' },
    { name: 'Профессор', humor: 25, sarcasm: 20, profanity: 0, intelligence: 100, friendliness: 60, verbosity: 'detailed' },
    { name: 'Дзен', humor: 10, sarcasm: 0, profanity: 0, intelligence: 90, friendliness: 90, verbosity: 'brief' }
  ];
  var DEFAULT = { humor: 75, sarcasm: 60, profanity: 30, intelligence: 80, friendliness: 55, verbosity: 'normal', custom: '' };

  var S = {
    chats: [], cur: null, msgs: [], view: 0, streaming: false, stopping: false, ctrl: null,
    att: [], stick: true, cfg: null,
    key: localStorage.getItem('hooligan.key') || '',
    persona: loadPersona()
  };

  function loadPersona() {
    try { return Object.assign({}, DEFAULT, JSON.parse(localStorage.getItem('hooligan.persona') || '{}')); }
    catch (e) { return Object.assign({}, DEFAULT); }
  }
  function savePersona() { try { localStorage.setItem('hooligan.persona', JSON.stringify(S.persona)); } catch (e) { /* ok */ } }

  /* ---------- утилиты ---------- */
  function toast(text) {
    var t = div('toast'); t.textContent = text; document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 3500);
  }
  function showNotice(text) { var n = $('#notice'); n.textContent = text; n.hidden = !text; }

  function copyText(text, btn, label) {
    var ok = function () {
      if (!btn) return;
      var span = btn.querySelector('span') || btn, old = span.textContent;
      span.textContent = 'Скопировано'; btn.classList.add('done');
      setTimeout(function () { span.textContent = old; btn.classList.remove('done'); }, 1300);
    };
    function fallback() {
      var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); ok(); } catch (e) { toast('Не удалось скопировать'); }
      ta.remove();
    }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(ok, fallback);
    else fallback();
  }

  async function errMsg(r) {
    try { var j = await r.json(); if (typeof j.detail === 'string') return j.detail; } catch (e) { /* ok */ }
    return 'Ошибка сервера (' + r.status + ')';
  }

  /* ---------- пароль доступа ---------- */
  function askKey() {
    return new Promise(function (res, rej) {
      var d = $('#authDlg'), settled = false;
      $('#authInput').value = '';
      function finish(ok) { if (settled) return; settled = true; if (d.open) d.close(); ok ? res() : rej(new Error('Нужен пароль доступа')); }
      $('#authOk').onclick = function () {
        S.key = $('#authInput').value; localStorage.setItem('hooligan.key', S.key); finish(true);
      };
      $('#authCancel').onclick = function () { finish(false); };
      $('#authInput').onkeydown = function (e) { if (e.key === 'Enter') $('#authOk').click(); };
      d.onclose = function () { finish(false); };
      d.showModal();
    });
  }
  function keyHeader() { return encodeURIComponent(S.key || ''); }

  async function api(path, opt, retry) {
    opt = opt || {};
    var r = await fetch('/api' + path, Object.assign({}, opt, {
      headers: Object.assign({ 'Content-Type': 'application/json', 'X-Access-Key': keyHeader() }, opt.headers || {})
    }));
    if (r.status === 401 && retry !== false) { await askKey(); return api(path, opt, false); }
    if (!r.ok) throw new Error(await errMsg(r));
    return r.json();
  }

  /* ---------- тема и панель ---------- */
  function applyTheme(t) {
    var root = document.documentElement;
    if (t) { root.setAttribute('data-theme', t); try { localStorage.setItem('hooligan.theme', t); } catch (e) { /* ok */ } }
    var cur = root.getAttribute('data-theme');
    $('#themeBtn').innerHTML = cur === 'dark' ? ICONS.sun : ICONS.moon;
    $('#themeBtn').setAttribute('aria-label', cur === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему');
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', cur === 'dark' ? '#0c0d11' : '#f3f4f8');
  }
  function openSide() { document.body.classList.add('side-open'); }
  function closeSide() { document.body.classList.remove('side-open'); }

  /* ---------- список чатов ---------- */
  function renderChats() {
    var el = $('#chatList'); el.innerHTML = '';
    if (!S.chats.length) { el.innerHTML = '<div class="empty-list">Пока пусто. Напиши что-нибудь — и здесь появится история.</div>'; return; }
    S.chats.forEach(function (c) {
      var row = div('chat-item' + (c.id === S.cur ? ' active' : ''));
      var b = document.createElement('button'); b.className = 'name'; b.textContent = c.title;
      b.onclick = function () { openChat(c.id); closeSide(); };
      var d = document.createElement('button'); d.className = 'del'; d.setAttribute('aria-label', 'Удалить чат'); d.innerHTML = ICONS.trash;
      d.onclick = function () { removeChat(c.id); };
      row.appendChild(b); row.appendChild(d); el.appendChild(row);
    });
  }
  function currentTitle() {
    var c = S.chats.find(function (x) { return x.id === S.cur; });
    return c ? c.title : 'ХУЛИГАН AI';
  }
  async function refreshChats() {
    try { S.chats = await api('/chats'); } catch (e) { return; }
    renderChats(); $('#chatTitle').textContent = currentTitle();
  }

  async function openChat(id) {
    stopGen();
    S.cur = id; S.view++;
    try { S.msgs = await api('/chats/' + id + '/messages'); }
    catch (e) { toast(e.message); S.msgs = []; }
    renderChats(); renderThread(); $('#chatTitle').textContent = currentTitle();
    S.stick = true; toBottom();
  }
  function newChat() {
    stopGen();
    S.cur = null; S.msgs = []; S.view++;
    renderChats(); renderThread(); $('#chatTitle').textContent = 'ХУЛИГАН AI';
    closeSide(); $('#input').focus();
  }
  async function removeChat(id) {
    if (!confirm('Удалить этот чат?')) return;
    try { await api('/chats/' + id, { method: 'DELETE' }); } catch (e) { toast(e.message); return; }
    S.chats = S.chats.filter(function (c) { return c.id !== id; });
    if (id === S.cur) newChat(); else renderChats();
  }
  async function clearAll() {
    if (!S.chats.length) return;
    if (!confirm('Удалить ВСЕ чаты? Это нельзя отменить.')) return;
    try { await api('/chats', { method: 'DELETE' }); } catch (e) { toast(e.message); return; }
    S.chats = []; newChat();
  }

  /* ---------- сообщения ---------- */
  var TAGLINES = [
    'Умный, наглый и иногда даже прав. Спрашивай.',
    'Пишу код, решаю задачи, подкалываю. В таком порядке.',
    'Серьёзные вопросы — серьёзные ответы. Остальное — по настроению.',
    'Объясню что угодно. Даже тебе. Особенно тебе.'
  ];
  var SUGGEST = [
    'Напиши игру «Змейка» одним HTML-файлом',
    'Объясни, как работает блокчейн, чтобы понял холодильник',
    'Придумай самую тупую шутку про программистов',
    'Помоги придумать идею для мобильной игры'
  ];

  function renderThread() {
    var t = $('#thread'); t.innerHTML = '';
    if (!S.msgs.length) { t.appendChild(hero()); return; }
    S.msgs.forEach(function (m) { t.appendChild(m.role === 'user' ? userEl(m) : botEl(m.content, true)); });
    refreshActions();
  }
  function hero() {
    var h = div('hero');
    var w = document.createElement('h1'); w.className = 'wordmark'; w.textContent = 'ХУЛИГАН AI';
    var p = document.createElement('p'); p.className = 'tagline'; p.textContent = TAGLINES[Math.floor(Math.random() * TAGLINES.length)];
    var c = div('chips');
    SUGGEST.forEach(function (s) {
      var b = document.createElement('button'); b.className = 'chip'; b.textContent = s;
      b.onclick = function () { send(s); };
      c.appendChild(b);
    });
    h.appendChild(w); h.appendChild(p); h.appendChild(c);
    return h;
  }
  function userEl(m) {
    var w = div('msg user'), b = div('bubble');
    if (m.images && m.images.length) {
      var im = div('imgs');
      m.images.forEach(function (u) { var i = document.createElement('img'); i.src = u; i.alt = 'Вложение'; im.appendChild(i); });
      b.appendChild(im);
    }
    var t = div('txt'); t.textContent = m.content; b.appendChild(t);
    if (m.content.length > 700 || m.content.split('\n').length > 14) {
      t.classList.add('clamp');
      var more = document.createElement('button'); more.className = 'more'; more.textContent = 'Показать полностью';
      more.onclick = function () { var c = t.classList.toggle('clamp'); more.textContent = c ? 'Показать полностью' : 'Свернуть'; };
      b.appendChild(more);
    }
    w.appendChild(b);
    return w;
  }
  function actionsHtml() {
    return '<button class="copy" type="button">' + ICONS.copy + '<span>Копировать</span></button>' +
      '<button class="regen" type="button">' + ICONS.refresh + '<span>Повторить</span></button>';
  }
  function botEl(text, withActions) {
    var w = div('msg bot');
    w.innerHTML = '<div class="avatar">Х</div><div class="body"><div class="md"></div><div class="actions"></div></div>';
    w._raw = text || '';
    $('.md', w).innerHTML = text ? Md.render(text) : '';
    if (withActions) $('.actions', w).innerHTML = actionsHtml();
    return w;
  }
  function refreshActions() {
    var bots = document.querySelectorAll('#thread .msg.bot');
    bots.forEach(function (b, i) {
      var r = b.querySelector('.regen');
      if (r) r.style.display = (i === bots.length - 1) ? '' : 'none';
    });
  }
  function errBox(text, retry) {
    var e = div('errbox');
    e.innerHTML = '<b>Не вышло.</b> <span></span>';
    e.querySelector('span').textContent = text;
    if (retry) {
      var a = div('actions'); a.innerHTML = '<button class="regen" type="button">' + ICONS.refresh + '<span>Повторить</span></button>';
      e.appendChild(a);
    }
    return e;
  }

  function scroller() { return $('#scroller'); }
  function toBottom() { var s = scroller(); s.scrollTop = s.scrollHeight; }

  /* ---------- отправка и стриминг ---------- */
  function setStreaming(on) {
    S.streaming = on;
    var b = $('#send');
    b.classList.toggle('stop', on);
    b.innerHTML = on ? ICONS.stop : ICONS.send;
    b.setAttribute('aria-label', on ? 'Остановить генерацию' : 'Отправить');
  }
  function stopGen() {
    if (S.ctrl && S.streaming) { S.stopping = true; S.ctrl.abort(); }
  }

  async function send(text, opts) {
    if (S.streaming || S.stopping) return;
    var regenerate = !!(opts && opts.regenerate);
    var content = '', images = [], backupText = '', backupAtt = [];
    if (!regenerate) {
      content = (text || '').trim();
      S.att.filter(function (a) { return a.type === 'text'; }).forEach(function (f) {
        content += '\n\n📎 ' + f.name + '\n```\n' + f.text + '\n```';
      });
      content = content.trim();
      images = S.att.filter(function (a) { return a.type === 'image'; }).map(function (a) { return a.dataUrl; });
      if (!content && !images.length) return;
    } else if (!S.cur) return;

    document.querySelectorAll('#thread .transient').forEach(function (n) { n.remove(); });
    try {
      if (!S.cur) {
        var c = await api('/chats', { method: 'POST' });
        S.cur = c.id; S.chats.unshift(c); S.view++; renderChats();
      }
    } catch (e) { toast(e.message); return; }

    var chatId = S.cur, view = S.view;
    var alive = function () { return view === S.view; };
    var thread = $('#thread');
    if (thread.querySelector('.hero')) thread.innerHTML = '';

    if (regenerate) {
      if (S.msgs.length && S.msgs[S.msgs.length - 1].role === 'assistant') S.msgs.pop();
      var last = thread.querySelector('.msg.bot:last-child'); if (last) last.remove();
    } else {
      backupText = $('#input').value; backupAtt = S.att.slice();
      S.msgs.push({ role: 'user', content: content, images: images });
      thread.appendChild(userEl({ content: content, images: images }));
      $('#input').value = ''; autosize(); S.att = []; renderAtt();
    }

    var bot = botEl('', false), md = $('.md', bot);
    md.innerHTML = '<span class="typing" aria-label="ХУЛИГАН думает"><i></i><i></i><i></i></span>';
    thread.appendChild(bot);
    S.stick = true; toBottom();

    setStreaming(true);
    S.ctrl = new AbortController();
    var raw = '', gotErr = null, reached = false, stopped = false, httpErr = null, timer = 0;

    function paint(final) {
      timer = 0;
      if (!alive()) return;
      var html = raw ? Md.render(raw) : '';
      if (!final) html = /<\/p>$/.test(html) ? html.replace(/<\/p>$/, '<span class="caret"></span></p>') : html + '<span class="caret"></span>';
      md.innerHTML = html; bot._raw = raw;
      if (S.stick) toBottom();
    }

    try {
      var post = function () {
        return fetch('/api/chats/' + chatId + '/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Access-Key': keyHeader() },
          body: JSON.stringify({ content: content, images: images, regenerate: regenerate, persona: S.persona }),
          signal: S.ctrl.signal
        });
      };
      var r = await post();
      if (r.status === 401) { await askKey(); r = await post(); }
      reached = true;
      if (!r.ok) { httpErr = await errMsg(r); throw new Error(httpErr); }
      var reader = r.body.getReader(), dec = new TextDecoder(), buf = '';
      for (;;) {
        var chunk = await reader.read();
        if (chunk.done) break;
        buf += dec.decode(chunk.value, { stream: true });
        var i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          var line = buf.slice(0, i); buf = buf.slice(i + 2);
          if (line.indexOf('data: ') !== 0) continue;
          var ev; try { ev = JSON.parse(line.slice(6)); } catch (e) { continue; }
          if (ev.t === 'delta') {
            raw += ev.text;
            if (raw.length === ev.text.length) paint(false); else if (!timer) timer = setTimeout(paint, 60);
          } else if (ev.t === 'error') gotErr = ev.message;
        }
      }
    } catch (e) {
      if (e.name === 'AbortError') stopped = true;
      else if (!httpErr) gotErr = reached ? 'Связь с сервером оборвалась.' : 'Не удалось связаться с сервером. Проверь, что он запущен.';
    } finally {
      if (timer) clearTimeout(timer);
      S.ctrl = null; setStreaming(false);
    }

    if (alive()) {
      var unsaved = !!httpErr || (!reached && !stopped);
      if (unsaved && !regenerate) {
        // сервер сообщение не принял: возвращаем текст в поле ввода
        S.msgs.pop();
        var lastUser = thread.querySelector('.msg.user:last-of-type'); if (lastUser) lastUser.remove();
        $('#input').value = backupText; S.att = backupAtt; renderAtt(); autosize();
      }
      paint(true);
      if (raw) {
        S.msgs.push({ role: 'assistant', content: raw });
        $('.actions', bot).innerHTML = actionsHtml();
      }
      if (unsaved) {
        bot.classList.add('transient');
        $('.body', bot).appendChild(errBox(httpErr || gotErr, false));
      } else if (gotErr) {
        $('.body', bot).insertBefore(errBox(gotErr, true), $('.actions', bot));
      } else if (!raw && !stopped) {
        $('.body', bot).insertBefore(errBox('Модель вернула пустой ответ.', true), $('.actions', bot));
      } else if (!raw && stopped) {
        bot.remove();
      }
      refreshActions();
      if (S.stick) toBottom();
    }
    if (stopped) await sleep(350);   // даём серверу сохранить частичный ответ
    S.stopping = false;
    refreshChats();
  }

  function regenerate() { if (S.cur) send('', { regenerate: true }); }

  /* ---------- вложения ---------- */
  function shrink(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, 1280 / Math.max(img.width, img.height));
        var w = Math.round(img.width * k), h = Math.round(img.height * k);
        var c = document.createElement('canvas'); c.width = w; c.height = h;
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('img')); };
      img.src = url;
    });
  }
  async function addFiles(list) {
    for (var n = 0; n < list.length; n++) {
      var f = list[n];
      if (f.type && f.type.indexOf('image/') === 0) {
        if (S.att.filter(function (a) { return a.type === 'image'; }).length >= 4) { toast('Максимум 4 картинки'); continue; }
        try { S.att.push({ type: 'image', name: f.name || 'image', dataUrl: await shrink(f) }); }
        catch (e) { toast('Не удалось прочитать картинку'); }
      } else {
        if (f.size > 400000) { toast('Файл «' + f.name + '» слишком большой (макс. 400 КБ)'); continue; }
        var text = await f.text();
        if (text.indexOf('\u0000') >= 0) { toast('«' + f.name + '» — не текстовый файл'); continue; }
        S.att.push({ type: 'text', name: f.name, text: text.slice(0, 40000) });
      }
    }
    renderAtt();
  }
  function renderAtt() {
    var box = $('#attach'); box.innerHTML = '';
    S.att.forEach(function (a, idx) {
      var d = div('att');
      if (a.type === 'image') { var im = document.createElement('img'); im.src = a.dataUrl; im.alt = ''; d.appendChild(im); }
      var s = document.createElement('span'); s.textContent = a.name; d.appendChild(s);
      var x = document.createElement('button'); x.type = 'button'; x.setAttribute('aria-label', 'Убрать вложение'); x.innerHTML = ICONS.close;
      x.onclick = function () { S.att.splice(idx, 1); renderAtt(); };
      d.appendChild(x); box.appendChild(d);
    });
  }

  function autosize() {
    var t = $('#input'); t.style.height = 'auto';
    t.style.height = Math.min(t.scrollHeight, Math.round(window.innerHeight * 0.38)) + 'px';
  }

  /* ---------- настройки характера ---------- */
  function buildSettings() {
    var box = $('#sliders'); box.innerHTML = '';
    SLIDERS.forEach(function (s) {
      var k = s[0], w = div('slider');
      w.innerHTML = '<label for="sl-' + k + '"><span>' + s[1] + '</span><output id="out-' + k + '"></output></label>' +
        '<input type="range" id="sl-' + k + '" min="0" max="100" step="5">';
      box.appendChild(w);
      $('#sl-' + k).addEventListener('input', function (e) {
        S.persona[k] = +e.target.value; savePersona(); syncSettings();
      });
    });
    var pr = $('#presets'); pr.innerHTML = '';
    PRESETS.forEach(function (p, idx) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = p.name; b.dataset.idx = idx;
      b.onclick = function () {
        SLIDERS.forEach(function (s) { S.persona[s[0]] = p[s[0]]; });
        S.persona.verbosity = p.verbosity; savePersona(); syncSettings();
      };
      pr.appendChild(b);
    });
    document.querySelectorAll('#verbosity button').forEach(function (b) {
      b.onclick = function () { S.persona.verbosity = b.dataset.v; savePersona(); syncSettings(); };
    });
    $('#custom').addEventListener('input', function (e) { S.persona.custom = e.target.value; savePersona(); });
    $('#resetPersona').onclick = function () { S.persona = Object.assign({}, DEFAULT); savePersona(); syncSettings(); };
    syncSettings();
  }
  function syncSettings() {
    SLIDERS.forEach(function (s) {
      var k = s[0];
      $('#sl-' + k).value = S.persona[k]; $('#out-' + k).textContent = S.persona[k] + '%';
    });
    document.querySelectorAll('#verbosity button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === S.persona.verbosity); });
    $('#custom').value = S.persona.custom || '';
    document.querySelectorAll('#presets .chip').forEach(function (b) {
      var p = PRESETS[+b.dataset.idx];
      var same = p.verbosity === S.persona.verbosity && SLIDERS.every(function (s) { return p[s[0]] === S.persona[s[0]]; });
      b.classList.toggle('on', same);
    });
  }
  function openSettings() {
    syncSettings();
    if (S.cfg) $('#modelInfo').textContent = 'Модель: ' + S.cfg.model + ' · провайдер: ' + S.cfg.provider;
    $('#settings').showModal();
  }

  /* ---------- события ---------- */
  function bind() {
    $('#newChat').onclick = newChat;
    $('#burger').onclick = openSide; $('#closeSide').onclick = closeSide; $('#scrim').onclick = closeSide;
    $('#openSettings').onclick = function () { closeSide(); openSettings(); };
    $('#topSettings').onclick = openSettings;
    $('#closeSettings').onclick = $('#saveSettings').onclick = function () { $('#settings').close(); };
    $('#settings').addEventListener('click', function (e) { if (e.target === e.currentTarget) e.currentTarget.close(); });
    $('#themeBtn').onclick = function () {
      applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    };
    $('#clearAll').onclick = clearAll;
    $('#attachBtn').onclick = function () { $('#file').click(); };
    $('#file').onchange = function (e) { addFiles(Array.from(e.target.files)); e.target.value = ''; };
    $('#send').onclick = function () { if (S.streaming) stopGen(); else send($('#input').value); };

    var input = $('#input');
    input.addEventListener('input', autosize);
    input.addEventListener('keydown', function (e) {
      var touch = window.matchMedia && matchMedia('(pointer: coarse)').matches;
      if (e.key === 'Enter' && !e.shiftKey && !touch && !e.isComposing) { e.preventDefault(); if (!S.streaming) send(input.value); }
    });
    input.addEventListener('paste', function (e) {
      var files = Array.from((e.clipboardData && e.clipboardData.files) || []);
      if (files.length) { e.preventDefault(); addFiles(files); }
    });

    scroller().addEventListener('scroll', function () {
      var s = scroller(); S.stick = s.scrollHeight - s.scrollTop - s.clientHeight < 120;
    });
    $('#thread').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var msg = b.closest('.msg');
      if (b.classList.contains('code-copy')) copyText(b.closest('.code').querySelector('code').textContent, b);
      else if (b.classList.contains('copy') && msg) copyText(msg._raw || msg.querySelector('.md').textContent, b);
      else if (b.classList.contains('regen')) regenerate();
    });
  }

  async function init() {
    icons(); applyTheme(); bind(); buildSettings();
    setStreaming(false); autosize();
    try { S.cfg = await (await fetch('/api/config')).json(); } catch (e) { /* ok */ }
    if (S.cfg && !S.cfg.configured) showNotice(S.cfg.problem);
    try { S.chats = await api('/chats'); } catch (e) { S.chats = []; showNotice(e.message); }
    renderChats(); renderThread();
  }
  window.__hooligan = { S: S };
  init();
})();
