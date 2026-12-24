// RokBot Official Website Interactive Engine (Zero build, zero external dependencies)
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var root = document.documentElement;
  var isEn = (root.dataset.page || '').indexOf('en') === 0;
  root.classList.add('js-ready');

  // 1. Mobile drawer
  var menuBtn = $('#mobileMenuBtn');
  var drawer = $('#mobileDrawer');
  if (menuBtn && drawer) {
    menuBtn.addEventListener('click', function () {
      var open = drawer.classList.toggle('is-open');
      menuBtn.setAttribute('aria-expanded', String(open));
    });
    $$('a', drawer).forEach(function (a) {
      a.addEventListener('click', function () {
        drawer.classList.remove('is-open');
        menuBtn.setAttribute('aria-expanded', 'false');
      });
    });
  }

  // 2. Scroll reveal
  var reveals = $$('.reveal');
  if ('IntersectionObserver' in window && reveals.length > 0) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08 });
    reveals.forEach(function (el) { io.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add('is-visible'); });
  }

  // 3. Interactive Realistic RokBot Workspace Simulator
  (function initSimulator() {
    var shell = $('#rokbotSim');
    if (!shell) return;

    var scenarios = ['nova', 'atlas', 'echo', 'forge'];
    var meta = {
      nova: {
        title: 'Nova',
        sub: isEn ? 'Canvas & Data · GPT-5.4' : '交互画布与分析 · GPT-5.4',
        placeholder: isEn ? 'Ask Nova to update the Canvas or summarize metrics…' : '让 Nova 调整画布指标或生成分享报告…',
        sugg: isEn
          ? ['Switch to 30-day metrics', 'Make Canvas public', 'Summarize weekly growth']
          : ['切换到 30 天数据', '将画布设为公开分享', '总结本周增长趋势'],
        reply: isEn
          ? 'Updated the Canvas snapshot and synced the latest chart data across Desktop, Web, and Mobile.'
          : '已更新交互式画布快照，并实时同步最新图表数据到桌面端、Web 端与移动端。'
      },
      atlas: {
        title: 'Atlas',
        sub: isEn ? 'boxd Cloud PC · Linux Desktop' : 'boxd 沙箱云电脑 · Linux 桌面',
        placeholder: isEn ? 'Ask Atlas to run a command or open a window…' : '让 Atlas 在云电脑执行命令或操作窗口…',
        sugg: isEn
          ? ['Check running services', 'Take screenshot', 'List /workspace files']
          : ['检查运行中的服务', '截取当前云电脑画面', '列出 /workspace 文件'],
        reply: isEn
          ? 'Executed safely inside isolated boxd container. Live noVNC preview and output log are ready above.'
          : '已在隔离 boxd 容器中安全执行完毕，上方 noVNC 实时画面与日志已更新。'
      },
      echo: {
        title: 'Echo',
        sub: isEn ? 'Voice & Routing · Gemini 3.1 Pro' : '实时语音与模型热切 · Gemini 3.1 Pro',
        placeholder: isEn ? 'Type or send a voice follow-up to Echo…' : '输入文字或语音指令给 Echo…',
        sugg: isEn
          ? ['Switch to DeepSeek V4', 'Read action items aloud', 'Save summary to memory']
          : ['热切到 DeepSeek V4', '朗读待办事项', '将摘要写入 Bot 记忆'],
        reply: isEn
          ? 'Got it — routed on the active model with zero Host restart and queued TTS playback.'
          : '已收到，已通过当前激活模型即时响应（无需重启 Host），并已同步语音播报队列。'
      },
      forge: {
        title: 'Forge',
        sub: isEn ? 'Workbench Hub · Tailcat P2P 18ms' : '插件工作台 · Tailcat P2P 18ms',
        placeholder: isEn ? 'Ask Forge to inspect ports or open a worktree…' : '让 Forge 检查本机端口或切换工作区…',
        sugg: isEn
          ? ['Inspect port :5173', 'Toggle keep-awake', 'Open Git diff review']
          : ['查看 :5173 本地服务', '切换防休眠状态', '打开 Git Diff 审查'],
        reply: isEn
          ? 'Forwarded safely via Tailcat encrypted tunnel. Keep-alive workbench tab remains mounted with zero reload.'
          : '已通过 Tailcat 加密隧道安全转发，常驻保活工作台标签页无白屏秒开。'
      }
    };

    var activeBot = 'nova';
    var tourTimer = null;
    var callTimer = null;
    var callSeconds = 77;
    var callMuted = false;
    var callLive = true;

    var tabBtns = $$('[data-sim-tab]', shell);
    var botRows = $$('[data-sim-bot]', shell);
    var panes = $$('[data-sim-pane]', shell);
    var headTitle = $('#simHeadTitle');
    var headSub = $('#simHeadSub');
    var headOrb = $('#simHeadOrb');
    var suggWrap = $('#simSuggestions');
    var inputEl = $('#simInput');
    var sendBtn = $('#simSendBtn');
    var tourBtn = $('#simTourBtn');
    var streamEl = $('#simStream');

    var orbColors = {
      nova: ['#2563EB', '#93C5FD'],
      atlas: ['#10B981', '#86EFAC'],
      echo: ['#8B5CF6', '#C4B5FD'],
      forge: ['#F59E0B', '#FDE68A']
    };

    function stopTour() {
      if (tourTimer) {
        clearInterval(tourTimer);
        tourTimer = null;
      }
      if (tourBtn) {
        tourBtn.classList.remove('is-playing');
        tourBtn.textContent = '';
        var d = document.createElement('span');
        d.className = 'sim-dot';
        tourBtn.appendChild(d);
        tourBtn.appendChild(document.createTextNode(isEn ? ' Auto Tour' : ' 自动演示'));
      }
    }

    function startTour() {
      stopTour();
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      if (tourBtn) {
        tourBtn.classList.add('is-playing');
        tourBtn.textContent = '';
        var d = document.createElement('span');
        d.className = 'sim-dot';
        tourBtn.appendChild(d);
        tourBtn.appendChild(document.createTextNode(isEn ? ' Touring… (Pause)' : ' 自动演示中 (点击暂停)'));
      }
      tourTimer = setInterval(function () {
        var idx = scenarios.indexOf(activeBot);
        selectBot(scenarios[(idx + 1) % scenarios.length], true);
      }, 5200);
    }

    function renderSuggestions(botId) {
      if (!suggWrap) return;
      suggWrap.innerHTML = '';
      (meta[botId].sugg || []).forEach(function (label) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'sim-sugg-btn';
        b.textContent = label;
        b.addEventListener('click', function () {
          stopTour();
          sendUserMessage(label);
        });
        suggWrap.appendChild(b);
      });
    }

    function selectBot(botId, fromTour) {
      if (!meta[botId]) return;
      if (!fromTour) stopTour();
      activeBot = botId;
      tabBtns.forEach(function (b) {
        var on = b.getAttribute('data-sim-tab') === botId;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-selected', String(on));
      });
      botRows.forEach(function (r) {
        var on = r.getAttribute('data-sim-bot') === botId;
        r.classList.toggle('is-active', on);
        if (on) {
          var badge = $('.sim-bot-badge', r);
          if (badge) badge.style.display = 'none';
        }
      });
      panes.forEach(function (p) {
        p.classList.toggle('is-active', p.getAttribute('data-sim-pane') === botId);
      });
      if (headTitle) headTitle.textContent = meta[botId].title;
      if (headSub) headSub.textContent = meta[botId].sub;
      if (headOrb && orbColors[botId]) {
        headOrb.style.setProperty('--orb-color', orbColors[botId][0]);
        headOrb.style.setProperty('--orb-sat', orbColors[botId][1]);
      }
      if (inputEl) inputEl.placeholder = meta[botId].placeholder;
      renderSuggestions(botId);
      if (streamEl) streamEl.scrollTop = 0;
    }

    function appendMessage(botId, role, text) {
      var pane = $('[data-sim-pane="' + botId + '"]', shell);
      if (!pane) return null;
      var wrap = document.createElement('div');
      wrap.className = 'sim-msg' + (role === 'user' ? ' is-user' : '');
      var bubble = document.createElement('div');
      bubble.className = 'sim-bubble';
      bubble.textContent = text;
      if (role !== 'user') {
        var orb = document.createElement('span');
        orb.className = 'sim-orb is-sm';
        var oc = orbColors[botId] || ['#2563EB', '#93C5FD'];
        orb.style.setProperty('--orb-color', oc[0]);
        orb.style.setProperty('--orb-sat', oc[1]);
        var eyes = document.createElement('span');
        eyes.className = 'sim-orb-eyes';
        eyes.appendChild(document.createElement('span'));
        eyes.appendChild(document.createElement('span'));
        orb.appendChild(eyes);
        wrap.appendChild(orb);
      }
      wrap.appendChild(bubble);
      pane.appendChild(wrap);
      if (streamEl) streamEl.scrollTop = streamEl.scrollHeight;
      return { wrap: wrap, bubble: bubble };
    }

    function sendUserMessage(rawText) {
      var text = (rawText || '').trim();
      if (!text) return;
      var botId = activeBot;
      appendMessage(botId, 'user', text);
      if (inputEl) inputEl.value = '';

      if (headOrb) headOrb.classList.add('is-thinking');
      var typingWrap = document.createElement('div');
      typingWrap.className = 'sim-msg';
      var tb = document.createElement('div');
      tb.className = 'sim-bubble';
      tb.innerHTML = '<span class="sim-typing"><span></span><span></span><span></span></span>';
      typingWrap.appendChild(tb);
      var pane = $('[data-sim-pane="' + botId + '"]', shell);
      if (pane) pane.appendChild(typingWrap);
      if (streamEl) streamEl.scrollTop = streamEl.scrollHeight;

      setTimeout(function () {
        if (typingWrap.parentNode) typingWrap.parentNode.removeChild(typingWrap);
        if (headOrb) headOrb.classList.remove('is-thinking');
        var replyText = meta[botId].reply;
        if (text.indexOf('30') >= 0 && botId === 'nova') {
          applyCanvasRange('30d');
          replyText = isEn ? 'Switched the embedded Canvas to 30-day telemetry.' : '已将对话内画布切换至 30 天维度。';
        } else if ((text.toLowerCase().indexOf('public') >= 0 || text.indexOf('公开') >= 0) && botId === 'nova') {
          setCanvasVis(true);
          replyText = isEn ? 'Canvas visibility changed to Public Link — ready to share.' : '画布已切换为公开链接，可随时复制分享。';
        } else if (text.toLowerCase().indexOf('deepseek') >= 0 && botId === 'echo') {
          selectModelPill('DeepSeek V4');
          replyText = isEn ? 'Hot-swapped Echo to DeepSeek V4 with zero Host restart.' : '已将 Echo 实时热切到 DeepSeek V4（无需重启 Host）。';
        } else if ((text.toLowerCase().indexOf('awake') >= 0 || text.indexOf('防休眠') >= 0) && botId === 'forge') {
          var ab = $('#simAwakeBtn');
          if (ab) ab.click();
          replyText = isEn ? 'Keep-awake state toggled over the desktop tunnel.' : '已通过桌面端隧道切换防休眠状态。';
        }
        var msg = appendMessage(botId, 'bot', '');
        if (!msg) return;
        var i = 0;
        var timer = setInterval(function () {
          i += 2;
          msg.bubble.textContent = replyText.slice(0, i);
          if (streamEl) streamEl.scrollTop = streamEl.scrollHeight;
          if (i >= replyText.length) clearInterval(timer);
        }, 16);
      }, 520);
    }

    // Nova: Interactive Canvas mini-app
    var canvasData = {
      today: { req: '1,284', tok: '4.1M', ttft: '0.42s', bars: [42, 68, 55, 86, 72, 94, 62] },
      '7d': { req: '9,412', tok: '28.6M', ttft: '0.48s', bars: [58, 72, 81, 64, 92, 79, 88] },
      '30d': { req: '41.8K', tok: '126M', ttft: '0.45s', bars: [38, 54, 69, 76, 84, 91, 97] }
    };
    function applyCanvasRange(range) {
      var d = canvasData[range];
      if (!d) return;
      $$('[data-canvas-range]', shell).forEach(function (b) {
        b.classList.toggle('is-active', b.getAttribute('data-canvas-range') === range);
      });
      var rEl = $('#simKpiReq'), tEl = $('#simKpiTok'), fEl = $('#simKpiTtft');
      if (rEl) rEl.textContent = d.req;
      if (tEl) tEl.textContent = d.tok;
      if (fEl) fEl.textContent = d.ttft;
      $$('[data-sim-bar]', shell).forEach(function (bar, i) {
        bar.style.setProperty('--bar-h', (d.bars[i] || 50) + '%');
      });
    }
    $$('[data-canvas-range]', shell).forEach(function (b) {
      b.addEventListener('click', function () {
        stopTour();
        applyCanvasRange(b.getAttribute('data-canvas-range'));
      });
    });
    var visBtn = $('#simCanvasVisBtn');
    var visIsPublic = false;
    function setCanvasVis(pub) {
      visIsPublic = pub;
      if (!visBtn) return;
      visBtn.classList.toggle('is-on', pub);
      visBtn.textContent = pub
        ? (isEn ? 'Public Link' : '公开链接')
        : (isEn ? 'Private Only' : '仅自己可见');
    }
    if (visBtn) {
      visBtn.addEventListener('click', function () {
        stopTour();
        setCanvasVis(!visIsPublic);
      });
    }
    var copyShareBtn = $('#simCanvasCopyBtn');
    if (copyShareBtn) {
      copyShareBtn.addEventListener('click', function () {
        stopTour();
        var orig = copyShareBtn.textContent;
        copyShareBtn.textContent = isEn ? 'Link Copied ✓' : '已复制分享链接 ✓';
        setTimeout(function () { copyShareBtn.textContent = orig; }, 1500);
      });
    }

    // Atlas: Interactive Approval Card + live noVNC
    var allowBtn = $('#simAllowBtn');
    var denyBtn = $('#simDenyBtn');
    var apprStatus = $('#simApprovalStatus');
    var vncTerm = $('#simVncTerm');
    var vncCtrlBtn = $('#simVncCtrlBtn');
    var vncBox = $('#simVncBox');
    if (allowBtn) {
      allowBtn.addEventListener('click', function () {
        stopTour();
        if (apprStatus) {
          apprStatus.textContent = isEn ? 'Allowed ✓' : '已允许 ✓';
          apprStatus.style.color = '#059669';
        }
        if (vncTerm) {
          vncTerm.textContent = '$ docker ps --format "table {{.Names}}\\t{{.Status}}"\nrokbot-host    Up 14 days (healthy)\nrokbot-box     Up 14 days (healthy) · noVNC :6080\n> All checks passed (exit 0)';
        }
      });
    }
    if (denyBtn) {
      denyBtn.addEventListener('click', function () {
        stopTour();
        if (apprStatus) {
          apprStatus.textContent = isEn ? 'Denied ✕' : '已拒绝 ✕';
          apprStatus.style.color = '#DC2626';
        }
        if (vncTerm) {
          vncTerm.textContent = '$ [cancelled by user approval policy]';
        }
      });
    }
    if (vncCtrlBtn && vncBox) {
      vncCtrlBtn.addEventListener('click', function () {
        stopTour();
        var on = vncBox.classList.toggle('is-controlling');
        vncCtrlBtn.classList.toggle('is-on', on);
        vncCtrlBtn.textContent = on
          ? (isEn ? 'Controlling (Release)' : '控制中（释放）')
          : (isEn ? 'Take Control' : '接管桌面');
      });
    }

    // Echo: Voice call timer + mute/end + inline memo + model hot-switch
    var callTimerEl = $('#simCallTimer');
    var waveEl = $('#simWave');
    var muteBtn = $('#simMuteBtn');
    var endCallBtn = $('#simEndCallBtn');
    function fmtTime(sec) {
      var m = Math.floor(sec / 60);
      var s = sec % 60;
      return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
    }
    if (callTimerEl) {
      callTimer = setInterval(function () {
        if (callLive && !callMuted) {
          callSeconds += 1;
          callTimerEl.textContent = fmtTime(callSeconds);
        }
      }, 1000);
    }
    if (muteBtn) {
      muteBtn.addEventListener('click', function () {
        stopTour();
        callMuted = !callMuted;
        if (waveEl) waveEl.classList.toggle('is-paused', callMuted || !callLive);
        muteBtn.classList.toggle('is-on', callMuted);
        muteBtn.textContent = callMuted ? (isEn ? 'Muted' : '已静音') : (isEn ? 'Mute' : '静音');
      });
    }
    if (endCallBtn) {
      endCallBtn.addEventListener('click', function () {
        stopTour();
        callLive = !callLive;
        if (waveEl) waveEl.classList.toggle('is-paused', !callLive || callMuted);
        endCallBtn.textContent = callLive ? (isEn ? 'End' : '挂断') : (isEn ? 'Call Again' : '重拨');
        endCallBtn.classList.toggle('is-danger', callLive);
        endCallBtn.classList.toggle('is-primary', !callLive);
      });
    }
    var memoCard = $('#simMemoCard');
    var memoToggle = $('#simMemoToggle');
    if (memoCard) {
      memoCard.addEventListener('click', function () {
        stopTour();
        var open = memoCard.classList.toggle('is-open');
        if (memoToggle) {
          memoToggle.textContent = open
            ? (isEn ? 'Hide transcript ▴' : '收起转写 ▴')
            : (isEn ? 'Expand transcript ▾' : '展开转写 ▾');
        }
      });
    }
    var modelBadge = $('#simModelBadge');
    function selectModelPill(modelName) {
      $$('[data-sim-model]', shell).forEach(function (p) {
        p.classList.toggle('is-active', p.getAttribute('data-sim-model') === modelName);
      });
      if (modelBadge) {
        modelBadge.textContent = isEn
          ? ('Hot-swapped → ' + modelName + ' (zero restart)')
          : ('已热切 → ' + modelName + '（无需重启 Host）');
      }
      meta.echo.sub = (isEn ? 'Voice & Routing · ' : '实时语音与模型热切 · ') + modelName;
      if (activeBot === 'echo' && headSub) headSub.textContent = meta.echo.sub;
    }
    $$('[data-sim-model]', shell).forEach(function (p) {
      p.addEventListener('click', function () {
        stopTour();
        selectModelPill(p.getAttribute('data-sim-model'));
      });
    });

    // Forge: Workbench tabs + Keep Awake + Local ports
    $$('[data-wb-tab]', shell).forEach(function (t) {
      t.addEventListener('click', function () {
        stopTour();
        var id = t.getAttribute('data-wb-tab');
        $$('[data-wb-tab]', shell).forEach(function (x) { x.classList.toggle('is-active', x === t); });
        $$('[data-wb-panel]', shell).forEach(function (p) { p.classList.toggle('is-active', p.getAttribute('data-wb-panel') === id); });
      });
    });
    var awakeBtn = $('#simAwakeBtn');
    if (awakeBtn) {
      awakeBtn.addEventListener('click', function () {
        stopTour();
        var on = awakeBtn.classList.toggle('is-on');
        awakeBtn.textContent = on
          ? (isEn ? 'Awake: ON' : '防休眠：已开启')
          : (isEn ? 'Keep Awake' : '防休眠');
      });
    }
    var portStatus = $('#simPortStatus');
    $$('[data-sim-port]', shell).forEach(function (card) {
      card.addEventListener('click', function () {
        stopTour();
        $$('[data-sim-port]', shell).forEach(function (c) { c.classList.toggle('is-selected', c === card); });
        if (portStatus) {
          portStatus.textContent = card.getAttribute('data-sim-port-msg') || '';
        }
      });
    });

    // Wire switcher & composer
    tabBtns.forEach(function (b) {
      b.addEventListener('click', function () { selectBot(b.getAttribute('data-sim-tab'), false); });
    });
    botRows.forEach(function (r) {
      r.addEventListener('click', function () { selectBot(r.getAttribute('data-sim-bot'), false); });
    });
    if (sendBtn && inputEl) {
      sendBtn.addEventListener('click', function () {
        stopTour();
        sendUserMessage(inputEl.value);
      });
      inputEl.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          stopTour();
          sendUserMessage(inputEl.value);
        }
      });
    }
    if (tourBtn) {
      tourBtn.addEventListener('click', function () {
        if (tourTimer) stopTour();
        else startTour();
      });
    }

    selectBot('nova', true);
    applyCanvasRange('today');
    startTour();
    window.addEventListener('beforeunload', function () {
      stopTour();
      if (callTimer) clearInterval(callTimer);
    });
  })();

  // 4. OS Detection for download recommendation
  function detectOS() {
    var ua = (navigator.userAgent || '').toLowerCase();
    if (ua.indexOf('android') >= 0) return 'android';
    if (ua.indexOf('iphone') >= 0 || ua.indexOf('ipad') >= 0 || ua.indexOf('ipod') >= 0) return 'ios';
    if (ua.indexOf('win') >= 0) return 'win';
    if (ua.indexOf('mac') >= 0) return 'mac';
    if (ua.indexOf('linux') >= 0) return 'linux';
    return 'mac';
  }
  var osKey = detectOS();
  var recCard = $('[data-dl-card="' + osKey + '"]');
  if (recCard) recCard.classList.add('is-recommended');

  // 5. Live release hydration from Cloudflare R2 releases.json
  function fmtMB(bytes) {
    if (!bytes || !isFinite(bytes)) return '';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }
  function setHref(selector, url) {
    if (!url || url === 'https://updates.rokbot.cosfoc.com/') return;
    var el = $(selector);
    if (el) el.setAttribute('href', url);
  }
  function applyRelease(manifest) {
    if (!manifest || typeof manifest !== 'object') return;
    var mac = manifest.mac;
    if (mac) {
      var mv = mac.versionName || mac.version;
      var macVerEl = $('[data-dl-ver="mac"]');
      if (macVerEl && mv) {
        var msz = fmtMB(mac.dmgSize || mac.size);
        macVerEl.textContent = 'v' + String(mv).replace(/^v/, '') + ' · Apple Silicon' + (msz ? ' · ' + msz : '');
      }
      setHref('[data-dl-link="mac"]', mac.dmgUrl || mac.url);
      setHref('[data-dl-link="mac-zip"]', mac.zipUrl || mac.latestZipUrl);
    }
    var win = manifest.win;
    if (win) {
      var wv = win.versionName || win.version;
      var winVerEl = $('[data-dl-ver="win"]');
      if (winVerEl && wv) {
        var wsz = fmtMB(win.exeSize || win.size);
        winVerEl.textContent = 'v' + String(wv).replace(/^v/, '') + ' · NSIS + ZIP' + (wsz ? ' · ' + wsz : '');
      }
      setHref('[data-dl-link="win"]', win.exeUrl || win.installerUrl || win.url);
      setHref('[data-dl-link="win-zip"]', win.zipUrl || win.latestZipUrl);
    }
    var linux = manifest.linux;
    if (linux) {
      var lv = linux.versionName || linux.version;
      var linuxVerEl = $('[data-dl-ver="linux"]');
      if (linuxVerEl && lv) {
        linuxVerEl.textContent = 'v' + String(lv).replace(/^v/, '') + ' · x64 / arm64';
      }
      setHref('[data-dl-link="linux"]', linux.appImageUrl || linux.url);
      setHref('[data-dl-link="linux-deb"]', linux.debUrl || linux.latestDebUrl);
      if (linux.arm64) {
        setHref('[data-dl-link="linux-arm64"]', linux.arm64.appImageUrl || linux.arm64.latestAppImageUrl);
        setHref('[data-dl-link="linux-arm64-deb"]', linux.arm64.debUrl || linux.arm64.latestDebUrl);
      }
    }
    var android = manifest.android;
    if (android) {
      var av = android.versionName || android.version;
      var androidVerEl = $('[data-dl-ver="android"]');
      if (androidVerEl && av) {
        var asz = fmtMB(android.apkSize || android.size);
        androidVerEl.textContent = 'v' + String(av).replace(/^v/, '') + (asz ? ' · ' + asz : '');
      }
      setHref('[data-dl-link="android"]', android.apkUrl || android.url);
      if (android.deltas && android.deltas.length > 0) {
        var dEl = $('[data-delta-badge="android"]');
        if (dEl) {
          var ds = fmtMB(android.deltas[0].size);
          dEl.textContent = isEn ? ('Delta OTA ' + ds) : ('增量补丁 ' + ds);
        }
      }
    }
    var ios = manifest.ios;
    if (ios) {
      var iv = ios.versionName || ios.version;
      var iosVerEl = $('[data-dl-ver="ios"]');
      if (iosVerEl && iv) {
        var isz = fmtMB(ios.size);
        iosVerEl.textContent = 'v' + String(iv).replace(/^v/, '') + (isz ? ' · ' + isz : '');
      }
      setHref('[data-dl-link="ios"]', ios.ipaUrl || ios.url);
    }
    var host = manifest.host;
    if (host) {
      var hostVerEl = $('[data-dl-ver="host"]');
      if (host.disabled === true) {
        if (hostVerEl) {
          hostVerEl.textContent = isEn ? 'In Development · Use Legacy Host' : '开发中 · 请使用旧版 Host';
        }
      } else {
        var hv = host.versionName || host.version;
        if (hostVerEl && hv) {
          var hsz = fmtMB(host.size);
          hostVerEl.textContent = 'v' + String(hv).replace(/^v/, '') + ' · Node ≥ 22' + (hsz ? ' · ' + hsz : '');
        }
        setHref('[data-dl-link="host"]', host.url || host.downloadUrl);
        setHref('[data-dl-link="host-script"]', host.installScriptUrl);
      }
    }
    var web = manifest.web;
    if (web) {
      setHref('[data-dl-link="web"]', web.url || web.downloadUrl);
    }
    var heroVer = $('#heroVersionLabel');
    if (heroVer && mac && mac.version) {
      var parts = ['Desktop v' + mac.version];
      if (host && host.version && !host.disabled) parts.push('Host v' + host.version);
      if (android && android.versionName) parts.push('Android v' + android.versionName);
      if (ios && ios.versionName) parts.push('iOS v' + ios.versionName);
      heroVer.textContent = parts.join(' · ');
    }
  }
  if (typeof fetch === 'function' && location.protocol.indexOf('http') === 0) {
    fetch('https://updates.rokbot.cosfoc.com/releases.json', { mode: 'cors' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(applyRelease)
      .catch(function () {});
  }

  // 6. Gallery Lightbox
  var lb = $('#lightbox');
  var lbImg = $('#lightboxImg');
  var lbCap = $('#lightboxCaption');
  var lbClose = $('#lightboxClose');
  function openLb(src, cap) {
    if (!lb || !lbImg) return;
    lbImg.src = src;
    lbImg.alt = cap || '';
    if (lbCap) lbCap.textContent = cap || '';
    lb.classList.add('is-open');
  }
  function closeLb() {
    if (lb) lb.classList.remove('is-open');
  }
  $$('[data-zoom]').forEach(function (el) {
    el.addEventListener('click', function () {
      var img = el.tagName === 'IMG' ? el : $('img', el);
      if (img) openLb(img.src, el.getAttribute('data-caption') || img.alt);
    });
  });
  if (lbClose) lbClose.addEventListener('click', closeLb);
  if (lb) {
    lb.addEventListener('click', function (e) {
      if (e.target === lb) closeLb();
    });
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeLb();
  });

  // 7. Lazy-load Launch Video
  var playBtn = $('#videoPlayBtn');
  var videoBox = $('#videoBox');
  if (playBtn && videoBox) {
    playBtn.addEventListener('click', function () {
      var src = playBtn.getAttribute('data-video-src');
      var poster = playBtn.getAttribute('data-video-poster');
      if (!src) return;
      var v = document.createElement('video');
      v.src = src;
      if (poster) v.poster = poster;
      v.controls = true;
      v.autoplay = true;
      v.playsInline = true;
      videoBox.innerHTML = '';
      videoBox.appendChild(v);
    });
  }

  // 8. Copy code buttons
  $$('[data-copy-target]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var target = $(btn.getAttribute('data-copy-target'));
      if (!target) return;
      var text = target.textContent || '';
      var orig = btn.textContent;
      function done() {
        btn.textContent = isEn ? 'Copied' : '已复制';
        setTimeout(function () { btn.textContent = orig; }, 1600);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(done);
      } else {
        done();
      }
    });
  });
})();
