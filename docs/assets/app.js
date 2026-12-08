(function () {
  'use strict';

  var TOKEN_KEY = 'zdr_admin_token';
  var MODE_KEY = 'zdr_admin_mode';
  var USER_KEY = 'zdr_admin_user';
  var DELETED_CACHE_KEY = 'zdr_recently_deleted';

  var bodyEl = document.body;
  var rootPrefix = bodyEl.getAttribute('data-root') || '.';
  var pageType = bodyEl.getAttribute('data-page') || 'index';
  var currentSlug = bodyEl.getAttribute('data-slug') || '';
  var currentTitle = bodyEl.getAttribute('data-title') || '';

  var runtime = {
    isLocalServer: false,
    isOwner: false,
    authMode: '',
    token: '',
    user: '',
    stagedFiles: [], // { name, relPath, kind: 'image'|'video', file, blobUrl, existing }
    removePaths: [],
    editingSlug: null
  };

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  var toastTimer = null;
  function showToast(msg, ms) {
    var el = $('zdr-toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, ms || 3400);
  }

  // ---------------- 主题切换 ----------------
  function updateThemeBtn() {
    var btn = $('btn-theme');
    if (!btn) return;
    var cur = document.documentElement.getAttribute('data-theme') || 'light';
    btn.textContent = cur === 'dark' ? '☀️ 宣纸' : '🌙 夜墨';
    btn.setAttribute('aria-label', cur === 'dark' ? '切换为宣纸浅色背景' : '切换为夜墨深色背景');
  }

  function toggleTheme() {
    var cur = document.documentElement.getAttribute('data-theme') || 'light';
    var next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('zdr_theme', next); } catch (e) {}
    updateThemeBtn();
    if (window.zdrMascot) {
      window.zdrMascot.react(
        next === 'dark' ? 'star' : 'happy',
        next === 'dark' ? '寒江夜墨已点亮，夜读秘籍更护眼 ✨' : '展卷铺开生宣纸，清风朗日好读书 ☀️',
        2800
      );
    }
  }

  // ---------------- 环境检测与个人权限 ----------------
  function detectServer() {
    if (!window.fetch) return Promise.resolve(false);
    var host = location.hostname;
    if (host !== '127.0.0.1' && host !== 'localhost') {
      runtime.isLocalServer = false;
      return Promise.resolve(false);
    }
    return fetch('/api/status', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        runtime.isLocalServer = !!(d && d.ok && d.mode === 'local');
        if (runtime.isLocalServer && d.auto_owner && d.session_token) {
          runtime.autoSession = d.session_token;
          runtime.autoUser = d.user || 'ZDR (本地)';
          runtime.hasLocalGitPush = !!d.has_git_token;
        }
        var btnPush = $('btn-git-push');
        if (btnPush) btnPush.hidden = !(runtime.isLocalServer && runtime.hasLocalGitPush);
        return runtime.isLocalServer;
      })
      .catch(function () {
        runtime.isLocalServer = false;
        return false;
      });
  }

  function applyOwnerUI() {
    var allowAdmin = runtime.isLocalServer && runtime.isOwner;
    if (allowAdmin) {
      bodyEl.classList.add('is-owner');
    } else {
      bodyEl.classList.remove('is-owner');
    }
    var btnLogin = $('btn-owner-login');
    var ownerBadge = $('owner-badge');
    var ownerName = $('owner-name');
    var btnPush = $('btn-git-push');
    // 线上公开页面彻底移除站长入口，仅在本地服务 (127.0.0.1 / localhost) 显示
    if (!runtime.isLocalServer) {
      ['btn-owner-login', 'owner-badge', 'btn-new-note', 'btn-git-push', 'btn-edit-note', 'btn-delete-note-page', 'modal-auth', 'modal-editor', 'modal-delete'].forEach(function (id) {
        var el = $(id);
        if (el && el.parentNode) el.parentNode.removeChild(el);
      });
      return;
    }
    if (btnLogin) btnLogin.hidden = !runtime.isLocalServer || runtime.isOwner;
    if (ownerBadge) ownerBadge.hidden = !allowAdmin;
    if (btnPush) btnPush.hidden = !(allowAdmin && runtime.hasLocalGitPush);
    if (ownerName) ownerName.textContent = runtime.user || '站长';
  }

  function verifyLocalToken(token) {
    return fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token })
    }).then(function (r) {
      if (!r.ok) throw new Error('管理口令不正确');
      return r.json();
    });
  }

  function restoreSession() {
    // 仅允许在本地服务 (--serve) 开启站长管理模式，线上访客不可见也不可触发
    if (!runtime.isLocalServer) {
      runtime.isOwner = false;
      runtime.authMode = '';
      runtime.token = '';
      runtime.user = '';
      applyOwnerUI();
      return Promise.resolve();
    }
    if (runtime.autoSession) {
      runtime.isOwner = true;
      runtime.authMode = 'local';
      runtime.token = runtime.autoSession;
      runtime.user = runtime.autoUser || 'ZDR (本地已授权)';
      applyOwnerUI();
      return Promise.resolve();
    }
    var savedToken = '';
    try {
      savedToken = localStorage.getItem(TOKEN_KEY) || '';
    } catch (e) {}
    if (!savedToken) {
      applyOwnerUI();
      return Promise.resolve();
    }
    return verifyLocalToken(savedToken).then(function (d) {
      runtime.isOwner = true;
      runtime.authMode = 'local';
      runtime.token = savedToken;
      runtime.user = d.user || 'ZDR (本地)';
      applyOwnerUI();
    }).catch(function () { clearSession(); });
  }

  function clearSession() {
    runtime.isOwner = false;
    runtime.authMode = '';
    runtime.token = '';
    runtime.user = '';
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(MODE_KEY);
      localStorage.removeItem(USER_KEY);
    } catch (e) {}
    applyOwnerUI();
  }

  // ---------------- 过滤刚在 GitHub Pages 删除但 CDN 尚未刷新的卡片 ----------------
  function getRecentlyDeleted() {
    try {
      var raw = sessionStorage.getItem(DELETED_CACHE_KEY);
      if (!raw) return {};
      var map = JSON.parse(raw) || {};
      var now = Date.now();
      var cleaned = {};
      Object.keys(map).forEach(function (k) {
        if (now - map[k] < 120000) cleaned[k] = map[k];
      });
      return cleaned;
    } catch (e) { return {}; }
  }

  function markRecentlyDeleted(slug) {
    try {
      var map = getRecentlyDeleted();
      map[slug] = Date.now();
      sessionStorage.setItem(DELETED_CACHE_KEY, JSON.stringify(map));
    } catch (e) {}
  }

  function hideDeletedCardsOnLoad() {
    if (pageType !== 'index') return;
    var map = getRecentlyDeleted();
    var countEl = $('n');
    var removed = 0;
    Array.prototype.slice.call(document.querySelectorAll('.card-li')).forEach(function (li) {
      var s = li.getAttribute('data-slug');
      if (s && map[s]) {
        li.remove();
        removed++;
      }
    });
    if (removed > 0 && countEl) {
      var cur = parseInt(countEl.textContent, 10) || 0;
      countEl.textContent = String(Math.max(0, cur - removed));
    }
  }

  // ---------------- 首页专栏、搜索、标签与古籍折页分页 ----------------
  function initIndexSearch() {
    var q = $('q');
    if (!q) return;
    var empty = $('empty');
    var filtered = $('filtered');
    var pagerWrap = $('pager-wrap');
    var pagerPages = $('pager-pages');
    var pagerSummary = $('pager-summary');
    var chips = Array.prototype.slice.call(document.querySelectorAll('.chip'));
    var colCards = Array.prototype.slice.call(document.querySelectorAll('.col-card'));
    var sizeBtns = Array.prototype.slice.call(document.querySelectorAll('.size-btn'));

    var savedSize = 5;
    try {
      var ps = parseInt(localStorage.getItem('zdr_page_size') || '5', 10);
      if (ps === 2 || ps === 5 || ps === 10) savedSize = ps;
    } catch (e) {}

    var state = { kw: '', tag: 'all', col: 'all', page: 1, pageSize: savedSize };
    var loaded = false;

    // 从 URL hash (#col=专栏名) 读取初始专栏
    function readHashColumn() {
      var h = decodeURIComponent(location.hash || '');
      if (h.indexOf('#col=') === 0) {
        var targetCol = h.slice(5).trim();
        if (targetCol) {
          var exists = colCards.some(function (b) { return b.dataset.col === targetCol; });
          if (exists) state.col = targetCol;
        }
      }
    }
    readHashColumn();

    function syncActiveButtons() {
      colCards.forEach(function (b) {
        b.classList.toggle('on', b.dataset.col === state.col);
      });
      chips.forEach(function (b) {
        b.classList.toggle('on', b.dataset.tag === state.tag);
      });
      sizeBtns.forEach(function (b) {
        b.classList.toggle('on', parseInt(b.dataset.size, 10) === state.pageSize);
      });
    }

    function getCards() {
      return Array.prototype.slice.call(document.querySelectorAll('.card'));
    }

    function markText(text, kw) {
      if (!kw) return esc(text);
      var i = text.toLowerCase().indexOf(kw);
      if (i < 0) return esc(text);
      return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + kw.length)) + '</mark>'
        + esc(text.slice(i + kw.length));
    }

    function renderPager(totalMatched, totalPages) {
      if (!pagerWrap || !pagerPages || !pagerSummary) return;
      if (totalMatched === 0) {
        pagerWrap.hidden = true;
        return;
      }
      pagerWrap.hidden = false;
      var htmlBtns = [];
      htmlBtns.push(
        '<button type="button" class="page-btn" data-page="' + (state.page - 1) + '"'
        + (state.page <= 1 ? ' disabled' : '') + '>‹ 上一页</button>'
      );
      for (var p = 1; p <= totalPages; p++) {
        if (totalPages <= 7 || p === 1 || p === totalPages || Math.abs(p - state.page) <= 1) {
          htmlBtns.push(
            '<button type="button" class="page-btn' + (p === state.page ? ' on' : '')
            + '" data-page="' + p + '">' + p + '</button>'
          );
        } else if (Math.abs(p - state.page) === 2) {
          htmlBtns.push('<span style="color:var(--mute);padding:0 4px">…</span>');
        }
      }
      htmlBtns.push(
        '<button type="button" class="page-btn" data-page="' + (state.page + 1) + '"'
        + (state.page >= totalPages ? ' disabled' : '') + '>下一页 ›</button>'
      );
      pagerPages.innerHTML = htmlBtns.join('');
      pagerSummary.textContent = '第 ' + state.page + ' / ' + totalPages + ' 页（共 ' + totalMatched + ' 篇）';
    }

    function apply(scrollToTopOfList) {
      syncActiveButtons();
      var cards = getCards();
      var kw = state.kw.trim().toLowerCase();
      var matched = [];

      cards.forEach(function (c) {
        var okCol = state.col === 'all' || (c.dataset.col || '') === state.col;
        var okTag = state.tag === 'all' || (c.dataset.tags || '').split(',').indexOf(state.tag) >= 0;
        var okKw = !kw || (c.dataset.hay || '').toLowerCase().indexOf(kw) >= 0;
        if (okCol && okTag && okKw) {
          matched.push(c);
        } else {
          c.parentElement.hidden = true;
        }
      });

      var totalPages = Math.max(1, Math.ceil(matched.length / state.pageSize));
      if (state.page > totalPages) state.page = totalPages;
      if (state.page < 1) state.page = 1;

      var startIdx = (state.page - 1) * state.pageSize;
      var endIdx = startIdx + state.pageSize;

      matched.forEach(function (c, idx) {
        var inPage = idx >= startIdx && idx < endIdx;
        c.parentElement.hidden = !inPage;
        if (inPage) {
          var h = c.querySelector('h2'), p = c.querySelector('p');
          if (kw) {
            h.innerHTML = markText(c.dataset.title || '', kw);
            p.innerHTML = markText(c.dataset.summary || '', kw);
          } else {
            h.textContent = c.dataset.title || '';
            p.textContent = c.dataset.summary || '';
          }
        }
      });

      if (empty) empty.hidden = matched.length > 0;
      var filterNotes = [];
      if (state.col !== 'all') filterNotes.push('专栏《' + state.col + '》');
      if (state.tag !== 'all') filterNotes.push('标签「' + state.tag + '」');
      if (kw) filterNotes.push('匹配 ' + matched.length + ' 篇');
      else if (filterNotes.length) filterNotes.push(matched.length + ' 篇');
      if (filtered) filtered.textContent = filterNotes.length ? (' · ' + filterNotes.join(' · ')) : '';

      renderPager(matched.length, totalPages);

      if (scrollToTopOfList) {
        var listEl = document.querySelector('.list');
        if (listEl) {
          var rect = listEl.getBoundingClientRect();
          if (rect.top < 60 || rect.top > window.innerHeight * 0.6) {
            window.scrollTo({ top: Math.max(0, window.scrollY + rect.top - 86), behavior: 'smooth' });
          }
        }
      }

      if (window.zdrMascot && (kw || state.tag !== 'all')) {
        if (matched.length === 0) {
          window.zdrMascot.react('confused', '咦，藏经阁里没翻到这卷秘籍…换个词试试？', 2600);
        } else if (kw.length >= 2) {
          window.zdrMascot.react('idea', '替少侠寻得 ' + matched.length + ' 篇相关手札 💡', 2200);
        }
      }
    }

    function loadText() {
      if (loaded) return;
      loaded = true;
      if (!window.fetch) return;
      fetch(rootPrefix + '/search.json').then(function (r) { return r.json(); }).then(function (rows) {
        var bySlug = {};
        rows.forEach(function (r) { bySlug[r.slug] = r.text || ''; });
        getCards().forEach(function (c) {
          var slug = (c.getAttribute('href') || '').replace('notes/', '').replace('.html', '');
          if (bySlug[slug]) c.dataset.hay += ' ' + bySlug[slug];
        });
        if (state.kw) apply(false);
      }).catch(function () {});
    }

    q.addEventListener('input', function () { loadText(); state.kw = q.value; state.page = 1; apply(false); });
    q.addEventListener('focus', loadText);

    colCards.forEach(function (b) {
      b.addEventListener('click', function () {
        state.col = b.dataset.col || 'all';
        state.page = 1;
        try {
          if (state.col === 'all') history.replaceState(null, '', location.pathname + location.search);
          else history.replaceState(null, '', '#col=' + encodeURIComponent(state.col));
        } catch (e) {}
        apply(false);
        if (window.zdrMascot) {
          var msg = state.col === 'all'
            ? '百川归海，已展开全部江湖手札 📜'
            : '已翻开《' + state.col + '》卷宗，请少侠过目 ✨';
          window.zdrMascot.react('happy', msg, 2500);
        }
      });
    });

    chips.forEach(function (b) {
      b.addEventListener('click', function () {
        state.tag = b.dataset.tag;
        state.page = 1;
        apply(false);
      });
    });

    if (pagerPages) {
      pagerPages.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-page]');
        if (!btn || btn.disabled) return;
        var nextP = parseInt(btn.getAttribute('data-page'), 10);
        if (!isNaN(nextP) && nextP !== state.page) {
          state.page = nextP;
          apply(true);
        }
      });
    }

    sizeBtns.forEach(function (b) {
      b.addEventListener('click', function () {
        var sz = parseInt(b.dataset.size, 10);
        if (!sz || sz === state.pageSize) return;
        state.pageSize = sz;
        state.page = 1;
        try { localStorage.setItem('zdr_page_size', String(sz)); } catch (e) {}
        apply(false);
      });
    });

    window.addEventListener('hashchange', function () {
      readHashColumn();
      state.page = 1;
      apply(false);
    });

    document.addEventListener('keydown', function (e) {
      var tag = (document.activeElement && document.activeElement.tagName) || '';
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        q.focus();
      }
      if (e.key === 'Escape' && document.activeElement === q) {
        q.value = ''; state.kw = ''; state.page = 1; apply(false); q.blur();
      }
    });

    apply(false);
  }

  // ---------------- Markdown 轻量渲染（用于实时预览 & 评论区） ----------------
  var VIDEO_RE = /\.(mp4|webm|ogg|ogv|mov|m4v)(\?|#|$)/i;

  function renderInlineMd(str) {
    var s = esc(str);
    s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    return s;
  }

  function externalEmbed(url) {
    var m1 = url.match(/bilibili\.com\/video\/(BV[0-9A-Za-z]+)/);
    if (m1) return 'https://player.bilibili.com/player.html?bvid=' + m1[1] + '&high_quality=1&danmaku=0&autoplay=0';
    var m2 = url.match(/(?:youtube\.com\/watch\?[^#\s]*v=|youtu\.be\/|youtube\.com\/embed\/)([0-9A-Za-z_-]{11})/);
    if (m2) return 'https://www.youtube-nocookie.com/embed/' + m2[1];
    return null;
  }

  function resolvePreviewUrl(rawUrl) {
    var u = rawUrl.trim();
    for (var i = 0; i < runtime.stagedFiles.length; i++) {
      var sf = runtime.stagedFiles[i];
      if (sf.relPath === u && sf.blobUrl) return sf.blobUrl;
    }
    if (runtime.editingSlug) {
      if (u.indexOf('images/') === 0) return rootPrefix + '/assets/' + runtime.editingSlug + '/' + u.slice(7);
      if (u.indexOf('videos/') === 0) return rootPrefix + '/assets/' + runtime.editingSlug + '/videos/' + u.slice(7);
    }
    return u;
  }

  function renderMarkdownPreview(mdText) {
    var lines = (mdText || '').split(/\r?\n/);
    var out = [];
    var i = 0;
    while (i < lines.length) {
      var s = lines[i].trim();
      if (!s) { i++; continue; }
      if (s.indexOf('# ') === 0) { i++; continue; }
      if (s.indexOf('```') === 0) {
        i++;
        var code = [];
        while (i < lines.length && lines[i].trim().indexOf('```') !== 0) {
          code.push(lines[i]);
          i++;
        }
        i++;
        out.push('<pre><code>' + esc(code.join('\n')) + '</code></pre>');
        continue;
      }
      var mMedia = s.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
      var mAtVid = s.match(/^@\[video\]\(([^)]+)\)$/i);
      if (mMedia || mAtVid) {
        var alt = mMedia ? mMedia[1].trim() : '';
        var rawSrc = (mMedia ? mMedia[2] : mAtVid[1]).trim();
        var emb = externalEmbed(rawSrc);
        var cap = alt ? '<figcaption>' + esc(alt) + '</figcaption>' : '';
        if (emb) {
          out.push('<figure class="video-fig"><div class="video-shell video-embed"><iframe src="' + esc(emb) + '" allowfullscreen></iframe></div>' + cap + '</figure>');
        } else if (mAtVid || VIDEO_RE.test(rawSrc) || rawSrc.indexOf('videos/') === 0) {
          var vsrc = resolvePreviewUrl(rawSrc);
          out.push('<figure class="video-fig"><div class="video-shell"><video controls playsinline preload="metadata" src="' + esc(vsrc) + '"></video></div>' + cap + '</figure>');
        } else {
          var isrc = resolvePreviewUrl(rawSrc);
          out.push('<figure><img src="' + esc(isrc) + '" alt="' + esc(alt) + '">' + cap + '</figure>');
        }
        i++;
        continue;
      }
      if (s === '---') { out.push('<hr>'); i++; continue; }
      if (s.indexOf('## ') === 0) { out.push('<h2>' + renderInlineMd(s.slice(3)) + '</h2>'); i++; continue; }
      if (s.indexOf('### ') === 0) { out.push('<h3>' + renderInlineMd(s.slice(4)) + '</h3>'); i++; continue; }
      if (s.indexOf('>') === 0) {
        var q = [];
        while (i < lines.length && lines[i].trim().indexOf('>') === 0) {
          q.push('<p>' + renderInlineMd(lines[i].trim().slice(1).trim()) + '</p>');
          i++;
        }
        out.push('<blockquote>' + q.join('') + '</blockquote>');
        continue;
      }
      if (s.indexOf('- ') === 0) {
        var ul = [];
        while (i < lines.length && lines[i].trim().indexOf('- ') === 0) {
          ul.push('<li>' + renderInlineMd(lines[i].trim().slice(2)) + '</li>');
          i++;
        }
        out.push('<ul>' + ul.join('') + '</ul>');
        continue;
      }
      out.push('<p>' + renderInlineMd(s) + '</p>');
      i++;
    }
    return out.join('') || '<p style="color:var(--mute)">（暂无正文内容）</p>';
  }

  // ---------------- 文件 Base64 工具 ----------------
  function fileToBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var res = String(reader.result || '');
        var idx = res.indexOf(',');
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = function () { reject(new Error('读取文件失败: ' + file.name)); };
      reader.readAsDataURL(file);
    });
  }

  // ---------------- 站长登录弹窗 ----------------
  function openAuthModal() {
    if (!runtime.isLocalServer) return;
    var m = $('modal-auth');
    if (!m) return;
    var hint = $('auth-mode-desc');
    var input = $('auth-token-input');
    var msg = $('auth-status');
    msg.textContent = '';
    msg.className = 'status-msg';
    input.value = '';
    hint.innerHTML = '当前为 <strong>本地服务模式 (--serve)</strong>：输入本地管理口令（默认 <code>zdr</code>，终端启动时可查看），或输入本地配置的授权令牌。';
    input.placeholder = '输入本地管理口令（默认 zdr）';
    m.hidden = false;
    setTimeout(function () { input.focus(); }, 40);
  }

  // ---------------- 传入 / 编辑笔记弹窗 ----------------
  function sanitizeFilename(name) {
    var clean = name.replace(/[\\/:*?"<>|#%?&\s()\[\]+]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    return clean || ('media-' + Date.now());
  }

  function suggestSlug(title) {
    var ascii = (title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (ascii.length >= 3) return ascii.slice(0, 60);
    var d = new Date();
    var pad = function (n) { return n < 10 ? '0' + n : '' + n; };
    return 'note-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes());
  }

  function parseMdFrontMatterClient(raw) {
    var lines = String(raw || '').split(/\r?\n/);
    if (!lines.length || lines[0].trim() !== '---') {
      var bodyLines = lines.slice();
      var title = '';
      for (var j = 0; j < bodyLines.length; j++) {
        var s = bodyLines[j].trim();
        if (!s) continue;
        if (s.indexOf('# ') === 0) {
          title = s.slice(2).trim();
          bodyLines.splice(j, 1);
        }
        break;
      }
      return { meta: { title: title }, body: bodyLines.join('\n').replace(/^\n+/, '') };
    }
    var meta = {};
    for (var i = 1; i < lines.length; i++) {
      if (lines[i].trim() === '---') {
        return { meta: meta, body: lines.slice(i + 1).join('\n').replace(/^\n+/, '') };
      }
      var idx = lines[i].indexOf(':');
      if (idx > 0) {
        meta[lines[i].slice(0, idx).trim()] = lines[i].slice(idx + 1).trim();
      }
    }
    return { meta: meta, body: raw };
  }

  function clearStagedFiles() {
    runtime.stagedFiles.forEach(function (sf) {
      if (sf.blobUrl) { try { URL.revokeObjectURL(sf.blobUrl); } catch (e) {} }
    });
    runtime.stagedFiles = [];
    runtime.removePaths = [];
    renderStagedFiles();
  }

  function insertAtCursor(textarea, snippet) {
    var start = textarea.selectionStart || 0;
    var end = textarea.selectionEnd || 0;
    var val = textarea.value;
    var prefix = (start > 0 && val[start - 1] !== '\n') ? '\n\n' : '';
    var suffix = '\n';
    textarea.value = val.slice(0, start) + prefix + snippet + suffix + val.slice(end);
    var pos = start + prefix.length + snippet.length + suffix.length;
    textarea.selectionStart = textarea.selectionEnd = pos;
    textarea.focus();
  }

  function addMediaFiles(fileList, autoInsert) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    var mdArea = $('note-body');
    files.forEach(function (file) {
      if (!runtime.isLocalServer && file.size > 95 * 1024 * 1024) {
        showToast('⚠️ ' + file.name + ' 超过 95MB，GitHub 限制单文件 <100MB，建议压缩或使用外部视频链接', 5000);
        return;
      }
      var safeName = sanitizeFilename(file.name);
      var isVid = (file.type && file.type.indexOf('video/') === 0) || VIDEO_RE.test(safeName);
      var folder = isVid ? 'videos/' : 'images/';
      var relPath = folder + safeName;

      // 替换同名待传文件
      runtime.stagedFiles = runtime.stagedFiles.filter(function (x) {
        if (x.relPath === relPath) {
          if (x.blobUrl) { try { URL.revokeObjectURL(x.blobUrl); } catch (e) {} }
          return false;
        }
        return true;
      });

      var blobUrl = URL.createObjectURL(file);
      runtime.stagedFiles.push({
        name: safeName,
        relPath: relPath,
        kind: isVid ? 'video' : 'image',
        file: file,
        blobUrl: blobUrl,
        existing: false
      });

      if (autoInsert && mdArea) {
        var label = safeName.replace(/\.[^.]+$/, '');
        insertAtCursor(mdArea, '![' + label + '](' + relPath + ')');
      }
    });
    renderStagedFiles();
    refreshLivePreviewIfOpen();
  }

  function renderStagedFiles() {
    var box = $('staged-list');
    if (!box) return;
    if (!runtime.stagedFiles.length) {
      box.innerHTML = '';
      return;
    }
    var coverInput = $('note-cover');
    box.innerHTML = runtime.stagedFiles.map(function (sf, idx) {
      var thumbHtml = sf.kind === 'video'
        ? '<video class="staged-thumb" src="' + esc(sf.blobUrl || sf.previewUrl || '') + '" muted preload="metadata"></video>'
        : '<img class="staged-thumb" src="' + esc(sf.blobUrl || sf.previewUrl || '') + '" alt="">';
      var coverBtn = sf.kind === 'image'
        ? '<button type="button" class="link-btn" data-act="cover" data-idx="' + idx + '">'
          + ((coverInput && coverInput.value === sf.relPath) ? '★ 已设封面' : '设为封面') + '</button>'
        : '<span style="color:var(--mute)">🎬 视频</span>';
      return '<div class="staged-card">'
        + thumbHtml
        + '<div class="staged-info">'
        + '<div class="staged-name" title="' + esc(sf.relPath) + '">' + esc(sf.name) + '</div>'
        + '<div class="staged-btns">'
        + '<button type="button" class="link-btn" data-act="insert" data-idx="' + idx + '">插入正文</button>'
        + coverBtn
        + '<button type="button" class="link-btn danger" data-act="remove" data-idx="' + idx + '">移除</button>'
        + '</div></div></div>';
    }).join('');
  }

  function refreshLivePreviewIfOpen() {
    var pbox = $('note-preview');
    var mdArea = $('note-body');
    if (pbox && !pbox.hidden && mdArea) {
      pbox.innerHTML = renderMarkdownPreview(mdArea.value);
    }
  }

  function todayStr() {
    var d = new Date();
    var pad = function (n) { return n < 10 ? '0' + n : '' + n; };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function openEditorModal(editSlug) {
    if (!runtime.isLocalServer) return;
    if (!runtime.isOwner) { openAuthModal(); return; }
    var m = $('modal-editor');
    if (!m) return;
    clearStagedFiles();
    runtime.editingSlug = editSlug || null;
    $('editor-modal-title').textContent = editSlug ? ('编辑笔记：' + editSlug) : '传入笔记（支持 Markdown / 图片 / 视频）';
    $('note-title').value = '';
    $('note-slug').value = editSlug || '';
    $('note-slug').disabled = !!editSlug;
    $('note-slug').dataset.touched = editSlug ? '1' : '';
    $('note-date').value = todayStr();
    if ($('note-column')) $('note-column').value = '';
    $('note-tags').value = '';
    $('note-summary').value = '';
    $('note-order').value = '0';
    $('note-cover').value = '';
    $('note-body').value = '';
    $('editor-status').textContent = '';
    $('editor-status').className = 'status-msg';
    switchEditorTab('write');
    m.hidden = false;

    if (editSlug) {
      $('editor-status').textContent = '正在加载现有笔记内容…';
      loadExistingNote(editSlug).then(function (data) {
        var parsed = parseMdFrontMatterClient(data.raw);
        $('note-title').value = parsed.meta.title || editSlug;
        $('note-date').value = parsed.meta.date || todayStr();
        if ($('note-column')) $('note-column').value = parsed.meta.column || '';
        $('note-tags').value = parsed.meta.tags || '';
        $('note-summary').value = parsed.meta.summary || '';
        $('note-order').value = parsed.meta.order || '0';
        $('note-cover').value = parsed.meta.cover || '';
        $('note-body').value = parsed.body || '';
        (data.images || []).forEach(function (name) {
          runtime.stagedFiles.push({
            name: name,
            relPath: 'images/' + name,
            kind: VIDEO_RE.test(name) ? 'video' : 'image',
            file: null,
            previewUrl: rootPrefix + '/assets/' + editSlug + '/' + name,
            existing: true
          });
        });
        (data.videos || []).forEach(function (name) {
          runtime.stagedFiles.push({
            name: name,
            relPath: 'videos/' + name,
            kind: 'video',
            file: null,
            previewUrl: rootPrefix + '/assets/' + editSlug + '/videos/' + name,
            existing: true
          });
        });
        renderStagedFiles();
        $('editor-status').textContent = '';
      }).catch(function (err) {
        $('editor-status').textContent = '加载失败：' + err.message;
        $('editor-status').className = 'status-msg err';
      });
    }
  }

  function loadExistingNote(slug) {
    return fetch('/api/notes/' + encodeURIComponent(slug), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d.ok) throw new Error(d.error || '读取笔记失败');
        return d;
      });
  }

  function switchEditorTab(mode) {
    var btnW = $('tab-write');
    var btnP = $('tab-preview');
    var area = $('note-body');
    var pbox = $('note-preview');
    if (!btnW || !btnP) return;
    if (mode === 'preview') {
      btnW.classList.remove('active');
      btnP.classList.add('active');
      area.hidden = true;
      pbox.hidden = false;
      pbox.innerHTML = renderMarkdownPreview(area.value);
    } else {
      btnP.classList.remove('active');
      btnW.classList.add('active');
      pbox.hidden = true;
      area.hidden = false;
    }
  }

  function buildFullNoteMarkdown() {
    var title = $('note-title').value.trim();
    var d = $('note-date').value.trim() || todayStr();
    var col = ($('note-column') && $('note-column').value || '').trim();
    var tags = $('note-tags').value.trim();
    var summary = $('note-summary').value.trim().replace(/\r?\n/g, ' ');
    var orderVal = parseInt($('note-order').value, 10) || 0;
    var cover = $('note-cover').value.trim();
    var body = $('note-body').value.replace(/^\r?\n+/, '');

    var fm = [
      '---',
      'title: ' + title,
      'date: ' + d
    ];
    if (col) fm.push('column: ' + col);
    fm.push(
      'tags: ' + tags,
      'summary: ' + summary,
      'cover: ' + cover
    );
    if (orderVal !== 0) fm.push('order: ' + orderVal);
    fm.push('---', '', body);
    if (body && body[body.length - 1] !== '\n') fm.push('');
    return fm.join('\n');
  }

  function submitEditor() {
    var title = $('note-title').value.trim();
    var slug = ($('note-slug').value || '').trim();
    var statusEl = $('editor-status');
    var btnSave = $('btn-save-note');

    if (!title) {
      statusEl.textContent = '请填写笔记标题';
      statusEl.className = 'status-msg err';
      $('note-title').focus();
      return;
    }
    if (!slug) {
      slug = suggestSlug(title);
      $('note-slug').value = slug;
    }
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(slug)) {
      statusEl.textContent = 'URL 标识 (slug) 仅支持英文、数字、连字符 - 和下划线 _';
      statusEl.className = 'status-msg err';
      $('note-slug').focus();
      return;
    }

    var markdown = buildFullNoteMarkdown();
    var newFiles = runtime.stagedFiles.filter(function (x) { return !x.existing && x.file; });
    btnSave.disabled = true;
    statusEl.className = 'status-msg';

    if (!runtime.isLocalServer) {
      btnSave.disabled = false;
      return;
    }
    statusEl.textContent = '正在编码并写入本地笔记库…';
    Promise.all(newFiles.map(function (nf) {
      return fileToBase64(nf.file).then(function (b64) {
        return { path: nf.relPath, data_b64: b64 };
      });
    })).then(function (encodedFiles) {
      return fetch('/api/notes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + runtime.token
        },
        body: JSON.stringify({
          slug: slug,
          markdown: markdown,
          files: encodedFiles,
          remove_files: runtime.removePaths
        })
      });
    }).then(function (r) {
      return r.json().then(function (d) {
        if (!r.ok || !d.ok) throw new Error((d && d.error) || '保存失败');
        return d;
      });
    }).then(function () {
      $('modal-editor').hidden = true;
      showToast('✅ 笔记已保存并完成构建！即将跳转…');
      var target = (pageType === 'note') ? ('./' + slug + '.html') : ('notes/' + slug + '.html');
      setTimeout(function () { location.href = target; }, 350);
    }).catch(function (err) {
      statusEl.textContent = '保存失败：' + err.message;
      statusEl.className = 'status-msg err';
    }).finally(function () {
      btnSave.disabled = false;
    });
  }

  // ---------------- 删除笔记确认弹窗 ----------------
  var pendingDelete = null;
  function askDeleteNote(slug, title) {
    if (!runtime.isLocalServer) return;
    if (!runtime.isOwner) { openAuthModal(); return; }
    pendingDelete = { slug: slug, title: title || slug };
    $('del-note-title').textContent = pendingDelete.title + ' (' + slug + ')';
    $('del-status').textContent = '';
    $('del-status').className = 'status-msg';
    $('modal-delete').hidden = false;
  }

  function confirmDeleteNote() {
    if (!pendingDelete) return;
    var slug = pendingDelete.slug;
    var btn = $('btn-confirm-delete');
    var statusEl = $('del-status');
    btn.disabled = true;
    statusEl.className = 'status-msg';
    statusEl.textContent = '正在删除笔记…';

    if (!runtime.isLocalServer) {
      btn.disabled = false;
      return;
    }
    fetch('/api/notes/' + encodeURIComponent(slug), {
      method: 'DELETE',
      headers: { 'Authorization': 'Bearer ' + runtime.token }
    }).then(function (r) {
      return r.json().then(function (d) {
        if (!r.ok || !d.ok) throw new Error((d && d.error) || '删除失败');
        return d;
      });
    }).then(function () {
      markRecentlyDeleted(slug);
      $('modal-delete').hidden = true;
      showToast('🗑 已删除笔记：' + slug);
      if (pageType === 'note') {
        setTimeout(function () { location.href = '../index.html'; }, 300);
      } else {
        var li = document.querySelector('.card-li[data-slug="' + slug + '"]');
        if (li) li.remove();
        var countEl = $('n');
        if (countEl) countEl.textContent = String(Math.max(0, (parseInt(countEl.textContent, 10) || 1) - 1));
      }
    }).catch(function (err) {
      statusEl.textContent = '删除失败：' + err.message;
      statusEl.className = 'status-msg err';
    }).finally(function () {
      btn.disabled = false;
    });
  }

  // ---------------- 事件绑定 ----------------
  function bindEvents() {
    var btnTheme = $('btn-theme');
    if (btnTheme) btnTheme.addEventListener('click', toggleTheme);

    var btnLogin = $('btn-owner-login');
    if (btnLogin) btnLogin.addEventListener('click', openAuthModal);

    var btnLogout = $('btn-owner-logout');
    if (btnLogout) btnLogout.addEventListener('click', function () {
      clearSession();
      showToast('已退出站长管理模式');
    });

    var btnNewNote = $('btn-new-note');
    if (btnNewNote) btnNewNote.addEventListener('click', function () { openEditorModal(null); });

    var btnGitPush = $('btn-git-push');
    if (btnGitPush) {
      btnGitPush.addEventListener('click', function () {
        if (!runtime.isOwner) { openAuthModal(); return; }
        btnGitPush.disabled = true;
        var oldTxt = btnGitPush.textContent;
        btnGitPush.textContent = '⏳ 正在同步双仓…';
        fetch('/api/push', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + runtime.token
          },
          body: JSON.stringify({})
        }).then(function (r) { return r.json().then(function (d) { if (!r.ok || !d.ok) throw new Error((d && d.error) || '推送失败'); return d; }); })
          .then(function (d) {
            showToast(d.message || '☁️ 已同步私有源码仓与线上静态站！', 4500);
          }).catch(function (err) {
            showToast('推送失败：' + err.message, 5000);
          }).finally(function () {
            btnGitPush.disabled = false;
            btnGitPush.textContent = oldTxt;
          });
      });
    }

    var btnEditNote = $('btn-edit-note');
    if (btnEditNote) btnEditNote.addEventListener('click', function () { openEditorModal(currentSlug); });

    var btnDelNotePage = $('btn-delete-note-page');
    if (btnDelNotePage) btnDelNotePage.addEventListener('click', function () {
      askDeleteNote(currentSlug, currentTitle);
    });

    // 关闭弹窗按钮与遮罩点击
    Array.prototype.slice.call(document.querySelectorAll('[data-close-modal]')).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-close-modal');
        if ($(id)) $(id).hidden = true;
      });
    });

    // 站长登录提交
    var authForm = $('form-auth');
    if (authForm) {
      authForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var token = ($('auth-token-input').value || '').trim();
        var msg = $('auth-status');
        var btn = $('btn-auth-submit');
        if (!token) {
          msg.textContent = '请输入口令或 Token';
          msg.className = 'status-msg err';
          return;
        }
        btn.disabled = true;
        msg.textContent = '正在验证权限…';
        msg.className = 'status-msg';

        verifyLocalToken(token).then(function (d) {
          return { mode: 'local', user: d.user || 'ZDR (本地)' };
        }).then(function (res) {
          runtime.isOwner = true;
          runtime.authMode = res.mode;
          runtime.token = token;
          runtime.user = res.user;
          try {
            localStorage.setItem(TOKEN_KEY, token);
            localStorage.setItem(MODE_KEY, res.mode);
            localStorage.setItem(USER_KEY, res.user);
          } catch (ex) {}
          applyOwnerUI();
          $('modal-auth').hidden = true;
          showToast('🔓 已进入站长管理模式（可传入笔记 / 视频 / 删除笔记）');
        }).catch(function (err) {
          msg.textContent = err.message || '验证失败';
          msg.className = 'status-msg err';
        }).finally(function () {
          btn.disabled = false;
        });
      });
    }

    // 标题自动生成 slug
    var titleInput = $('note-title');
    var slugInput = $('note-slug');
    if (slugInput) {
      slugInput.addEventListener('input', function () {
        slugInput.dataset.touched = slugInput.value.trim() ? '1' : '';
      });
    }
    if (titleInput && slugInput) {
      titleInput.addEventListener('input', function () {
        if (!slugInput.disabled && !slugInput.dataset.touched) {
          slugInput.value = suggestSlug(titleInput.value);
        }
      });
    }

    // 导入 .md 文件
    var mdFileInput = $('input-import-md');
    var btnImportMd = $('btn-import-md');
    if (btnImportMd && mdFileInput) {
      btnImportMd.addEventListener('click', function () { mdFileInput.click(); });
      mdFileInput.addEventListener('change', function () {
        var f = mdFileInput.files && mdFileInput.files[0];
        if (!f) return;
        var reader = new FileReader();
        reader.onload = function () {
          var parsed = parseMdFrontMatterClient(String(reader.result || ''));
          if (parsed.meta.title) $('note-title').value = parsed.meta.title;
          else if (!$('note-title').value) $('note-title').value = f.name.replace(/\.md$/i, '');
          if (parsed.meta.date) $('note-date').value = parsed.meta.date;
          if (parsed.meta.column && $('note-column')) $('note-column').value = parsed.meta.column;
          if (parsed.meta.tags) $('note-tags').value = parsed.meta.tags;
          if (parsed.meta.summary) $('note-summary').value = parsed.meta.summary;
          if (parsed.meta.order) $('note-order').value = parsed.meta.order;
          if (parsed.meta.cover) $('note-cover').value = parsed.meta.cover;
          $('note-body').value = parsed.body || '';
          if (!slugInput.disabled && !slugInput.dataset.touched) {
            var baseSlug = f.name.replace(/\.md$/i, '');
            slugInput.value = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(baseSlug) && baseSlug.toLowerCase() !== 'note'
              ? baseSlug.toLowerCase()
              : suggestSlug($('note-title').value);
          }
          refreshLivePreviewIfOpen();
          showToast('📄 已导入 Markdown 文件：' + f.name);
        };
        reader.readAsText(f, 'utf-8');
        mdFileInput.value = '';
      });
    }

    // 选择图片或视频
    var mediaInput = $('input-upload-media');
    var btnPickMedia = $('btn-pick-media');
    if (btnPickMedia && mediaInput) {
      btnPickMedia.addEventListener('click', function () { mediaInput.click(); });
      mediaInput.addEventListener('change', function () {
        addMediaFiles(mediaInput.files, true);
        mediaInput.value = '';
      });
    }

    // 拖拽上传支持（含 .md、图片、视频）
    var dropzone = $('media-dropzone');
    if (dropzone) {
      ['dragenter', 'dragover'].forEach(function (ev) {
        dropzone.addEventListener(ev, function (e) {
          e.preventDefault();
          dropzone.classList.add('dragover');
        });
      });
      ['dragleave', 'drop'].forEach(function (ev) {
        dropzone.addEventListener(ev, function (e) {
          e.preventDefault();
          dropzone.classList.remove('dragover');
        });
      });
      dropzone.addEventListener('drop', function (e) {
        var files = Array.prototype.slice.call((e.dataTransfer && e.dataTransfer.files) || []);
        var media = [];
        files.forEach(function (f) {
          if (/\.md$/i.test(f.name)) {
            var r = new FileReader();
            r.onload = function () {
              var parsed = parseMdFrontMatterClient(String(r.result || ''));
              if (parsed.meta.title) $('note-title').value = parsed.meta.title;
              if (parsed.meta.date) $('note-date').value = parsed.meta.date;
              if (parsed.meta.column && $('note-column')) $('note-column').value = parsed.meta.column;
              if (parsed.meta.tags) $('note-tags').value = parsed.meta.tags;
              if (parsed.meta.summary) $('note-summary').value = parsed.meta.summary;
              if (parsed.meta.cover) $('note-cover').value = parsed.meta.cover;
              $('note-body').value = parsed.body || '';
              if (!slugInput.disabled && !slugInput.dataset.touched) {
                slugInput.value = suggestSlug($('note-title').value || f.name.replace(/\.md$/i, ''));
              }
            };
            r.readAsText(f, 'utf-8');
          } else {
            media.push(f);
          }
        });
        if (media.length) addMediaFiles(media, true);
      });
    }

    // 剪贴板粘贴图片
    var noteBody = $('note-body');
    if (noteBody) {
      noteBody.addEventListener('paste', function (e) {
        var items = (e.clipboardData && e.clipboardData.items) || [];
        var pasted = [];
        for (var i = 0; i < items.length; i++) {
          if (items[i].kind === 'file') {
            var f = items[i].getAsFile();
            if (f) pasted.push(f);
          }
        }
        if (pasted.length) {
          e.preventDefault();
          addMediaFiles(pasted, true);
        }
      });
    }

    // 待上传媒体卡片操作（插入正文 / 设为封面 / 移除）
    var stagedBox = $('staged-list');
    if (stagedBox) {
      stagedBox.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-act]');
        if (!btn) return;
        var act = btn.getAttribute('data-act');
        var idx = parseInt(btn.getAttribute('data-idx'), 10);
        var sf = runtime.stagedFiles[idx];
        if (!sf) return;
        if (act === 'insert') {
          var label = sf.name.replace(/\.[^.]+$/, '');
          insertAtCursor($('note-body'), '![' + label + '](' + sf.relPath + ')');
          refreshLivePreviewIfOpen();
        } else if (act === 'cover') {
          $('note-cover').value = sf.relPath;
          renderStagedFiles();
        } else if (act === 'remove') {
          if (sf.existing) runtime.removePaths.push(sf.relPath);
          if (sf.blobUrl) { try { URL.revokeObjectURL(sf.blobUrl); } catch (ex) {} }
          runtime.stagedFiles.splice(idx, 1);
          if ($('note-cover').value === sf.relPath) $('note-cover').value = '';
          renderStagedFiles();
          refreshLivePreviewIfOpen();
        }
      });
    }

    var tabW = $('tab-write'), tabP = $('tab-preview');
    if (tabW) tabW.addEventListener('click', function () { switchEditorTab('write'); });
    if (tabP) tabP.addEventListener('click', function () { switchEditorTab('preview'); });

    var btnSaveNote = $('btn-save-note');
    if (btnSaveNote) btnSaveNote.addEventListener('click', submitEditor);

    var btnConfirmDel = $('btn-confirm-delete');
    if (btnConfirmDel) btnConfirmDel.addEventListener('click', confirmDeleteNote);

    // 委托处理首页卡片上的删除按钮
    document.addEventListener('click', function (e) {
      var delCardBtn = e.target.closest('[data-del-slug]');
      if (delCardBtn) {
        e.preventDefault();
        e.stopPropagation();
        askDeleteNote(delCardBtn.getAttribute('data-del-slug'), delCardBtn.getAttribute('data-del-title'));
      }
    });
  }

  // ---------------- 互动角色伙伴系统（大肥鱼 & 手绘小木箱） ----------------
  function initMascot() {
    var actor = $('mascot-actor');
    var bodyWrap = $('mascot-body-wrap');
    var sprite = $('mascot-sprite');
    var shadow = $('mascot-shadow');
    var bubble = $('mascot-bubble');
    var bubbleName = $('mascot-bubble-name');
    var bubbleText = $('mascot-bubble-text');
    var fxLayer = $('mascot-fx-layer');
    var recallBtn = $('mascot-recall');
    var btnChar = $('mascot-btn-char');
    var btnPatrol = $('mascot-btn-patrol');
    if (!actor || !sprite || !bodyWrap) return;

    var FRAMES = {
      front: 0, side: 1, back: 2, happy: 3,
      love: 4, shy: 5, idea: 6, thinking: 7,
      surprised: 8, confused: 9, sleepy: 10, music: 11,
      sad: 12, angry: 13, ko: 14, star: 15,
      blink: 16, half_blink: 17, walk_a: 18, walk_b: 19
    };

    var CHARS = {
      dafeiyu: {
        id: 'dafeiyu',
        name: '🐟 大肥鱼',
        nextLabel: '📦 换小木箱',
        recallLabel: '🐟 召唤大肥鱼',
        atlas: rootPrefix + '/assets/mascots/dafeiyu.webp',
        speed: 82,
        pokes: [
          { f: 'happy', p: '✨', t: '少侠留步～我是大肥鱼！今天想翻阅哪一卷江湖手札？' },
          { f: 'shy', p: '💗', t: '诶嘿，点上方「江湖专栏」可以按卷宗连着读秘籍哦！' },
          { f: 'idea', p: '💡', t: '藏经阁小窍门：按键盘 / 键，一秒唤出搜索！' },
          { f: 'love', p: '❤️', t: '在空白宣纸处轻点鼠标，还能看到水墨晕染涟漪呢～' },
          { f: 'star', p: '⭐', t: '按住我可以拎起来晃，双击我还能原地施展轻功空翻！' }
        ],
        warnLine: '诶？！连戳我干嘛呀，发型要乱啦！',
        angryLine: '哼！再戳我要冒烟罢工啦！(╯°□°)╯ 💢',
        dizzyLine: '呜哇——摇得脑瓜转圈圈啦 @﹏@'
      },
      box: {
        id: 'box',
        name: '📦 小木箱',
        nextLabel: '🐟 换大肥鱼',
        recallLabel: '📦 召唤小木箱',
        atlas: rootPrefix + '/assets/mascots/box.webp',
        speed: 94,
        pokes: [
          { f: 'happy', p: '✨', t: '咔哒！我是装满干货的手绘小木箱～' },
          { f: 'shy', p: '🎵', t: '敲敲木箱听回响～点「随机看文」我给你抽一篇！' },
          { f: 'idea', p: '💡', t: '叮！点右上角「🖌️ 墨韵」可以随时切换动静书卷模式哦！' },
          { f: 'star', p: '🌟', t: '变身魔法师小木箱！祝你今天代码零报错～' },
          { f: 'love', p: '❤️', t: '把视频或图片拖进「传入笔记」，我也能陪你一起看！' }
        ],
        warnLine: '喂喂！再敲箱子盖要松啦！',
        angryLine: '咔嚓！！咬你一口！（开盖露牙）💢',
        dizzyLine: '救命——箱子里的笔记要摇散架啦 @﹏@'
      }
    };

    // 预加载两套图集，切换零闪烁
    Object.keys(CHARS).forEach(function (k) {
      var img = new Image();
      img.src = CHARS[k].atlas;
    });

    var savedChar = 'dafeiyu';
    var savedPatrol = true;
    var savedMin = false;
    try {
      savedChar = localStorage.getItem('zdr_mascot_char') || 'dafeiyu';
      if (!CHARS[savedChar]) savedChar = 'dafeiyu';
      var pRaw = localStorage.getItem('zdr_mascot_patrol');
      if (pRaw === '0') savedPatrol = false;
      savedMin = localStorage.getItem('zdr_mascot_min') === '1';
    } catch (e) {}

    var actorW = window.innerWidth <= 820 ? 92 : 118;
    var initX = Math.max(20, window.innerWidth - actorW - 34);

    var st = {
      charId: savedChar,
      patrol: savedPatrol,
      minimized: savedMin,
      x: initX,
      y: 0,       // 向上跳跃/拖拽的高度 (>= 0)
      vx: 0,
      vy: 0,
      facing: -1, // -1 朝左(原图默认朝向), 1 朝右(水平翻转)
      frame: 'front',
      mode: 'idle', // 'idle' | 'walk' | 'jump' | 'spin' | 'drag' | 'sleep'
      targetX: initX,
      nextDecisionAt: performance.now() + 4200,
      emotionUntil: 0,
      emotionFrame: 'front',
      squashX: 1,
      squashY: 1,
      tiltDeg: 0,
      spinTimer: 0,
      flip360: false,
      flipAngle: 0,
      stepAcc: 0,
      dustAcc: 0,
      pokeCount: 0,
      lastPokeAt: 0,
      lastActiveAt: performance.now(),
      videoPlaying: false,
      musicNoteAcc: 0,
      sleepZAcc: 0,
      mouseX: -999,
      mouseY: -999,
      dragging: false,
      dragMoved: false,
      dragStartX: 0,
      dragStartY: 0,
      dragOffsetX: 0,
      dragOffsetY: 0,
      lastDragX: 0,
      shakeEnergy: 0,
      bubbleTimer: null,
      readBottomShown: false,
      nextBlinkAt: performance.now() + 2400 + Math.random() * 2600,
      blinkStartAt: 0,
      doubleBlink: false
    };

    function curChar() { return CHARS[st.charId] || CHARS.dafeiyu; }

    function setSpriteFrame(frameName) {
      var idx = FRAMES[frameName] != null ? FRAMES[frameName] : 0;
      var col = idx % 5;
      var row = Math.floor(idx / 5);
      var px = (col * 25) + '%';
      var py = (row * 100 / 3).toFixed(4) + '%';
      sprite.style.backgroundPosition = px + ' ' + py;
    }

    function syncCharSkin() {
      var c = curChar();
      sprite.style.backgroundImage = 'url("' + c.atlas + '")';
      if (btnChar) btnChar.textContent = c.nextLabel;
      if (recallBtn) recallBtn.textContent = c.recallLabel;
      if (btnPatrol) btnPatrol.textContent = st.patrol ? '📌 停在原地' : '🐾 自由巡游';
      if (bubbleName) bubbleName.textContent = c.name;
      setSpriteFrame(st.frame);
    }

    function spawnParticle(symbol, isDust) {
      if (!fxLayer || st.minimized) return;
      var el = document.createElement('span');
      el.className = isDust ? 'mascot-particle dust' : 'mascot-particle';
      if (!isDust) el.textContent = symbol;
      var dx = (Math.random() * 34 - 17).toFixed(1) + 'px';
      el.style.setProperty('--dx', dx);
      if (isDust) {
        el.style.left = (48 - st.facing * 16 + (Math.random() * 10 - 5)) + 'px';
        el.style.bottom = '6px';
        el.style.setProperty('--dx', (-st.facing * (10 + Math.random() * 10)).toFixed(1) + 'px');
      } else {
        el.style.left = (46 + Math.random() * 44) + 'px';
        el.style.top = (28 + Math.random() * 24) + 'px';
      }
      fxLayer.appendChild(el);
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, isDust ? 550 : 980);
    }

    function burstParticles(symbol, count) {
      for (var i = 0; i < count; i++) {
        (function (delay) {
          setTimeout(function () { spawnParticle(symbol, false); }, delay);
        })(i * 110);
      }
    }

    function say(text, duration) {
      if (!bubble || !bubbleText || st.minimized) return;
      bubbleName.textContent = curChar().name;
      bubbleText.textContent = text;
      bubble.hidden = false;
      // 防止靠近左右屏幕边缘时气泡被裁切
      var vw = window.innerWidth;
      var center = st.x + actorW / 2;
      var shift = 0;
      if (center < 135) shift = 135 - center;
      else if (center > vw - 135) shift = (vw - 135) - center;
      bubble.style.transform = 'translateX(calc(-50% + ' + Math.round(shift) + 'px))';

      clearTimeout(st.bubbleTimer);
      st.bubbleTimer = setTimeout(function () {
        bubble.hidden = true;
      }, duration || 3800);
    }

    function triggerJump(vyBoost, doFlip) {
      st.squashX = 1.16;
      st.squashY = 0.84;
      st.vy = vyBoost || 410;
      st.mode = 'jump';
      if (doFlip) {
        st.flip360 = true;
        st.flipAngle = 0;
      }
    }

    function react(frame, message, duration, particle) {
      st.lastActiveAt = performance.now();
      if (st.mode === 'sleep') st.mode = 'idle';
      st.emotionFrame = frame || 'happy';
      st.emotionUntil = performance.now() + (duration || 2800);
      if (message) say(message, duration || 3400);
      if (particle) burstParticles(particle, 2);
    }

    function pickNextWaypoint() {
      var vw = window.innerWidth;
      actorW = vw <= 820 ? 92 : 118;
      var minX = 16;
      var maxX = Math.max(20, vw - actorW - 18);
      // 宽屏下优先在正文两侧留白区活动（75%概率），偶尔横穿底部（25%概率），绝不长时间挡正文
      var sheetMargin = (vw - 900) / 2;
      if (sheetMargin > actorW + 32 && Math.random() < 0.76) {
        var goLeft = Math.random() < 0.5;
        if (goLeft) {
          return minX + Math.random() * Math.max(12, sheetMargin - actorW - 20);
        }
        var rightStart = vw - sheetMargin + 10;
        return Math.min(maxX, rightStart + Math.random() * Math.max(12, maxX - rightStart));
      }
      return minX + Math.random() * (maxX - minX);
    }

    function setMinimized(val) {
      st.minimized = !!val;
      try { localStorage.setItem('zdr_mascot_min', st.minimized ? '1' : '0'); } catch (e) {}
      actor.hidden = st.minimized;
      if (recallBtn) recallBtn.hidden = !st.minimized;
      if (!st.minimized) {
        st.x = Math.min(Math.max(16, st.x), Math.max(20, window.innerWidth - actorW - 24));
        triggerJump(360, false);
        react('happy', curChar().name.slice(2) + '来陪你读笔记啦 ✨', 2800, '✨');
      }
    }

    // 主动画物理循环
    var lastTs = performance.now();
    function tick(now) {
      var dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      if (!st.minimized && !document.hidden) {
        var vw = window.innerWidth;
        actorW = vw <= 820 ? 92 : 118;
        var maxX = Math.max(18, vw - actorW - 16);

        // 菜单朝向自适应：靠右半屏时菜单在角色左侧展开
        if (st.x > vw * 0.62) actor.classList.add('menu-left');
        else actor.classList.remove('menu-left');

        // 弹性形变恢复
        st.squashX += (1 - st.squashX) * Math.min(1, dt * 13);
        st.squashY += (1 - st.squashY) * Math.min(1, dt * 13);

        var targetTilt = 0;
        var bobY = 0;
        var activeFrame = 'front';

        if (st.dragging) {
          // 拖拽悬空摇摆 + 剧烈摇晃眩晕检测
          st.shakeEnergy = Math.max(0, st.shakeEnergy - dt * 260);
          targetTilt = Math.max(-24, Math.min(24, st.vx * 0.035));
          if (st.shakeEnergy > 180) {
            activeFrame = 'ko';
            if (!st.dizzySpoken) {
              st.dizzySpoken = true;
              say(curChar().dizzyLine, 2600);
              burstParticles('💫', 2);
            }
          } else {
            activeFrame = 'surprised';
          }
          st.vx *= 0.82;
        } else {
          // 重力与跳跃落地物理
          if (st.y > 0 || st.vy !== 0) {
            st.y += st.vy * dt;
            st.vy -= 1180 * dt;
            if (st.flip360) {
              st.flipAngle += dt * 760 * (st.facing >= 0 ? 1 : -1);
              if (Math.abs(st.flipAngle) >= 360) {
                st.flipAngle = 0;
                st.flip360 = false;
              }
            }
            if (st.y <= 0) {
              var impact = Math.min(1, Math.abs(st.vy) / 520);
              st.y = 0;
              if (impact > 0.42 && Math.abs(st.vy) > 220) {
                // 弹性小反弹
                st.squashX = 1 + 0.20 * impact;
                st.squashY = 1 - 0.20 * impact;
                spawnParticle('', true);
              }
              st.vy = 0;
              st.flip360 = false;
              st.flipAngle = 0;
              if (st.mode === 'jump') st.mode = 'idle';
            } else {
              var stretch = Math.max(-0.12, Math.min(0.14, st.vy / 2600));
              st.squashX = 1 - stretch * 0.65;
              st.squashY = 1 + stretch;
            }
          }

          // 原地 360° 转身炫技状态
          if (st.mode === 'spin') {
            st.spinTimer -= dt;
            var phase = Math.floor(((0.64 - st.spinTimer) / 0.64) * 4) % 4;
            if (phase === 0) { activeFrame = 'front'; }
            else if (phase === 1) { activeFrame = 'side'; st.facing = -1; }
            else if (phase === 2) { activeFrame = 'back'; }
            else { activeFrame = 'side'; st.facing = 1; }
            if (st.spinTimer <= 0) {
              st.mode = 'idle';
              activeFrame = 'star';
              st.emotionFrame = 'star';
              st.emotionUntil = now + 1400;
            }
          } else if (st.y > 2) {
            activeFrame = now < st.emotionUntil ? st.emotionFrame : 'happy';
          } else if (st.videoPlaying) {
            // 页面视频播放中：跟着节奏轻轻摇摆听歌
            activeFrame = 'music';
            targetTilt = Math.sin(now / 260) * 5.5;
            bobY = Math.abs(Math.sin(now / 260)) * 3.5;
            st.musicNoteAcc += dt;
            if (st.musicNoteAcc > 2.2) {
              st.musicNoteAcc = 0;
              spawnParticle(Math.random() < 0.5 ? '♪' : '♫', false);
            }
          } else if (now - st.lastActiveAt > 38000 && now >= st.emotionUntil) {
            // 长时间无操作：歪头打瞌睡 Zzz
            st.mode = 'sleep';
            activeFrame = 'sleepy';
            var slowBreath = Math.sin(now / 780);
            st.squashY = 1 + slowBreath * 0.016;
            st.squashX = 1 - slowBreath * 0.012;
            st.sleepZAcc += dt;
            if (st.sleepZAcc > 2.4) {
              st.sleepZAcc = 0;
              spawnParticle('💤', false);
            }
          } else if (st.mode === 'walk') {
            var dx = st.targetX - st.x;
            if (Math.abs(dx) <= 4) {
              st.x = st.targetX;
              st.mode = 'idle';
              st.nextDecisionAt = now + 5200 + Math.random() * 6400;
              activeFrame = 'front';
            } else {
              var dir = dx > 0 ? 1 : -1;
              st.facing = dir;
              var spd = curChar().speed;
              st.x += dir * spd * dt;
              st.stepAcc += dt * 11.5;
              bobY = Math.abs(Math.sin(st.stepAcc)) * 6.0;
              targetTilt = dir * 3.5 + Math.cos(st.stepAcc) * 1.6;
              // 4-step 真实迈腿序列：walk_a -> side -> walk_b -> side
              var walkSlot = Math.floor((st.stepAcc / (Math.PI / 2)) % 4);
              if (walkSlot < 0) walkSlot += 4;
              activeFrame = walkSlot === 0 ? 'walk_a' : (walkSlot === 2 ? 'walk_b' : 'side');
              st.dustAcc += dt;
              if (st.dustAcc > 0.34) {
                st.dustAcc = 0;
                spawnParticle('', true);
              }
            }
          } else {
            // Idle 待机呼吸 + 鼠标靠近朝向感知 + 自动巡游决策
            var breath = Math.sin(now / 460);
            bobY = Math.max(0, breath) * 1.6;
            targetTilt = Math.sin(now / 1100) * 1.6;

            var charCenterX = st.x + actorW / 2;
            var charCenterY = window.innerHeight - 75;
            var distMouse = Math.hypot(st.mouseX - charCenterX, st.mouseY - charCenterY);
            if (distMouse < 210 && st.mouseX > 0) {
              st.facing = st.mouseX > charCenterX ? 1 : -1;
            }

            if (now < st.emotionUntil) {
              activeFrame = st.emotionFrame;
              if (activeFrame === 'angry') {
                targetTilt = Math.sin(now / 38) * 7;
              }
            } else {
              // 自然随机丝滑眨眼（open -> half_blink -> blink -> half_blink -> open，偶发双眨眼）
              if (st.blinkStartAt === 0 && now >= st.nextBlinkAt) {
                st.blinkStartAt = now;
                st.doubleBlink = Math.random() < 0.18;
              }
              if (st.blinkStartAt > 0) {
                var bt = now - st.blinkStartAt;
                var totalDur = st.doubleBlink ? 360 : 170;
                var subT = bt % 180;
                if (bt >= totalDur) {
                  st.blinkStartAt = 0;
                  st.nextBlinkAt = now + 2400 + Math.random() * 3600;
                  activeFrame = 'front';
                } else if (subT < 42) {
                  activeFrame = 'half_blink';
                } else if (subT < 120) {
                  activeFrame = 'blink';
                } else {
                  activeFrame = 'half_blink';
                }
              } else {
                activeFrame = 'front';
              }
              if (st.patrol && now > st.nextDecisionAt && !actor.matches(':hover') && !actor.classList.contains('menu-open')) {
                if (Math.random() < 0.22) {
                  // 偶尔原地开心小跳一下
                  triggerJump(320, false);
                  st.emotionFrame = 'happy';
                  st.emotionUntil = now + 1100;
                  st.nextDecisionAt = now + 5000 + Math.random() * 5000;
                } else {
                  st.targetX = pickNextWaypoint();
                  st.mode = 'walk';
                }
              }
            }
          }

          st.x = Math.max(10, Math.min(maxX, st.x));
        }

        st.tiltDeg += (targetTilt - st.tiltDeg) * Math.min(1, dt * 12);
        if (st.frame !== activeFrame) {
          st.frame = activeFrame;
          setSpriteFrame(activeFrame);
        }

        var totalLift = st.y + bobY;
        actor.style.transform = 'translate3d(' + st.x.toFixed(1) + 'px, ' + (-totalLift).toFixed(1) + 'px, 0)';
        var isSideFrame = (st.frame === 'side' || st.frame === 'walk_a' || st.frame === 'walk_b');
        var flipScaleX = (isSideFrame ? (st.facing > 0 ? -1 : 1) : 1) * st.squashX;
        var rot = st.flip360 ? st.flipAngle : st.tiltDeg;
        bodyWrap.style.transform = 'scale(' + flipScaleX.toFixed(3) + ', ' + st.squashY.toFixed(3) + ') rotate(' + rot.toFixed(1) + 'deg)';

        if (shadow) {
          var shScale = Math.max(0.42, 1 - totalLift / 220);
          shadow.style.transform = 'translateY(' + totalLift.toFixed(1) + 'px) scale(' + shScale.toFixed(2) + ')';
          shadow.style.opacity = String(Math.max(0.18, 0.88 - totalLift / 190));
        }
      }

      requestAnimationFrame(tick);
    }

    // 拖拽与点击（戳一戳连击）
    actor.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.mascot-menu') || e.target.closest('.mascot-bubble')) return;
      if (e.button && e.button !== 0) return;
      st.lastActiveAt = performance.now();
      st.dragging = true;
      st.dragMoved = false;
      st.dizzySpoken = false;
      st.shakeEnergy = 0;
      st.dragStartX = e.clientX;
      st.dragStartY = e.clientY;
      st.dragOffsetX = e.clientX - st.x;
      st.dragOffsetY = e.clientY + st.y;
      st.lastDragX = e.clientX;
      actor.classList.add('dragging');
      try { actor.setPointerCapture(e.pointerId); } catch (ex) {}
    });

    actor.addEventListener('pointermove', function (e) {
      if (!st.dragging) return;
      var movedDist = Math.hypot(e.clientX - st.dragStartX, e.clientY - st.dragStartY);
      if (movedDist > 6) st.dragMoved = true;
      if (!st.dragMoved) return;
      var newX = e.clientX - st.dragOffsetX;
      var newY = Math.max(0, Math.min(window.innerHeight - 130, st.dragOffsetY - e.clientY));
      var deltaX = e.clientX - st.lastDragX;
      if (deltaX * st.vx < 0 && Math.abs(deltaX) > 6) {
        st.shakeEnergy += Math.abs(deltaX) * 2.1;
      } else {
        st.shakeEnergy += Math.abs(deltaX) * 0.45;
      }
      st.vx = deltaX * 14;
      st.lastDragX = e.clientX;
      st.x = Math.max(6, Math.min(window.innerWidth - actorW - 6, newX));
      st.y = newY;
      st.vy = 0;
    });

    function endPointer(e) {
      if (!st.dragging) return;
      st.dragging = false;
      actor.classList.remove('dragging');
      try { actor.releasePointerCapture(e.pointerId); } catch (ex) {}

      if (!st.dragMoved) {
        // 单击戳一戳互动
        var now = performance.now();
        st.pokeCount = (now - st.lastPokeAt < 2600) ? (st.pokeCount + 1) : 1;
        st.lastPokeAt = now;
        st.mode = 'idle';
        var c = curChar();

        if (st.pokeCount >= 5) {
          triggerJump(260, false);
          react('angry', c.angryLine, 3500, '💢');
          st.pokeCount = 0;
        } else if (st.pokeCount >= 3) {
          st.squashX = 1.14; st.squashY = 0.88;
          react('surprised', c.warnLine, 2600, '❗');
        } else {
          var pick = c.pokes[Math.floor(Math.random() * c.pokes.length)];
          triggerJump(290, false);
          react(pick.f, pick.t, 3800, pick.p);
          actor.classList.toggle('menu-open');
        }
      } else {
        // 拖拽松手后带重力自然落回地面
        st.mode = 'jump';
        st.vy = 40;
        st.nextDecisionAt = performance.now() + 6000;
        if (st.shakeEnergy > 180) {
          st.emotionFrame = 'ko';
          st.emotionUntil = performance.now() + 2400;
        }
      }
    }

    actor.addEventListener('pointerup', endPointer);
    actor.addEventListener('pointercancel', endPointer);

    // 双击触发空中 360° 翻滚炫技
    actor.addEventListener('dblclick', function (e) {
      if (e.target.closest('.mascot-menu')) return;
      e.preventDefault();
      triggerJump(480, true);
      react('star', '嘿咻——空中 360° 满分落地！🌟', 2800, '🌟');
    });

    // 快捷菜单动作
    var menuEl = $('mascot-menu');
    if (menuEl) {
      menuEl.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-m-act]');
        if (!btn) return;
        e.stopPropagation();
        var act = btn.getAttribute('data-m-act');
        actor.classList.remove('menu-open');

        if (act === 'char') {
          st.charId = st.charId === 'dafeiyu' ? 'box' : 'dafeiyu';
          try { localStorage.setItem('zdr_mascot_char', st.charId); } catch (ex) {}
          syncCharSkin();
          st.mode = 'spin';
          st.spinTimer = 0.64;
          triggerJump(360, false);
          say('嘭！切换成 ' + curChar().name + ' 登场啦 ✨', 3200);
          burstParticles('✨', 3);
        } else if (act === 'trick') {
          if (Math.random() < 0.5) {
            triggerJump(490, true);
            react('star', '看招！原地腾空大回环 🤸✨', 2800, '✨');
          } else {
            st.mode = 'spin';
            st.spinTimer = 0.64;
            burstParticles('🎵', 3);
            say('转个圈给你看正侧背三视图～ 💫', 2800);
          }
        } else if (act === 'random') {
          fetch(rootPrefix + '/search.json').then(function (r) { return r.json(); }).then(function (rows) {
            var pool = (rows || []).filter(function (x) { return x.slug && x.slug !== currentSlug; });
            if (!pool.length) pool = rows || [];
            if (!pool.length) { say('目前还没有其他笔记可以抽哦～', 2600); return; }
            var chosen = pool[Math.floor(Math.random() * pool.length)];
            triggerJump(420, false);
            react('idea', '抽到啦！带你去看《' + chosen.title + '》 🚀', 2400, '💡');
            var url = (pageType === 'note' ? './' : 'notes/') + chosen.slug + '.html';
            setTimeout(function () { location.href = url; }, 520);
          }).catch(function () {
            say('读取笔记列表失败啦，稍后再试～', 2600);
          });
        } else if (act === 'patrol') {
          st.patrol = !st.patrol;
          try { localStorage.setItem('zdr_mascot_patrol', st.patrol ? '1' : '0'); } catch (ex) {}
          syncCharSkin();
          if (st.patrol) {
            st.targetX = pickNextWaypoint();
            st.mode = 'walk';
            say('出发巡游咯～我会在页面两边溜达不挡你读字！', 3000);
          } else {
            st.mode = 'idle';
            react('shy', '收到！我就乖乖待在这个角落陪你～', 2800, '📌');
          }
        } else if (act === 'top') {
          st.mode = 'idle';
          st.frame = 'back';
          setSpriteFrame('back');
          triggerJump(500, false);
          burstParticles('🚀', 2);
          window.scrollTo({ top: 0, behavior: 'smooth' });
          setTimeout(function () {
            react('happy', '咻——已经回到页面最顶部啦！', 2400, '✨');
          }, 480);
        } else if (act === 'hide') {
          react('sad', '那我先躲去右下角啦，随时点按钮叫我出来哦～', 750);
          setTimeout(function () { setMinimized(true); }, 520);
        }
      });
    }

    if (recallBtn) {
      recallBtn.addEventListener('click', function () { setMinimized(false); });
    }

    // 全局用户活动与网页内容联动
    window.addEventListener('mousemove', function (e) {
      st.mouseX = e.clientX;
      st.mouseY = e.clientY;
      if (st.mode === 'sleep') {
        st.mode = 'idle';
        triggerJump(200, false);
        react('surprised', '唔…我没睡着！我只是闭眼思考了一下！', 2600);
      }
      st.lastActiveAt = performance.now();
    }, { passive: true });

    window.addEventListener('scroll', function () {
      st.lastActiveAt = performance.now();
      if (st.mode === 'sleep') st.mode = 'idle';
      if (pageType === 'note' && !st.readBottomShown) {
        var docH = document.documentElement.scrollHeight - window.innerHeight;
        if (docH > 380 && window.scrollY / docH > 0.84) {
          st.readBottomShown = true;
          react('love', '哇，整卷秘籍读到底啦！少侠好定力 ❤️', 3600, '❤️');
        }
      }
    }, { passive: true });

    document.addEventListener('click', function (e) {
      if (!actor.contains(e.target)) actor.classList.remove('menu-open');
    });

    // 搜索框打字思考联动
    var qInput = $('q');
    if (qInput) {
      qInput.addEventListener('focus', function () {
        st.emotionFrame = 'thinking';
        st.emotionUntil = performance.now() + 2000;
      });
    }

    var btnNew = $('btn-new-note');
    if (btnNew) {
      btnNew.addEventListener('click', function () {
        react('idea', '新笔记模式启动！直接把 .md、视频或截图拖进框里就行 💡', 3400, '✨');
      });
    }

    // 页面内 HTML5 视频播放联动（自动进入听歌律动状态）
    document.addEventListener('play', function (e) {
      if (e.target && e.target.tagName === 'VIDEO' && !e.target.classList.contains('staged-thumb')) {
        st.videoPlaying = true;
        say(st.charId === 'box' ? '戴上墨镜陪你一起看视频 😎🎵' : '开始播放视频啦，我安静陪你看 🎵', 2600);
      }
    }, true);
    function stopVideoWatch(e) {
      if (e.target && e.target.tagName === 'VIDEO' && !e.target.classList.contains('staged-thumb')) {
        st.videoPlaying = false;
        if (e.type === 'ended') {
          triggerJump(320, false);
          react('happy', '视频演示播放完啦！希望这卷手札对少侠有助益 ✨', 3400, '✨');
        }
      }
    }
    document.addEventListener('pause', stopVideoWatch, true);
    document.addEventListener('ended', stopVideoWatch, true);

    // 首次入站/进入文章的轻巧问候
    syncCharSkin();
    actor.hidden = st.minimized;
    if (recallBtn) recallBtn.hidden = !st.minimized;

    if (!st.minimized) {
      setTimeout(function () {
        var hasVid = pageType === 'note' && !!document.querySelector('.note video, .note iframe');
        var greetedKey = 'zdr_mascot_greeted';
        var alreadyGreeted = false;
        try { alreadyGreeted = sessionStorage.getItem(greetedKey) === '1'; } catch (e) {}
        if (hasVid) {
          react('music', '这篇笔记带有视频演示哦，点播放我陪你一起看 🎬', 3600, '🎵');
        } else if (!alreadyGreeted) {
          try { sessionStorage.setItem(greetedKey, '1'); } catch (e) {}
          var hr = new Date().getHours();
          var greet = hr < 6 ? '深夜还在钻研技术呀，注意休息护眼哦 🌙'
            : (hr < 12 ? '早上好呀！今天想查点什么笔记？☀️'
            : (hr < 18 ? '下午好～点我可以随机抽一篇笔记或者换角色玩哦 ✨'
            : '晚上好呀！欢迎来到 ZDR 的笔记库 ✨'));
          triggerJump(300, false);
          react('happy', greet, 4000, '✨');
        }
      }, 650);
    }

    window.zdrMascot = {
      react: react,
      jump: triggerJump,
      onRipple: function (rx, ry) {
        if (st.minimized || st.dragging) return;
        var cx = st.x + actorW / 2;
        var cy = window.innerHeight - 75;
        if (Math.hypot(rx - cx, ry - cy) < 195) {
          st.facing = rx > cx ? 1 : -1;
          triggerJump(260, false);
          var lines = [
            '好俊的点水轻功！这滴松烟墨晕得真漂亮 ✨',
            '少侠指尖有剑气，宣纸都泛起墨晕啦～',
            '小心别把朱砂墨点溅到我衣角上呀 💗'
          ];
          react('happy', lines[Math.floor(Math.random() * lines.length)], 2600, '✨');
        }
      }
    };
    requestAnimationFrame(tick);
  }

  // ---------------- 水墨意境动态背景（流云山岚 · 剑风墨竹 · 点水晕墨 · 朱砂进度） ----------------
  function initInkWashFX() {
    var prog = $('ink-progress');
    if (prog && pageType === 'note') {
      var updateProg = function () {
        var docH = document.documentElement.scrollHeight - window.innerHeight;
        var pct = docH > 40 ? Math.min(100, Math.max(0, (window.scrollY / docH) * 100)) : 0;
        prog.style.width = pct.toFixed(2) + '%';
      };
      window.addEventListener('scroll', updateProg, { passive: true });
      updateProg();
    }

    var cvs = $('ink-canvas');
    var btnFx = $('btn-ink-fx');
    if (!cvs || !cvs.getContext) return;
    var ctx = cvs.getContext('2d');

    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var enabled = !reduced;
    try {
      var saved = localStorage.getItem('zdr_ink_fx');
      if (saved === '0') enabled = false;
      if (saved === '1') enabled = true;
    } catch (e) {}

    function syncFxBtn() {
      if (!btnFx) return;
      btnFx.textContent = enabled ? '🖌️ 墨韵' : '🖌️ 静卷';
      btnFx.title = enabled ? '点击暂停水墨动态背景' : '点击开启水墨动态背景';
      cvs.style.opacity = enabled ? '1' : '0';
    }
    syncFxBtn();
    if (btnFx) {
      btnFx.addEventListener('click', function () {
        enabled = !enabled;
        try { localStorage.setItem('zdr_ink_fx', enabled ? '1' : '0'); } catch (e) {}
        syncFxBtn();
        showToast(enabled ? '🖌️ 已开启水墨流云与墨竹动效' : '📜 已切换为静谧宣纸书卷模式', 2200);
      });
    }

    var W = 0, H = 0, dpr = 1;
    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth;
      H = window.innerHeight;
      cvs.width = Math.floor(W * dpr);
      cvs.height = Math.floor(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener('resize', resize);

    // 1. 远山流岚烟云团
    var mists = [];
    for (var m = 0; m < 4; m++) {
      mists.push({
        x: Math.random() * W,
        y: H * (0.18 + 0.22 * m),
        r: 220 + Math.random() * 180,
        vx: (m % 2 === 0 ? 1 : -1) * (6 + Math.random() * 6),
        phase: Math.random() * Math.PI * 2
      });
    }

    // 2. 随风飘落墨竹叶
    var leaves = [];
    var LEAF_COUNT = W <= 820 ? 10 : 18;
    function makeLeaf(randomY) {
      return {
        x: Math.random() * (W + 120) - 60,
        y: randomY ? Math.random() * H : (-30 - Math.random() * 90),
        len: 13 + Math.random() * 12,
        wid: 3.0 + Math.random() * 2.2,
        vx: 14 + Math.random() * 18,
        vy: 18 + Math.random() * 20,
        ang: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 1.4,
        tumble: Math.random() * Math.PI * 2,
        tumbleSpd: 1.4 + Math.random() * 1.6,
        alpha: 0.13 + Math.random() * 0.16
      };
    }
    for (var i = 0; i < LEAF_COUNT; i++) leaves.push(makeLeaf(true));

    // 3. 点水晕墨涟漪 + 页边剑气淡墨游丝 + 远山飞鸟归林
    var ripples = [];
    var trail = [];
    var birds = [];
    var nextFlockAt = performance.now() + 2800;

    function spawnFlock() {
      var fromLeft = Math.random() < 0.65;
      var baseY = H * (0.12 + Math.random() * 0.24);
      var count = 2 + Math.floor(Math.random() * 3);
      for (var b = 0; b < count; b++) {
        birds.push({
          x: fromLeft ? (-30 - b * 26) : (W + 30 + b * 26),
          y: baseY + b * (10 + Math.random() * 8) * (b % 2 === 0 ? 1 : -1),
          vx: (fromLeft ? 1 : -1) * (34 + Math.random() * 14),
          vy: -3.5 - Math.random() * 4,
          span: 7.5 + Math.random() * 4.5,
          wing: Math.random() * Math.PI * 2,
          wingSpd: 4.4 + Math.random() * 1.8,
          alpha: 0.16 + Math.random() * 0.12
        });
      }
    }

    function addInkRipple(x, y, strong) {
      if (!enabled || ripples.length > 14) return;
      ripples.push({
        x: x,
        y: y,
        r: strong ? 4 : 2,
        maxR: strong ? (58 + Math.random() * 34) : (32 + Math.random() * 20),
        alpha: strong ? 0.22 : 0.11,
        cinnabar: strong && Math.random() < 0.28,
        seed: Math.random() * 10
      });
      if (strong && window.zdrMascot && window.zdrMascot.onRipple) {
        window.zdrMascot.onRipple(x, y);
      }
    }

    var mountainsEl = document.querySelector('.ink-mountains');
    if (mountainsEl) {
      window.addEventListener('scroll', function () {
        var shift = Math.min(36, window.scrollY * 0.045);
        mountainsEl.style.transform = 'translate3d(0, ' + shift.toFixed(1) + 'px, 0)';
      }, { passive: true });
    }

    var prevMx = -999, prevMy = -999, mouseVx = 0, mouseVy = 0, moveAcc = 0;
    window.addEventListener('mousemove', function (e) {
      if (prevMx > 0) {
        mouseVx = e.clientX - prevMx;
        mouseVy = e.clientY - prevMy;
        var spd = Math.hypot(mouseVx, mouseVy);
        moveAcc += spd;
        var marginW = (W - 880) / 2;
        var inMargin = marginW > 60 && (e.clientX < marginW || e.clientX > W - marginW);
        if (inMargin) {
          if (spd > 6 && trail.length < 36) {
            trail.push({ x: e.clientX, y: e.clientY, life: 1.0, w: Math.min(4.2, 1.2 + spd * 0.06) });
          }
          if (moveAcc > 190) {
            moveAcc = 0;
            addInkRipple(e.clientX, e.clientY, false);
          }
        }
      }
      prevMx = e.clientX;
      prevMy = e.clientY;
    }, { passive: true });

    window.addEventListener('click', function (e) {
      var t = e.target;
      if (t && t.closest('a, button, input, textarea, video, .modal-panel, .mascot-actor')) return;
      addInkRipple(e.clientX, e.clientY, true);
    }, { passive: true });

    var lastT = performance.now();
    function renderInk(now) {
      var dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
      lastT = now;

      if (enabled && !document.hidden) {
        ctx.clearRect(0, 0, W, H);
        var isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        var inkRgb = isDark ? '168, 196, 214' : '32, 42, 48';
        var mistRgb = isDark ? '90, 132, 158' : '44, 62, 72';

        // 绘制缓缓流动的水墨云岚
        for (var m = 0; m < mists.length; m++) {
          var ms = mists[m];
          ms.x += ms.vx * dt;
          if (ms.x > W + ms.r) ms.x = -ms.r;
          if (ms.x < -ms.r) ms.x = W + ms.r;
          var mAlpha = (isDark ? 0.042 : 0.036) * (0.75 + 0.25 * Math.sin(now / 2600 + ms.phase));
          var grad = ctx.createRadialGradient(ms.x, ms.y, 10, ms.x, ms.y, ms.r);
          grad.addColorStop(0, 'rgba(' + mistRgb + ',' + mAlpha.toFixed(4) + ')');
          grad.addColorStop(1, 'rgba(' + mistRgb + ',0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(ms.x, ms.y, ms.r, 0, Math.PI * 2);
          ctx.fill();
        }

        // 绘制水墨晕染涟漪（带宣纸不规则毛边渗透感）
        for (var r = ripples.length - 1; r >= 0; r--) {
          var rp = ripples[r];
          rp.r += (rp.maxR - rp.r) * dt * 2.8 + dt * 12;
          rp.alpha -= dt * 0.13;
          if (rp.alpha <= 0.004 || rp.r >= rp.maxR) {
            ripples.splice(r, 1);
            continue;
          }
          var colRgb = rp.cinnabar ? (isDark ? '224, 86, 74' : '166, 41, 31') : inkRgb;
          ctx.save();
          ctx.strokeStyle = 'rgba(' + colRgb + ',' + rp.alpha.toFixed(3) + ')';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          for (var s = 0; s <= 32; s++) {
            var a = (s / 32) * Math.PI * 2;
            var wobble = 1 + 0.06 * Math.sin(a * 5 + rp.seed) + 0.04 * Math.cos(a * 8 - rp.seed);
            var px = rp.x + Math.cos(a) * rp.r * wobble;
            var py = rp.y + Math.sin(a) * rp.r * wobble * 0.88;
            if (s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.stroke();

          var innerGrad = ctx.createRadialGradient(rp.x, rp.y, 0, rp.x, rp.y, rp.r);
          innerGrad.addColorStop(0, 'rgba(' + colRgb + ',0)');
          innerGrad.addColorStop(0.75, 'rgba(' + colRgb + ',' + (rp.alpha * 0.22).toFixed(3) + ')');
          innerGrad.addColorStop(1, 'rgba(' + colRgb + ',0)');
          ctx.fillStyle = innerGrad;
          ctx.fill();
          ctx.restore();
        }

        // 绘制随风飘落的写意墨竹叶（鼠标划过有剑风拂叶物理反馈）
        var gust = Math.sin(now / 3200) * 10;
        for (var j = 0; j < leaves.length; j++) {
          var lf = leaves[j];
          var dmx = lf.x - prevMx;
          var dmy = lf.y - prevMy;
          var distM = Math.hypot(dmx, dmy);
          if (distM < 115 && distM > 1) {
            var push = (1 - distM / 115) * 90 * dt;
            lf.x += (dmx / distM) * push + mouseVx * 0.15 * dt * 15;
            lf.y += (dmy / distM) * push + mouseVy * 0.15 * dt * 15;
            lf.spin += (Math.random() - 0.5) * 0.25;
          }

          lf.x += (lf.vx + gust) * dt;
          lf.y += lf.vy * dt;
          lf.ang += lf.spin * dt;
          lf.tumble += lf.tumbleSpd * dt;

          if (lf.y > H + 35 || lf.x > W + 80 || lf.x < -80) {
            leaves[j] = makeLeaf(false);
            continue;
          }

          ctx.save();
          ctx.translate(lf.x, lf.y);
          ctx.rotate(lf.ang);
          ctx.scale(1, Math.max(0.24, Math.abs(Math.cos(lf.tumble))));
          var la = isDark ? lf.alpha * 0.85 : lf.alpha;
          ctx.fillStyle = 'rgba(' + inkRgb + ',' + la.toFixed(3) + ')';
          ctx.beginPath();
          ctx.moveTo(-lf.len, 0);
          ctx.quadraticCurveTo(-lf.len * 0.25, -lf.wid, lf.len, 0);
          ctx.quadraticCurveTo(-lf.len * 0.25, lf.wid * 0.85, -lf.len, 0);
          ctx.fill();
          ctx.restore();
        }

        // 绘制页边剑气水墨游丝
        if (trail.length > 1) {
          for (var ti = trail.length - 1; ti >= 0; ti--) {
            trail[ti].life -= dt * 2.2;
            if (trail[ti].life <= 0) trail.splice(ti, 1);
          }
          for (var tk = 1; tk < trail.length; tk++) {
            var p0 = trail[tk - 1], p1 = trail[tk];
            if (Math.hypot(p1.x - p0.x, p1.y - p0.y) > 95) continue;
            ctx.strokeStyle = 'rgba(' + inkRgb + ',' + (p1.life * 0.11).toFixed(3) + ')';
            ctx.lineWidth = p1.w * p1.life;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();
          }
        }

        // 绘制远山写意水墨归鸟
        if (now >= nextFlockAt && birds.length === 0) {
          spawnFlock();
          nextFlockAt = now + 15000 + Math.random() * 14000;
        }
        for (var bi = birds.length - 1; bi >= 0; bi--) {
          var bd = birds[bi];
          bd.x += bd.vx * dt;
          bd.y += bd.vy * dt + Math.sin(bd.wing) * 4.5 * dt;
          bd.wing += bd.wingSpd * dt;
          if (bd.x < -90 || bd.x > W + 90 || bd.y < -40) {
            birds.splice(bi, 1);
            continue;
          }
          var flap = Math.sin(bd.wing) * bd.span * 0.52;
          ctx.save();
          ctx.translate(bd.x, bd.y);
          ctx.strokeStyle = 'rgba(' + inkRgb + ',' + (isDark ? bd.alpha * 0.85 : bd.alpha).toFixed(3) + ')';
          ctx.lineWidth = 1.45;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-bd.span, -flap);
          ctx.quadraticCurveTo(-bd.span * 0.42, -bd.span * 0.34, 0, 0);
          ctx.quadraticCurveTo(bd.span * 0.42, -bd.span * 0.34, bd.span, -flap);
          ctx.stroke();
          ctx.restore();
        }

        mouseVx *= 0.85;
        mouseVy *= 0.85;
      }

      requestAnimationFrame(renderInk);
    }
    requestAnimationFrame(renderInk);
  }

  // ---------------- 十二时辰题跋 · 代码拓印 · 配图展卷灯箱 · 章回卷目跟踪 ----------------
  function initArticleEnhancements() {
    // 1. 十二时辰古风题跋
    var scEl = $('shichen-text');
    if (scEl) {
      var SHICHEN = [
        { n: '子时 · 夜半', m: '万籁俱寂，宜静观奇书' },
        { n: '丑时 · 鸡鸣', m: '星河未落，宜收卷养神' },
        { n: '寅时 · 平旦', m: '天光微启，宜温故知新' },
        { n: '卯时 · 日出', m: '朝露初凝，宜晨读试剑' },
        { n: '辰时 · 食时', m: '清风入怀，宜展卷开篇' },
        { n: '巳时 · 隅中', m: '神思澄明，宜推敲代码' },
        { n: '午时 · 日中', m: '日丽风和，宜品茗观文' },
        { n: '未时 · 日昳', m: '竹影斜移，宜格物致知' },
        { n: '申时 · 晡时', m: '茶温墨润，宜拆解迷局' },
        { n: '酉时 · 日入', m: '暮山如黛，宜归档手札' },
        { n: '戌时 · 黄昏', m: '灯火初上，宜煮茶观卷' },
        { n: '亥时 · 人定', m: '夜雨寒江，宜潜心悟道' }
      ];
      var h = new Date().getHours();
      var idx = Math.floor(((h + 1) % 24) / 2);
      var item = SHICHEN[idx] || SHICHEN[6];
      scEl.textContent = item.n + ' · ' + item.m;
    }

    // 2. 代码块一键拓印（复制）
    document.addEventListener('click', function (e) {
      var cbtn = e.target.closest('.code-copy');
      if (!cbtn) return;
      var wrap = cbtn.closest('.code-wrap');
      var codeEl = wrap && wrap.querySelector('code');
      if (!codeEl) return;
      var txt = codeEl.textContent || '';
      var done = function () {
        cbtn.textContent = '✓ 已拓印';
        cbtn.classList.add('copied');
        showToast('📜 代码已拓印至剪贴板', 2000);
        setTimeout(function () {
          cbtn.textContent = '拓印代码';
          cbtn.classList.remove('copied');
        }, 2000);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(done).catch(function () {});
      } else {
        var ta = document.createElement('textarea');
        ta.value = txt;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); done(); } catch (ex) {}
        document.body.removeChild(ta);
      }
    });

    // 3. 正文配图点击展卷灯箱放大
    var lb = $('ink-lightbox');
    var lbImg = $('ink-lightbox-img');
    var lbCap = $('ink-lightbox-cap');
    if (lb && lbImg) {
      document.addEventListener('click', function (e) {
        var img = e.target.closest('.note figure img');
        if (img && !img.closest('.preview-box')) {
          lbImg.src = img.src;
          lbImg.alt = img.alt || '';
          if (lbCap) lbCap.textContent = img.alt || '';
          lb.hidden = false;
          return;
        }
        if (!lb.hidden && e.target.closest('#ink-lightbox')) {
          lb.hidden = true;
          lbImg.src = '';
        }
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && !lb.hidden) {
          lb.hidden = true;
          lbImg.src = '';
        }
      });
    }

    // 4. 文章悬浮章回卷目 Scrollspy 高亮
    var tocLinks = Array.prototype.slice.call(document.querySelectorAll('.toc-rail .toc-list a'));
    if (tocLinks.length) {
      var headings = tocLinks.map(function (a) {
        var id = (a.getAttribute('href') || '').slice(1);
        return id ? document.getElementById(id) : null;
      }).filter(Boolean);

      var updateToc = function () {
        var curId = headings[0] ? headings[0].id : '';
        var threshold = window.scrollY + 120;
        for (var i = 0; i < headings.length; i++) {
          if (headings[i].offsetTop <= threshold) curId = headings[i].id;
        }
        tocLinks.forEach(function (a) {
          a.classList.toggle('on', a.getAttribute('href') === '#' + curId);
        });
      };
      window.addEventListener('scroll', updateToc, { passive: true });
      updateToc();
    }
  }

  // ---------------- 启动 ----------------
  updateThemeBtn();
  hideDeletedCardsOnLoad();
  initIndexSearch();
  bindEvents();
  initArticleEnhancements();
  initInkWashFX();
  initMascot();

  detectServer()
    .then(restoreSession);
})();
