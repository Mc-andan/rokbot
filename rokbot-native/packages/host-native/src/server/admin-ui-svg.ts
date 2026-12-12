export const BOT_AVATAR_STYLE_ORDER = ['orb', 'chassis', 'antenna', 'visor', 'pixel'] as const;
export type BotAvatarStyleId = (typeof BOT_AVATAR_STYLE_ORDER)[number];

export function renderLivingLogoSvg(size = 44, uid = 'logo', withTile = false): string {
  const vb = withTile ? '0 0 1024 1024' : '-80 -80 1184 1184';
  const tileMarkup = withTile
    ? `<rect width="1024" height="1024" rx="308" fill="url(#${uid}-tile)"/>` +
      `<rect x="12" y="12" width="1000" height="1000" rx="296" fill="none" stroke="#ffffff" stroke-opacity="0.9" stroke-width="8"/>`
    : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${size}" height="${size}" class="rok-living-logo" aria-hidden="true">` +
    `<defs>` +
    `<linearGradient id="${uid}-tile" x1="287" y1="-104" x2="736" y2="1128" gradientUnits="userSpaceOnUse">` +
    `<stop offset="0%" stop-color="#f4fbfe"/><stop offset="100%" stop-color="#c9eef7"/>` +
    `</linearGradient>` +
    `<linearGradient id="${uid}-chassis" x1="512" y1="56" x2="512" y2="960" gradientUnits="userSpaceOnUse">` +
    `<stop offset="0%" stop-color="#272d3b"/><stop offset="100%" stop-color="#111319"/>` +
    `</linearGradient>` +
    `<radialGradient id="${uid}-glow" cx="50%" cy="50%" r="50%">` +
    `<stop offset="0%" stop-color="#38bdf8" stop-opacity="0.24"/><stop offset="68%" stop-color="#38bdf8" stop-opacity="0.06"/><stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>` +
    `</radialGradient>` +
    `</defs>` +
    tileMarkup +
    `<circle cx="512" cy="512" r="460" fill="url(#${uid}-glow)" class="rok-logo-breathe"/>` +
    `<g class="rok-logo-orbit">` +
    `<circle cx="512" cy="512" r="466" fill="none" stroke="#38bdf8" stroke-opacity="0.22" stroke-width="10" stroke-dasharray="110 70 40 70"/>` +
    `<circle cx="842" cy="182" r="22" fill="#38bdf8" opacity="0.78"/>` +
    `</g>` +
    `<g class="rok-logo-breathe" transform="translate(512 512) scale(0.8) translate(-512 -506)">` +
    `<path d="M 340 148 C 408 148 476 144 540 144 C 618 144 664 60 756 56 C 836 52 892 104 884 176 C 878 214 932 272 956 368 C 964 464 960 564 948 656 C 928 816 820 924 636 944 C 532 956 424 960 324 952 C 156 938 76 836 68 668 C 62 548 64 424 72 336 C 84 200 184 148 340 148 Z" fill="url(#${uid}-chassis)" stroke="#32394a" stroke-width="18" stroke-linejoin="round"/>` +
    `<g fill="#f5f5f4">` +
    `<rect x="304" y="396" width="144" height="336" rx="72" transform="rotate(-26 376 564)"/>` +
    `<rect x="576" y="370" width="144" height="268" rx="72" transform="rotate(-26 648 504)"/>` +
    `</g>` +
    `<circle class="rok-beacon" cx="768" cy="144" r="44" fill="#38bdf8"/>` +
    `</g>` +
    `</svg>`
  );
}

/**
 * Pure browser JS helper defining window.RokBotSvg:
 * - livingLogo(size, uid, withTile)
 * - botAvatar(style, accentColor, size, uid) — canonical order: orb (#1 default), chassis, antenna, visor, pixel
 * - icon(name)
 * - qrSvg(text, size) — cleanroom QR Code generator (Byte mode, versions 1-8, EC level L)
 */
