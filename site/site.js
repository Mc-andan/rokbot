// RokBot Official Website Interactive Engine (Zero build, zero external dependencies)
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var root = document.documentElement;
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

  // 3. Interactive Feature Showcase tabs
  var tabs = $$('[data-showcase-tab]');
  var showcaseImg = $('#showcaseImg');
  var showcaseTitle = $('#showcaseTitle');
  var showcaseDesc = $('#showcaseDesc');
  var showcaseBullets = $('#showcaseBullets');
  if (tabs.length > 0 && showcaseImg) {
    tabs.forEach(function (btn) {
      btn.addEventListener('click', function () {
        tabs.forEach(function (t) {
          t.classList.toggle('is-active', t === btn);
          t.setAttribute('aria-selected', String(t === btn));
        });
        showcaseImg.src = btn.getAttribute('data-img') || showcaseImg.src;
        showcaseImg.alt = btn.getAttribute('data-title') || showcaseImg.alt;
        if (showcaseTitle) showcaseTitle.textContent = btn.getAttribute('data-title') || '';
        if (showcaseDesc) showcaseDesc.textContent = btn.getAttribute('data-desc') || '';
        if (showcaseBullets) {
          var raw = btn.getAttribute('data-bullets') || '';
          showcaseBullets.innerHTML = '';
          raw.split('||').filter(Boolean).forEach(function (item) {
            var li = document.createElement('li');
            li.textContent = item;
            showcaseBullets.appendChild(li);
          });
        }
      });
    });
  }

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
  var isEn = (root.dataset.page || '').indexOf('en') === 0;
  function applyRelease(manifest) {
    if (!manifest || typeof manifest !== 'object') return;
    var map = {
      mac: manifest.mac,
      win: manifest.win,
      linux: manifest.linux,
      android: manifest.android,
      ios: manifest.ios,
      web: manifest.web,
      host: manifest.host
    };
    Object.keys(map).forEach(function (key) {
      var entry = map[key];
      if (!entry) return;
      if (key === 'host' && entry.disabled === true) {
        var hostVerEl = $('[data-dl-ver="host"]');
        if (hostVerEl) {
          hostVerEl.textContent = isEn ? 'In Development · Use Legacy Host' : '开发中 · 请使用旧版 Host';
        }
        return;
      }
      var ver = entry.versionName || entry.version;
      var verEl = $('[data-dl-ver="' + key + '"]');
      if (verEl && ver) {
        var sz = fmtMB(entry.size || entry.apkSize);
        verEl.textContent = 'v' + String(ver).replace(/^v/, '') + (sz ? ' · ' + sz : '');
      }
      var linkEl = $('[data-dl-link="' + key + '"]');
      var targetUrl = key === 'linux'
        ? (entry.appImageUrl || entry.url)
        : (entry.url || entry.apkUrl || entry.ipaUrl || entry.dmgUrl || entry.exeUrl);
      if (linkEl && targetUrl && targetUrl !== 'https://updates.rokbot.cosfoc.com/') {
        linkEl.setAttribute('href', targetUrl);
      }
      if (key === 'linux' && entry.debUrl) {
        var debLinkEl = $('[data-dl-link="linux-deb"]');
        if (debLinkEl) debLinkEl.setAttribute('href', entry.debUrl);
      }
      if (key === 'android' && entry.deltas && entry.deltas.length > 0) {
        var dEl = $('[data-delta-badge="android"]');
        if (dEl) {
          var ds = fmtMB(entry.deltas[0].size);
          dEl.textContent = isEn ? ('Delta OTA ' + ds) : ('增量补丁 ' + ds);
        }
      }
    });
    var heroVer = $('#heroVersionLabel');
    if (heroVer && manifest.mac && manifest.mac.version && manifest.android && manifest.android.versionName) {
      heroVer.textContent = 'Desktop v' + manifest.mac.version + ' · Android v' + manifest.android.versionName + ' · iOS v' + ((manifest.ios && manifest.ios.versionName) || '0.1.42');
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