export const ADMIN_SVG_JS = `
(function () {
  var _uidSeq = 1;
  function nextUid(prefix) {
    return (prefix || 'r') + (_uidSeq++);
  }

  function livingLogo(size, uid, withTile) {
    size = size || 44;
    uid = uid || nextUid('logo');
    var vb = withTile ? '0 0 1024 1024' : '-80 -80 1184 1184';
    var tile = withTile
      ? '<rect width="1024" height="1024" rx="308" fill="url(#' + uid + '-tile)"/>' +
        '<rect x="12" y="12" width="1000" height="1000" rx="296" fill="none" stroke="#ffffff" stroke-opacity="0.9" stroke-width="8"/>'
      : '';
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + vb + '" width="' + size + '" height="' + size + '" class="rok-living-logo" aria-hidden="true">' +
      '<defs>' +
      '<linearGradient id="' + uid + '-tile" x1="287" y1="-104" x2="736" y2="1128" gradientUnits="userSpaceOnUse">' +
      '<stop offset="0%" stop-color="#f4fbfe"/><stop offset="100%" stop-color="#c9eef7"/>' +
      '</linearGradient>' +
      '<linearGradient id="' + uid + '-chassis" x1="512" y1="56" x2="512" y2="960" gradientUnits="userSpaceOnUse">' +
      '<stop offset="0%" stop-color="#272d3b"/><stop offset="100%" stop-color="#111319"/>' +
      '</linearGradient>' +
      '<radialGradient id="' + uid + '-glow" cx="50%" cy="50%" r="50%">' +
      '<stop offset="0%" stop-color="#38bdf8" stop-opacity="0.24"/><stop offset="68%" stop-color="#38bdf8" stop-opacity="0.06"/><stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>' +
      '</radialGradient>' +
      '</defs>' +
      tile +
      '<circle cx="512" cy="512" r="460" fill="url(#' + uid + '-glow)" class="rok-logo-breathe"/>' +
      '<g class="rok-logo-orbit">' +
      '<circle cx="512" cy="512" r="466" fill="none" stroke="#38bdf8" stroke-opacity="0.22" stroke-width="10" stroke-dasharray="110 70 40 70"/>' +
      '<circle cx="842" cy="182" r="22" fill="#38bdf8" opacity="0.82"/>' +
      '</g>' +
      '<g class="rok-logo-breathe" transform="translate(512 512) scale(0.8) translate(-512 -506)">' +
      '<path d="M 340 148 C 408 148 476 144 540 144 C 618 144 664 60 756 56 C 836 52 892 104 884 176 C 878 214 932 272 956 368 C 964 464 960 564 948 656 C 928 816 820 924 636 944 C 532 956 424 960 324 952 C 156 938 76 836 68 668 C 62 548 64 424 72 336 C 84 200 184 148 340 148 Z" fill="url(#' + uid + '-chassis)" stroke="#32394a" stroke-width="18" stroke-linejoin="round"/>' +
      '<g fill="#f5f5f4">' +
      '<rect x="304" y="396" width="144" height="336" rx="72" transform="rotate(-26 376 564)"/>' +
      '<rect x="576" y="370" width="144" height="268" rx="72" transform="rotate(-26 648 504)"/>' +
      '</g>' +
      '<circle class="rok-beacon" cx="768" cy="144" r="44" fill="#38bdf8"/>' +
      '</g>' +
      '</svg>'
    );
  }

  var STYLE_ACCENTS = {
    orb: '#06B6D4',
    chassis: '#2563EB',
    antenna: '#7C3AED',
    visor: '#F97316',
    pixel: '#10B981'
  };

  var NAMED_COLORS = {
    blue: '#06B6D4',
    teal: '#14B8A6',
    cyan: '#06B6D4',
    purple: '#7C3AED',
    violet: '#7C3AED',
    orange: '#F97316',
    amber: '#F59E0B',
    green: '#10B981',
    emerald: '#10B981',
    pink: '#EC4899',
    indigo: '#4F46E5',
    red: '#EF4444'
  };

  function resolveAccent(style, raw) {
    if (!raw) return STYLE_ACCENTS[style];
    var low = String(raw).trim().toLowerCase();
    if (NAMED_COLORS[low]) return NAMED_COLORS[low];
    if (low.charAt(0) === '#') return raw;
    return STYLE_ACCENTS[style];
  }

  function botAvatar(style, accent, size) {
    style = style || 'orb';
    if (!STYLE_ACCENTS[style]) style = 'orb';
    accent = resolveAccent(style, accent);
    size = size || 54;
    var uid = nextUid('av');

    if (style === 'orb') {
      return (
        '<svg viewBox="0 0 120 120" width="' + size + '" height="' + size + '" data-avatar-style="orb" class="rok-living-logo" aria-hidden="true">' +
        '<defs>' +
        '<radialGradient id="' + uid + '-sphere" cx="35%" cy="28%" r="74%">' +
        '<stop offset="0%" stop-color="#CCFBF1"/>' +
        '<stop offset="28%" stop-color="#22D3EE"/>' +
        '<stop offset="68%" stop-color="' + accent + '"/>' +
        '<stop offset="100%" stop-color="#0B3B49"/>' +
        '</radialGradient>' +
        '<radialGradient id="' + uid + '-core" cx="52%" cy="56%" r="48%">' +
        '<stop offset="0%" stop-color="#A5F3FC" stop-opacity="0.55"/>' +
        '<stop offset="100%" stop-color="#06B6D4" stop-opacity="0"/>' +
        '</radialGradient>' +
        '</defs>' +
        '<circle cx="60" cy="60" r="54" fill="none" stroke="' + accent + '" stroke-opacity="0.26" stroke-width="2" stroke-dasharray="18 10" class="rok-logo-breathe"/>' +
        '<circle cx="60" cy="60" r="46" fill="url(#' + uid + '-sphere)" stroke="#083344" stroke-opacity="0.22" stroke-width="1.5"/>' +
        '<circle cx="60" cy="60" r="42" fill="url(#' + uid + '-core)"/>' +
        '<ellipse cx="44" cy="34" rx="17" ry="8.5" transform="rotate(-24 44 34)" fill="#FFFFFF" fill-opacity="0.46"/>' +
        '<path d="M 32 82 A 36 36 0 0 0 88 82" fill="none" stroke="#67E8F9" stroke-opacity="0.35" stroke-width="2.5" stroke-linecap="round"/>' +
        '<rect x="40" y="49" width="11" height="23" rx="5.5" transform="rotate(-22 45 60)" fill="#0F172A"/>' +
        '<rect x="65" y="45" width="11" height="19" rx="5.5" transform="rotate(-22 70 54)" fill="#0F172A"/>' +
        '<circle cx="97" cy="26" r="5.5" fill="#38BDF8" stroke="#FFFFFF" stroke-opacity="0.7" stroke-width="1.2" class="rok-beacon"/>' +
        '</svg>'
      );
    }

    if (style === 'chassis') {
      return (
        '<svg viewBox="0 0 120 120" width="' + size + '" height="' + size + '" data-avatar-style="chassis" aria-hidden="true">' +
        '<path d="M36 22 C48 22 60 21 68 21 C78 21 84 12 94 12 C102 12 108 18 107 26 C106 32 111 40 112 52 C113 76 106 98 82 104 C66 108 46 108 32 104 C14 98 10 78 10 56 C10 34 18 22 36 22 Z" fill="#1E2430" stroke="' + accent + '" stroke-width="3"/>' +
        '<rect x="37" y="48" width="13" height="28" rx="6.5" transform="rotate(-24 43 62)" fill="#F8FAFC"/>' +
        '<rect x="65" y="44" width="13" height="22" rx="6.5" transform="rotate(-24 71 55)" fill="#F8FAFC"/>' +
        '<circle cx="91" cy="24" r="6" fill="' + accent + '" class="rok-beacon"/>' +
        '</svg>'
      );
    }

    if (style === 'antenna') {
      return (
        '<svg viewBox="0 0 120 120" width="' + size + '" height="' + size + '" data-avatar-style="antenna" aria-hidden="true">' +
        '<line x1="42" y1="30" x2="32" y2="12" stroke="' + accent + '" stroke-width="4" stroke-linecap="round"/>' +
        '<line x1="78" y1="30" x2="88" y2="12" stroke="' + accent + '" stroke-width="4" stroke-linecap="round"/>' +
        '<circle cx="32" cy="11" r="5" fill="#C4B5FD" class="rok-beacon"/>' +
        '<circle cx="88" cy="11" r="5" fill="#C4B5FD" class="rok-beacon"/>' +
        '<rect x="20" y="28" width="80" height="72" rx="30" fill="#1F1B2E" stroke="' + accent + '" stroke-width="3"/>' +
        '<rect x="30" y="44" width="60" height="36" rx="16" fill="#0F172A"/>' +
        '<circle cx="47" cy="62" r="6.5" fill="#A78BFA"/>' +
        '<circle cx="73" cy="62" r="6.5" fill="#A78BFA"/>' +
        '</svg>'
      );
    }

    if (style === 'visor') {
      return (
        '<svg viewBox="0 0 120 120" width="' + size + '" height="' + size + '" data-avatar-style="visor" aria-hidden="true">' +
        '<polygon points="34,18 86,18 106,42 106,82 86,104 34,104 14,82 14,42" fill="#1C1917" stroke="' + accent + '" stroke-width="3"/>' +
        '<rect x="24" y="45" width="72" height="28" rx="10" fill="#0C0A09" stroke="#FB923C" stroke-opacity="0.5" stroke-width="1.5"/>' +
        '<rect x="44" y="53" width="32" height="12" rx="6" fill="' + accent + '" class="rok-scan-bar"/>' +
        '</svg>'
      );
    }

    // pixel
    return (
      '<svg viewBox="0 0 120 120" width="' + size + '" height="' + size + '" data-avatar-style="pixel" aria-hidden="true">' +
      '<rect x="18" y="18" width="84" height="84" rx="20" fill="#064E3B" stroke="' + accent + '" stroke-width="3"/>' +
      '<rect x="34" y="42" width="12" height="12" rx="2" fill="#34D399"/>' +
      '<rect x="34" y="56" width="12" height="12" rx="2" fill="#6EE7B7"/>' +
      '<rect x="74" y="42" width="12" height="12" rx="2" fill="#34D399"/>' +
      '<rect x="74" y="56" width="12" height="12" rx="2" fill="#6EE7B7"/>' +
      '<rect x="44" y="80" width="8" height="8" rx="1.5" fill="#A7F3D0"/>' +
      '<rect x="56" y="76" width="8" height="12" rx="1.5" fill="#34D399" class="rok-beacon"/>' +
      '<rect x="68" y="80" width="8" height="8" rx="1.5" fill="#A7F3D0"/>' +
      '</svg>'
    );
  }

  var ICONS = {
    overview: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    models: '<path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z"/>',
    media: '<path d="M12 3v18M7 8v8M17 6v12M3 11v2M21 10v4"/>',
    connectors: '<path d="M12 2v5M7 7h10v4a5 5 0 0 1-10 0V7zM12 16v6"/>',
    devices: '<rect x="5" y="2" width="14" height="20" rx="2.5"/><line x1="12" y1="18" x2="12.01" y2="18"/>',
    audit: '<path d="M12 2l7 4v6c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-4z"/><path d="M9 12l2 2 4-4"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    diagnostics: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
    moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
    globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
    external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
    menu: '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>',
    desktop: '<rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>'
  };

  function icon(name, size) {
    size = size || 16;
    var body = ICONS[name] || ICONS.overview;
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  }

  /* Cleanroom QR Code SVG Generator (Byte mode, Versions 1..8, Error Correction L) */
  var QR_GF_EXP = new Array(512);
  var QR_GF_LOG = new Array(256);
  (function initGf() {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      QR_GF_EXP[i] = x;
      QR_GF_LOG[x] = i;
      x <<= 1;
      if (x & 256) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) QR_GF_EXP[j] = QR_GF_EXP[j - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return QR_GF_EXP[QR_GF_LOG[a] + QR_GF_LOG[b]];
  }

  function rsGenerator(degree) {
    var poly = [1];
    for (var i = 0; i < degree; i++) {
      var next = new Array(poly.length + 1);
      for (var k = 0; k < next.length; k++) next[k] = 0;
      var root = QR_GF_EXP[i];
      for (var j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], root);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecLen) {
    var gen = rsGenerator(ecLen);
    var res = new Array(data.length + ecLen);
    for (var i = 0; i < res.length; i++) res[i] = i < data.length ? data[i] : 0;
    for (var j = 0; j < data.length; j++) {
      var factor = res[j];
      if (factor !== 0) {
        for (var k = 0; k < gen.length; k++) {
          res[j + k] ^= gfMul(gen[k], factor);
        }
      }
    }
    return res.slice(data.length);
  }

  // [version, totalDataCodewords, ecPerBlock, blocks, alignPositions]
  var QR_SPEC_L = [
    null,
    [1, 19, 7, 1, []],
    [2, 34, 10, 1, [6, 18]],
    [3, 55, 15, 1, [6, 22]],
    [4, 80, 20, 1, [6, 26]],
    [5, 108, 26, 1, [6, 30]],
    [6, 136, 18, 2, [6, 34]],
    [7, 156, 20, 2, [6, 22, 38]],
    [8, 194, 24, 2, [6, 24, 42]]
  ];

  function encodeUtf8(str) {
    if (typeof TextEncoder !== 'undefined') return Array.prototype.slice.call(new TextEncoder().encode(str));
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 128) out.push(c);
      else out.push(63);
    }
    return out;
  }

  function qrSvg(text, pxSize) {
    pxSize = pxSize || 168;
    var bytes = encodeUtf8(String(text || ''));
    var spec = null;
    for (var v = 1; v < QR_SPEC_L.length; v++) {
      if (bytes.length + 2 <= QR_SPEC_L[v][1]) { spec = QR_SPEC_L[v]; break; }
    }
    if (!spec) spec = QR_SPEC_L[8];
    var ver = spec[0], dataCap = spec[1], ecLen = spec[2], numBlocks = spec[3], align = spec[4];
    var size = ver * 4 + 17;

    var bits = [];
    function pushBits(val, len) {
      for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    }
    pushBits(4, 4); // Byte mode
    pushBits(bytes.length, 8);
    for (var b = 0; b < bytes.length && b < dataCap - 2; b++) pushBits(bytes[b], 8);
    var totalBits = dataCap * 8;
    for (var t = 0; t < 4 && bits.length < totalBits; t++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    var padIdx = 0;
    while (bits.length < totalBits) {
      pushBits(padIdx % 2 === 0 ? 0xec : 0x11, 8);
      padIdx++;
    }

    var codewords = [];
    for (var cw = 0; cw < bits.length; cw += 8) {
      var byteVal = 0;
      for (var bi = 0; bi < 8; bi++) byteVal = (byteVal << 1) | bits[cw + bi];
      codewords.push(byteVal);
    }

    var blockSize = Math.floor(codewords.length / numBlocks);
    var extra = codewords.length % numBlocks;
    var dataBlocks = [], ecBlocks = [], offset = 0;
    for (var blk = 0; blk < numBlocks; blk++) {
      var len = blockSize + (blk >= numBlocks - extra ? 1 : 0);
      var slice = codewords.slice(offset, offset + len);
      offset += len;
      dataBlocks.push(slice);
      ecBlocks.push(rsEncode(slice, ecLen));
    }

    var interleaved = [];
    var maxD = blockSize + (extra > 0 ? 1 : 0);
    for (var idx = 0; idx < maxD; idx++) {
      for (var nb = 0; nb < numBlocks; nb++) {
        if (idx < dataBlocks[nb].length) interleaved.push(dataBlocks[nb][idx]);
      }
    }
    for (var eIdx = 0; eIdx < ecLen; eIdx++) {
      for (var nb2 = 0; nb2 < numBlocks; nb2++) interleaved.push(ecBlocks[nb2][eIdx]);
    }

    var modules = new Array(size);
    var isFunc = new Array(size);
    for (var r = 0; r < size; r++) {
      modules[r] = new Array(size);
      isFunc[r] = new Array(size);
      for (var c = 0; c < size; c++) { modules[r][c] = 0; isFunc[r][c] = false; }
    }

    function setFunc(rr, cc, val) {
      if (rr >= 0 && rr < size && cc >= 0 && cc < size) {
        modules[rr][cc] = val ? 1 : 0;
        isFunc[rr][cc] = true;
      }
    }

    function drawFinder(top, left) {
      for (var dr = -1; dr <= 7; dr++) {
        for (var dc = -1; dc <= 7; dc++) {
          var inB = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          var dark = inB && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setFunc(top + dr, left + dc, dark);
        }
      }
    }
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    for (var k = 8; k < size - 8; k++) {
      setFunc(6, k, k % 2 === 0);
      setFunc(k, 6, k % 2 === 0);
    }

    for (var ai = 0; ai < align.length; ai++) {
      for (var aj = 0; aj < align.length; aj++) {
        var ar = align[ai], ac = align[aj];
        if ((ar < 9 && ac < 9) || (ar < 9 && ac > size - 10) || (ar > size - 10 && ac < 9)) continue;
        for (var dr2 = -2; dr2 <= 2; dr2++) {
          for (var dc2 = -2; dc2 <= 2; dc2++) {
            setFunc(ar + dr2, ac + dc2, Math.max(Math.abs(dr2), Math.abs(dc2)) !== 1);
          }
        }
      }
    }

    // Reserve format areas + dark module
    for (var f = 0; f < 9; f++) {
      if (f !== 6) { setFunc(8, f, false); setFunc(f, 8, false); }
    }
    for (var f2 = 0; f2 < 8; f2++) {
      setFunc(8, size - 1 - f2, false);
      if (f2 < 7) setFunc(size - 1 - f2, 8, false);
    }
    setFunc(size - 8, 8, true);

    var bitStream = [];
    for (var m = 0; m < interleaved.length; m++) {
      for (var mb = 7; mb >= 0; mb--) bitStream.push((interleaved[m] >>> mb) & 1);
    }

    var bitPos = 0;
    var up = true;
    for (var col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      for (var step = 0; step < size; step++) {
        var row = up ? size - 1 - step : step;
        for (var dc3 = 0; dc3 < 2; dc3++) {
          var cc2 = col - dc3;
          if (!isFunc[row][cc2]) {
            var bit = bitPos < bitStream.length ? bitStream[bitPos++] : 0;
            // Mask pattern 0: (row + col) % 2 === 0
            modules[row][cc2] = bit ^ (((row + cc2) % 2 === 0) ? 1 : 0);
          }
        }
      }
      up = !up;
    }

    // Format info for EC level L (01) + Mask 0 (000) -> data 01000, BCH + 0x5412 = 0x77c4
    // fb=0 is LSB -> (0,8) & (8,size-1); fb=14 is MSB -> (8,0) & (size-1,8)
    var fmt = 0x77c4;
    for (var fb = 0; fb < 15; fb++) {
      var fbit = (fmt >>> fb) & 1;
      if (fb < 8) modules[8][size - 1 - fb] = fbit;
      else if (fb === 8) modules[8][7] = fbit;
      else modules[8][14 - fb] = fbit;

      if (fb < 6) modules[fb][8] = fbit;
      else if (fb < 8) modules[fb + 1][8] = fbit;
      else modules[size - 15 + fb][8] = fbit;
    }
    modules[size - 8][8] = 1;

    var rects = '';
    for (var rr2 = 0; rr2 < size; rr2++) {
      for (var cc3 = 0; cc3 < size; cc3++) {
        if (modules[rr2][cc3]) {
          rects += '<rect x="' + cc3 + '" y="' + rr2 + '" width="1" height="1"/>';
        }
      }
    }
    var vb = size + 4;
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 ' + vb + ' ' + vb + '" width="' + pxSize + '" height="' + pxSize + '" shape-rendering="crispEdges" aria-label="QR Code">' +
      '<rect x="-2" y="-2" width="' + vb + '" height="' + vb + '" fill="#FFFFFF"/>' +
      '<g fill="#141414">' + rects + '</g>' +
      '</svg>'
    );
  }

  window.RokBotSvg = {
    livingLogo: livingLogo,
    botAvatar: botAvatar,
    icon: icon,
    qrSvg: qrSvg,
    styleOrder: ['orb', 'chassis', 'antenna', 'visor', 'pixel']
  };
})();
`;
