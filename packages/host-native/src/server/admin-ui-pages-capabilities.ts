export const ADMIN_UI_PAGES_CAPABILITIES_JS = `
  /* ========================== CAPABILITY PAGES: MODELS, MEDIA, EXTENSIONS, WEBHOOKS ========================== */

  function cleanOAuthDisplayName(rawName, pid) {
    var cleaned = String(rawName || pid || '').split(' (OAuth)').join('').split(' / ChatGPT').join(' / Codex').trim();
    if (cleaned.indexOf('Google Gemini') === 0) return 'Gemini';
    if (cleaned.indexOf('Qwen Portal') === 0) return 'Qwen Portal';
    if (cleaned.indexOf('Anthropic / Claude') === 0) return 'Claude';
    if (cleaned.indexOf('Custom OAuth') === 0) return t('自定义 OAuth', 'Custom');
    return cleaned;
  }

  function pruneRemovedProfilesFromRoutes(cfg) {
    var valid = {};
    for (var i = 0; i < (cfg.profiles || []).length; i++) valid[cfg.profiles[i].id] = true;
    var firstValid = cfg.profiles && cfg.profiles[0] ? cfg.profiles[0].id : '';
    if (cfg.defaultRoute) {
      if (!valid[cfg.defaultRoute.profileId] && firstValid) cfg.defaultRoute.profileId = firstValid;
      cfg.defaultRoute.fallbacks = (cfg.defaultRoute.fallbacks || []).filter(function (f) { return f && valid[f.profileId]; });
    }
    if (cfg.botRoutes) {
      var nextBots = {};
      Object.keys(cfg.botRoutes).forEach(function (bid) {
        var br = cfg.botRoutes[bid];
        if (!br || !valid[br.profileId]) return;
        br.fallbacks = (br.fallbacks || []).filter(function (f) { return f && valid[f.profileId]; });
        nextBots[bid] = br;
      });
      cfg.botRoutes = nextBots;
    }
    if (cfg.scenarioRoutes) {
      Object.keys(cfg.scenarioRoutes).forEach(function (sk) {
        var sr = cfg.scenarioRoutes[sk];
        if (!sr || !valid[sr.profileId]) delete cfg.scenarioRoutes[sk];
      });
    }
  }

  function captureRoutingFormDraft(cfg) {
    if (!cfg) return cfg;
    var defProfEl = document.getElementById('defRouteProfile');
    var defEffEl = document.getElementById('defRouteEffort');
    if (defProfEl || defEffEl) {
      var fallbackFirst = (cfg.profiles && cfg.profiles[0] && cfg.profiles[0].id) || '';
      cfg.defaultRoute = cfg.defaultRoute || { profileId: fallbackFirst, effort: 'default', fallbacks: [] };
      if (defProfEl) cfg.defaultRoute.profileId = defProfEl.value;
      if (defEffEl) cfg.defaultRoute.effort = defEffEl.value;
    }
    var fbEls = document.querySelectorAll('[data-fb-profile]');
    if (fbEls && fbEls.length > 0) {
      var nextFallbacks = [];
      for (var i = 0; i < fbEls.length; i++) {
        var idx = fbEls[i].getAttribute('data-fb-profile');
        var efEl = document.querySelector('[data-fb-effort="' + idx + '"]');
        nextFallbacks.push({
          profileId: fbEls[i].value,
          effort: efEl ? efEl.value : 'default',
          order: i
        });
      }
      cfg.defaultRoute = cfg.defaultRoute || { profileId: '', effort: 'default', fallbacks: [] };
      cfg.defaultRoute.fallbacks = nextFallbacks;
    }
    var scAny = document.querySelector('[data-sc-profile]');
    if (scAny) {
      cfg.scenarioRoutes = cfg.scenarioRoutes || {};
      SCENARIOS.forEach(function (sc) {
        var pEl = document.querySelector('[data-sc-profile="' + sc.key + '"]');
        var eEl = document.querySelector('[data-sc-effort="' + sc.key + '"]');
        if (pEl && pEl.value) {
          cfg.scenarioRoutes[sc.key] = { profileId: pEl.value, effort: eEl ? eEl.value : 'default' };
        } else if (pEl) {
          delete cfg.scenarioRoutes[sc.key];
        }
      });
    }
    var botOverrideEls = document.querySelectorAll('[data-bot-override-profile]');
    if (botOverrideEls && botOverrideEls.length > 0) {
      cfg.botRoutes = cfg.botRoutes || {};
      for (var bi = 0; bi < botOverrideEls.length; bi++) {
        var bid = botOverrideEls[bi].getAttribute('data-bot-override-profile');
        var beEl = document.querySelector('[data-bot-override-effort="' + bid + '"]');
        var val = botOverrideEls[bi].value;
        if (val) {
          var prevBr = cfg.botRoutes[bid] || {};
          cfg.botRoutes[bid] = {
            profileId: val,
            effort: beEl ? beEl.value : (prevBr.effort || 'default'),
            fallbacks: Array.isArray(prevBr.fallbacks) ? prevBr.fallbacks : []
          };
        } else {
          delete cfg.botRoutes[bid];
        }
      }
    }
    return cfg;
  }

  function fmtRelativeShort(ts) {
    if (!ts) return '';
    var diff = Math.max(0, Date.now() - Number(ts));
    var min = Math.floor(diff / 60000);
    if (min < 1) return t('刚刚', 'just now');
    if (min < 60) return min + t(' 分钟前', 'm ago');
    var hr = Math.floor(min / 60);
    if (hr < 24) return hr + t(' 小时前', 'h ago');
    return Math.floor(hr / 24) + t(' 天前', 'd ago');
  }

  function fmtShortCtx(tokens) {
    var n = Number(tokens || 0);
    if (!n) return '';
    if (n >= 1000000) return (n % 1000000 === 0 ? (n / 1000000) : (n / 1000000).toFixed(1)) + 'M';
    return Math.round(n / 1000) + 'K';
  }

  function fmtResetDate(ts) {
    if (!ts) return '';
    var d = new Date(Number(ts));
    var weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    var hh = String(d.getHours()).padStart(2, '0');
    var mm = String(d.getMinutes()).padStart(2, '0');
    var diffMs = Number(ts) - Date.now();
    var rel = '';
    if (diffMs > 0) {
      var hrs = diffMs / 3600000;
      if (hrs >= 24) rel = Math.round(hrs / 24) + t(' 天后', 'd left');
      else if (hrs >= 1) rel = Math.round(hrs) + t(' 小时后', 'h left');
      else rel = Math.max(1, Math.round(diffMs / 60000)) + t(' 分钟后', 'm left');
    } else {
      rel = t('即将重置', 'resetting');
    }
    return t('重置于 ' + weekdays[d.getDay()] + ' ' + hh + ':' + mm, 'Resets ' + hh + ':' + mm) + ' · ' + rel;
  }

  function fmtAxisDate(ts) {
    if (!ts) return '';
    var d = new Date(Number(ts));
    var hh = String(d.getHours()).padStart(2, '0');
    var mm = String(d.getMinutes()).padStart(2, '0');
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + hh + ':' + mm;
  }

  function resolveProviderWebsite(p) {
    if (p.websiteUrl) return p.websiteUrl;
    var bu = String(p.baseUrl || '').toLowerCase();
    if (bu.indexOf('chatgpt.com') !== -1 || p.oauthProviderId === 'openai-codex') return 'https://chatgpt.com';
    if (bu.indexOf('anthropic.com') !== -1 || p.oauthProviderId === 'anthropic-claude') return 'https://claude.ai';
    if (bu.indexOf('googleapis.com') !== -1 || p.oauthProviderId === 'google-gemini') return 'https://aistudio.google.com';
    if (bu.indexOf('githubcopilot.com') !== -1 || p.oauthProviderId === 'github-copilot') return 'https://github.com/features/copilot';
    if (bu.indexOf('qwen') !== -1 || p.oauthProviderId === 'qwen-portal') return 'https://chat.qwen.ai';
    if (bu.indexOf('api.openai.com') !== -1) return 'https://platform.openai.com';
    if (bu.indexOf('deepseek.com') !== -1) return 'https://platform.deepseek.com';
    if (bu.indexOf('siliconflow') !== -1) return 'https://cloud.siliconflow.cn';
    if (bu.indexOf('openrouter.ai') !== -1) return 'https://openrouter.ai';
    return '';
  }

  function renderQuotaChartSvg(card, primaryWin) {
    var W = 360;
    var H = 58;
    var padTop = 6;
    var padBot = 6;
    var plotH = H - padTop - padBot;
    var startMs = (primaryWin && primaryWin.startsAtMs) || (Date.now() - 7 * 86400000);
    var endMs = (primaryWin && primaryWin.resetsAtMs) || (Date.now() + 3600000);
    if (endMs <= startMs) endMs = startMs + 3600000;
    var spanMs = endMs - startMs;

    var xOf = function (ms) {
      return Math.max(0, Math.min(W, ((ms - startMs) / spanMs) * W));
    };
    var yOf = function (remPct) {
      var clamped = Math.max(0, Math.min(100, Number(remPct || 0)));
      return padTop + (1 - clamped / 100) * plotH;
    };

    var pts = (card.history || []).slice();
    var nowMs = Date.now();
    var curRem = primaryWin ? Number(primaryWin.remainingPercent != null ? primaryWin.remainingPercent : (100 - (primaryWin.usedPercent || 0))) : 100;
    if (pts.length === 0) {
      pts = [
        { atMs: Math.max(startMs, nowMs - Math.min(spanMs * 0.25, 3600000)), remainingPercent: 100 },
        { atMs: Math.min(endMs, nowMs), remainingPercent: curRem }
      ];
    } else {
      if (pts.length === 1 && pts[0].atMs > startMs) {
        pts.unshift({ atMs: startMs, remainingPercent: 100 });
      }
      if (pts[pts.length - 1].atMs < nowMs - 1000) {
        pts.push({ atMs: Math.min(endMs, nowMs), remainingPercent: curRem });
      }
    }

    var pathD = pts.map(function (pt, idx) {
      return (idx === 0 ? 'M' : 'L') + xOf(pt.atMs).toFixed(1) + ',' + yOf(pt.remainingPercent).toFixed(1);
    }).join(' ');
    var lastPt = pts[pts.length - 1];
    var nowX = xOf(Math.min(endMs, nowMs)).toFixed(1);
    var lastY = yOf(lastPt.remainingPercent).toFixed(1);

    return (
      '<svg viewBox="0 0 ' + W + ' ' + H + '" class="mq-chart-svg" preserveAspectRatio="none">' +
      '<line x1="0" y1="' + padTop + '" x2="' + W + '" y2="' + padTop + '" stroke="var(--border)" stroke-width="1" />' +
      '<line x1="0" y1="' + (padTop + plotH / 2) + '" x2="' + W + '" y2="' + (padTop + plotH / 2) + '" stroke="var(--border-subtle)" stroke-width="1" />' +
      '<line x1="0" y1="' + (padTop + plotH) + '" x2="' + W + '" y2="' + (padTop + plotH) + '" stroke="var(--border)" stroke-width="1" />' +
      '<line x1="0" y1="' + padTop + '" x2="' + W + '" y2="' + (padTop + plotH) + '" stroke="#93B4FA" stroke-width="1.2" stroke-dasharray="4 3" />' +
      '<line x1="' + nowX + '" y1="' + padTop + '" x2="' + nowX + '" y2="' + (padTop + plotH) + '" stroke="var(--text-muted)" stroke-opacity="0.45" stroke-width="1" stroke-dasharray="2 2" />' +
      '<path d="' + pathD + '" fill="none" stroke="#2563EB" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />' +
      '<circle cx="' + nowX + '" cy="' + lastY + '" r="2.6" fill="#2563EB" />' +
      '</svg>'
    );
  }

  function findPluginCustomSvg(providerId, oauthProviderId) {
    var list = state.installedProviderPlugins || [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i] && list[i].manifest;
      if (!m || !m.iconSvg) continue;
      if (m.id === oauthProviderId || ('prov-' + m.id) === providerId || m.id === providerId) {
        return m.iconSvg;
      }
    }
    return '';
  }

  function findCommonOrPluginPreset(presetId) {
    var list = state.providerCatalog || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === presetId) return list[i];
    }
    var legacy = state.modelPresets || [];
    for (var j = 0; j < legacy.length; j++) {
      if (legacy[j].id === presetId) return legacy[j];
    }
    var inst = state.installedProviderPlugins || [];
    for (var k = 0; k < inst.length; k++) {
      var m = inst[k] && inst[k].manifest;
      if (m && m.id === presetId) {
        return {
          id: m.id,
          name: m.name,
          nameZh: m.nameZh || m.name,
          category: m.category || 'custom',
          iconKey: m.iconKey || m.id,
          iconSvg: m.iconSvg || '',
          apiFormat: m.apiFormat || 'openai',
          baseUrl: m.baseUrl,
          requiresKey: m.authType !== 'none',
          models: m.defaultModels || [],
          description: m.description || '',
          descriptionZh: m.descriptionZh || m.description || '',
          websiteUrl: m.websiteUrl || '',
          docsUrl: m.apiKeyUrl || m.websiteUrl || ''
        };
      }
    }
    return null;
  }

  function renderMagpieQuotaCardHtml(card) {
    var collapsedMap = state.oauthCardCollapsed || {};
    var isCollapsed = Boolean(collapsedMap[card.accountId]);
    var range = (state.oauthCardRange && state.oauthCardRange[card.accountId]) || 'cycle';
    var brandKey = resolveModelBrandKey(card.providerName, '', card.oauthProviderId);
    var customSvg = findPluginCustomSvg('', card.oauthProviderId);
    var windows = card.windows || [];
    var primaryWin = windows.slice().sort(function (a, b) { return (b.spanSec || 0) - (a.spanSec || 0); })[0] || null;
    var planBadge = card.planType || (card.status === 'expired' ? t('已过期', 'Expired') : t('已连接', 'Connected'));
    var acctMatch = (state.oauthAccounts || []).find(function (a) { return a.id === card.accountId; });
    var expiryBadgeHtml = '';
    if (acctMatch && typeof acctMatch.expiresAtMs === 'number') {
      var remMs = acctMatch.expiresAtMs - Date.now();
      if (remMs <= 0 || card.status === 'expired') {
        expiryBadgeHtml = '<span class="badge badge-danger">' + esc(t('已过期', 'Expired')) + '</span>';
      } else if (remMs <= 30 * 60 * 1000) {
        expiryBadgeHtml = '<span class="badge badge-warning">' + esc(t('即将过期', 'Expiring soon')) + ' (' + Math.max(1, Math.ceil(remMs / 60000)) + 'm)</span>';
      }
    }
    var pol = card.policy || {};
    var isCodex = card.oauthProviderId === 'openai-codex';
    var polExpanded = Boolean(state.oauthPolicyExpanded && state.oauthPolicyExpanded[card.accountId]);

    var windowsHtml = windows.map(function (w) {
      var used = Math.max(0, Math.min(100, Number(w.usedPercent || 0)));
      var usedRound = Math.round(used);
      var fillCls = 'mq-bar-fill' + (used >= 95 ? ' crit' : (used >= 80 ? ' warn' : ''));
      var tickHtml = (typeof w.elapsedPercent === 'number' && !w.unlimited)
        ? '<span class="mq-pace-tick" style="left:' + Math.max(1, Math.min(99, w.elapsedPercent)) + '%"></span>'
        : '';
      var paceTxt = '';
      if (typeof w.paceDelta === 'number' && !w.unlimited) {
        var pSign = w.paceDelta > 0 ? '+' : '';
        var pCls = w.paceDelta <= 0 ? 'mq-pace-ok' : 'mq-pace-fast';
        paceTxt = ' · <span class="' + pCls + '">' + esc(t('配速 ', 'pace ') + pSign + w.paceDelta + '%') + '</span>';
      }
      var forecastSub = '';
      if (w.forecast === 'insufficient') forecastSub = t('整窗: 数据不足', 'Window: collecting');
      else if (w.forecast === 'on_track') forecastSub = t('整窗: 节奏平稳', 'Window: on track');
      else if (w.forecast === 'will_exhaust') forecastSub = t('整窗: 消耗偏快', 'Window: running hot');
      return (
        '<div class="mq-win-block">' +
        '<div class="mq-win-head">' +
        '<span>' + esc(t(w.labelZh || w.name, w.name)) + '</span>' +
        '<span class="mq-win-used">' + esc(w.unlimited ? t('无限制', 'Unlimited') : (w.display ? w.display : (t('已用 ', 'Used ') + usedRound + '%'))) + '</span>' +
        '</div>' +
        '<div class="mq-bar-track"><div class="' + fillCls + '" style="width:' + (w.unlimited ? 0 : used) + '%"></div>' + tickHtml + '</div>' +
        '<div class="mq-win-sub">' + (w.resetsAtMs ? esc(fmtResetDate(w.resetsAtMs)) : '') + paceTxt + '</div>' +
        (forecastSub ? '<div class="mq-win-sub" style="color:var(--text-muted)">' + esc(forecastSub) + '</div>' : '') +
        '</div>'
      );
    }).join('');

    var forecastHeadline = primaryWin
      ? (primaryWin.forecast === 'on_track'
          ? t('按此速度，能撑到重置', 'On track through reset')
          : primaryWin.forecast === 'will_exhaust'
            ? t('按此速度，重置前可能用尽', 'May exhaust before reset')
            : t('等待更多采样', 'Collecting readings'))
      : t('已授权连接', 'Authorized');

    var chartHtml = primaryWin ? (
      '<div class="mq-chart-box">' +
      '<div class="mq-chart-head">' +
      '<span>' + esc(t('剩余额度走势', 'Remaining quota')) + '</span>' +
      '<span class="mq-chart-forecast">' + esc(forecastHeadline) + '</span>' +
      '<select class="mq-chart-range" data-quota-range="' + esc(card.accountId) + '">' +
      '<option value="cycle"' + (range === 'cycle' ? ' selected' : '') + '>' + esc(t('本周期', 'Cycle')) + '</option>' +
      '<option value="7d"' + (range === '7d' ? ' selected' : '') + '>' + esc(t('近 7 天', '7d')) + '</option>' +
      '<option value="30d"' + (range === '30d' ? ' selected' : '') + '>' + esc(t('近 30 天', '30d')) + '</option>' +
      '</select>' +
      '</div>' +
      renderQuotaChartSvg(card, primaryWin) +
      '<div class="mq-chart-axis"><span>' + esc(fmtAxisDate(primaryWin.startsAtMs)) + '</span><span>' + esc(fmtAxisDate(primaryWin.resetsAtMs)) + '</span></div>' +
      '<div class="mq-chart-legend">' +
      '<div><span class="mq-legend-dot"></span>' + esc(t(primaryWin.labelZh || primaryWin.name, primaryWin.name) + ' ' + Math.round(primaryWin.remainingPercent != null ? primaryWin.remainingPercent : 100) + '%') + (card.creditsLabel ? (' · ' + esc(card.creditsLabel)) : '') + '</div>' +
      '<div style="font-size:10.5px;color:var(--text-muted)">' + esc(card.fetchedAtMs ? (fmtRelativeShort(card.fetchedAtMs) + t('更新', ' updated')) : '') + (card.error ? (' · <span style="color:var(--warning)">' + esc(card.error) + '</span>') : '') + '</div>' +
      '</div>' +
      '</div>'
    ) : (
      '<div class="mq-win-sub" style="padding:6px 0;color:var(--text-muted)">' +
      esc(card.error ? (t('额度获取失败: ', 'Quota fetch failed: ') + card.error) : t('该平台暂不返回订阅剩余额度曲线，OAuth 令牌状态正常。', 'Provider does not expose rolling quota windows. OAuth token is active.')) +
      '</div>'
    );

    var policyHtml = isCodex ? (
      '<div class="mq-policy-section">' +
      '<div class="mq-policy-row"><span>' + esc(t('使用积分：额度用尽时继续用积分', 'Use credits when quota is exhausted')) + '</span>' + switchHtml('', pol.useCredits !== false, 'data-oauth-policy="' + esc(card.accountId) + '" data-policy-key="useCredits"') + '</div>' +
      '<button type="button" class="mq-policy-toggle-btn" data-toggle-quota-policy="' + esc(card.accountId) + '">' + esc(polExpanded ? t('收起策略 ⌃', 'Hide policies ⌃') : t('更多策略 (4) ⌄', 'More policies (4) ⌄')) + '</button>' +
      (polExpanded ? (
        '<div class="mq-policy-extra">' +
        '<div class="mq-policy-row"><span>' + esc(t('周额度用完时自动使用重置卡', 'Auto reset when weekly limit ends')) + '</span>' + switchHtml('', Boolean(pol.autoResetOnExhaust), 'data-oauth-policy="' + esc(card.accountId) + '" data-policy-key="autoResetOnExhaust"') + '</div>' +
        '<div class="mq-policy-row"><span>' + esc(t('重置卡到期前自动使用', 'Auto reset before card expiry')) + '</span>' + switchHtml('', Boolean(pol.autoResetBeforeExpiry), 'data-oauth-policy="' + esc(card.accountId) + '" data-policy-key="autoResetBeforeExpiry"') + '</div>' +
        '<div class="mq-policy-row"><span>' + esc(t('先用完积分再换账号', 'Spend credits before switching')) + '</span>' + switchHtml('', Boolean(pol.creditsBeforeSwitch), 'data-oauth-policy="' + esc(card.accountId) + '" data-policy-key="creditsBeforeSwitch"') + '</div>' +
        '<div class="mq-policy-row"><span>' + esc(t('仅在其他账号和备用都不可用时', 'Use only as last fallback')) + '</span>' + switchHtml('', Boolean(pol.lastResortOnly), 'data-oauth-policy="' + esc(card.accountId) + '" data-policy-key="lastResortOnly"') + '</div>' +
        '</div>'
      ) : '') +
      '</div>'
    ) : (
      '<div class="mq-policy-section">' +
      '<div class="mq-policy-row"><span>' + esc(t('额度耗尽时自动切换备用账号', 'Auto-failover when quota runs out')) + '</span>' + switchHtml('', pol.autoFailover !== false, 'data-oauth-policy="' + esc(card.accountId) + '" data-policy-key="autoFailover"') + '</div>' +
      '<button type="button" class="mq-policy-toggle-btn" data-toggle-quota-policy="' + esc(card.accountId) + '">' + esc(polExpanded ? t('收起策略 ⌃', 'Hide policies ⌃') : t('更多策略 (1) ⌄', 'More policies (1) ⌄')) + '</button>' +
      (polExpanded ? (
        '<div class="mq-policy-extra">' +
        '<div class="mq-policy-row"><span>' + esc(t('令牌过期前自动后台刷新', 'Auto-refresh token before expiry')) + '</span>' + switchHtml('', pol.autoRefresh !== false, 'data-oauth-policy="' + esc(card.accountId) + '" data-policy-key="autoRefresh"') + '</div>' +
        '</div>'
      ) : '') +
      '</div>'
    );

    return (
      '<div class="magpie-quota-card" data-quota-card="' + esc(card.accountId) + '">' +
      '<div class="mq-card-head">' +
      renderProviderIcon(brandKey, 18, customSvg) +
      '<span class="mq-card-title">' + esc(card.providerName) + '</span>' +
      '<span class="spacer"></span>' +
      '<button type="button" class="mq-icon-btn" data-oauth-quota-refresh="' + esc(card.accountId) + '" title="' + esc(t('刷新额度', 'Refresh quota')) + '">&#8635;</button>' +
      '<button type="button" class="mq-icon-btn" data-oauth-collapse="' + esc(card.accountId) + '" title="' + esc(isCollapsed ? t('展开', 'Expand') : t('收起', 'Collapse')) + '">' + (isCollapsed ? '&#8964;' : '&#8963;') + '</button>' +
      '</div>' +
      '<div class="mq-acct-meta">' +
      '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(card.accountLabel) + '</span>' +
      '<span class="mq-plan-label">' + esc(planBadge) + (expiryBadgeHtml ? (' ' + expiryBadgeHtml) : '') + '</span>' +
      '</div>' +
      (isCollapsed ? '' : (windowsHtml + chartHtml + policyHtml)) +
      '</div>'
    );
  }

  /* ========================== 2. MODELS & ROUTING PAGE ========================== */
  async function loadModels() {
    var tasks = [
      api('/model'),
      api('/models/presets').catch(function () { return { presets: [] }; }),
      api('/model/oauth/catalog').catch(function () { return { catalog: [], accounts: [] }; }),
      api('/model/oauth/quotas').catch(function () { return { cards: [] }; }),
      api('/media-config').catch(function () { return { config: {} }; }),
      api('/model/providers/catalog').catch(function () { return { subscriptions: [], commonProviders: [], installedPlugins: [], pluginMarketplace: [] }; })
    ];
    if (!state.bots || state.bots.length === 0) {
      tasks.push(api('/agents').catch(function () { return { agents: [] }; }));
    }
    var results = await Promise.all(tasks);
    state.modelResp = results[0];
    state.syncedCatalogs = (results[0] && results[0].syncedCatalogs) || {};
    state.modelPresets = results[1].presets || [];
    state.oauthCatalog = results[2].catalog || [];
    state.oauthAccounts = results[2].accounts || [];
    state.oauthQuotas = (results[3] && results[3].cards) || [];
    if (results[4] && results[4].config) {
      state.mediaConfig = results[4].config;
    }
    if (results[5]) {
      state.providerCatalog = results[5].commonProviders || [];
      state.subscriptionCatalog = results[5].subscriptions || [];
      state.installedProviderPlugins = results[5].installedPlugins || [];
      state.providerPluginMarketplace = results[5].pluginMarketplace || [];
    }
    if (results[6] && Array.isArray(results[6].agents)) {
      state.bots = results[6].agents;
    }
    if (state.routingLogOpen) {
      var logRes = await api('/model/routing-log').catch(function () { return { entries: [] }; });
      state.routingLog = logRes.entries || [];
    }
  }

  function renderModelsProviderListHtml(cfg, defRoute) {
    var providers = (cfg && cfg.providers) || [];
    var profiles = (cfg && cfg.profiles) || [];
    var syncedMap = state.syncedCatalogs || (state.modelResp && state.modelResp.syncedCatalogs) || {};
    var oauthAccounts = state.oauthAccounts || [];
    var oauthQuotas = state.oauthQuotas || [];
    var mc = state.mediaConfig || {};
    var mq = (state.modelsSearch || '').trim().toLowerCase();
    var filters = state.providerFilters || {};
    var advOpenMap = state.providerAdvOpen || {};
    var profListOpenMap = state.providerProfListOpen || {};

    var renderProfileRow = function (pr) {
      var isDefault = defRoute && defRoute.profileId === pr.id;
      var testRes = state.profileTestResults[pr.id];
      var testBadge = '';
      if (testRes) {
        testBadge = testRes.ok
          ? '<span class="badge badge-success">' + esc(String(testRes.latencyMs || 0)) + 'ms</span>'
          : '<span class="badge badge-danger">' + esc(t('失败', 'Failed')) + '</span>';
      }
      var ctxK = fmtShortCtx(pr.contextWindowTokens || 128000);
      return (
        '<div class="model-profile-row' + (isDefault ? ' is-default' : '') + '">' +
        '<div class="row" style="gap:10px;min-width:0;flex:1;cursor:pointer" data-default-profile="' + esc(pr.id) + '">' +
        '<span class="model-radio' + (isDefault ? ' checked' : '') + '"></span>' +
        '<div style="min-width:0;flex:1">' +
        '<div class="row" style="gap:6px"><strong>' + esc(pr.name) + '</strong><span class="badge mono">' + esc(pr.model) + '</span><span class="badge">' + ctxK + '</span>' + testBadge + '</div>' +
        (testRes && !testRes.ok ? '<div style="font-size:11.5px;color:var(--danger);margin-top:2px">' + esc(testRes.error || 'Error') + '</div>' : '') +
        '</div>' +
        '</div>' +
        '<div class="row" style="gap:6px">' +
        '<button type="button" class="btn btn-secondary btn-sm" data-test-profile="' + esc(pr.id) + '">' + esc(t('测试', 'Test')) + '</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-edit-profile="' + esc(pr.id) + '">' + esc(t('编辑', 'Edit')) + '</button>' +
        (profiles.length > 1 ? '<button type="button" class="btn btn-danger btn-sm" data-del-profile="' + esc(pr.id) + '">' + esc(t('删除', 'Delete')) + '</button>' : '') +
        '</div>' +
        '</div>'
      );
    };

    var groupCardsHtml = providers.map(function (p) {
      var provProfiles = profiles.filter(function (pr) { return pr.providerId === p.id; });
      var catEntry = syncedMap[p.id] || { models: [], syncedAtMs: 0, source: 'fallback' };
      var allCatModels = Array.isArray(catEntry.models) ? catEntry.models : [];

      if (mq) {
        var provMatch = (String(p.name || '') + ' ' + String(p.baseUrl || '')).toLowerCase().indexOf(mq) !== -1;
        var anyModelMatch = allCatModels.some(function (m) {
          return (String(m.id || '') + ' ' + String(m.displayName || '')).toLowerCase().indexOf(mq) !== -1;
        });
        if (!provMatch && !anyModelMatch) {
          provProfiles = provProfiles.filter(function (pr) {
            return (String(pr.name || '') + ' ' + String(pr.model || '')).toLowerCase().indexOf(mq) !== -1;
          });
          if (provProfiles.length === 0) return '';
        }
      }

      var isDemo = p.baseUrl === 'demo://local';
      var isOAuth = p.authType === 'oauth';
      var siteUrl = resolveProviderWebsite(p);
      var siteLabel = '';
      if (siteUrl) {
        try { siteLabel = new URL(siteUrl).hostname.replace(/^www\./, ''); } catch (e) {}
      }
      var statusBadge = isDemo
        ? '<span class="badge badge-info">Demo</span>'
        : isOAuth
          ? (p.oauthStatus === 'expired' || p.oauthStatus === 'error'
              ? '<span class="badge badge-warning">' + esc(t('OAuth 已过期', 'OAuth Expired')) + '</span>'
              : '<span class="badge badge-success">OAuth · ' + esc(p.accountLabel || t('已连接', 'Connected')) + '</span>')
          : (p.hasApiKey ? '<span class="badge badge-success">' + esc(t('Key 已配', 'Key Ready')) + '</span>' : '<span class="badge badge-warning">' + esc(t('未设 Key', 'No Key')) + '</span>');

      // Accounts sub-section for OAuth providers (Magpie-style)
      var linkedAccts = isOAuth ? oauthAccounts.filter(function (a) { return a.providerId === p.id; }) : [];
      var accountsSectionHtml = '';
      if (isOAuth && p.oauthProviderId) {
        var acctRowsHtml = linkedAccts.map(function (acc) {
          var qCard = oauthQuotas.find(function (c) { return c.accountId === acc.id; }) || null;
          var primaryW = qCard && qCard.windows && qCard.windows.length > 0
            ? qCard.windows.slice().sort(function (a, b) { return (b.spanSec || 0) - (a.spanSec || 0); })[0]
            : null;
          var inlineBarHtml = '';
          if (primaryW && !primaryW.unlimited) {
            var uPct = Math.max(0, Math.min(100, Number(primaryW.usedPercent || 0)));
            var fCls = 'mq-bar-fill' + (uPct >= 95 ? ' crit' : (uPct >= 80 ? ' warn' : ''));
            var tick = typeof primaryW.elapsedPercent === 'number'
              ? '<span class="mq-pace-tick" style="left:' + Math.max(1, Math.min(99, primaryW.elapsedPercent)) + '%"></span>'
              : '';
            inlineBarHtml =
              '<div class="mq-inline-bar">' +
              '<span>' + esc(t(primaryW.labelZh || primaryW.name, primaryW.name)) + '</span>' +
              '<div class="mq-bar-track"><div class="' + fCls + '" style="width:' + uPct + '%"></div>' + tick + '</div>' +
              '<span><strong>' + esc(t('已用 ', 'Used ') + Math.round(uPct) + '%') + '</strong>' + (primaryW.resetsAtMs ? (' · ' + esc(fmtResetDate(primaryW.resetsAtMs).split(' · ')[1] || '')) : '') + '</span>' +
              '</div>';
          }
          var isAct = acc.isActive !== false && p.oauthAccountId === acc.id;
          return (
            '<div class="mq-acct-row">' +
            '<div class="row" style="gap:10px;align-items:flex-start;min-width:0;flex:1;flex-wrap:nowrap">' +
            '<button type="button" class="mq-acct-check' + (isAct ? ' active' : '') + '" data-oauth-activate="' + esc(acc.id) + '" title="' + esc(t('设为当前使用账号', 'Set active account')) + '">&#10003;</button>' +
            '<div style="min-width:0;flex:1">' +
            '<div class="row" style="gap:7px;flex-wrap:wrap">' +
            '<strong style="font-size:13px">' + esc(acc.accountLabel) + '</strong>' +
            (acc.planType ? '<span class="badge">' + esc(acc.planType) + '</span>' : '') +
            '<button type="button" class="mq-icon-btn" style="width:22px;height:22px;font-size:12px" data-oauth-refresh="' + esc(acc.id) + '" title="' + esc(t('刷新令牌', 'Refresh token')) + '">&#8635;</button>' +
            '</div>' +
            inlineBarHtml +
            '</div>' +
            '</div>' +
            '<div class="row" style="gap:6px;flex-shrink:0">' +
            (isAct
              ? '<span class="badge badge-success">' + esc(t('使用中', 'Active')) + '</span>'
              : '<button type="button" class="btn btn-secondary btn-xs" data-oauth-activate="' + esc(acc.id) + '">' + esc(t('切换', 'Use')) + '</button>') +
            '<button type="button" class="btn btn-ghost btn-xs" style="color:var(--danger)" data-oauth-disconnect="' + esc(acc.id) + '">' + esc(t('移除', 'Remove')) + '</button>' +
            '</div>' +
            '</div>'
          );
        }).join('');

        var cleanName = cleanOAuthDisplayName(p.name, p.oauthProviderId);
        accountsSectionHtml =
          '<div class="mq-section-row">' +
          '<div class="mq-section-label">' + esc(t('账号', 'Accounts')) + '</div>' +
          '<div class="mq-section-content">' +
          '<div class="mq-accounts-box">' +
          acctRowsHtml +
          '<button type="button" class="mq-acct-action" data-oauth-start="' + esc(p.oauthProviderId) + '"><span>&#65291;</span><span>' + esc(t('添加另一个 ' + cleanName + ' 账号', 'Add another ' + cleanName + ' account')) + '</span></button>' +
          '<button type="button" class="mq-acct-action" data-oauth-import-for="' + esc(p.id) + '"><span>&#65291;</span><span>' + esc(t('从文件导入账号...', 'Import account from JSON...')) + '</span></button>' +
          '<button type="button" class="mq-acct-action" data-oauth-remote="' + esc(p.oauthProviderId) + '"><span>&#65291;</span><span>' + esc(t('在另一台电脑上登录...', 'Sign in on another computer...')) + '</span></button>' +
          (linkedAccts[0] ? '<button type="button" class="mq-acct-action" data-oauth-export="' + esc(linkedAccts[0].id) + '"><span>&#8593;</span><span>' + esc(t('导出账号到文件...', 'Export account to JSON...')) + '</span></button>' : '') +
          '</div>' +
          '</div>' +
          '</div>';
      }

      // Build unified Chat model chip list (synced + existing profiles)
      var profileByModel = {};
      provProfiles.forEach(function (pr) { profileByModel[pr.model] = pr; });
      var chatModels = allCatModels.filter(function (m) { return !m.modality || m.modality === 'chat'; });
      var seenChat = {};
      chatModels.forEach(function (m) { seenChat[m.id] = true; });
      provProfiles.forEach(function (pr) {
        if (!seenChat[pr.model]) {
          seenChat[pr.model] = true;
          chatModels.push({
            id: pr.model,
            displayName: pr.model,
            modality: 'chat',
            contextWindowTokens: pr.contextWindowTokens || 128000,
            efforts: pr.efforts || [],
            family: pr.model.replace(/-\d{8}$/, ''),
            source: 'manual'
          });
        }
      });

      var curFilter = filters[p.id] || 'provider';
      var visibleChatModels = chatModels.slice();
      if (curFilter === 'selected') {
        visibleChatModels = chatModels.filter(function (m) { return Boolean(profileByModel[m.id]); });
      } else if (curFilter === 'latest') {
        var famSeen = {};
        visibleChatModels = chatModels.filter(function (m) {
          var fam = m.family || m.id;
          if (famSeen[fam]) return false;
          famSeen[fam] = true;
          return true;
        });
      }

      var chatChipsHtml = visibleChatModels.slice(0, 48).map(function (m) {
        var pr = profileByModel[m.id];
        var isSel = Boolean(pr);
        var isDef = pr && defRoute && defRoute.profileId === pr.id;
        var cls = 'mq-model-chip' + (isDef ? ' is-default' : (isSel ? ' selected' : ''));
        var ctxLabel = fmtShortCtx(m.contextWindowTokens || (pr && pr.contextWindowTokens) || 0);
        var tip = m.id + (ctxLabel ? (' · ' + ctxLabel) : '') + (m.efforts && m.efforts.length ? (' · ' + m.efforts.join('/')) : '');
        return (
          '<span class="' + cls + '" title="' + esc(tip) + '" data-toggle-model-chip="' + esc(p.id) + '" data-model-id="' + esc(m.id) + '" data-model-name="' + esc(m.displayName || m.id) + '" data-model-ctx="' + esc(String(m.contextWindowTokens || 128000)) + '">' +
          (isDef ? '&#10003; ' : (isSel ? '&#10003; ' : '')) +
          '<span>' + esc(m.displayName || m.id) + '</span>' +
          (ctxLabel ? '<span style="font-size:10.5px;opacity:0.7">' + esc(ctxLabel) + '</span>' : '') +
          '<button type="button" class="mq-chip-star" data-apply-default="' + esc(p.id) + '" data-apply-target="chat" data-apply-model="' + esc(m.id) + '" data-apply-name="' + esc(m.displayName || m.id) + '" title="' + esc(t('设为默认对话模型', 'Set as default chat model')) + '">' + (isDef ? '&#9733;' : '&#9734;') + '</button>' +
          '</span>'
        );
      }).join('');

      var imageModels = allCatModels.filter(function (m) { return m.modality === 'image'; });
      var sttModels = allCatModels.filter(function (m) { return m.modality === 'stt'; });
      var ttsModels = allCatModels.filter(function (m) { return m.modality === 'tts'; });
      var rtModels = allCatModels.filter(function (m) { return m.modality === 'realtime'; });

      var renderMediaChipsRow = function (label, target, items, curSec, addLabel) {
        if (!items || items.length === 0) {
          if (target !== 'image') return '';
        }
        var chips = (items || []).map(function (m) {
          var isBound = Boolean(curSec && curSec.enabled !== false && curSec.providerId === p.id && curSec.model === m.id);
          return (
            '<button type="button" class="mq-media-chip' + (isBound ? ' active' : '') + '" data-apply-default="' + esc(p.id) + '" data-apply-target="' + esc(target) + '" data-apply-model="' + esc(m.id) + '" data-apply-name="' + esc(m.displayName || m.id) + '" title="' + esc(isBound ? t('当前已设为默认', 'Currently active default') : t('点击一键设为默认', 'Click to set as default')) + '">' +
            (isBound ? '&#10003; ' : '') +
            '<span>' + esc(m.displayName || m.id) + '</span>' +
            (isBound ? '<span style="font-size:10px;opacity:0.85">' + esc(t('默认', 'Default')) + '</span>' : '') +
            '</button>'
          );
        }).join('');
        return (
          '<div class="mq-section-row">' +
          '<div class="mq-section-label">' + esc(label) + '</div>' +
          '<div class="mq-section-content">' +
          '<div class="mq-model-grid">' +
          chips +
          '<button type="button" class="mq-model-chip" data-add-custom-modality="' + esc(p.id) + '" data-modality="' + esc(target) + '">+ ' + esc(addLabel) + '</button>' +
          '</div>' +
          '</div>' +
          '</div>'
        );
      };

      var syncedTimeStr = catEntry.syncedAtMs ? (t('供应商列表 · ', 'Provider list · ') + fmtRelativeShort(catEntry.syncedAtMs)) : t('尚未同步', 'Not synced yet');
      var isAdvOpen = Boolean(advOpenMap[p.id]);
      var isProfListOpen = Boolean(profListOpenMap[p.id]);
      var firstProvProf = provProfiles[0] || null;
      var activeCtx = p.defaultContextWindowTokens || (firstProvProf && firstProvProf.contextWindowTokens) || 128000;

      return (
        '<div class="magpie-prov-card" data-provider-card="' + esc(p.id) + '">' +
        '<div class="magpie-prov-head">' +
        '<div class="row" style="gap:9px;min-width:0;flex:1">' +
        renderProviderIcon(resolveModelBrandKey(p.name, p.baseUrl, p.oauthProviderId || ''), 20, findPluginCustomSvg(p.id, p.oauthProviderId || '')) +
        '<div style="min-width:0;flex:1">' +
        '<div class="row" style="gap:6px;flex-wrap:wrap">' +
        '<strong style="font-size:14px">' + esc(p.name) + '</strong>' +
        '<span class="badge">' + esc(p.apiFormat) + '</span>' +
        statusBadge +
        (siteLabel ? '<a class="mq-ext-link" href="' + esc(siteUrl) + '" target="_blank" rel="noopener">' + esc(siteLabel) + ' &#8599;</a>' : '') +
        '</div>' +
        '<div class="mono" style="font-size:11px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:520px">' + esc(p.baseUrl) + '</div>' +
        '</div>' +
        '</div>' +
        '<div class="row" style="gap:6px">' +
        '<button type="button" class="btn btn-secondary btn-xs" data-add-profile-for="' + esc(p.id) + '">+ ' + esc(t('模型', 'Model')) + '</button>' +
        '<button type="button" class="btn btn-secondary btn-xs" data-sync-provider="' + esc(p.id) + '">' + esc(t('同步', 'Sync')) + '</button>' +
        '<button type="button" class="btn btn-ghost btn-xs" data-edit-provider="' + esc(p.id) + '">' + esc(t('编辑', 'Edit')) + '</button>' +
        (providers.length > 1 ? '<button type="button" class="btn btn-danger btn-xs" data-del-provider="' + esc(p.id) + '">' + esc(t('删除', 'Delete')) + '</button>' : '') +
        '</div>' +
        '</div>' +

        '<div class="magpie-prov-body">' +
        accountsSectionHtml +

        '<div class="mq-section-row">' +
        '<div class="mq-section-label">' + esc(t('语言模型', 'Models')) + '</div>' +
        '<div class="mq-section-content">' +
        '<div class="mq-filter-bar">' +
        '<button type="button" class="mq-filter-tab' + (curFilter === 'provider' ? ' active' : '') + '" data-prov-filter="' + esc(p.id) + '" data-filter-val="provider">' + esc(t('供应商列表', 'Provider list')) + '</button>' +
        '<button type="button" class="mq-filter-tab' + (curFilter === 'selected' ? ' active' : '') + '" data-prov-filter="' + esc(p.id) + '" data-filter-val="selected">' + esc(t('仅所选', 'Selected')) + '</button>' +
        '<button type="button" class="mq-filter-tab' + (curFilter === 'latest' ? ' active' : '') + '" data-prov-filter="' + esc(p.id) + '" data-filter-val="latest">' + esc(t('每系最新', 'Latest')) + '</button>' +
        '<button type="button" class="mq-filter-tab' + (curFilter === 'all' ? ' active' : '') + '" data-prov-filter="' + esc(p.id) + '" data-filter-val="all">' + esc(t('全部', 'All')) + ' (' + chatModels.length + ')</button>' +
        '<span class="spacer"></span>' +
        '<button type="button" class="btn btn-ghost btn-xs" data-prov-select-all="' + esc(p.id) + '">' + esc(t('全选', 'All')) + '</button>' +
        '<button type="button" class="btn btn-ghost btn-xs" data-prov-clear-all="' + esc(p.id) + '">' + esc(t('精简', 'Trim')) + '</button>' +
        '</div>' +
        '<div class="mq-model-grid">' +
        (chatChipsHtml || '<span style="font-size:12px;color:var(--text-muted)">' + esc(t('暂无语言模型，点击下方「重新获取模型」。', 'No chat models yet. Click Refetch models below.')) + '</span>') +
        '</div>' +
        '<div class="mq-add-bar">' +
        '<input class="input mono" id="addModelInput_' + esc(p.id) + '" placeholder="' + esc(t('添加模型 ID...', 'Add model ID...')) + '" />' +
        '<button type="button" class="btn btn-secondary btn-xs" data-prov-add-model="' + esc(p.id) + '">' + esc(t('添加模型', 'Add')) + '</button>' +
        '<button type="button" class="btn btn-secondary btn-xs" data-sync-provider-inline="' + esc(p.id) + '">' + esc(t('重新获取模型', 'Refetch models')) + '</button>' +
        (firstProvProf ? '<button type="button" class="btn btn-secondary btn-xs" data-test-profile="' + esc(firstProvProf.id) + '">' + esc(t('测试模型', 'Test')) + '</button>' : '') +
        '<button type="button" class="btn btn-ghost btn-xs" data-toggle-prof-list="' + esc(p.id) + '">' + esc(isProfListOpen ? t('收起档案明细', 'Hide Profiles') : t('模型设置 (' + provProfiles.length + ')', 'Profiles (' + provProfiles.length + ')')) + '</button>' +
        '<span class="mq-sync-meta">' + esc(syncedTimeStr) + '</span>' +
        '</div>' +
        (isProfListOpen ? '<div class="mq-profiles-collapse">' + provProfiles.map(renderProfileRow).join('') + '</div>' : '') +
        '</div>' +
        '</div>' +

        renderMediaChipsRow(t('图像模型', 'Image'), 'image', imageModels, mc.imageGen, t('自定义图像模型', 'Add image model')) +
        renderMediaChipsRow(t('语音识别', 'STT'), 'stt', sttModels, mc.stt, t('自定义 STT 模型', 'Add STT model')) +
        renderMediaChipsRow(t('语音合成', 'TTS'), 'tts', ttsModels, mc.tts, t('自定义 TTS 模型', 'Add TTS model')) +
        renderMediaChipsRow(t('实时语音', 'Realtime'), 'realtime', rtModels, mc.realtimeVoice, t('自定义实时模型', 'Add realtime model')) +

        '<div class="mq-section-row">' +
        '<div class="mq-section-label">' + esc(t('端点', 'Endpoint')) + '</div>' +
        '<div class="mq-section-content">' +
        '<div class="row" style="gap:8px;flex-wrap:wrap">' +
        '<span class="badge">' + esc(p.apiFormat === 'openai-responses' ? 'Responses' : p.apiFormat === 'anthropic' ? 'Anthropic' : 'OpenAI') + '</span>' +
        '<span class="mono" style="font-size:12px;color:var(--text-primary)">' + esc(p.baseUrl) + '</span>' +
        (firstProvProf ? '<button type="button" class="btn btn-secondary btn-xs" data-test-profile="' + esc(firstProvProf.id) + '">' + esc(t('测试', 'Test')) + '</button>' : '') +
        '<button type="button" class="btn btn-ghost btn-xs" data-toggle-prov-adv="' + esc(p.id) + '">' + esc(isAdvOpen ? t('高级 ⌃', 'Advanced ⌃') : t('高级 ⌄', 'Advanced ⌄')) + '</button>' +
        '</div>' +
        (isAdvOpen
          ? '<div class="mq-adv-panel">' +
            '<div class="row" style="gap:10px;align-items:center">' +
            '<span style="font-size:12px;color:var(--text-secondary);min-width:72px">' + esc(t('上下文窗口', 'Context')) + '</span>' +
            '<div class="mq-ctx-pills">' +
            [128000, 200000, 256000, 400000, 512000, 1000000].map(function (cVal) {
              return '<button type="button" class="mq-ctx-pill' + (activeCtx === cVal ? ' active' : '') + '" data-apply-ctx="' + esc(p.id) + '" data-ctx-val="' + cVal + '">' + fmtShortCtx(cVal) + '</button>';
            }).join('') +
            '</div>' +
            '</div>' +
            '<div class="row" style="gap:10px;align-items:center">' +
            '<span style="font-size:12px;color:var(--text-secondary);min-width:72px">' + esc(t('快捷添加', 'Quick Add')) + '</span>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-add-custom-modality="' + esc(p.id) + '" data-modality="stt">+ STT</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-add-custom-modality="' + esc(p.id) + '" data-modality="tts">+ TTS</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-add-custom-modality="' + esc(p.id) + '" data-modality="realtime">+ Realtime</button>' +
            '</div>' +
            '</div>'
          : '') +
        '</div>' +
        '</div>' +
        '</div>' +
        '</div>'
      );
    }).join('');

    var knownProviderIds = {};
    providers.forEach(function (p) { knownProviderIds[p.id] = true; });
    var orphanProfiles = profiles.filter(function (pr) { return !knownProviderIds[pr.providerId]; });
    if (mq) {
      orphanProfiles = orphanProfiles.filter(function (pr) {
        return (String(pr.name || '') + ' ' + String(pr.model || '')).toLowerCase().indexOf(mq) !== -1;
      });
    }
    if (orphanProfiles.length > 0) {
      groupCardsHtml += '<div class="provider-group-card"><div class="provider-group-head"><strong>' + esc(t('其他模型档案', 'Other Profiles')) + '</strong></div>' + orphanProfiles.map(renderProfileRow).join('') + '</div>';
    }

    return groupCardsHtml || '<div class="card" style="color:var(--text-muted)">' + esc(t('没有匹配的服务商或模型', 'No matching providers or models')) + '</div>';
  }

  function renderModelsPage() {
    var resp = state.modelResp;
    if (!resp || !resp.config) {
      return '<section data-page="models"><h1 class="page-title">' + esc(t('模型配置', 'Models & Routing')) + '</h1><div class="card">' + esc(t('加载中...', 'Loading...')) + '</div></section>';
    }
    if (!state.modelsSubTab) state.modelsSubTab = 'providers';
    var cfg = resp.config;
    var providers = cfg.providers || [];
    var profiles = cfg.profiles || [];
    var defRoute = cfg.defaultRoute || { profileId: (profiles[0] && profiles[0].id) || '', effort: 'default', fallbacks: [] };
    var scRoutes = cfg.scenarioRoutes || {};
    var botRoutes = cfg.botRoutes || {};
    var defProfile = profiles.find(function (pr) { return pr.id === defRoute.profileId; }) || profiles[0] || null;
    var defProvider = defProfile ? providers.find(function (p) { return p.id === defProfile.providerId; }) : null;
    var defTest = defProfile ? state.profileTestResults[defProfile.id] : null;
    var overrideCount = SCENARIOS.filter(function (sc) { return Boolean(scRoutes[sc.key] && scRoutes[sc.key].profileId); }).length;
    var fbCount = (defRoute.fallbacks || []).length;

    var effortPillsHtml = ['default', 'low', 'medium', 'high'].map(function (ef) {
      var label = ef === 'default' ? t('默认', 'Default') : ef === 'low' ? t('低', 'Low') : ef === 'medium' ? t('中', 'Med') : t('高', 'High');
      var isAct = (defRoute.effort || 'default') === ef;
      return '<button type="button" class="effort-pill' + (isAct ? ' active' : '') + '" data-hero-effort="' + ef + '">' + esc(label) + '</button>';
    }).join('');

    var heroTestHtml = '';
    if (defTest) {
      heroTestHtml = defTest.ok
        ? '<div style="margin-top:10px;padding:8px 12px;border-radius:10px;background:var(--success-bg);font-size:12.5px;display:flex;align-items:center;gap:8px"><span class="badge badge-success">' + esc(String(defTest.latencyMs || 0)) + 'ms</span><span style="color:var(--text-primary)">' + esc(String(defTest.replyPreview || defTest.reply || 'OK').slice(0, 96)) + '</span></div>'
        : '<div style="margin-top:10px;padding:8px 12px;border-radius:10px;background:var(--danger-bg);font-size:12.5px;display:flex;align-items:center;gap:8px"><span class="badge badge-danger">' + esc(t('测试失败', 'Failed')) + '</span><span style="color:var(--danger)">' + esc(defTest.error || defTest.message || 'Error') + '</span></div>';
    }

    var heroHtml =
      '<div class="model-hero">' +
      '<div class="row" style="justify-content:space-between;align-items:center;gap:14px">' +
      '<div class="row" style="gap:12px;min-width:0;flex:1">' +
      renderProviderBrandTile(defProvider ? defProvider.name : (defProfile ? defProfile.name : 'AI'), defProvider ? defProvider.baseUrl : '') +
      '<div style="min-width:0;flex:1">' +
      '<div class="row" style="gap:6px"><span style="font-size:12px;color:var(--text-muted);font-weight:600">' + esc(t('当前默认主模型', 'Active Primary Model')) + '</span>' +
      (defProfile ? '<span class="badge badge-success">' + esc(t('已就绪', 'Active')) + '</span>' : '<span class="badge badge-warning">' + esc(t('未指定', 'Unset')) + '</span>') +
      (fbCount > 0 ? '<span class="badge">' + fbCount + esc(t(' 个备用', ' fallback')) + '</span>' : '') +
      '</div>' +
      '<div class="row" style="gap:8px;margin-top:3px"><strong style="font-size:16px">' + esc(defProfile ? defProfile.name : t('尚未配置模型', 'None selected')) + '</strong>' +
      (defProfile ? '<span class="badge mono">' + esc(defProfile.model) + '</span>' : '') +
      '</div>' +
      '<div style="font-size:12px;color:var(--text-secondary);margin-top:2px">' + esc(defProvider ? (defProvider.name + ' · ' + defProvider.apiFormat) : (profiles.length + t(' 个可用档案', ' profiles'))) + '</div>' +
      '</div>' +
      '</div>' +
      '<div class="row" style="gap:8px">' +
      '<div class="effort-pills" title="' + esc(t('推理强度', 'Reasoning effort')) + '">' + effortPillsHtml + '</div>' +
      (defProfile ? '<button type="button" class="btn btn-secondary btn-sm" id="testDefaultModelBtn">' + esc(t('测试', 'Test')) + '</button>' : '') +
      '</div>' +
      '</div>' +
      heroTestHtml +
      '</div>';

    var subTabsHtml =
      '<div class="subtab-bar">' +
      '<button type="button" class="subtab-btn' + (state.modelsSubTab === 'providers' ? ' active' : '') + '" data-models-subtab="providers">' + esc(t('服务商与 OAuth', 'Providers & OAuth')) + '<span class="subtab-count">' + providers.length + ' / ' + profiles.length + '</span></button>' +
      '<button type="button" class="subtab-btn' + (state.modelsSubTab === 'routing' ? ' active' : '') + '" data-models-subtab="routing">' + esc(t('路由与备用', 'Routing & Fallbacks')) + '<span class="subtab-count">' + overrideCount + '</span></button>' +
      '<button type="button" class="subtab-btn' + (state.modelsSubTab === 'presets' ? ' active' : '') + '" data-models-subtab="presets">' + esc(t('免费 / 本地预设', 'Free & Local Presets')) + '<span class="subtab-count">' + (state.modelPresets || []).length + '</span></button>' +
      '<button type="button" class="subtab-btn' + (state.modelsSubTab === 'plugins' ? ' active' : '') + '" data-models-subtab="plugins">' + esc(t('提供商插件', 'Provider Plugins')) + '<span class="subtab-count">' + (state.installedProviderPlugins || []).length + '</span></button>' +
      '</div>';

    var bodyHtml = '';
    if (state.modelsSubTab === 'providers') {
      var searchBarHtml = profiles.length >= 4
        ? '<div class="row" style="margin-bottom:10px"><input class="input" id="modelsSearchInput" style="max-width:300px;height:30px;font-size:12.5px" value="' + esc(state.modelsSearch || '') + '" placeholder="' + esc(t('搜索已接入服务商或模型 ID...', 'Search configured providers or models...')) + '" /></div>'
        : '';

      var oauthCatalog = state.oauthCatalog || [];
      var oauthAccounts = state.oauthAccounts || [];
      var oauthQuotas = state.oauthQuotas || [];
      var subCatalog = (state.subscriptionCatalog && state.subscriptionCatalog.length > 0) ? state.subscriptionCatalog : oauthCatalog;

      var quotaCardsHtml = oauthQuotas.length > 0
        ? '<div class="magpie-quota-grid">' + oauthQuotas.map(renderMagpieQuotaCardHtml).join('') + '</div>'
        : '';

      var oauthPanelHtml =
        '<div id="oauthOnboardingPanel" style="margin-bottom:14px">' +
        '<div class="mq-section-header">' +
        '<div class="mq-section-title-inline"><strong>' + esc(t('OAuth 订阅与额度', 'OAuth Subscriptions & Quotas')) + '</strong><span class="badge badge-info">' + oauthAccounts.length + esc(t(' 个已连账号', ' connected')) + '</span></div>' +
        '<div class="row" style="gap:6px">' +
        '<button class="btn btn-secondary btn-xs" type="button" id="oauthImportGlobalBtn">' + esc(t('导入 JSON', 'Import JSON')) + '</button>' +
        (oauthAccounts.length > 0 ? '<button class="btn btn-secondary btn-xs" type="button" id="oauthRefreshAllBtn">' + esc(t('刷新', 'Refresh')) + '</button>' : '') +
        '</div>' +
        '</div>' +
        quotaCardsHtml +
        '</div>';

      var subTilesHtml = subCatalog.map(function (tpl) {
        var linkedCount = tpl.connectedCount != null
          ? tpl.connectedCount
          : oauthAccounts.filter(function (a) { return a.oauthProviderId === tpl.oauthProviderId; }).length;
        var iconKey = tpl.iconKey || resolveModelBrandKey(tpl.displayName, tpl.defaultBaseUrl, tpl.oauthProviderId);
        var shortLabel = tpl.shortName || cleanOAuthDisplayName(tpl.displayName, tpl.oauthProviderId);
        var customSvg = findPluginCustomSvg('', tpl.oauthProviderId);
        var dotHtml = linkedCount > 0
          ? ('<span class="mq-dot-on"></span>' + (linkedCount > 1 ? '<span class="mq-dot-count">' + linkedCount + '</span>' : ''))
          : '';
        var riskHtml = tpl.riskNotice
          ? '<span class="mq-risk-pill"><span class="mq-risk-dot"></span>' + esc(t(tpl.riskNotice, 'Ban risk')) + '</span>'
          : '';
        return (
          '<button type="button" class="mq-sub-tile" data-oauth-start="' + esc(tpl.oauthProviderId) + '" title="' + esc(tpl.displayName || shortLabel) + '">' +
          renderProviderIcon(iconKey, 17, customSvg) +
          '<span class="mq-sub-tile-name">' + esc(shortLabel) + '</span>' +
          dotHtml +
          riskHtml +
          '</button>'
        );
      }).join('');

      var puzzleSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M19.439 7.85c-.049.322.059.648.289.878l1.568 1.568c.47.47.706 1.087.706 1.704s-.235 1.233-.706 1.704l-1.611 1.611a.98.98 0 0 1-.837.276c-.47-.07-.802-.48-.968-.925a2.501 2.501 0 1 0-3.214 3.214c.446.166.855.497.925.968a.979.979 0 0 1-.276.837l-1.61 1.61a2.404 2.404 0 0 1-1.705.707 2.402 2.402 0 0 1-1.704-.706l-1.568-1.568a1.026 1.026 0 0 0-.877-.29c-.493.074-.84.504-1.02.968a2.5 2.5 0 1 1-3.237-3.237c.464-.18.894-.527.967-1.02a1.026 1.026 0 0 0-.289-.877l-1.568-1.568A2.402 2.402 0 0 1 1.998 12c0-.617.236-1.234.706-1.704L4.23 8.77c.24-.24.581-.353.917-.303.515.077.877.528 1.073 1.01a2.5 2.5 0 1 0 3.259-3.259c-.482-.196-.933-.558-1.01-1.073-.05-.336.062-.676.303-.917l1.525-1.525A2.402 2.402 0 0 1 12 1.998c.617 0 1.234.236 1.704.706l1.568 1.568c.23.23.556.338.877.29.493-.074.84-.504 1.02-.968a2.5 2.5 0 1 1 3.237 3.237c-.464.18-.894.527-.967 1.02Z"/></svg>';
      subTilesHtml +=
        '<button type="button" class="mq-sub-tile more" data-open-provider-plugins="1">' +
        puzzleSvg +
        '<span class="mq-sub-tile-name">' + esc(t('插件中还有更多', 'More in plugins')) + '</span>' +
        '</button>';

      var subscriptionPanelHtml =
        '<div class="mq-sub-panel">' +
        '<div class="mq-section-header" style="margin-bottom:8px">' +
        '<div class="mq-section-title-inline"><strong>' + esc(t('订阅', 'Subscriptions')) + '</strong><span class="mq-sub-hint">' + esc(t('登录即可，无需密钥', 'Sign in, no API key needed')) + '</span></div>' +
        '</div>' +
        '<div class="mq-sub-grid">' + subTilesHtml + '</div>' +
        '</div>';

      var commonCatalog = state.providerCatalog || [];
      var curCat = state.commonProvCat || 'all';
      var catQuery = (state.commonProvSearch || '').trim().toLowerCase();
      var instPlugins = (state.installedProviderPlugins || []).filter(function (ip) { return ip.enabled && ip.manifest && ip.manifest.authType !== 'oauth'; });
      var combinedCatalog = commonCatalog.slice();
      instPlugins.forEach(function (ip) {
        var m = ip.manifest;
        combinedCatalog.push({
          id: m.id,
          name: m.name,
          nameZh: m.nameZh || m.name,
          category: 'plugin',
          iconKey: m.iconKey || m.id,
          iconSvg: m.iconSvg || '',
          apiFormat: m.apiFormat || 'openai',
          baseUrl: m.baseUrl,
          requiresKey: m.authType !== 'none',
          models: m.defaultModels || [],
          description: m.description || '',
          descriptionZh: m.descriptionZh || m.description || '',
          websiteUrl: m.websiteUrl || '',
          docsUrl: m.apiKeyUrl || m.websiteUrl || ''
        });
      });

      var filteredCatalog = combinedCatalog.filter(function (item) {
        if (curCat === 'agg_local') {
          if (item.category !== 'aggregator' && item.category !== 'local') return false;
        } else if (curCat !== 'all' && item.category !== curCat) {
          return false;
        }
        if (catQuery) {
          var hay = ((item.name || '') + ' ' + (item.nameZh || '') + ' ' + (item.id || '') + ' ' + (item.baseUrl || '')).toLowerCase();
          if (hay.indexOf(catQuery) === -1) return false;
        }
        return true;
      });

      var catTabsHtml = [
        ['all', t('全部', 'All')],
        ['global', t('国际常用', 'Global')],
        ['cn', t('国内直连', 'China')],
        ['agg_local', t('聚合与本地', 'Agg & Local')]
      ].map(function (entry) {
        return '<button type="button" class="mq-filter-tab' + (curCat === entry[0] ? ' active' : '') + '" data-prov-cat="' + entry[0] + '">' + esc(entry[1]) + '</button>';
      }).join('');

      var catalogTilesHtml = filteredCatalog.map(function (item) {
        var isConnected = providers.some(function (p) {
          if (p.id === ('prov-' + item.id) || p.id === item.id) return true;
          if (item.baseUrl && p.baseUrl && p.baseUrl.replace(/\\/+$/, '').toLowerCase() === item.baseUrl.replace(/\\/+$/, '').toLowerCase()) return true;
          return false;
        });
        var label = t(item.nameZh || item.name, item.name);
        return (
          '<button type="button" class="mq-sub-tile" data-quick-provider="' + esc(item.id) + '" title="' + esc(item.baseUrl || label) + '">' +
          renderProviderIcon(item.iconKey || item.id, 17, item.iconSvg || '') +
          '<span class="mq-sub-tile-name">' + esc(label) + '</span>' +
          (isConnected ? '<span class="mq-dot-on"></span>' : (!item.requiresKey ? '<span class="mq-free-tag">' + esc(t('免 Key', 'No Key')) + '</span>' : '')) +
          '</button>'
        );
      }).join('');

      var commonCatalogPanelHtml =
        '<div class="mq-sub-panel">' +
        '<div class="mq-section-header" style="flex-wrap:wrap;gap:8px;margin-bottom:10px">' +
        '<div class="mq-section-title-inline"><strong>' + esc(t('常用提供商', 'Common Providers')) + '</strong><span class="mq-sub-hint">' + esc(t('一键填入端点与多模态模型', '1-click setup with starter & media models')) + '</span></div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap">' +
        catTabsHtml +
        '<input class="input" id="commonProvSearchInput" style="width:155px;height:26px;font-size:11.5px;border-radius:7px;padding:0 9px" value="' + esc(state.commonProvSearch || '') + '" placeholder="' + esc(t('筛选提供商...', 'Filter...')) + '" />' +
        '</div>' +
        '</div>' +
        '<div class="mq-catalog-grid">' + (catalogTilesHtml || '<span style="font-size:12px;color:var(--text-muted);padding:4px">' + esc(t('无匹配提供商', 'No matching providers')) + '</span>') + '</div>' +
        '</div>';

      bodyHtml = oauthPanelHtml + subscriptionPanelHtml + commonCatalogPanelHtml + searchBarHtml + '<div id="modelsProviderList">' + renderModelsProviderListHtml(cfg, defRoute) + '</div>';
    } else if (state.modelsSubTab === 'routing') {
      var profileOpts = function (selectedId) {
        return profiles.map(function (pr) {
          return '<option value="' + esc(pr.id) + '"' + (pr.id === selectedId ? ' selected' : '') + '>' + esc(pr.name + ' (' + pr.model + ')') + '</option>';
        }).join('');
      };
      var effortOpts = function (selectedEffort) {
        return ['default', 'low', 'medium', 'high'].map(function (ef) {
          return '<option value="' + ef + '"' + (ef === (selectedEffort || 'default') ? ' selected' : '') + '>' + ef + '</option>';
        }).join('');
      };

      var fallbacksHtml = (defRoute.fallbacks || []).map(function (fb, idx) {
        return (
          '<div class="row" style="margin-top:10px">' +
          '<span class="badge" style="min-width:74px;justify-content:center">' + esc(t('备用 ', 'Fallback ')) + (idx + 1) + '</span>' +
          '<select class="select" style="flex:1;min-width:180px" data-fb-profile="' + idx + '">' + profileOpts(fb.profileId) + '</select>' +
          '<select class="select" style="width:116px" data-fb-effort="' + idx + '">' + effortOpts(fb.effort) + '</select>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-del-fb="' + idx + '">&times;</button>' +
          '</div>'
        );
      }).join('');

      var scenariosHtml = SCENARIOS.map(function (sc) {
        var cur = scRoutes[sc.key] || { profileId: '', effort: 'default' };
        return (
          '<div class="scenario-card">' +
          '<div class="row" style="justify-content:space-between"><strong style="font-size:13px">' + esc(t(sc.zh, sc.en)) + '</strong>' + (cur.profileId ? '<span class="badge badge-info">' + esc(t('自定义', 'Custom')) + '</span>' : '') + '</div>' +
          '<div class="row" style="gap:8px">' +
          '<select class="select" style="flex:1;min-width:140px" data-sc-profile="' + esc(sc.key) + '">' +
          '<option value="">' + esc(t('沿用默认路由', 'Follow Default Route')) + '</option>' +
          profileOpts(cur.profileId) +
          '</select>' +
          '<select class="select" style="width:104px" data-sc-effort="' + esc(sc.key) + '">' + effortOpts(cur.effort) + '</select>' +
          '</div>' +
          '</div>'
        );
      }).join('');

      var bots = state.bots || [];
      var botRoutesRowsHtml = bots.map(function (b) {
        var curBr = botRoutes[b.id] || { profileId: '', effort: 'default' };
        return (
          '<div class="list-row" style="gap:10px">' +
          '<div class="row" style="gap:10px;min-width:0;flex:1;flex-wrap:nowrap">' +
          RokBotSvg.botAvatar(b.avatarStyle || 'orb', b.avatarColor || 'blue', 30) +
          '<div style="min-width:0">' +
          '<div style="font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(b.name || b.id) + '</div>' +
          '<div class="mono" style="font-size:11px;color:var(--text-muted)">' + esc(b.id) + '</div>' +
          '</div>' +
          '</div>' +
          '<div class="row" style="gap:8px">' +
          '<select class="select" style="min-width:210px" data-bot-override-profile="' + esc(b.id) + '">' +
          '<option value="">' + esc(t('沿用默认路由', 'Follow Default Route')) + '</option>' +
          profileOpts(curBr.profileId) +
          '</select>' +
          '<select class="select" style="width:104px" data-bot-override-effort="' + esc(b.id) + '">' + effortOpts(curBr.effort) + '</select>' +
          '</div>' +
          '</div>'
        );
      }).join('');

      var botRoutesCardHtml =
        '<div class="card-flush" style="margin-bottom:16px" id="botRoutesCard">' +
        '<div class="row" style="padding:12px 16px;border-bottom:1px solid var(--border-subtle);justify-content:space-between">' +
        '<div><strong style="font-size:14px">' + esc(t('单 Bot 专属模型路由', 'Per-Bot Model Routes')) + '</strong><div style="font-size:12px;color:var(--text-muted)">' + esc(t('为特定 Bot 指定专属模型与推理强度，未指定时沿用默认主路由', 'Assign dedicated models per Bot; unset entries inherit the default route')) + '</div></div>' +
        '<button type="button" class="btn btn-secondary btn-sm" id="saveBotRoutesBtn">' + esc(t('保存 Bot 路由', 'Save Bot Routes')) + '</button>' +
        '</div>' +
        (botRoutesRowsHtml || '<div class="list-row" style="color:var(--text-muted)">' + esc(state.botsLoading ? t('正在加载 Bot 列表...', 'Loading Bots...') : t('暂无可用 Bot', 'No Bots available')) + '</div>') +
        '</div>';

      var logRows = (state.routingLog || []).map(function (e) {
        return '<tr><td>' + esc(fmtTime(e.atMs)) + '</td><td class="mono">' + esc(e.agentId) + '</td><td>' + esc(e.scenario || 'chat') + '</td><td class="mono">' + esc(e.model) + '</td><td>' + esc(String(e.attempt || 1)) + '</td><td>' + (e.ok ? '<span class="badge badge-success">OK</span>' : '<span class="badge badge-danger">' + esc(e.error || 'ERR') + '</span>') + '</td></tr>';
      }).join('');

      bodyHtml =
        '<div class="card" style="margin-bottom:14px">' +
        '<div class="row" style="justify-content:space-between;margin-bottom:12px"><div><strong>' + esc(t('主路由与备用链', 'Primary Route & Fallbacks')) + '</strong><div style="font-size:12px;color:var(--text-muted)">' + esc(t('仅在主模型未输出内容或失败时按顺序降级尝试备用模型', 'Fallbacks trigger sequentially only when primary emits no output')) + '</div></div><button type="button" class="btn btn-sm" id="saveRoutingBtn">' + esc(t('保存路由', 'Save Routing')) + '</button></div>' +
        '<div class="row"><span class="badge badge-info" style="min-width:74px;justify-content:center">' + esc(t('主模型', 'Primary')) + '</span><select class="select" id="defRouteProfile" style="flex:1;min-width:180px">' + profileOpts(defRoute.profileId) + '</select><select class="select" id="defRouteEffort" style="width:116px">' + effortOpts(defRoute.effort) + '</select></div>' +
        fallbacksHtml +
        '<div class="row" style="margin-top:12px;justify-content:flex-end"><button type="button" class="btn btn-secondary btn-sm" id="addFallbackBtn">+ ' + esc(t('添加备用模型', 'Add Fallback')) + '</button></div>' +
        '</div>' +

        '<div class="section-head"><span class="section-title">' + esc(t('6 大场景专属路由', '6 Scenario Routes')) + '</span></div>' +
        '<div class="scenario-grid" style="margin-bottom:16px">' + scenariosHtml + '</div>' +

        botRoutesCardHtml +

        '<div class="section-head">' +
        '<span class="section-title">' + esc(t('路由日志', 'Routing Log')) + '</span>' +
        '<button type="button" class="btn btn-secondary btn-sm" id="toggleRoutingLogBtn">' + esc(state.routingLogOpen ? t('收起日志', 'Collapse Log') : t('展开日志', 'Show Routing Log')) + '</button>' +
        '</div>' +
        (state.routingLogOpen
          ? '<div class="card-flush table-wrap"><table><thead><tr><th>' + esc(t('时间', 'Time')) + '</th><th>Bot</th><th>' + esc(t('场景', 'Scenario')) + '</th><th>' + esc(t('模型', 'Model')) + '</th><th>' + esc(t('尝试', 'Attempt')) + '</th><th>' + esc(t('状态', 'Status')) + '</th></tr></thead><tbody>' + (logRows || '<tr><td colspan="6" style="color:var(--text-muted)">' + esc(t('暂无路由记录', 'No routing logs yet')) + '</td></tr>') + '</tbody></table></div>'
          : '');
    } else if (state.modelsSubTab === 'plugins') {
      var instList = state.installedProviderPlugins || [];
      var mktList = state.providerPluginMarketplace || [];
      var instCardsHtml = instList.map(function (ip) {
        var m = ip.manifest || {};
        var isOAuth = m.authType === 'oauth';
        return (
          '<div class="mq-plugin-card">' +
          '<div class="row" style="gap:8px;align-items:center">' +
          renderProviderIcon(m.iconKey || m.id, 18, m.iconSvg || '') +
          '<strong style="font-size:13.5px">' + esc(t(m.nameZh || m.name, m.name)) + '</strong>' +
          '<span class="badge">v' + esc(m.version || '1.0.0') + '</span>' +
          '<span class="spacer"></span>' +
          switchHtml('', ip.enabled !== false, 'data-toggle-prov-plugin="' + esc(m.id) + '"') +
          '</div>' +
          '<div style="font-size:11.5px;color:var(--text-secondary)">' + esc(t(m.descriptionZh || m.description || '', m.description || '')) + '</div>' +
          '<div class="row" style="gap:6px;margin-top:auto;padding-top:4px">' +
          '<span class="badge">' + esc(isOAuth ? 'OAuth' : (m.authType === 'none' ? t('免 Key', 'No Key') : 'API Key')) + '</span>' +
          '<span class="badge mono">' + esc(m.apiFormat || 'openai') + '</span>' +
          '<span class="spacer"></span>' +
          (isOAuth
            ? '<button type="button" class="btn btn-secondary btn-xs" data-oauth-start="' + esc(m.id) + '">' + esc(t('授权', 'Sign in')) + '</button>'
            : '<button type="button" class="btn btn-secondary btn-xs" data-quick-provider="' + esc(m.id) + '">' + esc(t('接入', 'Connect')) + '</button>') +
          '<button type="button" class="btn btn-ghost btn-xs" style="color:var(--danger)" data-del-prov-plugin="' + esc(m.id) + '">' + esc(t('卸载', 'Remove')) + '</button>' +
          '</div>' +
          '</div>'
        );
      }).join('');

      var mktCardsHtml = mktList.map(function (mp) {
        var riskHtml = mp.riskNotice
          ? '<span class="mq-risk-pill"><span class="mq-risk-dot"></span>' + esc(t(mp.riskNotice, 'Ban risk')) + '</span>'
          : '';
        return (
          '<div class="mq-plugin-card">' +
          '<div class="row" style="gap:8px;align-items:center">' +
          renderProviderIcon(mp.iconKey || mp.id, 18, mp.iconSvg || '') +
          '<strong style="font-size:13.5px">' + esc(t(mp.nameZh || mp.name, mp.name)) + '</strong>' +
          riskHtml +
          '<span class="spacer"></span>' +
          (mp.installed
            ? '<span class="badge badge-success">' + esc(t('已安装', 'Installed')) + '</span>'
            : '<button type="button" class="btn btn-secondary btn-xs" data-install-prov-plugin="' + esc(mp.id) + '">' + esc(t('安装', 'Install')) + '</button>') +
          '</div>' +
          '<div style="font-size:11.5px;color:var(--text-secondary)">' + esc(t(mp.descriptionZh || mp.description || '', mp.description || '')) + '</div>' +
          '<div class="row" style="gap:6px;margin-top:auto;padding-top:4px;font-size:11px;color:var(--text-muted)">' +
          '<span class="badge">' + esc(mp.authType === 'oauth' ? 'OAuth' : (mp.authType === 'none' ? t('免 Key', 'No Key') : 'API Key')) + '</span>' +
          '<span class="mono" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(mp.baseUrl || '') + '</span>' +
          '</div>' +
          '</div>'
        );
      }).join('');

      bodyHtml =
        '<div class="mq-section-header">' +
        '<div class="mq-section-title-inline"><strong>' + esc(t('已安装提供商插件', 'Installed Provider Plugins')) + '</strong><span class="badge badge-info">' + instList.length + '</span></div>' +
        '<button type="button" class="btn btn-secondary btn-xs" id="addCustomProvPluginBtn">+ ' + esc(t('安装自定义插件 (JSON / URL)', 'Install Custom Plugin (JSON / URL)')) + '</button>' +
        '</div>' +
        (instCardsHtml
          ? '<div class="mq-plugin-grid" style="margin-bottom:18px">' + instCardsHtml + '</div>'
          : '<div class="card" style="margin-bottom:18px;font-size:12.5px;color:var(--text-muted);padding:14px 16px">' + esc(t('暂未安装自定义或市场插件，可从下方插件市场一键安装，或导入自定义 JSON Manifest。', 'No provider plugins installed yet. Install one from the marketplace below or import a JSON manifest.')) + '</div>') +
        '<div class="mq-section-header"><div class="mq-section-title-inline"><strong>' + esc(t('提供商插件市场', 'Provider Plugin Marketplace')) + '</strong><span class="mq-sub-hint">' + esc(t('支持扩展更多 API / OAuth 供应商与自定义图标', 'Extend with additional API / OAuth providers and custom SVG icons')) + '</span></div></div>' +
        '<div class="mq-plugin-grid">' + mktCardsHtml + '</div>';
    } else {
      var presetsHtml = (state.modelPresets || []).map(function (pr) {
        var provId = 'prov-' + pr.id;
        var existingProv = providers.find(function (p) { return p.id === provId; });
        var connected = Boolean(existingProv && (!pr.requiresKey || existingProv.hasApiKey));
        var keyBadge = pr.requiresKey
          ? '<span class="badge">' + esc(t('需 API Key', 'API Key')) + '</span>'
          : '<span class="badge badge-success">' + esc(t('免 Key 本地', 'No Key')) + '</span>';
        var connBadge = connected
          ? '<span class="badge badge-success">' + esc(t('已接入', 'Connected')) + '</span>'
          : (pr.badge ? '<span class="badge badge-info">' + esc(pr.badge) + '</span>' : '');
        var modelChips = (pr.models || []).slice(0, 4).map(function (m) {
          return '<span class="tool-chip">' + esc(m) + '</span>';
        }).join('');
        return (
          '<div class="connector-card">' +
          '<div class="row" style="gap:10px;align-items:flex-start">' +
          renderProviderBrandTile(pr.name, pr.baseUrl, 'sm') +
          '<div style="min-width:0;flex:1">' +
          '<div class="row" style="gap:6px"><strong>' + esc(pr.name) + '</strong>' + connBadge + keyBadge + '</div>' +
          '<div class="mono" style="font-size:11.5px;color:var(--text-muted);margin-top:3px;overflow:hidden;text-overflow:ellipsis">' + esc(pr.baseUrl) + '</div>' +
          '</div>' +
          '</div>' +
          '<div style="font-size:12px;color:var(--text-secondary)">' + esc(t(pr.descriptionZh || pr.description || '', pr.description || '')) + '</div>' +
          (modelChips ? '<div class="tool-chips">' + modelChips + '</div>' : '') +
          '<div class="row" style="margin-top:auto;padding-top:6px;justify-content:flex-end">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-quick-connect-preset="' + esc(pr.id) + '">' + esc(connected ? t('配置', 'Edit') : t('接入', 'Connect')) + '</button>' +
          '</div>' +
          '</div>'
        );
      }).join('');
      bodyHtml =
        '<div class="section-head"><span class="section-title">' + esc(t('免费 / 本地模型一键接入', 'Free & Local Model Quick-Connect')) + '</span><span style="font-size:12px;color:var(--text-muted)">' + esc(t('安全追加服务与档案，不会覆盖现有默认主模型（除非勾选设为默认）', 'Safely adds providers & profiles without clobbering active defaultRoute')) + '</span></div>' +
        '<div class="connector-grid">' + (presetsHtml || '<div class="card" style="grid-column:1/-1;color:var(--text-muted)">' + esc(t('暂无预设列表', 'No presets available')) + '</div>') + '</div>';
    }

    return (
      '<section data-page="models">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + esc(t('模型配置', 'Models & Routing')) + '</h1><p class="page-sub">' + esc(t('统一管理服务商通道、OAuth 账号、模型档案测试与场景/Bot 路由', 'Manage providers, OAuth accounts, connectivity tests & scenario/Bot routing')) + '</p></div>' +
      '<div class="row" style="gap:8px">' +
      '<button type="button" class="btn btn-secondary btn-sm" id="reloadModelsBtn">' + esc(t('重载', 'Reload')) + '</button>' +
      '<button type="button" class="btn btn-sm" id="addProviderBtn">+ ' + esc(t('添加', 'Add')) + '</button>' +
      '</div>' +
      '</div>' +
      heroHtml +
      subTabsHtml +
      bodyHtml +
      '</section>'
    );
  }

  function bindModelsProviderListEvents(saveCfg) {
    var addProfForBtns = document.querySelectorAll('[data-add-profile-for]');
    for (var ap = 0; ap < addProfForBtns.length; ap++) {
      addProfForBtns[ap].onclick = function () {
        openProfileModal(null, this.getAttribute('data-add-profile-for'));
      };
    }
    var editProfBtns = document.querySelectorAll('[data-edit-profile]');
    for (var epf = 0; epf < editProfBtns.length; epf++) {
      editProfBtns[epf].onclick = function () {
        var prId = this.getAttribute('data-edit-profile');
        var prof = (state.modelResp.config.profiles || []).find(function (p) { return p.id === prId; });
        if (prof) openProfileModal(prof, prof.providerId);
      };
    }
    var editProvs = document.querySelectorAll('[data-edit-provider]');
    for (var ep = 0; ep < editProvs.length; ep++) {
      editProvs[ep].onclick = function () {
        var pid = this.getAttribute('data-edit-provider');
        var prov = state.modelResp.config.providers.find(function (p) { return p.id === pid; });
        openProviderModal(prov || null);
      };
    }
    var delProvs = document.querySelectorAll('[data-del-provider]');
    for (var dp = 0; dp < delProvs.length; dp++) {
      delProvs[dp].onclick = function () {
        var pid = this.getAttribute('data-del-provider');
        var prov = (state.modelResp.config.providers || []).find(function (p) { return p.id === pid; });
        confirmModal({
          title: t('删除模型服务商', 'Delete Provider'),
          message: t('确定删除服务商「' + ((prov && prov.name) || pid) + '」及其下所有模型档案吗？', 'Delete provider "' + ((prov && prov.name) || pid) + '" and all of its model profiles?'),
          confirmLabel: t('删除', 'Delete'),
          cancelLabel: t('取消', 'Cancel'),
          danger: true,
          onConfirm: async function () {
            var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
            cfg.providers = cfg.providers.filter(function (p) { return p.id !== pid; });
            cfg.profiles = cfg.profiles.filter(function (pr) { return pr.providerId !== pid; });
            if (cfg.profiles.length === 0) return toast(t('至少保留一个模型档案', 'Keep at least one profile'), 'danger');
            pruneRemovedProfilesFromRoutes(cfg);
            await saveCfg(cfg);
          }
        });
      };
    }
    var syncProvs = document.querySelectorAll('[data-sync-provider], [data-sync-provider-inline]');
    for (var sp = 0; sp < syncProvs.length; sp++) {
      syncProvs[sp].onclick = async function () {
        var pid = this.getAttribute('data-sync-provider') || this.getAttribute('data-sync-provider-inline');
        var btn = this;
        btn.disabled = true;
        try {
          var res;
          try {
            res = await api('/model/sync', { method: 'POST', body: JSON.stringify({ providerId: pid, autoImportChatProfiles: true }) });
          } catch (err) {
            res = await api('/model/catalog', { method: 'POST', body: JSON.stringify({ providerId: pid }) });
          }
          if (res.syncedCatalog) {
            state.syncedCatalogs = state.syncedCatalogs || {};
            state.syncedCatalogs[pid] = res.syncedCatalog;
          }
          if (res.config) {
            state.modelResp.config = res.config;
          }
          var ids = res.modelIds || (res.models || []).map(function (m) { return m.id; });
          toast(t('已同步模型数: ', 'Synced models: ') + ids.length, 'success');
          if (btn.hasAttribute('data-sync-provider') && !res.syncedCatalog && ids.length > 0) {
            openSyncedModelsModal(pid, ids);
          } else {
            render();
          }
        } catch (e) { toast(e.message, 'danger'); }
        finally { btn.disabled = false; }
      };
    }

    var provFilters = document.querySelectorAll('[data-prov-filter]');
    for (var pf = 0; pf < provFilters.length; pf++) {
      provFilters[pf].onclick = function () {
        var pid = this.getAttribute('data-prov-filter');
        var val = this.getAttribute('data-filter-val') || 'provider';
        state.providerFilters = state.providerFilters || {};
        state.providerFilters[pid] = val;
        render();
      };
    }

    var toggleChips = document.querySelectorAll('[data-toggle-model-chip]');
    for (var tc = 0; tc < toggleChips.length; tc++) {
      toggleChips[tc].onclick = async function (ev) {
        if (ev && ev.target && ev.target.closest && ev.target.closest('[data-apply-default]')) return;
        var pid = this.getAttribute('data-toggle-model-chip');
        var mid = this.getAttribute('data-model-id');
        var mname = this.getAttribute('data-model-name') || mid;
        var mctx = Number(this.getAttribute('data-model-ctx')) || 128000;
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        var existing = cfg.profiles.find(function (pr) { return pr.providerId === pid && pr.model === mid; });
        if (existing) {
          if (cfg.profiles.length <= 1) return toast(t('至少保留一个模型档案', 'Keep at least one profile'), 'warning');
          cfg.profiles = cfg.profiles.filter(function (pr) { return pr.id !== existing.id; });
          pruneRemovedProfilesFromRoutes(cfg);
        } else {
          var prov = cfg.providers.find(function (p) { return p.id === pid; });
          cfg.profiles.push({
            id: 'prof-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5),
            name: ((prov && prov.name) || pid) + ' · ' + mname,
            providerId: pid,
            model: mid,
            efforts: ['default', 'low', 'medium', 'high'],
            contextWindowTokens: mctx,
            summaryThresholdTokens: Math.round(mctx * 0.75)
          });
        }
        await saveCfg(cfg);
      };
    }

    var applyDefBtns = document.querySelectorAll('[data-apply-default]');
    for (var ad = 0; ad < applyDefBtns.length; ad++) {
      applyDefBtns[ad].onclick = async function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        var pid = this.getAttribute('data-apply-default');
        var target = this.getAttribute('data-apply-target');
        var model = this.getAttribute('data-apply-model');
        var dname = this.getAttribute('data-apply-name') || model;
        try {
          var res = await api('/model/providers/' + encodeURIComponent(pid) + '/apply-default', {
            method: 'POST',
            body: JSON.stringify({ target: target, model: model, displayName: dname })
          });
          if (res.config) state.modelResp.config = res.config;
          if (res.mediaConfig) state.mediaConfig = res.mediaConfig;
          var labelMap = {
            chat: t('默认对话模型', 'default Chat model'),
            image: t('默认生图模型', 'default Image model'),
            stt: t('默认语音识别 (STT)', 'default STT model'),
            tts: t('默认语音合成 (TTS)', 'default TTS model'),
            realtime: t('默认实时语音', 'default Realtime model')
          };
          toast(t('已设为', 'Set as ') + (labelMap[target] || target) + ': ' + dname, 'success');
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    }

    var addModelBtns = document.querySelectorAll('[data-prov-add-model]');
    for (var am = 0; am < addModelBtns.length; am++) {
      addModelBtns[am].onclick = async function () {
        var pid = this.getAttribute('data-prov-add-model');
        var inp = document.getElementById('addModelInput_' + pid);
        var mid = inp ? inp.value.trim() : '';
        if (!mid) return toast(t('请输入模型 ID', 'Enter a model ID'), 'warning');
        try {
          var res = await api('/model/providers/' + encodeURIComponent(pid) + '/custom-model', {
            method: 'POST',
            body: JSON.stringify({ model: mid, enableProfile: true })
          });
          if (res.syncedCatalog) {
            state.syncedCatalogs = state.syncedCatalogs || {};
            state.syncedCatalogs[pid] = res.syncedCatalog;
          }
          if (res.config) state.modelResp.config = res.config;
          toast(t('已添加模型: ', 'Added model: ') + mid, 'success');
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    }

    var selAllBtns = document.querySelectorAll('[data-prov-select-all]');
    for (var sa = 0; sa < selAllBtns.length; sa++) {
      selAllBtns[sa].onclick = async function () {
        var pid = this.getAttribute('data-prov-select-all');
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        var prov = cfg.providers.find(function (p) { return p.id === pid; });
        var catModels = ((state.syncedCatalogs && state.syncedCatalogs[pid] && state.syncedCatalogs[pid].models) || [])
          .filter(function (m) { return !m.modality || m.modality === 'chat'; })
          .slice(0, 24);
        var added = 0;
        catModels.forEach(function (m) {
          if (!cfg.profiles.some(function (pr) { return pr.providerId === pid && pr.model === m.id; })) {
            var ctx = m.contextWindowTokens || 128000;
            cfg.profiles.push({
              id: 'prof-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
              name: ((prov && prov.name) || pid) + ' · ' + (m.displayName || m.id),
              providerId: pid,
              model: m.id,
              efforts: ['default', 'low', 'medium', 'high'],
              contextWindowTokens: ctx,
              summaryThresholdTokens: Math.round(ctx * 0.75)
            });
            added++;
          }
        });
        if (added === 0) return toast(t('已全部选中', 'All models already selected'), 'info');
        await saveCfg(cfg);
      };
    }

    var clearAllBtns = document.querySelectorAll('[data-prov-clear-all]');
    for (var ca = 0; ca < clearAllBtns.length; ca++) {
      clearAllBtns[ca].onclick = async function () {
        var pid = this.getAttribute('data-prov-clear-all');
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        var defPid = cfg.defaultRoute && cfg.defaultRoute.profileId;
        var keep = cfg.profiles.filter(function (pr) { return pr.providerId !== pid || pr.id === defPid; });
        if (keep.length === 0) keep = [cfg.profiles[0]];
        cfg.profiles = keep;
        pruneRemovedProfilesFromRoutes(cfg);
        await saveCfg(cfg);
      };
    }

    var customModBtns = document.querySelectorAll('[data-add-custom-modality]');
    for (var cm = 0; cm < customModBtns.length; cm++) {
      customModBtns[cm].onclick = function () {
        var pid = this.getAttribute('data-add-custom-modality');
        var mod = this.getAttribute('data-modality') || 'image';
        var body =
          '<form id="customModForm">' +
          '<div class="field-group"><label class="field-label">' + esc(t('模型 ID', 'Model ID')) + '</label><input class="input mono" id="cmModelId" placeholder="gpt-image-1 / whisper-1 / tts-1" required /></div>' +
          '<div class="field-group"><label class="field-label">' + esc(t('显示名称 (可选)', 'Display Name (optional)')) + '</label><input class="input" id="cmDisplayName" /></div>' +
          '<div class="field-group"><label class="row" style="gap:8px;font-size:13px">' + switchHtml('cmApplyNow', true) + '<span>' + esc(t('添加后立即设为默认', 'Apply as default immediately')) + '</span></label></div>' +
          '<div class="row" style="justify-content:flex-end;margin-top:14px"><button type="submit" class="btn btn-sm">' + esc(t('添加', 'Add')) + '</button></div>' +
          '</form>';
        openModal(t('添加 ', 'Add ') + mod.toUpperCase() + t(' 模型', ' model'), body, function (close) {
          document.getElementById('customModForm').onsubmit = async function (e) {
            e.preventDefault();
            var mid = document.getElementById('cmModelId').value.trim();
            var dnm = document.getElementById('cmDisplayName').value.trim();
            var applyNow = Boolean(document.getElementById('cmApplyNow') && document.getElementById('cmApplyNow').checked);
            try {
              var res = await api('/model/providers/' + encodeURIComponent(pid) + '/custom-model', {
                method: 'POST',
                body: JSON.stringify({ model: mid, modality: mod, displayName: dnm || undefined })
              });
              if (res.syncedCatalog) {
                state.syncedCatalogs = state.syncedCatalogs || {};
                state.syncedCatalogs[pid] = res.syncedCatalog;
              }
              if (applyNow) {
                var aRes = await api('/model/providers/' + encodeURIComponent(pid) + '/apply-default', {
                  method: 'POST',
                  body: JSON.stringify({ target: mod, model: mid, displayName: dnm || mid })
                });
                if (aRes.mediaConfig) state.mediaConfig = aRes.mediaConfig;
              }
              close();
              toast(t('已添加并生效: ', 'Added: ') + mid, 'success');
              render();
            } catch (err) { toast(err.message, 'danger'); }
          };
        });
      };
    }

    var toggleAdvBtns = document.querySelectorAll('[data-toggle-prov-adv]');
    for (var tav = 0; tav < toggleAdvBtns.length; tav++) {
      toggleAdvBtns[tav].onclick = function () {
        var pid = this.getAttribute('data-toggle-prov-adv');
        state.providerAdvOpen = state.providerAdvOpen || {};
        state.providerAdvOpen[pid] = !state.providerAdvOpen[pid];
        render();
      };
    }

    var toggleProfListBtns = document.querySelectorAll('[data-toggle-prof-list]');
    for (var tplb = 0; tplb < toggleProfListBtns.length; tplb++) {
      toggleProfListBtns[tplb].onclick = function () {
        var pid = this.getAttribute('data-toggle-prof-list');
        state.providerProfListOpen = state.providerProfListOpen || {};
        state.providerProfListOpen[pid] = !state.providerProfListOpen[pid];
        render();
      };
    }

    var applyCtxBtns = document.querySelectorAll('[data-apply-ctx]');
    for (var acb = 0; acb < applyCtxBtns.length; acb++) {
      applyCtxBtns[acb].onclick = async function () {
        var pid = this.getAttribute('data-apply-ctx');
        var val = Number(this.getAttribute('data-ctx-val')) || 128000;
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        cfg.providers = cfg.providers.map(function (p) {
          return p.id === pid ? Object.assign({}, p, { defaultContextWindowTokens: val }) : p;
        });
        cfg.profiles = cfg.profiles.map(function (pr) {
          return pr.providerId === pid ? Object.assign({}, pr, { contextWindowTokens: val, summaryThresholdTokens: Math.round(val * 0.75) }) : pr;
        });
        await saveCfg(cfg);
      };
    }
    var testProfs = document.querySelectorAll('[data-test-profile]');
    for (var tp = 0; tp < testProfs.length; tp++) {
      testProfs[tp].onclick = async function () {
        var prId = this.getAttribute('data-test-profile');
        this.disabled = true;
        try {
          var res = await api('/model/test', { method: 'POST', body: JSON.stringify({ profileId: prId }) });
          state.profileTestResults[prId] = res;
        } catch (e) {
          state.profileTestResults[prId] = { ok: false, error: e.message };
        }
        render();
      };
    }
    var defProfs = document.querySelectorAll('[data-default-profile]');
    for (var df = 0; df < defProfs.length; df++) {
      defProfs[df].onclick = async function () {
        var prId = this.getAttribute('data-default-profile');
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        cfg.defaultRoute = cfg.defaultRoute || { profileId: prId, effort: 'default', fallbacks: [] };
        cfg.defaultRoute.profileId = prId;
        await saveCfg(cfg);
      };
    }
    var delProfs = document.querySelectorAll('[data-del-profile]');
    for (var dlp = 0; dlp < delProfs.length; dlp++) {
      delProfs[dlp].onclick = function () {
        var prId = this.getAttribute('data-del-profile');
        var prof = (state.modelResp.config.profiles || []).find(function (p) { return p.id === prId; });
        confirmModal({
          title: t('删除模型档案', 'Delete Model Profile'),
          message: t('确定删除模型档案「' + ((prof && prof.name) || prId) + '」吗？引用它的路由会自动清理。', 'Delete model profile "' + ((prof && prof.name) || prId) + '"? Routes referencing it will be pruned.'),
          confirmLabel: t('删除', 'Delete'),
          cancelLabel: t('取消', 'Cancel'),
          danger: true,
          onConfirm: async function () {
            var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
            var nextProfiles = cfg.profiles.filter(function (pr) { return pr.id !== prId; });
            if (nextProfiles.length === 0) return toast(t('至少保留一个模型档案', 'Keep at least one profile'), 'danger');
            cfg.profiles = nextProfiles;
            pruneRemovedProfilesFromRoutes(cfg);
            await saveCfg(cfg);
          }
        });
      };
    }
  }

  function bindModelEvents() {
    var saveCfg = async function (nextCfg) {
      state.modelResp = await api('/model', { method: 'PUT', body: JSON.stringify(nextCfg) });
      toast(t('模型与路由配置已应用', 'Model routing applied'), 'success');
      render();
    };

    var subTabBtns = document.querySelectorAll('[data-models-subtab]');
    for (var st = 0; st < subTabBtns.length; st++) {
      subTabBtns[st].onclick = async function () {
        var nextTab = this.getAttribute('data-models-subtab') || 'providers';
        state.modelsSubTab = nextTab;
        if (nextTab === 'routing' && (!state.bots || state.bots.length === 0) && !state.botsLoading) {
          state.botsLoading = true;
          render();
          try {
            var br = await api('/agents').catch(function () { return { agents: [] }; });
            state.bots = br.agents || [];
          } finally {
            state.botsLoading = false;
          }
        }
        render();
      };
    }

    var searchModelsEl = document.getElementById('modelsSearchInput');
    if (searchModelsEl) {
      var modelComposing = false;
      var updateModelsList = function () {
        state.modelsSearch = searchModelsEl.value;
        var cfg = state.modelResp && state.modelResp.config;
        if (!cfg) return;
        var defRoute = cfg.defaultRoute || { profileId: '', effort: 'default', fallbacks: [] };
        renderPartial('modelsProviderList', renderModelsProviderListHtml(cfg, defRoute), function () {
          bindModelsProviderListEvents(saveCfg);
        });
      };
      searchModelsEl.addEventListener('compositionstart', function () { modelComposing = true; });
      searchModelsEl.addEventListener('compositionend', function () { modelComposing = false; updateModelsList(); });
      searchModelsEl.oninput = function () {
        if (modelComposing) return;
        updateModelsList();
      };
    }

    var reloadBtn = document.getElementById('reloadModelsBtn');
    if (reloadBtn) reloadBtn.onclick = async function () {
      try {
        await api('/model/reload', { method: 'POST', body: '{}' });
        await loadModels();
        toast(t('已触发配置重载', 'Model reload triggered'), 'info');
        render();
      } catch (e) { toast(e.message, 'danger'); }
    };

    var heroEffortBtns = document.querySelectorAll('[data-hero-effort]');
    for (var he = 0; he < heroEffortBtns.length; he++) {
      heroEffortBtns[he].onclick = async function () {
        var ef = this.getAttribute('data-hero-effort') || 'default';
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        var fallbackId = cfg.profiles[0] ? cfg.profiles[0].id : '';
        cfg.defaultRoute = cfg.defaultRoute || { profileId: fallbackId, effort: ef, fallbacks: [] };
        cfg.defaultRoute.effort = ef;
        await saveCfg(cfg);
      };
    }

    var heroTestBtn = document.getElementById('testDefaultModelBtn');
    if (heroTestBtn) heroTestBtn.onclick = async function () {
      var cfg = state.modelResp && state.modelResp.config;
      var pid = cfg && cfg.defaultRoute && cfg.defaultRoute.profileId;
      if (!pid) return;
      this.disabled = true;
      try {
        state.profileTestResults[pid] = await api('/model/test', { method: 'POST', body: JSON.stringify({ profileId: pid }) });
      } catch (e) {
        state.profileTestResults[pid] = { ok: false, error: e.message };
      }
      render();
    };

    var saveRoutingHandler = async function () {
      try {
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        captureRoutingFormDraft(cfg);
        await saveCfg(cfg);
      } catch (e) { toast(e.message, 'danger'); }
    };
    var saveBtn = document.getElementById('saveRoutingBtn');
    if (saveBtn) saveBtn.onclick = saveRoutingHandler;
    var saveBotRoutesBtn = document.getElementById('saveBotRoutesBtn');
    if (saveBotRoutesBtn) saveBotRoutesBtn.onclick = saveRoutingHandler;

    var addFbBtn = document.getElementById('addFallbackBtn');
    if (addFbBtn) addFbBtn.onclick = function () {
      var cfg = state.modelResp.config;
      captureRoutingFormDraft(cfg);
      cfg.defaultRoute = cfg.defaultRoute || { profileId: cfg.profiles[0].id, effort: 'default', fallbacks: [] };
      cfg.defaultRoute.fallbacks = cfg.defaultRoute.fallbacks || [];
      var fallbackCandidate = cfg.profiles[1] || cfg.profiles[0];
      cfg.defaultRoute.fallbacks.push({ profileId: fallbackCandidate.id, effort: 'default' });
      render();
    };

    var delFbs = document.querySelectorAll('[data-del-fb]');
    for (var f = 0; f < delFbs.length; f++) {
      delFbs[f].onclick = function () {
        var idx = Number(this.getAttribute('data-del-fb'));
        var cfg = state.modelResp.config;
        captureRoutingFormDraft(cfg);
        cfg.defaultRoute.fallbacks.splice(idx, 1);
        render();
      };
    }

    var addProvBtn = document.getElementById('addProviderBtn');
    if (addProvBtn) addProvBtn.onclick = function () { openProviderModal(null); };

    bindModelsProviderListEvents(saveCfg);

    var logBtn = document.getElementById('toggleRoutingLogBtn');
    if (logBtn) logBtn.onclick = async function () {
      captureRoutingFormDraft(state.modelResp.config);
      state.routingLogOpen = !state.routingLogOpen;
      if (state.routingLogOpen) {
        var lr = await api('/model/routing-log').catch(function () { return { entries: [] }; });
        state.routingLog = lr.entries || [];
      }
      render();
    };

    var qcBtns = document.querySelectorAll('[data-quick-connect-preset]');
    for (var q = 0; q < qcBtns.length; q++) {
      qcBtns[q].onclick = function () {
        var pid = this.getAttribute('data-quick-connect-preset');
        var preset = (state.modelPresets || []).find(function (p) { return p.id === pid; });
        if (preset) openQuickConnectModal(preset);
      };
    }

    var oauthStartBtns = document.querySelectorAll('[data-oauth-start]');
    for (var oa = 0; oa < oauthStartBtns.length; oa++) {
      oauthStartBtns[oa].onclick = function () {
        var opid = this.getAttribute('data-oauth-start');
        var tpl = (state.subscriptionCatalog || []).find(function (x) { return x.oauthProviderId === opid; })
          || (state.oauthCatalog || []).find(function (x) { return x.oauthProviderId === opid; });
        if (tpl) openOAuthOnboardingModal(tpl);
      };
    }

    var openProvPluginsBtns = document.querySelectorAll('[data-open-provider-plugins]');
    for (var opp = 0; opp < openProvPluginsBtns.length; opp++) {
      openProvPluginsBtns[opp].onclick = function () {
        state.modelsSubTab = 'plugins';
        render();
      };
    }

    var provCatBtns = document.querySelectorAll('[data-prov-cat]');
    for (var pcb = 0; pcb < provCatBtns.length; pcb++) {
      provCatBtns[pcb].onclick = function () {
        state.commonProvCat = this.getAttribute('data-prov-cat') || 'all';
        render();
      };
    }

    var commonProvSearchEl = document.getElementById('commonProvSearchInput');
    if (commonProvSearchEl) {
      var cpComposing = false;
      commonProvSearchEl.addEventListener('compositionstart', function () { cpComposing = true; });
      commonProvSearchEl.addEventListener('compositionend', function () {
        cpComposing = false;
        state.commonProvSearch = commonProvSearchEl.value;
        render();
      });
      commonProvSearchEl.oninput = function () {
        if (cpComposing) return;
        state.commonProvSearch = commonProvSearchEl.value;
        render();
      };
    }

    var quickProvBtns = document.querySelectorAll('[data-quick-provider]');
    for (var qpb = 0; qpb < quickProvBtns.length; qpb++) {
      quickProvBtns[qpb].onclick = function () {
        var pid = this.getAttribute('data-quick-provider');
        var preset = findCommonOrPluginPreset(pid);
        if (preset) openQuickConnectModal(preset);
      };
    }

    var instPluginBtns = document.querySelectorAll('[data-install-prov-plugin]');
    for (var ipb = 0; ipb < instPluginBtns.length; ipb++) {
      instPluginBtns[ipb].onclick = async function () {
        var pluginId = this.getAttribute('data-install-prov-plugin');
        this.disabled = true;
        try {
          await api('/model/provider-plugins/install', {
            method: 'POST',
            body: JSON.stringify({ pluginId: pluginId })
          });
          toast(t('插件已安装', 'Provider plugin installed'), 'success');
          await loadModels();
          render();
        } catch (err) { toast(err.message || t('安装失败', 'Install failed'), 'danger'); }
        finally { this.disabled = false; }
      };
    }

    var togglePluginSwitches = document.querySelectorAll('[data-toggle-prov-plugin]');
    for (var tps = 0; tps < togglePluginSwitches.length; tps++) {
      togglePluginSwitches[tps].onchange = async function () {
        var pluginId = this.getAttribute('data-toggle-prov-plugin');
        try {
          await api('/model/provider-plugins/' + encodeURIComponent(pluginId) + '/toggle', {
            method: 'POST',
            body: JSON.stringify({ enabled: Boolean(this.checked) })
          });
          await loadModels();
          toast(this.checked ? t('插件已启用', 'Plugin enabled') : t('插件已停用', 'Plugin disabled'), 'info');
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    }

    var delPluginBtns = document.querySelectorAll('[data-del-prov-plugin]');
    for (var dpb = 0; dpb < delPluginBtns.length; dpb++) {
      delPluginBtns[dpb].onclick = function () {
        var pluginId = this.getAttribute('data-del-prov-plugin');
        confirmModal({
          title: t('卸载提供商插件', 'Uninstall Provider Plugin'),
          message: t('确定卸载插件「' + pluginId + '」吗？已创建的模型服务商不会被自动删除。', 'Uninstall plugin "' + pluginId + '"? Existing providers will be preserved.'),
          confirmLabel: t('卸载', 'Uninstall'),
          cancelLabel: t('取消', 'Cancel'),
          danger: true,
          onConfirm: async function () {
            try {
              await api('/model/provider-plugins/' + encodeURIComponent(pluginId), { method: 'DELETE' });
              toast(t('插件已卸载', 'Plugin uninstalled'), 'info');
              await loadModels();
              render();
            } catch (err) { toast(err.message, 'danger'); }
          }
        });
      };
    }

    var addCustomPluginBtn = document.getElementById('addCustomProvPluginBtn');
    if (addCustomPluginBtn) {
      addCustomPluginBtn.onclick = function () { openCustomProviderPluginModal(); };
    }

    var togglePolBtns = document.querySelectorAll('[data-toggle-quota-policy]');
    for (var tpb = 0; tpb < togglePolBtns.length; tpb++) {
      togglePolBtns[tpb].onclick = function () {
        var aid = this.getAttribute('data-toggle-quota-policy');
        state.oauthPolicyExpanded = state.oauthPolicyExpanded || {};
        state.oauthPolicyExpanded[aid] = !state.oauthPolicyExpanded[aid];
        render();
      };
    }

    var oauthRefreshAllBtn = document.getElementById('oauthRefreshAllBtn');
    if (oauthRefreshAllBtn) {
      oauthRefreshAllBtn.onclick = async function () {
        oauthRefreshAllBtn.disabled = true;
        try {
          var res = await api('/model/oauth/refresh-all', { method: 'POST', body: '{}' });
          toast(
            t('已刷新 ', 'Refreshed ') + (res.refreshed || 0) + (res.failed ? (', ' + t('失败 ', 'failed ') + res.failed) : ''),
            res.failed && !res.refreshed ? 'danger' : 'success'
          );
          await loadModels();
          render();
        } catch (err) {
          toast(err.message || t('批量刷新失败', 'Refresh all failed'), 'danger');
        } finally {
          oauthRefreshAllBtn.disabled = false;
        }
      };
    }

    var oauthRefBtns = document.querySelectorAll('[data-oauth-refresh]');
    for (var orf = 0; orf < oauthRefBtns.length; orf++) {
      oauthRefBtns[orf].onclick = async function () {
        var aid = this.getAttribute('data-oauth-refresh');
        try {
          await api('/model/oauth/accounts/' + encodeURIComponent(aid) + '/refresh', { method: 'POST', body: '{}' });
          toast(t('OAuth 令牌已刷新', 'OAuth token refreshed'), 'success');
          await loadModels();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    }

    var oauthDiscBtns = document.querySelectorAll('[data-oauth-disconnect]');
    for (var odc = 0; odc < oauthDiscBtns.length; odc++) {
      oauthDiscBtns[odc].onclick = function () {
        var aid = this.getAttribute('data-oauth-disconnect');
        confirmModal({
          title: t('断开 OAuth 账号', 'Disconnect OAuth Account'),
          message: t('确定断开该 OAuth 授权账号吗？断开后相关模型将无法调用直到重新授权。', 'Disconnect this OAuth account? Associated models will fail until re-authorized.'),
          confirmLabel: t('断开', 'Disconnect'),
          cancelLabel: t('取消', 'Cancel'),
          danger: true,
          onConfirm: async function () {
            try {
              await api('/model/oauth/accounts/' + encodeURIComponent(aid), { method: 'DELETE' });
              toast(t('OAuth 账号已断开', 'OAuth account disconnected'), 'info');
              await loadModels();
              render();
            } catch (err) { toast(err.message, 'danger'); }
          }
        });
      };
    }

    var quotaRefBtns = document.querySelectorAll('[data-oauth-quota-refresh]');
    for (var qrb = 0; qrb < quotaRefBtns.length; qrb++) {
      quotaRefBtns[qrb].onclick = async function () {
        var aid = this.getAttribute('data-oauth-quota-refresh');
        var range = (state.oauthCardRange && state.oauthCardRange[aid]) || 'cycle';
        this.disabled = true;
        try {
          var res = await api('/model/oauth/accounts/' + encodeURIComponent(aid) + '/quota?range=' + encodeURIComponent(range), { method: 'POST', body: '{}' });
          if (res.card) {
            state.oauthQuotas = (state.oauthQuotas || []).map(function (c) { return c.accountId === aid ? res.card : c; });
          }
          toast(t('额度已刷新', 'Quota refreshed'), 'success');
          render();
        } catch (err) { toast(err.message, 'danger'); }
        finally { this.disabled = false; }
      };
    }

    var quotaCollapseBtns = document.querySelectorAll('[data-oauth-collapse]');
    for (var qcb = 0; qcb < quotaCollapseBtns.length; qcb++) {
      quotaCollapseBtns[qcb].onclick = function () {
        var aid = this.getAttribute('data-oauth-collapse');
        state.oauthCardCollapsed = state.oauthCardCollapsed || {};
        state.oauthCardCollapsed[aid] = !state.oauthCardCollapsed[aid];
        render();
      };
    }

    var quotaRangeEls = document.querySelectorAll('[data-quota-range]');
    for (var qre = 0; qre < quotaRangeEls.length; qre++) {
      quotaRangeEls[qre].onchange = async function () {
        var aid = this.getAttribute('data-quota-range');
        var val = this.value || 'cycle';
        state.oauthCardRange = state.oauthCardRange || {};
        state.oauthCardRange[aid] = val;
        try {
          var qr = await api('/model/oauth/quotas?range=' + encodeURIComponent(val));
          if (qr.cards) state.oauthQuotas = qr.cards;
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    }

    var policySwitches = document.querySelectorAll('[data-oauth-policy]');
    for (var psw = 0; psw < policySwitches.length; psw++) {
      policySwitches[psw].onchange = async function () {
        var aid = this.getAttribute('data-oauth-policy');
        var key = this.getAttribute('data-policy-key');
        var patch = {};
        patch[key] = Boolean(this.checked);
        try {
          await api('/model/oauth/accounts/' + encodeURIComponent(aid) + '/policy', {
            method: 'PUT',
            body: JSON.stringify(patch)
          });
          state.oauthQuotas = (state.oauthQuotas || []).map(function (c) {
            if (c.accountId === aid) {
              c.policy = Object.assign({}, c.policy || {}, patch);
            }
            return c;
          });
          toast(t('策略已保存', 'Policy saved'), 'success');
        } catch (err) { toast(err.message, 'danger'); }
      };
    }

    var activateBtns = document.querySelectorAll('[data-oauth-activate]');
    for (var ab = 0; ab < activateBtns.length; ab++) {
      activateBtns[ab].onclick = async function () {
        var aid = this.getAttribute('data-oauth-activate');
        try {
          await api('/model/oauth/accounts/' + encodeURIComponent(aid) + '/activate', { method: 'POST', body: '{}' });
          toast(t('已切换当前使用账号', 'Switched active account'), 'success');
          await loadModels();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    }

    var exportBtns = document.querySelectorAll('[data-oauth-export]');
    for (var exb = 0; exb < exportBtns.length; exb++) {
      exportBtns[exb].onclick = function () {
        var aid = this.getAttribute('data-oauth-export');
        window.open('/admin/api/model/oauth/accounts/' + encodeURIComponent(aid) + '/export?download=1', '_blank', 'noopener');
      };
    }

    var triggerImportFile = function () {
      var fi = document.createElement('input');
      fi.type = 'file';
      fi.accept = '.json,application/json';
      fi.onchange = async function () {
        var file = fi.files && fi.files[0];
        if (!file) return;
        try {
          var text = await file.text();
          var parsed = JSON.parse(text);
          var res = await api('/model/oauth/accounts/import', { method: 'POST', body: JSON.stringify(parsed) });
          toast(t('账号导入成功，已同步模型数: ', 'Account imported, synced models: ') + (res.syncedModelsCount || 0), 'success');
          await loadModels();
          render();
        } catch (err) { toast(err.message || t('导入失败', 'Import failed'), 'danger'); }
      };
      fi.click();
    };
    var impGlobal = document.getElementById('oauthImportGlobalBtn');
    if (impGlobal) impGlobal.onclick = triggerImportFile;
    var impForBtns = document.querySelectorAll('[data-oauth-import-for]');
    for (var ifb = 0; ifb < impForBtns.length; ifb++) {
      impForBtns[ifb].onclick = triggerImportFile;
    }

    var remoteBtns = document.querySelectorAll('[data-oauth-remote]');
    for (var rmb = 0; rmb < remoteBtns.length; rmb++) {
      remoteBtns[rmb].onclick = function () {
        var opid = this.getAttribute('data-oauth-remote');
        var tpl = (state.oauthCatalog || []).find(function (x) { return x.oauthProviderId === opid; });
        if (tpl) openOAuthOnboardingModal(tpl);
      };
    }
  }

  function openOAuthOnboardingModal(tpl) {
    var isCustom = tpl.oauthProviderId === 'custom-oauth';
    var advExpanded = isCustom;
    var body =
      '<div id="oauthWizardWrap">' +
      '<div id="oaModalError" class="hidden" role="alert" style="margin-bottom:10px;padding:9px 11px;border-radius:10px;border:1px solid rgba(220,38,38,0.28);color:var(--danger,#dc2626);background:var(--danger-bg,rgba(220,38,38,0.08));font-size:12.5px"></div>' +
      '<div id="oauthPendingBox" class="' + (isCustom ? 'hidden' : '') + '">' +
      (!isCustom ? '<div style="padding:18px 8px;text-align:center;color:var(--text-secondary);font-size:13px">' + esc(t('正在创建授权会话...', 'Preparing authorization session...')) + '</div>' : '') +
      '</div>' +
      (isCustom
        ? ''
        : '<div style="margin-top:8px"><button type="button" class="oauth-adv-toggle" id="oaToggleAdvBtn">' + esc(t('▸ 高级设置 / 自定义参数', '▸ Advanced / Custom Overrides')) + '</button></div>') +
      '<form id="oauthStartForm" class="' + (isCustom ? '' : 'hidden') + '" style="margin-top:10px">' +
      '<div class="field-group"><label class="field-label">' + esc(t('服务商显示名称', 'Provider Name')) + '</label><input class="input" id="oaProvName" value="' + esc(tpl.displayName) + '" required /></div>' +
      (isCustom
        ? '<div class="row"><div class="field-group" style="flex:1"><label class="field-label">' + esc(t('授权流程', 'Flow Type')) + '</label><select class="select" id="oaFlowType"><option value="pkce">PKCE (S256)</option><option value="device">Device Code (RFC 8628)</option></select></div>' +
          '<div class="field-group" style="flex:1"><label class="field-label">' + esc(t('协议格式', 'API Format')) + '</label><select class="select" id="oaApiFormat"><option value="openai">openai</option><option value="openai-responses">openai-responses</option><option value="anthropic">anthropic</option></select></div></div>' +
          '<div class="field-group"><label class="field-label">Base URL</label><input class="input mono" id="oaBaseUrl" placeholder="https://api.example.com/v1" required /></div>' +
          '<div class="field-group"><label class="field-label">Auth / Device URL</label><input class="input mono" id="oaAuthUrl" placeholder="https://auth.example.com/oauth/authorize" required /></div>' +
          '<div class="field-group"><label class="field-label">Token URL</label><input class="input mono" id="oaTokenUrl" placeholder="https://auth.example.com/oauth/token" required /></div>' +
          '<div class="field-group"><label class="field-label">Client ID</label><input class="input mono" id="oaClientId" required /></div>' +
          '<div class="field-group"><label class="field-label">Redirect URI (' + esc(t('可选', 'optional')) + ')</label><input class="input mono" id="oaRedirectUri" placeholder="https://your-host/oauth/callback" /></div>'
        : '<div class="field-group"><label class="field-label">Client ID (' + esc(t('可选覆盖', 'optional override')) + ')</label><input class="input mono" id="oaClientId" placeholder="' + esc(t('留空使用内置官方客户端', 'Leave blank to use built-in client')) + '" /></div>' +
          '<div class="field-group"><label class="field-label">Redirect URI (' + esc(t('可选覆盖', 'optional override')) + ')</label><input class="input mono" id="oaRedirectUri" placeholder="' + esc(t('留空使用默认回调地址', 'Leave blank for default callback')) + '" /></div>' +
          '<div class="field-group"><label class="field-label">Base URL (' + esc(t('可选覆盖', 'optional override')) + ')</label><input class="input mono" id="oaBaseUrl" placeholder="' + esc(tpl.defaultBaseUrl || '') + '" /></div>') +
      (tpl.supportsClientSecret
        ? '<div class="field-group"><label class="field-label">Client Secret (' + esc(t('可选', 'optional')) + ')</label><input class="input" id="oaClientSecret" type="password" /></div>'
        : '') +
      '<div class="row" style="justify-content:flex-end;margin-top:12px"><button type="submit" class="btn btn-sm">' + esc(isCustom ? t('开始 OAuth 授权', 'Start Authorization') : t('重新生成授权', 'Restart Authorization')) + '</button></div>' +
      '</form>' +
      '</div>';

    var pollTimer = null;
    var onMsg = null;
    var closed = false;
    var setModalError = function (msg) {
      var errEl = document.getElementById('oaModalError');
      if (!errEl) return;
      if (msg) {
        errEl.textContent = String(msg);
        errEl.classList.remove('hidden');
      } else {
        errEl.textContent = '';
        errEl.classList.add('hidden');
      }
    };
    var stopMonitors = function () {
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      if (onMsg) { window.removeEventListener('message', onMsg); onMsg = null; }
    };

    openModal('OAuth · ' + cleanOAuthDisplayName(tpl.displayName, tpl.oauthProviderId), body, function (close) {
      var backdrop = document.getElementById('modalBackdrop');
      var closeBtn = document.getElementById('modalCloseBtn');
      var origClose = close;
      var wrappedClose = function () { closed = true; stopMonitors(); origClose(); };
      if (closeBtn) closeBtn.onclick = wrappedClose;
      if (backdrop) backdrop.onclick = function (e) { if (e.target && e.target.id === 'modalBackdrop') wrappedClose(); };

      var advBtn = document.getElementById('oaToggleAdvBtn');
      if (advBtn) {
        advBtn.onclick = function () {
          advExpanded = !advExpanded;
          var formEl = document.getElementById('oauthStartForm');
          if (formEl) formEl.classList.toggle('hidden', !advExpanded);
          advBtn.textContent = advExpanded
            ? t('▾ 收起高级设置', '▾ Hide Advanced')
            : t('▸ 高级设置 / 自定义参数', '▸ Advanced / Custom Overrides');
          if (advExpanded) enhanceCustomSelects(formEl);
        };
      }

      var startOAuthFlow = async function () {
        stopMonitors();
        setModalError('');
        var payload = {
          oauthProviderId: tpl.oauthProviderId,
          providerName: (document.getElementById('oaProvName') && document.getElementById('oaProvName').value.trim()) || tpl.displayName,
          autoCreateProfiles: true
        };
        var cidEl = document.getElementById('oaClientId');
        if (cidEl && cidEl.value.trim()) payload.clientId = cidEl.value.trim();
        var csEl = document.getElementById('oaClientSecret');
        if (csEl && csEl.value.trim()) payload.clientSecret = csEl.value.trim();
        var ruEl = document.getElementById('oaRedirectUri');
        if (ruEl && ruEl.value.trim()) payload.redirectUri = ruEl.value.trim();
        var buEl = document.getElementById('oaBaseUrl');
        if (buEl && buEl.value.trim()) payload.baseUrl = buEl.value.trim();
        if (isCustom) {
          payload.flowType = document.getElementById('oaFlowType').value;
          payload.apiFormat = document.getElementById('oaApiFormat').value;
          payload.authUrl = document.getElementById('oaAuthUrl').value.trim();
          payload.tokenUrl = document.getElementById('oaTokenUrl').value.trim();
        }
        try {
          var res = await api('/model/oauth/start', { method: 'POST', body: JSON.stringify(payload) });
          if (closed) return;
          var box = document.getElementById('oauthPendingBox');
          if (!box) return;
          box.classList.remove('hidden');
          if (isCustom) {
            document.getElementById('oauthStartForm').classList.add('hidden');
          } else if (advExpanded) {
            advExpanded = false;
            document.getElementById('oauthStartForm').classList.add('hidden');
            if (advBtn) advBtn.textContent = t('▸ 高级设置 / 自定义参数', '▸ Advanced / Custom Overrides');
          }

          if (res.flow === 'device') {
            box.innerHTML =
              '<div class="oauth-step-card">' +
              '<div style="font-size:12.5px;color:var(--text-secondary);margin-bottom:8px">' + esc(t('1. 打开授权页面并输入以下设备验证码：', '1. Open the verification page and enter this code:')) + '</div>' +
              '<div class="row" style="gap:8px;margin-bottom:12px"><div class="oauth-code-box">' + esc(res.userCode) + '</div><button type="button" class="btn btn-secondary btn-sm" id="oaCopyUserCode">' + esc(t('复制验证码', 'Copy Code')) + '</button></div>' +
              '<div class="row" style="gap:8px">' +
              '<a class="btn btn-sm" href="' + esc(res.verificationUriComplete || res.verificationUri) + '" target="_blank" rel="noopener">' + esc(t('打开授权页面', 'Open Verification Page')) + '</a>' +
              '<span id="oaPollStatus" style="font-size:12px;color:var(--text-secondary)">' + esc(t('等待授权确认中...', 'Waiting for authorization...')) + '</span>' +
              '</div></div>';
            var cpBtn = document.getElementById('oaCopyUserCode');
            if (cpBtn) cpBtn.onclick = function () { copyText(res.userCode); };
          } else {
            var hintHtml = '';
            if (res.loopbackListening) {
              hintHtml = '<div class="oauth-hint-bar ok"><span>&#10003;</span><span>' +
                esc(t('本地回调端口已就绪 (', 'Local callback ready (') + res.redirectUri + t(')，本机浏览器授权后将自动完成。如在远程机器操作，请复制浏览器跳转后的完整地址粘贴到下方。', '). In remote browsers, paste the redirected URL below.')) +
                '</span></div>';
            } else if (tpl.oauthProviderId === 'anthropic-claude') {
              hintHtml = '<div class="oauth-hint-bar"><span>&#8505;</span><span>' +
                esc(t('授权后 Anthropic 页面将显示 code#state，点击复制并粘贴到下方即可完成。', 'After authorizing, Anthropic displays code#state. Copy and paste it below.')) +
                '</span></div>';
            }
            box.innerHTML =
              hintHtml +
              '<div class="oauth-step-card">' +
              '<div style="font-size:12.5px;font-weight:600;margin-bottom:8px">' + esc(t('1. 前往浏览器完成登录授权', '1. Complete sign-in in your browser')) + '</div>' +
              '<div class="row" style="gap:8px">' +
              '<a class="btn btn-sm" href="' + esc(res.authorizeUrl) + '" target="_blank" rel="noopener">' + esc(t('打开授权页面', 'Open Authorization Page')) + '</a>' +
              '<button type="button" class="btn btn-secondary btn-sm" id="oaCopyAuthUrl">' + esc(t('复制授权链接', 'Copy Link')) + '</button>' +
              '</div></div>' +
              '<div class="oauth-step-card">' +
              '<div style="font-size:12.5px;font-weight:600;margin-bottom:6px">' + esc(t('2. 自动回调或手动粘贴', '2. Auto-callback or manual paste')) + '</div>' +
              '<div style="font-size:12px;color:var(--text-secondary);margin-bottom:8px">' + esc(t('粘贴跳转后的完整 URL（含 ?code=...&state=...）或授权码（支持 Claude code#state）：', 'Paste full callback URL or authorization code (supports Claude code#state):')) + '</div>' +
              '<form id="oauthCompleteForm">' +
              '<div class="field-group" style="margin-bottom:10px"><input class="input mono" id="oaManualInput" placeholder="' + esc(tpl.oauthProviderId === 'anthropic-claude' ? 'code#state' : (res.redirectUri || 'http://localhost:1455/auth/callback') + '?code=...&state=...') + '" required /></div>' +
              '<div class="row" style="justify-content:space-between"><span id="oaPollStatus" style="font-size:12px;color:var(--text-muted)">' + esc(t('监听回调中...', 'Waiting for callback...')) + '</span><button type="submit" class="btn btn-sm">' + esc(t('完成授权', 'Complete OAuth')) + '</button></div>' +
              '</form></div>';
            var cpUrlBtn = document.getElementById('oaCopyAuthUrl');
            if (cpUrlBtn) cpUrlBtn.onclick = function () { copyText(res.authorizeUrl); };
            document.getElementById('oauthCompleteForm').onsubmit = async function (ev) {
              ev.preventDefault();
              setModalError('');
              var rawVal = document.getElementById('oaManualInput').value.trim();
              var bodyComplete = { sessionId: res.sessionId };
              if (rawVal.indexOf('http://') === 0 || rawVal.indexOf('https://') === 0 || rawVal.indexOf('code=') !== -1) {
                bodyComplete.callbackUrl = rawVal;
              } else {
                bodyComplete.code = rawVal;
              }
              try {
                await api('/model/oauth/complete', { method: 'POST', body: JSON.stringify(bodyComplete) });
                wrappedClose();
                toast(t('OAuth 接入成功', 'OAuth connected'), 'success');
                await loadModels();
                render();
              } catch (err2) {
                var msg2 = (err2 && err2.message) || t('OAuth 完成失败', 'OAuth completion failed');
                setModalError(msg2);
                toast(msg2, 'danger');
              }
            };
          }

          onMsg = async function (msgEv) {
            if (msgEv && msgEv.data && msgEv.data.type === 'rokbot-model-oauth-callback' && msgEv.data.ok) {
              wrappedClose();
              toast(t('OAuth 自动回调成功', 'OAuth connected via callback'), 'success');
              await loadModels();
              render();
            }
          };
          window.addEventListener('message', onMsg);

          var intervalMs = Math.max(2000, Number(res.intervalSec || 2) * 1000);
          pollTimer = setInterval(async function () {
            try {
              var st = await api('/model/oauth/sessions/' + encodeURIComponent(res.sessionId));
              if (st.status === 'completed') {
                wrappedClose();
                toast(t('OAuth 授权已完成', 'OAuth connected'), 'success');
                await loadModels();
                render();
              } else if (st.status === 'failed' || st.status === 'expired') {
                stopMonitors();
                var errTxt = st.error || st.status;
                var stEl = document.getElementById('oaPollStatus');
                if (stEl) stEl.textContent = errTxt;
                setModalError(errTxt);
              }
            } catch (pollErr) {}
          }, intervalMs);
        } catch (err) {
          var msg = (err && err.message) || t('OAuth 启动失败', 'OAuth start failed');
          var pbox = document.getElementById('oauthPendingBox');
          if (!isCustom && /clientId is required/i.test(msg)) {
            setModalError('');
            advExpanded = true;
            var formEl = document.getElementById('oauthStartForm');
            if (formEl) {
              formEl.classList.remove('hidden');
              enhanceCustomSelects(formEl);
            }
            if (advBtn) advBtn.textContent = t('▾ 收起高级设置', '▾ Hide Advanced');
            if (pbox) {
              pbox.classList.remove('hidden');
              pbox.innerHTML =
                '<div class="oauth-hint-bar"><span>&#8505;</span><span>' +
                esc(
                  tpl.oauthProviderId === 'google-gemini'
                    ? t(
                        '请填写 Google Cloud 桌面端 OAuth Client ID 与 Client Secret（或在 Host 环境变量设置 GEMINI_OAUTH_CLIENT_ID / GEMINI_OAUTH_CLIENT_SECRET），授权回调 URI 请配置为 http://localhost:8085/oauth2callback',
                        'Enter your Google Desktop OAuth Client ID & Client Secret (or set GEMINI_OAUTH_CLIENT_ID / GEMINI_OAUTH_CLIENT_SECRET on Host). Authorized redirect URI: http://localhost:8085/oauth2callback'
                      )
                    : t('请填写 OAuth Client ID 后点击重试。', 'Enter your OAuth Client ID below and retry.')
                ) +
                '</span></div>';
            }
            var cidFocus = document.getElementById('oaClientId');
            if (cidFocus) cidFocus.focus();
            return;
          }
          setModalError(msg);
          if (pbox) {
            pbox.innerHTML = '<div style="padding:8px 0;font-size:12.5px;color:var(--text-secondary)">' + esc(t('可展开下方高级设置检查参数后重试。', 'Open Advanced settings below to adjust parameters and retry.')) + '</div>';
          }
          toast(msg, 'danger');
        }
      };

      document.getElementById('oauthStartForm').onsubmit = function (e) {
        e.preventDefault();
        void startOAuthFlow();
      };

      if (!isCustom) {
        void startOAuthFlow();
      }
    });
  }

  function openCustomProviderPluginModal() {
    var sampleJson = JSON.stringify({
      schemaVersion: 1,
      id: 'my-custom-provider',
      name: 'My Provider',
      nameZh: '我的自定义服务商',
      version: '1.0.0',
      category: 'custom',
      description: 'OpenAI-compatible custom endpoint',
      authType: 'api-key',
      apiFormat: 'openai',
      baseUrl: 'https://api.example.com/v1',
      defaultModels: ['gpt-4o-mini']
    }, null, 2);
    var body =
      '<form id="customProvPluginForm">' +
      '<div class="field-group"><label class="field-label">' + esc(t('方式一：从 HTTPS Manifest URL 安装', 'Option 1: Install from HTTPS Manifest URL')) + '</label>' +
      '<input class="input mono" id="cppUrl" placeholder="https://example.com/provider-plugin.json" /></div>' +
      '<div class="field-group"><label class="field-label">' + esc(t('方式二：粘贴插件 JSON Manifest（URL 留空时生效）', 'Option 2: Paste Plugin JSON Manifest')) + '</label>' +
      '<textarea class="textarea mono" id="cppJson" style="min-height:190px;font-size:11.5px">' + esc(sampleJson) + '</textarea></div>' +
      '<div class="row" style="justify-content:flex-end;margin-top:12px"><button type="submit" class="btn btn-sm">' + esc(t('校验并安装', 'Validate & Install')) + '</button></div>' +
      '</form>';
    openModal(t('安装自定义提供商插件', 'Install Custom Provider Plugin'), body, function (close) {
      document.getElementById('customProvPluginForm').onsubmit = async function (e) {
        e.preventDefault();
        var urlVal = (document.getElementById('cppUrl').value || '').trim();
        var jsonVal = (document.getElementById('cppJson').value || '').trim();
        try {
          var payload;
          if (urlVal) {
            payload = { url: urlVal };
          } else {
            payload = { manifest: JSON.parse(jsonVal) };
          }
          await api('/model/provider-plugins/install', { method: 'POST', body: JSON.stringify(payload) });
          close();
          toast(t('自定义插件已安装', 'Custom provider plugin installed'), 'success');
          await loadModels();
          render();
        } catch (err) {
          toast(err.message || t('安装失败，请检查 JSON 或 URL', 'Install failed'), 'danger');
        }
      };
    });
  }

  function openQuickConnectModal(preset) {
    var modelsList = preset.models || preset.defaultModels || [];
    var modelOpts = modelsList.map(function (m) {
      return '<option value="' + esc(m) + '">' + esc(m) + '</option>';
    }).join('');
    var providers = (state.modelResp && state.modelResp.config && state.modelResp.config.providers) || [];
    var existingProv = providers.find(function (p) { return p.id === ('prov-' + preset.id) || p.id === preset.id; });
    var keyPlaceholder = preset.requiresKey !== false
      ? (existingProv && existingProv.hasApiKey ? t('已配置（留空保持不变）', 'Configured (leave blank to keep)') : 'sk-... / API Key')
      : t('本地/免费模型无需 API Key（可留空）', 'Optional for local/free servers');
    var keyRequired = (preset.requiresKey !== false) && !(existingProv && existingProv.hasApiKey);
    var docsLink = preset.docsUrl || preset.apiKeyUrl || preset.websiteUrl || '';
    var titleLabel = t(preset.nameZh || preset.name, preset.name);

    var body =
      '<div class="row" style="gap:10px;align-items:center;margin-bottom:12px">' +
      renderProviderIcon(preset.iconKey || preset.id, 26, preset.iconSvg || '') +
      '<div style="min-width:0;flex:1">' +
      '<div style="font-size:12.5px;color:var(--text-secondary)">' + esc(t(preset.descriptionZh || preset.description || '', preset.description || '')) + '</div>' +
      '<div class="row" style="gap:8px;margin-top:3px"><span class="mono" style="font-size:11px;color:var(--text-muted)">' + esc(preset.baseUrl) + '</span>' +
      (docsLink ? '<a class="mq-ext-link" href="' + esc(docsLink) + '" target="_blank" rel="noopener">' + esc(t('获取 API Key ↗', 'Get API Key ↗')) + '</a>' : '') +
      '</div></div></div>' +
      '<form id="quickConnectForm">' +
      '<div class="field-group"><label class="field-label">' + esc(t('初始模型 (Model)', 'Starter Model')) + '</label>' +
      (modelOpts ? '<select class="select mono" id="qcModel">' + modelOpts + '</select>' : '<input class="input mono" id="qcModel" placeholder="model-id" required />') +
      '</div>' +
      '<div class="field-group"><label class="field-label">API Key</label><input class="input" id="qcApiKey" type="password" placeholder="' + esc(keyPlaceholder) + '"' + (keyRequired ? ' required' : '') + ' /></div>' +
      '<div class="field-group"><label class="row" style="gap:10px;font-size:12.5px">' + switchHtml('qcAutoSync', true) + '<span>' + esc(t('接入后自动同步最新模型列表', 'Auto-sync model list after connect')) + '</span></label></div>' +
      '<div class="field-group"><label class="row" style="gap:10px;font-size:12.5px">' + switchHtml('qcSetAsDefault', false) + '<span>' + esc(t('设为当前默认主模型 (不勾选则保留现有默认路由)', 'Set as default primary model (preserves existing defaultRoute if off)')) + '</span></label></div>' +
      '<div class="row" style="justify-content:flex-end;margin-top:14px"><button type="submit" class="btn btn-sm">' + esc(t('立即接入', 'Connect Now')) + '</button></div>' +
      '</form>';

    openModal(t('接入: ', 'Connect: ') + titleLabel, body, function (close) {
      document.getElementById('quickConnectForm').onsubmit = async function (e) {
        e.preventDefault();
        var model = document.getElementById('qcModel').value;
        var apiKey = document.getElementById('qcApiKey').value.trim();
        var autoSync = Boolean(document.getElementById('qcAutoSync') && document.getElementById('qcAutoSync').checked);
        var setAsDefault = Boolean(document.getElementById('qcSetAsDefault') && document.getElementById('qcSetAsDefault').checked);
        try {
          var res = await api('/models/quick-connect', {
            method: 'POST',
            body: JSON.stringify({
              presetId: preset.id,
              model: model,
              apiKey: apiKey || undefined,
              setAsDefault: setAsDefault,
              autoSync: autoSync
            })
          });
          state.modelResp = {
            ok: true,
            config: res.config,
            configured: res.configured,
            reload: res.reload,
            syncedCatalogs: res.syncedCatalogs || state.syncedCatalogs || {}
          };
          if (res.syncedCatalogs) state.syncedCatalogs = res.syncedCatalogs;
          close();
          toast(t('模型接入成功: ', 'Connected: ') + titleLabel + ' (' + model + ')' + (res.syncedModelsCount ? (' · ' + res.syncedModelsCount + t(' 个模型', ' models')) : ''), 'success');
          await loadModels();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    });
  }

  function openProviderModal(existing) {
    var presetBtns = PROVIDER_PRESETS.map(function (p) {
      return '<button type="button" class="pill-btn" data-preset="' + esc(p.id) + '">' + esc(p.label) + '</button>';
    }).join('');
    var body =
      '<div class="row" style="gap:6px;margin-bottom:14px">' + presetBtns + '</div>' +
      '<form id="providerModalForm">' +
      '<div class="field-group"><label class="field-label">' + esc(t('服务名称', 'Provider Name')) + '</label><input class="input" id="pmName" value="' + esc(existing ? existing.name : 'OpenAI') + '" required /></div>' +
      '<div class="field-group"><label class="field-label">' + esc(t('协议格式', 'API Format')) + '</label><select class="select" id="pmFormat">' +
      ['openai', 'openai-responses', 'anthropic'].map(function (fmt) {
        return '<option value="' + fmt + '"' + ((existing ? existing.apiFormat : 'openai') === fmt ? ' selected' : '') + '>' + fmt + '</option>';
      }).join('') +
      '</select></div>' +
      '<div class="field-group"><label class="field-label">Base URL</label><input class="input mono" id="pmBaseUrl" value="' + esc(existing ? existing.baseUrl : 'https://api.openai.com/v1') + '" required /></div>' +
      '<div class="field-group"><label class="field-label">API Key</label><input class="input" id="pmApiKey" type="password" placeholder="' + esc(existing && existing.hasApiKey ? t('已配置（留空保持原 Key）', 'Configured (leave blank to preserve)') : 'sk-...') + '" /></div>' +
      (!existing ? '<div class="field-group"><label class="field-label">' + esc(t('默认创建模型档案 (Model ID)', 'Initial Model Profile ID')) + '</label><input class="input mono" id="pmInitModel" value="gpt-4o" /></div>' : '') +
      '<div class="row" style="justify-content:flex-end;margin-top:16px"><button type="submit" class="btn">' + esc(t('保存服务', 'Save Provider')) + '</button></div>' +
      '</form>';

    openModal(existing ? t('编辑模型服务', 'Edit Provider') : t('添加模型服务', 'Add Provider'), body, function (close) {
      var presets = document.querySelectorAll('[data-preset]');
      for (var i = 0; i < presets.length; i++) {
        presets[i].onclick = function () {
          var pid = this.getAttribute('data-preset');
          var pr = PROVIDER_PRESETS.find(function (x) { return x.id === pid; });
          if (!pr) return;
          document.getElementById('pmName').value = pr.label;
          var pmFormatEl = document.getElementById('pmFormat');
          if (pmFormatEl) {
            pmFormatEl.value = pr.apiFormat;
            if (typeof window.__rokSyncSelect === 'function') {
              window.__rokSyncSelect(pmFormatEl);
            }
          }
          document.getElementById('pmBaseUrl').value = pr.baseUrl;
          var im = document.getElementById('pmInitModel');
          if (im) im.value = pr.defaultModel;
        };
      }
      document.getElementById('providerModalForm').onsubmit = async function (e) {
        e.preventDefault();
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        var name = document.getElementById('pmName').value.trim();
        var apiFormat = document.getElementById('pmFormat').value;
        var baseUrl = document.getElementById('pmBaseUrl').value.trim();
        var apiKey = document.getElementById('pmApiKey').value.trim();
        var provId = existing ? existing.id : ('prov-' + Date.now().toString(36));
        var nextProv = { id: provId, name: name, apiFormat: apiFormat, baseUrl: baseUrl };
        if (apiKey) nextProv.apiKey = apiKey;
        if (existing) {
          cfg.providers = cfg.providers.map(function (p) { return p.id === provId ? nextProv : p; });
        } else {
          cfg.providers.push(nextProv);
          var initModelEl = document.getElementById('pmInitModel');
          var initModel = initModelEl ? initModelEl.value.trim() : '';
          if (initModel) {
            var newProfId = 'prof-' + Date.now().toString(36);
            cfg.profiles.push({ id: newProfId, name: name + ' · ' + initModel, providerId: provId, model: initModel, efforts: ['low', 'medium', 'high'], contextWindowTokens: 128000, summaryThresholdTokens: 96000 });
          }
        }
        try {
          state.modelResp = await api('/model', { method: 'PUT', body: JSON.stringify(cfg) });
          close();
          toast(t('模型服务已保存', 'Provider saved'), 'success');
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    });
  }

  function openProfileModal(existing, defaultProviderId) {
    var providers = state.modelResp.config.providers || [];
    var chosenProvId = (existing && existing.providerId) || defaultProviderId || (providers[0] && providers[0].id) || '';
    var curCtx = (existing && existing.contextWindowTokens) || 128000;
    var curSum = (existing && existing.summaryThresholdTokens) || Math.round(curCtx * 0.75);
    var ctxChips = [64, 128, 200, 1000].map(function (k) {
      return '<button type="button" class="pill-btn" data-ctx-k="' + k + '">' + (k >= 1000 ? '1M' : k + 'K') + '</button>';
    }).join('');
    var body =
      '<form id="profileModalForm">' +
      '<div class="field-group"><label class="field-label">' + esc(t('所属模型服务', 'Provider')) + '</label><select class="select" id="prfProvider">' +
      providers.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === chosenProvId ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field-group"><label class="field-label">' + esc(t('档案显示名称', 'Profile Name')) + '</label><input class="input" id="prfName" value="' + esc(existing ? existing.name : '') + '" placeholder="GPT-4o / Claude Sonnet" required /></div>' +
      '<div class="field-group"><label class="field-label">Model ID</label><input class="input mono" id="prfModel" value="' + esc(existing ? existing.model : '') + '" placeholder="gpt-4o" required /></div>' +
      '<div class="field-group"><div class="row" style="justify-content:space-between;margin-bottom:6px"><label class="field-label" style="margin:0">' + esc(t('上下文窗口 (Tokens)', 'Context Window')) + '</label><div class="row" style="gap:4px">' + ctxChips + '</div></div>' +
      '<div class="row"><input class="input mono" id="prfCtx" type="number" min="4096" step="1024" style="flex:1" value="' + esc(String(curCtx)) + '" /><input class="input mono" id="prfSum" type="number" min="2048" step="1024" style="flex:1" value="' + esc(String(curSum)) + '" title="' + esc(t('自动摘要阈值', 'Summary threshold')) + '" /></div></div>' +
      '<div class="row" style="justify-content:flex-end;margin-top:16px"><button type="submit" class="btn">' + esc(existing ? t('保存修改', 'Save Changes') : t('添加档案', 'Add Profile')) + '</button></div>' +
      '</form>';
    openModal(existing ? t('编辑模型档案', 'Edit Model Profile') : t('添加模型档案', 'Add Model Profile'), body, function (close) {
      var chipBtns = document.querySelectorAll('[data-ctx-k]');
      for (var ci = 0; ci < chipBtns.length; ci++) {
        chipBtns[ci].onclick = function () {
          var k = Number(this.getAttribute('data-ctx-k') || 128);
          var tokens = k * 1000;
          document.getElementById('prfCtx').value = String(tokens);
          document.getElementById('prfSum').value = String(Math.round(tokens * 0.75));
        };
      }
      document.getElementById('profileModalForm').onsubmit = async function (e) {
        e.preventDefault();
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        var ctxVal = Number(document.getElementById('prfCtx').value) || 128000;
        var sumVal = Number(document.getElementById('prfSum').value) || Math.round(ctxVal * 0.75);
        var nextItem = {
          id: existing ? existing.id : ('prof-' + Date.now().toString(36)),
          name: document.getElementById('prfName').value.trim(),
          providerId: document.getElementById('prfProvider').value,
          model: document.getElementById('prfModel').value.trim(),
          efforts: (existing && existing.efforts) || ['low', 'medium', 'high'],
          contextWindowTokens: ctxVal,
          summaryThresholdTokens: sumVal
        };
        if (existing) {
          cfg.profiles = cfg.profiles.map(function (p) { return p.id === existing.id ? nextItem : p; });
        } else {
          cfg.profiles.push(nextItem);
        }
        try {
          state.modelResp = await api('/model', { method: 'PUT', body: JSON.stringify(cfg) });
          close();
          toast(existing ? t('模型档案已保存', 'Profile updated') : t('模型档案已添加', 'Profile added'), 'success');
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    });
  }

  function openSyncedModelsModal(providerId, modelIds) {
    var allIds = (modelIds || []).slice(0, 300);
    var renderChips = function (query) {
      var q = String(query || '').trim().toLowerCase();
      var filtered = q ? allIds.filter(function (m) { return String(m).toLowerCase().indexOf(q) !== -1; }) : allIds;
      if (filtered.length === 0) {
        return '<div style="font-size:12.5px;color:var(--text-muted);padding:12px 0">' + esc(t('没有匹配的模型', 'No matching models')) + '</div>';
      }
      return filtered.map(function (m) {
        return '<button type="button" class="tool-chip" data-quick-add-model="' + esc(m) + '">+ ' + esc(m) + '</button>';
      }).join('');
    };
    var totalNote = (modelIds && modelIds.length > 300)
      ? t('显示前 300 / ' + modelIds.length + ' 个模型，支持关键词检索', 'Showing first 300 / ' + modelIds.length + ' models')
      : t('共 ' + allIds.length + ' 个模型，点击即可添加到档案', allIds.length + ' models synced. Click to add as profile.');
    var body =
      '<div class="field-group" style="margin-bottom:10px">' +
      '<input class="input" id="syncedModelsSearch" placeholder="' + esc(t('筛选模型 ID (例如 gpt-4o / claude / deepseek)...', 'Filter model ID...')) + '" />' +
      '<div style="font-size:11.5px;color:var(--text-muted);margin-top:4px">' + esc(totalNote) + '</div>' +
      '</div>' +
      '<div class="tool-chips" id="syncedModelsChips" style="max-height:360px;overflow-y:auto">' + renderChips('') + '</div>';

    openModal(t('已同步模型列表 (点击添加到档案)', 'Synced Models (click to add profile)'), body, function (close) {
      var bindAddButtons = function () {
        var btns = document.querySelectorAll('[data-quick-add-model]');
        for (var i = 0; i < btns.length; i++) {
          btns[i].onclick = async function () {
            var mid = this.getAttribute('data-quick-add-model');
            var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
            cfg.profiles.push({ id: 'prof-' + Date.now().toString(36), name: mid, providerId: providerId, model: mid, efforts: ['low', 'medium', 'high'] });
            try {
              state.modelResp = await api('/model', { method: 'PUT', body: JSON.stringify(cfg) });
              close();
              toast(t('已添加模型档案: ', 'Added profile: ') + mid, 'success');
              render();
            } catch (err) { toast(err.message, 'danger'); }
          };
        }
      };
      bindAddButtons();
      var searchIn = document.getElementById('syncedModelsSearch');
      if (searchIn) {
        var syncingComp = false;
        var applyFilter = function () {
          renderPartial('syncedModelsChips', renderChips(searchIn.value), bindAddButtons);
        };
        searchIn.addEventListener('compositionstart', function () { syncingComp = true; });
        searchIn.addEventListener('compositionend', function () { syncingComp = false; applyFilter(); });
        searchIn.oninput = function () { if (!syncingComp) applyFilter(); };
      }
    });
  }

  /* ========================== 3. VOICE & MEDIA PAGE (5 INDEPENDENT CARDS) ========================== */
  function hasMediaKeyConfigured(sec) {
    if (!sec) return false;
    return Boolean(sec.hasApiKey || sec.apiKeyConfigured || (typeof sec.apiKey === 'string' && sec.apiKey.length > 0));
  }

  async function loadMedia() {
    try {
      var resp = await api('/media-config');
      state.mediaConfig = (resp && resp.config && typeof resp.config === 'object') ? resp.config : (resp || {});
    } catch (e) {
      var settings = await api('/tenant-settings').catch(function () { return {}; });
      state.mediaConfig = settings.mediaConfig || {
        realtimeVoice: { enabled: false, baseUrl: '', model: 'gpt-4o-realtime-preview', voice: 'alloy' },
        stt: { enabled: false, provider: 'openai', baseUrl: '', model: 'whisper-1', language: 'auto' },
        tts: { enabled: false, provider: 'openai', baseUrl: '', model: 'tts-1', voice: 'alloy', speed: 1.0 },
        imageGen: { enabled: false, provider: 'openai', baseUrl: '', model: 'gpt-image-1' },
        webSearch: { enabled: false, provider: 'tavily', maxResults: 5 }
      };
    }
    state.mediaTestResults = state.mediaTestResults || {};
  }

  function renderMediaTestBadge(kind) {
    var r = state.mediaTestResults && state.mediaTestResults[kind];
    if (!r) return '<span class="inline-test-result" id="mediaTestRes_' + esc(kind) + '"></span>';
    if (r.testing) {
      return '<span class="inline-test-result badge" id="mediaTestRes_' + esc(kind) + '">' + esc(t('测试中...', 'Testing...')) + '</span>';
    }
    if (r.ok) {
      return '<span class="inline-test-result badge badge-success" id="mediaTestRes_' + esc(kind) + '">' + esc(t('连通正常', 'OK') + (r.latencyMs != null ? (' · ' + r.latencyMs + 'ms') : '')) + '</span>';
    }
    return '<span class="inline-test-result badge badge-danger" id="mediaTestRes_' + esc(kind) + '" title="' + esc(r.error || r.message || '') + '">' + esc(t('失败: ', 'Failed: ') + String(r.error || r.message || 'Error').slice(0, 48)) + '</span>';
  }

  function renderMediaPage() {
    var mc = state.mediaConfig || {};
    var rv = mc.realtimeVoice || {};
    var stt = mc.stt || {};
    var tts = mc.tts || {};
    var img = mc.imageGen || {};
    var ws = mc.webSearch || {};
    var keyPh = function (sec, fallback) {
      if (sec && sec.oauthAccountId) return t('由 OAuth 账号自动托管', 'Managed by linked OAuth account');
      return hasMediaKeyConfigured(sec) ? t('已配置（留空保持不变）', 'Configured (leave blank to keep)') : fallback;
    };
    var boundBadge = function (sec) {
      if (!sec || !sec.providerId) return '';
      return ' <span class="mq-prov-bound-pill">' + esc(t('已接入: ', 'Linked: ') + (sec.providerName || sec.providerId) + (sec.oauthAccountId ? ' · OAuth' : '')) + '</span>';
    };

    return (
      '<section data-page="media">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + esc(t('语音与媒体', 'Voice & Media')) + '</h1><p class="page-sub">' + esc(t('5 项独立配置实时语音、STT 识别、TTS 合成、图像生成与联网搜索，支持逐项测试连通', 'Independently configure Realtime Voice, STT, TTS, Image Generation & Web Search with per-card connectivity tests')) + '</p></div>' +
      '<button type="button" class="btn" id="saveMediaBtn">' + esc(t('保存配置', 'Save Settings')) + '</button>' +
      '</div>' +

      '<div class="grid-2">' +
      '<div class="card">' +
      '<div class="row" style="margin-bottom:14px"><strong>' + esc(t('1. 实时语音 (Realtime Voice)', '1. Realtime Voice')) + '</strong>' + boundBadge(rv) + '<span class="spacer"></span>' + switchHtml('mcRvEnabled', Boolean(rv.enabled)) + '</div>' +
      '<div class="field-group"><label class="field-label">' + esc(t('WebSocket / API 地址', 'Base / WS URL')) + '</label><input class="input mono" id="mcRvUrl" value="' + esc(rv.baseUrl || rv.url || rv.websocketUrl || '') + '" placeholder="wss://api.openai.com/v1/realtime" /></div>' +
      '<div class="field-group"><label class="field-label">API Key</label><input class="input" id="mcRvKey" type="password" value="" autocomplete="new-password" placeholder="' + esc(keyPh(rv, 'sk-...')) + '" /></div>' +
      '<div class="row"><div class="field-group" style="flex:1"><label class="field-label">' + esc(t('模型', 'Model')) + '</label><input class="input mono" id="mcRvModel" value="' + esc(rv.model || 'gpt-4o-realtime-preview') + '" /></div><div class="field-group" style="width:130px"><label class="field-label">' + esc(t('音色', 'Voice')) + '</label><input class="input" id="mcRvVoice" value="' + esc(rv.voice || 'alloy') + '" /></div></div>' +
      '<div class="row" style="justify-content:space-between;margin-top:4px">' + renderMediaTestBadge('realtimeVoice') + '<button type="button" class="btn btn-secondary btn-xs" data-test-media="realtimeVoice">' + esc(t('测试连通', 'Test Connection')) + '</button></div>' +
      '</div>' +

      '<div class="card">' +
      '<div class="row" style="margin-bottom:14px"><strong>' + esc(t('2. 语音识别 (STT)', '2. Speech-to-Text (STT)')) + '</strong>' + boundBadge(stt) + '<span class="spacer"></span>' + switchHtml('mcSttEnabled', Boolean(stt.enabled !== false)) + '</div>' +
      '<div class="row"><div class="field-group" style="width:150px"><label class="field-label">' + esc(t('服务商', 'Provider')) + '</label><select class="select" id="mcSttProvider">' +
      ['host-native', 'openai', 'openai-codex', 'groq', 'deepgram', 'custom'].map(function (p) { return '<option value="' + p + '"' + ((stt.provider || 'host-native') === p ? ' selected' : '') + '>' + p + '</option>'; }).join('') +
      '</select></div><div class="field-group" style="flex:1"><label class="field-label">' + esc(t('接口地址', 'Base URL')) + '</label><input class="input mono" id="mcSttUrl" value="' + esc(stt.baseUrl || stt.endpoint || '') + '" placeholder="https://api.openai.com/v1" /></div></div>' +
      '<div class="field-group"><label class="field-label">API Key</label><input class="input" id="mcSttKey" type="password" value="" autocomplete="new-password" placeholder="' + esc(keyPh(stt, 'sk-...')) + '" /></div>' +
      '<div class="row"><div class="field-group" style="flex:1"><label class="field-label">' + esc(t('模型', 'Model')) + '</label><input class="input mono" id="mcSttModel" value="' + esc(stt.model || 'whisper-1') + '" /></div><div class="field-group" style="width:130px"><label class="field-label">' + esc(t('识别语言', 'Language')) + '</label><input class="input" id="mcSttLang" value="' + esc(stt.language || 'auto') + '" placeholder="auto / zh / en" /></div></div>' +
      '<div class="row" style="justify-content:space-between;margin-top:4px">' + renderMediaTestBadge('stt') + '<button type="button" class="btn btn-secondary btn-xs" data-test-media="stt">' + esc(t('测试连通', 'Test Connection')) + '</button></div>' +
      '</div>' +

      '<div class="card">' +
      '<div class="row" style="margin-bottom:14px"><strong>' + esc(t('3. 语音合成 (TTS)', '3. Text-to-Speech (TTS)')) + '</strong>' + boundBadge(tts) + '<span class="spacer"></span>' + switchHtml('mcTtsEnabled', Boolean(tts.enabled !== false)) + '</div>' +
      '<div class="row"><div class="field-group" style="width:150px"><label class="field-label">' + esc(t('服务商', 'Provider')) + '</label><select class="select" id="mcTtsProvider">' +
      ['host-native', 'openai', 'openai-codex', 'elevenlabs', 'edge', 'custom'].map(function (p) { return '<option value="' + p + '"' + ((tts.provider || 'host-native') === p ? ' selected' : '') + '>' + p + '</option>'; }).join('') +
      '</select></div><div class="field-group" style="flex:1"><label class="field-label">' + esc(t('接口地址', 'Base URL')) + '</label><input class="input mono" id="mcTtsUrl" value="' + esc(tts.baseUrl || tts.endpoint || '') + '" placeholder="https://api.openai.com/v1" /></div></div>' +
      '<div class="field-group"><label class="field-label">API Key</label><input class="input" id="mcTtsKey" type="password" value="" autocomplete="new-password" placeholder="' + esc(keyPh(tts, 'sk-...')) + '" /></div>' +
      '<div class="row"><div class="field-group" style="flex:1"><label class="field-label">' + esc(t('模型', 'Model')) + '</label><input class="input mono" id="mcTtsModel" value="' + esc(tts.model || 'tts-1') + '" /></div><div class="field-group" style="width:110px"><label class="field-label">' + esc(t('音色', 'Voice')) + '</label><input class="input" id="mcTtsVoice" value="' + esc(tts.voice || 'alloy') + '" /></div><div class="field-group" style="width:88px"><label class="field-label">' + esc(t('语速', 'Speed')) + '</label><input class="input" id="mcTtsSpeed" type="number" step="0.1" min="0.5" max="2.5" value="' + esc(String(tts.speed != null ? tts.speed : 1.0)) + '" /></div></div>' +
      '<div class="row" style="justify-content:space-between;margin-top:4px">' + renderMediaTestBadge('tts') + '<button type="button" class="btn btn-secondary btn-xs" data-test-media="tts">' + esc(t('测试连通', 'Test Connection')) + '</button></div>' +
      '</div>' +

      '<div class="card">' +
      '<div class="row" style="margin-bottom:14px"><strong>' + esc(t('4. 图像生成 (Image Gen)', '4. Image Generation')) + '</strong>' + boundBadge(img) + '<span class="spacer"></span>' + switchHtml('mcImgEnabled', Boolean(img.enabled)) + '</div>' +
      '<div class="row"><div class="field-group" style="width:150px"><label class="field-label">' + esc(t('服务商', 'Provider')) + '</label><select class="select" id="mcImgProvider">' +
      ['openai', 'openai-codex', 'demo', 'fal', 'replicate', 'custom'].map(function (p) { return '<option value="' + p + '"' + ((img.provider || 'openai') === p ? ' selected' : '') + '>' + p + '</option>'; }).join('') +
      '</select></div><div class="field-group" style="flex:1"><label class="field-label">' + esc(t('接口地址', 'Base URL')) + '</label><input class="input mono" id="mcImgUrl" value="' + esc(img.baseUrl || '') + '" placeholder="https://api.openai.com/v1" /></div></div>' +
      '<div class="field-group"><label class="field-label">API Key</label><input class="input" id="mcImgKey" type="password" value="" autocomplete="new-password" placeholder="' + esc(keyPh(img, 'sk-...')) + '" /></div>' +
      '<div class="field-group"><label class="field-label">' + esc(t('模型', 'Model')) + '</label><input class="input mono" id="mcImgModel" value="' + esc(img.model || 'gpt-image-1') + '" /></div>' +
      '<div class="row" style="justify-content:space-between;margin-top:4px">' + renderMediaTestBadge('imageGen') + '<button type="button" class="btn btn-secondary btn-xs" data-test-media="imageGen">' + esc(t('测试连通', 'Test Connection')) + '</button></div>' +
      '</div>' +

      '<div class="card">' +
      '<div class="row" style="margin-bottom:14px"><strong>' + esc(t('5. 联网搜索 (Web Search)', '5. Web Search')) + '</strong><span class="spacer"></span>' + switchHtml('mcWsEnabled', Boolean(ws.enabled)) + '</div>' +
      '<div class="field-group"><label class="field-label">' + esc(t('搜索引擎', 'Provider')) + '</label>' +
      '<select class="select" id="mcWsProvider">' +
      ['tavily', 'brave', 'serper', 'duckduckgo'].map(function (p) {
        return '<option value="' + p + '"' + ((ws.provider || 'tavily') === p ? ' selected' : '') + '>' + p + '</option>';
      }).join('') +
      '</select></div>' +
      '<div class="field-group"><label class="field-label">API Key</label><input class="input" id="mcWsKey" type="password" value="" autocomplete="new-password" placeholder="' + esc(keyPh(ws, 'tvly-...')) + '" /></div>' +
      '<div class="field-group"><label class="field-label">' + esc(t('最大返回条数', 'Max Results')) + '</label><input class="input" id="mcWsMax" type="number" min="1" max="20" value="' + esc(String(ws.maxResults || 5)) + '" /></div>' +
      '<div class="row" style="justify-content:space-between;margin-top:4px">' + renderMediaTestBadge('webSearch') + '<button type="button" class="btn btn-secondary btn-xs" data-test-media="webSearch">' + esc(t('测试连通', 'Test Connection')) + '</button></div>' +
      '</div>' +
      '</div>' +
      '</section>'
    );
  }

  function collectMediaPayloadFromDom() {
    var val = function (id) { var el = document.getElementById(id); return el ? el.value.trim() : ''; };
    var chk = function (id) { var el = document.getElementById(id); return Boolean(el && el.checked); };
    var payload = {
      realtimeVoice: {
        enabled: chk('mcRvEnabled'),
        baseUrl: val('mcRvUrl'),
        model: val('mcRvModel'),
        voice: val('mcRvVoice')
      },
      stt: {
        enabled: chk('mcSttEnabled'),
        provider: val('mcSttProvider'),
        baseUrl: val('mcSttUrl'),
        endpoint: val('mcSttUrl'),
        model: val('mcSttModel'),
        language: val('mcSttLang')
      },
      tts: {
        enabled: chk('mcTtsEnabled'),
        provider: val('mcTtsProvider'),
        baseUrl: val('mcTtsUrl'),
        endpoint: val('mcTtsUrl'),
        model: val('mcTtsModel'),
        voice: val('mcTtsVoice'),
        speed: Number(val('mcTtsSpeed') || 1.0)
      },
      imageGen: {
        enabled: chk('mcImgEnabled'),
        provider: val('mcImgProvider'),
        baseUrl: val('mcImgUrl'),
        model: val('mcImgModel')
      },
      webSearch: {
        enabled: chk('mcWsEnabled'),
        provider: val('mcWsProvider'),
        maxResults: Number(val('mcWsMax') || 5)
      }
    };
    if (val('mcRvKey')) payload.realtimeVoice.apiKey = val('mcRvKey');
    if (val('mcSttKey')) payload.stt.apiKey = val('mcSttKey');
    if (val('mcTtsKey')) payload.tts.apiKey = val('mcTtsKey');
    if (val('mcImgKey')) payload.imageGen.apiKey = val('mcImgKey');
    if (val('mcWsKey')) payload.webSearch.apiKey = val('mcWsKey');
    return payload;
  }

  function bindMediaEvents() {
    var saveMedia = document.getElementById('saveMediaBtn');
    if (saveMedia) saveMedia.onclick = async function () {
      var payload = collectMediaPayloadFromDom();
      try {
        var resp = await api('/media-config', { method: 'PUT', body: JSON.stringify(payload) });
        state.mediaConfig = (resp && resp.config && typeof resp.config === 'object') ? resp.config : (resp || payload);
        toast(t('语音与媒体配置已保存', 'Media settings saved'), 'success');
        render();
      } catch (e) {
        try {
          await api('/tenant-settings', { method: 'PUT', body: JSON.stringify({ mediaConfig: payload }) });
          toast(t('配置已保存', 'Saved'), 'success');
        } catch (err2) {
          toast(err2.message || e.message, 'danger');
        }
      }
    };

    var testBtns = document.querySelectorAll('[data-test-media]');
    for (var i = 0; i < testBtns.length; i++) {
      testBtns[i].onclick = async function () {
        var kind = this.getAttribute('data-test-media');
        var btn = this;
        var allPayload = collectMediaPayloadFromDom();
        state.mediaTestResults = state.mediaTestResults || {};
        state.mediaTestResults[kind] = { testing: true };
        var resEl = document.getElementById('mediaTestRes_' + kind);
        if (resEl) {
          resEl.className = 'inline-test-result badge';
          resEl.textContent = t('测试中...', 'Testing...');
        }
        btn.disabled = true;
        try {
          var res = await api('/media-config/test', {
            method: 'POST',
            body: JSON.stringify({ kind: kind, service: kind, config: allPayload[kind] || {} })
          });
          var ok = Boolean(res && res.ok !== false);
          state.mediaTestResults[kind] = { ok: ok, latencyMs: res && res.latencyMs, error: res && (res.error || res.message) };
        } catch (err) {
          state.mediaTestResults[kind] = { ok: false, error: (err && err.message) || 'Error' };
        } finally {
          btn.disabled = false;
          var r2 = state.mediaTestResults[kind];
          var el2 = document.getElementById('mediaTestRes_' + kind);
          if (el2) {
            if (r2.ok) {
              el2.className = 'inline-test-result badge badge-success';
              el2.textContent = t('连通正常', 'OK') + (r2.latencyMs != null ? (' · ' + r2.latencyMs + 'ms') : '');
            } else {
              el2.className = 'inline-test-result badge badge-danger';
              el2.textContent = t('失败: ', 'Failed: ') + String(r2.error || 'Error').slice(0, 48);
              el2.title = String(r2.error || '');
            }
          }
        }
      };
    }
  }

  /* ========================== 4. CONNECTORS, PLUGINS, SKILLS & AUTOMATIONS ========================== */
  async function loadConnectors() {
    var tasks = [
      api('/connectors').catch(function () { return localApi('/connectors').catch(function () { return { connectors: [] }; }); }),
      api('/connectors/catalog').catch(function () { return localApi('/connectors/catalog').catch(function () { return { catalog: [] }; }); }),
      localApi('/computers').catch(function () { return api('/boxes').catch(function () { return { computers: [] }; }); }),
      loadPlugins().catch(function () {}),
      loadSkillsAndAutomations().catch(function () {})
    ];
    var res = await Promise.all(tasks);
    state.connectors = res[0].connectors || res[0].items || [];
    var srvCatalog = res[1].catalog || res[1].items || [];
    if (srvCatalog.length > 0) {
      var byId = {};
      BUILTIN_CONNECTOR_CATALOG.forEach(function (c) { byId[c.id] = c; });
      srvCatalog.forEach(function (c) { byId[c.id] = Object.assign({}, byId[c.id] || {}, c); });
      state.connectorCatalog = Object.keys(byId).map(function (k) { return byId[k]; });
    }
    state.computers = res[2].computers || res[2].boxes || [];
  }

  async function loadPlugins() {
    var res = await Promise.all([
      api('/plugins').catch(function () { return { plugins: [] }; }),
      api('/plugins/marketplace').catch(function () { return { items: [] }; })
    ]);
    state.plugins = (res[0].plugins || []).filter(function (p) { return !isMcpConnectorDuplicate(p.id); });
    state.pluginCatalog = (res[1].items || []).filter(function (p) { return !isMcpConnectorDuplicate(p.id); });
  }

  async function loadSkillsAndAutomations() {
    var res = await Promise.all([
      api('/skills').catch(function () { return { skills: [] }; }),
      api('/automations').catch(function () { return { automations: [] }; })
    ]);
    state.skills = res[0].skills || res[0].items || [];
    state.automations = res[1].automations || res[1].items || [];
  }

  function renderConnectorsGridHtml() {
    var installedById = {};
    var customInstalled = [];
    (state.connectors || []).forEach(function (c) {
      var key = c.catalogId || c.id;
      installedById[key] = c;
      installedById[c.id] = c;
      var inCatalog = (state.connectorCatalog || []).some(function (cat) { return cat.id === key || cat.id === c.id; });
      if (!inCatalog) customInstalled.push(c);
    });

    var q = (state.connectorSearch || '').trim().toLowerCase();
    var allItems = (state.connectorCatalog || []).concat(customInstalled.map(function (c) {
      return { id: c.id, name: c.name, nameZh: c.name, category: c.category || 'custom', transport: c.kind || 'mcp-http', description: c.url || c.command || 'Custom MCP connector', descriptionZh: c.url || c.command || '自定义 MCP 连接器', tools: c.tools || [] };
    }));

    var filtered = allItems.filter(function (item) {
      if (item.id === 'cua-driver') return false;
      if (state.connectorCategory && state.connectorCategory !== 'all' && (item.category || 'custom') !== state.connectorCategory) return false;
      if (q) {
        var hay = (item.id + ' ' + item.name + ' ' + (item.nameZh || '') + ' ' + (item.description || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    var cardsHtml = filtered.map(function (item) {
      var inst = installedById[item.id];
      var enabled = inst ? Boolean(inst.enabled) : false;
      var disabledTools = (inst && inst.disabledTools) || [];
      var tools = (inst && inst.tools && inst.tools.length > 0) ? inst.tools : (item.tools || []);
      var statusBadge = inst
        ? (inst.status === 'connected' || enabled
            ? '<span class="badge badge-success">' + esc(t('已启用', 'Active')) + '</span>'
            : '<span class="badge">' + esc(t('已安装', 'Installed')) + '</span>')
        : '<span class="badge">' + esc(item.transport || 'mcp') + '</span>';

      var chipsHtml = tools.map(function (tl) {
        var tName = typeof tl === 'string' ? tl : tl.name;
        var isDis = disabledTools.indexOf(tName) >= 0;
        return '<button type="button" class="tool-chip' + (isDis ? ' disabled' : '') + '" data-toggle-tool="' + esc(inst ? inst.id : item.id) + '" data-tool-name="' + esc(tName) + '">' + esc(tName) + '</button>';
      }).join('');

      return (
        '<div class="connector-card">' +
        '<div class="row" style="justify-content:space-between;flex-wrap:nowrap;align-items:flex-start;gap:10px">' +
        '<div class="row" style="gap:10px;min-width:0;flex:1;align-items:flex-start;flex-wrap:nowrap">' +
        renderBrandLogoTile(item.id, item.name, 'sm') +
        '<div style="min-width:0;flex:1">' +
        '<div class="row" style="gap:6px"><strong>' + esc(t(item.nameZh || item.name, item.name)) + '</strong>' + statusBadge + '</div>' +
        '<div style="font-size:12px;color:var(--text-secondary);margin-top:3px">' + esc(t(item.descriptionZh || item.description || '', item.description || '')) + '</div>' +
        '</div>' +
        '</div>' +
        switchHtml('', enabled, 'data-conn-toggle="' + esc(item.id) + '"') +
        '</div>' +
        (chipsHtml ? '<div class="tool-chips">' + chipsHtml + '</div>' : '') +
        '<div class="row" style="margin-top:auto;padding-top:4px;gap:6px">' +
        '<button type="button" class="btn btn-secondary btn-xs" data-conn-test="' + esc(inst ? inst.id : item.id) + '">' + esc(t('测试', 'Test')) + '</button>' +
        '<button type="button" class="btn btn-secondary btn-xs" data-conn-cfg="' + esc(item.id) + '">' + esc(item.authType === 'oauth' || item.kind === 'oauth' ? t('授权', 'Auth') : t('配置', 'Config')) + '</button>' +
        (inst && (item.category === 'custom' || !BUILTIN_CONNECTOR_CATALOG.some(function (b) { return b.id === item.id; }))
          ? '<button type="button" class="btn btn-danger btn-xs" data-conn-del="' + esc(inst.id) + '">' + esc(t('删除', 'Delete')) + '</button>'
          : '') +
        '</div>' +
        '</div>'
      );
    }).join('');

    return cardsHtml || '<div class="card" style="grid-column:1/-1;color:var(--text-muted)">' + esc(t('没有匹配的连接器', 'No matching connectors')) + '</div>';
  }

  function renderPluginsMarketGridHtml() {
    var catalog = (state.pluginCatalog || []).filter(function (p) { return !isMcpConnectorDuplicate(p.id); });
    var q = (state.pluginSearch || '').trim().toLowerCase();
    var filteredMarket = catalog.filter(function (item) {
      if (state.pluginCategory && state.pluginCategory !== 'all' && item.category !== state.pluginCategory) return false;
      if (q) {
        var nm = typeof item.name === 'object' ? (item.name.zh + ' ' + item.name.en) : String(item.name || '');
        var ds = typeof item.description === 'object' ? (item.description.zh + ' ' + item.description.en) : String(item.description || '');
        if ((item.id + ' ' + nm + ' ' + ds).toLowerCase().indexOf(q) === -1) return false;
      }
      return true;
    });

    var marketHtml = filteredMarket.map(function (item) {
      var nm = typeof item.name === 'object' ? t(item.name.zh || item.name.en, item.name.en || item.name.zh) : String(item.name || item.id);
      var ds = typeof item.description === 'object' ? t(item.description.zh || item.description.en, item.description.en || item.description.zh) : String(item.description || '');
      var slotChips = (item.slots || []).map(function (s) { return '<span class="tool-chip">' + esc(s) + '</span>'; }).join('');
      return (
        '<div class="connector-card">' +
        '<div class="row" style="gap:10px;align-items:flex-start;flex-wrap:nowrap">' +
        renderBrandLogoTile(item.id, nm, 'sm') +
        '<div style="min-width:0;flex:1">' +
        '<div class="row" style="gap:6px"><strong>' + esc(nm) + '</strong><span class="badge">' + esc(item.category || 'ui') + '</span>' + (item.installed ? '<span class="badge badge-success">' + esc(t('已安装', 'Installed')) + '</span>' : '') + '</div>' +
        '<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">v' + esc(item.version || '1.0.0') + ' · ' + esc(item.author || 'RokBot') + '</div>' +
        '</div>' +
        '</div>' +
        '<div style="font-size:12.5px;color:var(--text-secondary)">' + esc(ds) + '</div>' +
        (slotChips ? '<div class="tool-chips">' + slotChips + '</div>' : '') +
        '<div class="row" style="margin-top:auto;padding-top:4px;justify-content:flex-end">' +
        (item.installed
          ? '<span style="font-size:12px;color:var(--text-muted)">' + esc(t('已安装', 'Installed')) + '</span>'
          : '<button type="button" class="btn btn-secondary btn-xs" data-plugin-install="' + esc(item.id) + '">' + esc(t('安装', 'Install')) + '</button>') +
        '</div>' +
        '</div>'
      );
    }).join('');

    return marketHtml || '<div class="card" style="grid-column:1/-1;color:var(--text-muted)">' + esc(t('没有匹配的插件', 'No matching plugins')) + '</div>';
  }

  function renderPluginsInnerHtml() {
    var installed = (state.plugins || []).filter(function (p) { return !isMcpConnectorDuplicate(p.id); });
    var cats = (typeof PLUGIN_CATEGORIES !== 'undefined' && PLUGIN_CATEGORIES) ? PLUGIN_CATEGORIES : [
      { id: 'all', zh: '全部', en: 'All' },
      { id: 'ui', zh: 'UI 槽位与主题', en: 'UI & Themes' },
      { id: 'productivity', zh: '效率工具', en: 'Productivity' },
      { id: 'development', zh: '研发扩展', en: 'Development' },
      { id: 'automation', zh: '自动化', en: 'Automation' },
      { id: 'ai', zh: 'AI 能力', en: 'AI' }
    ];
    var catPills = cats.map(function (c) {
      return '<button type="button" class="pill-btn' + ((state.pluginCategory || 'all') === c.id ? ' active' : '') + '" data-plugin-cat="' + esc(c.id) + '">' + esc(t(c.zh, c.en)) + '</button>';
    }).join('');

    var installedHtml = installed.map(function (p) {
      var caps = (p.capabilities || []).map(function (c) { return '<span class="badge">' + esc(c) + '</span>'; }).join('');
      return (
        '<div class="list-row">' +
        '<div class="row" style="gap:12px;min-width:0;flex:1">' +
        renderBrandLogoTile(p.id, p.name, 'sm') +
        '<div style="min-width:0;flex:1">' +
        '<div class="row" style="gap:6px"><strong>' + esc(p.name) + '</strong><span class="badge">v' + esc(p.version || '1.0.0') + '</span><span class="badge badge-info">' + esc(p.source || 'marketplace') + '</span>' + caps + '</div>' +
        '<div style="font-size:12px;color:var(--text-secondary);margin-top:3px">' + esc(p.description || '') + '</div>' +
        '</div>' +
        '</div>' +
        '<div class="row" style="gap:8px">' +
        switchHtml('', Boolean(p.enabled), 'data-plugin-toggle="' + esc(p.id) + '"') +
        (p.removable !== false ? '<button type="button" class="btn btn-danger btn-sm" data-plugin-uninstall="' + esc(p.id) + '">' + esc(t('卸载', 'Uninstall')) + '</button>' : '') +
        '</div>' +
        '</div>'
      );
    }).join('');

    return (
      '<div data-page="plugins">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:10px">' +
      '<span class="section-title">' + esc(t('已安装插件', 'Installed Plugins')) + '</span>' +
      '<button type="button" class="btn btn-sm" id="installCustomPluginBtn">+ ' + esc(t('导入插件 JSON', 'Import JSON')) + '</button>' +
      '</div>' +
      '<div class="card-flush" style="margin-bottom:18px">' +
      (installedHtml || '<div class="list-row" style="color:var(--text-muted)">' + esc(t('暂无已安装扩展插件', 'No plugins installed yet')) + '</div>') +
      '</div>' +
      '<div class="section-head" style="margin-top:8px"><span class="section-title">' + esc(t('插件市场 (Plugins Marketplace)', 'Plugins Marketplace')) + '</span></div>' +
      '<div class="row" style="margin-bottom:14px;gap:10px">' +
      '<input class="input" id="pluginSearchInput" style="max-width:260px" placeholder="' + esc(t('搜索插件与 UI 扩展...', 'Search plugins...')) + '" value="' + esc(state.pluginSearch || '') + '" />' +
      '<div class="row" style="gap:6px;flex:1">' + catPills + '</div>' +
      '</div>' +
      '<div class="connector-grid" id="pluginsMarketWrap">' + renderPluginsMarketGridHtml() + '</div>' +
      '</div>'
    );
  }

  function renderSkillsAndAutomationsHtml() {
    var skills = state.skills || [];
    var automations = state.automations || [];

    var skillRows = skills.map(function (s) {
      return (
        '<tr>' +
        '<td><strong>' + esc(s.name || s.id) + '</strong><div class="mono" style="font-size:11px;color:var(--text-muted)">' + esc(s.id) + '</div></td>' +
        '<td style="font-size:12.5px;color:var(--text-secondary)">' + esc(s.description || '-') + '</td>' +
        '<td>' + switchHtml('', s.enabled !== false, 'data-skill-toggle="' + esc(s.id) + '"') + '</td>' +
        '<td><button type="button" class="btn btn-danger btn-xs" data-skill-del="' + esc(s.id) + '">' + esc(t('删除', 'Delete')) + '</button></td>' +
        '</tr>'
      );
    }).join('');

    var autoRows = automations.map(function (a) {
      return (
        '<tr>' +
        '<td><strong>' + esc(a.name || a.title || a.id) + '</strong><div class="mono" style="font-size:11px;color:var(--text-muted)">' + esc(a.agentId || a.agent_id || '-') + '</div></td>' +
        '<td class="mono" style="font-size:12px">' + esc(a.schedule || a.cron || a.rrule || '-') + '</td>' +
        '<td>' + switchHtml('', Boolean(a.enabled !== false && a.status !== 'paused'), 'data-auto-toggle="' + esc(a.id) + '"') + '</td>' +
        '<td style="font-size:12px">' + esc(a.lastRunAtMs ? fmtTime(a.lastRunAtMs) : '-') + '</td>' +
        '<td class="row" style="gap:6px">' +
        '<button type="button" class="btn btn-secondary btn-xs" data-auto-run="' + esc(a.id) + '">' + esc(t('立即运行', 'Run Now')) + '</button>' +
        '<button type="button" class="btn btn-danger btn-xs" data-auto-del="' + esc(a.id) + '">' + esc(t('删除', 'Delete')) + '</button>' +
        '</td>' +
        '</tr>'
      );
    }).join('');

    return (
      '<div class="card-flush" style="margin-bottom:16px">' +
      '<div class="row" style="padding:12px 16px;border-bottom:1px solid var(--border-subtle);justify-content:space-between">' +
      '<strong style="font-size:14px">' + esc(t('技能库 (Skills)', 'Skills')) + ' <span class="badge">' + skills.length + '</span></strong>' +
      '<button type="button" class="btn btn-sm" id="addSkillBtn">+ ' + esc(t('新建技能', 'New Skill')) + '</button>' +
      '</div>' +
      '<div class="table-wrap"><table><thead><tr><th>' + esc(t('名称', 'Name')) + '</th><th>' + esc(t('描述', 'Description')) + '</th><th>' + esc(t('启用', 'Enabled')) + '</th><th></th></tr></thead><tbody>' +
      (skillRows || '<tr><td colspan="4" style="color:var(--text-muted);text-align:center;padding:20px">' + esc(t('暂无自定义技能', 'No skills configured yet')) + '</td></tr>') +
      '</tbody></table></div>' +
      '</div>' +

      '<div class="card-flush">' +
      '<div class="row" style="padding:12px 16px;border-bottom:1px solid var(--border-subtle);justify-content:space-between">' +
      '<strong style="font-size:14px">' + esc(t('定时任务 (Automations)', 'Automations')) + ' <span class="badge">' + automations.length + '</span></strong>' +
      '<button type="button" class="btn btn-sm" id="addAutomationBtn">+ ' + esc(t('新建定时任务', 'New Automation')) + '</button>' +
      '</div>' +
      '<div class="table-wrap"><table><thead><tr><th>' + esc(t('任务 / Bot', 'Name / Bot')) + '</th><th>' + esc(t('周期', 'Schedule')) + '</th><th>' + esc(t('启用', 'Enabled')) + '</th><th>' + esc(t('上次执行', 'Last Run')) + '</th><th></th></tr></thead><tbody>' +
      (autoRows || '<tr><td colspan="5" style="color:var(--text-muted);text-align:center;padding:20px">' + esc(t('暂无定时任务', 'No automations configured yet')) + '</td></tr>') +
      '</tbody></table></div>' +
      '</div>'
    );
  }

  function renderConnectorsPage() {
    if (!state.extSubTab) state.extSubTab = 'connectors';
    var installedById = {};
    (state.connectors || []).forEach(function (c) {
      installedById[c.catalogId || c.id] = c;
      installedById[c.id] = c;
    });
    var cuaConn = installedById['cua-driver'];
    var cuaEnabled = cuaConn ? cuaConn.enabled !== false : true;
    var computers = state.computers || [];

    var filterPills = CATEGORY_LABELS.map(function (cat) {
      return '<button type="button" class="pill-btn' + ((state.connectorCategory || 'all') === cat.id ? ' active' : '') + '" data-conn-cat="' + esc(cat.id) + '">' + esc(t(cat.zh, cat.en)) + '</button>';
    }).join('');

    var subTabsHtml =
      '<div class="subtab-bar">' +
      '<button type="button" class="subtab-btn' + (state.extSubTab === 'connectors' ? ' active' : '') + '" data-ext-subtab="connectors">' + esc(t('连接器与 MCP', 'Connectors & MCP')) + '<span class="subtab-count">' + (state.connectors || []).length + '</span></button>' +
      '<button type="button" class="subtab-btn' + (state.extSubTab === 'plugins' ? ' active' : '') + '" data-ext-subtab="plugins">' + esc(t('UI 插件扩展平台', 'Plugins Platform')) + '<span class="subtab-count">' + (state.plugins || []).length + '</span></button>' +
      '<button type="button" class="subtab-btn' + (state.extSubTab === 'skills' ? ' active' : '') + '" data-ext-subtab="skills">' + esc(t('技能与定时任务', 'Skills & Automations')) + '<span class="subtab-count">' + ((state.skills || []).length + (state.automations || []).length) + '</span></button>' +
      '</div>';

    var bodyHtml = '';
    if (state.extSubTab === 'plugins') {
      bodyHtml = renderPluginsInnerHtml();
    } else if (state.extSubTab === 'skills') {
      bodyHtml = renderSkillsAndAutomationsHtml();
    } else {
      bodyHtml =
        '<div class="cua-featured" data-connector="cua-driver">' +
        '<div class="row" style="justify-content:space-between;align-items:flex-start">' +
        '<div class="row" style="gap:14px;align-items:flex-start">' +
        renderBrandLogoTile('cua-driver', 'CUA', 'lg') +
        '<div>' +
        '<div class="row" style="gap:8px">' +
        '<strong style="font-size:16px">' + esc(t('CUA 图形驱动 (cua-driver)', 'CUA GUI Driver (cua-driver)')) + '</strong>' +
        '<span class="badge ' + (cuaEnabled ? 'badge-success' : '') + '">' + esc(cuaEnabled ? t('已启用', 'Enabled') : t('已暂停', 'Paused')) + '</span>' +
        '<span class="badge badge-info">' + computers.length + esc(t(' 台在线桌面', ' Desktop(s)')) + '</span>' +
        '</div>' +
        '<p style="margin:6px 0 10px;font-size:13px;color:var(--text-secondary)">' +
        esc(t('原生跨平台桌面视觉与键鼠驱动，支持屏幕截图、UI 树识别、点击输入、快捷键与窗口管理。', 'Native desktop vision & input driver supporting screenshots, UI tree inspection, clicks, hotkeys & window control.')) +
        '</p>' +
        '<div class="tool-chips">' +
        ['cua_displays', 'cua_list_windows', 'cua_screenshot', 'cua_click', 'cua_type_text', 'cua_hotkey', 'cua_scroll'].map(function (fn) {
          return '<span class="tool-chip">' + esc(fn) + '</span>';
        }).join('') +
        '</div>' +
        '</div>' +
        '</div>' +
        '<div class="row" style="gap:8px">' +
        switchHtml('cuaDriverSwitch', cuaEnabled) +
        '<button type="button" class="btn btn-secondary btn-xs" id="testCuaBtn">' + esc(t('测试', 'Test')) + '</button>' +
        '</div>' +
        '</div>' +
        '</div>' +

        '<div class="row" style="margin-bottom:14px;gap:10px">' +
        '<input class="input" id="connSearchInput" style="max-width:260px" placeholder="' + esc(t('搜索连接器或工具...', 'Search connectors...')) + '" value="' + esc(state.connectorSearch || '') + '" />' +
        '<div class="row" style="gap:6px;flex:1">' + filterPills + '</div>' +
        '</div>' +

        '<div class="connector-grid" id="connectorsGridWrap">' + renderConnectorsGridHtml() + '</div>';
    }

    return (
      '<section data-page="connectors">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + esc(t('扩展与工具', 'Extensions & Tools')) + '</h1><p class="page-sub">' + esc(t('统一管理外部连接器/MCP、桌面 CUA 驱动、UI 插件扩展平台、技能库与定时任务', 'Manage Connectors/MCP, Desktop CUA, UI Plugins Platform, Skills & Automations')) + '</p></div>' +
      '<div class="row">' +
      '<button type="button" class="btn btn-secondary btn-sm" id="importRokAppBtn">' + esc(t('导入', 'Import')) + '</button>' +
      '<button type="button" class="btn btn-sm" id="addCustomMcpBtn">+ MCP</button>' +
      '</div>' +
      '</div>' +
      subTabsHtml +
      bodyHtml +
      '</section>'
    );
  }

  function renderPluginsPage() {
    return (
      '<section data-page="plugins">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + esc(t('插件扩展平台 (Plugins & UI Slots)', 'Plugins & UI Extensions')) + '</h1><p class="page-sub">' + esc(t('支持声明式 UI 槽位、主题 Token、斜杠命令与自定义插件 JSON 安装', 'Declarative UI slots, theme tokens, slash commands & custom plugin JSON installer')) + '</p></div>' +
      '<div class="row">' +
      '<button type="button" class="btn btn-secondary btn-sm" id="pluginsGoConnectorsBtn">' + esc(t('连接器', 'Connectors')) + '</button>' +
      '</div>' +
      '</div>' +
      renderPluginsInnerHtml() +
      '</section>'
    );
  }

  function bindConnectorGridItemEvents() {
    var toggles = document.querySelectorAll('[data-conn-toggle]');
    for (var tg = 0; tg < toggles.length; tg++) {
      toggles[tg].onchange = async function () {
        var cid = this.getAttribute('data-conn-toggle');
        var enabled = this.checked;
        var cat = (state.connectorCatalog || []).find(function (c) { return c.id === cid; }) || { id: cid, name: cid, kind: 'mcp-http' };
        try {
          await api('/connectors', { method: 'POST', body: JSON.stringify({ id: cid, catalogId: cid, name: cat.name, kind: cat.transport === 'stdio' ? 'mcp-stdio' : (cat.transport || 'mcp-http'), category: cat.category || 'custom', enabled: enabled }) });
          toast((enabled ? t('已启用 ', 'Enabled ') : t('已停用 ', 'Disabled ')) + cat.name, 'success');
          await loadConnectors();
          render();
        } catch (e) { toast(e.message, 'danger'); }
      };
    }
    var tests = document.querySelectorAll('[data-conn-test]');
    for (var ts = 0; ts < tests.length; ts++) {
      tests[ts].onclick = async function () {
        var cid = this.getAttribute('data-conn-test');
        try {
          var r = await api('/connectors/' + encodeURIComponent(cid) + '/test', { method: 'POST', body: '{}' });
          toast((r.ok !== false ? t('连接正常: ', 'Connected: ') : t('连接异常: ', 'Error: ')) + (r.message || r.status || cid), r.ok !== false ? 'success' : 'danger');
          await loadConnectors();
          render();
        } catch (e) { toast(e.message, 'danger'); }
      };
    }
    var cfgs = document.querySelectorAll('[data-conn-cfg]');
    for (var cf = 0; cf < cfgs.length; cf++) {
      cfgs[cf].onclick = function () {
        openConnectorConfigModal(this.getAttribute('data-conn-cfg'));
      };
    }
    var dels = document.querySelectorAll('[data-conn-del]');
    for (var dl = 0; dl < dels.length; dl++) {
      dels[dl].onclick = function () {
        var cid = this.getAttribute('data-conn-del');
        confirmModal({
          title: t('删除连接器', 'Delete Connector'),
          message: t('确定移除连接器「' + cid + '」吗？', 'Remove connector "' + cid + '"?'),
          confirmLabel: t('删除', 'Delete'),
          cancelLabel: t('取消', 'Cancel'),
          danger: true,
          onConfirm: async function () {
            try {
              await api('/connectors/' + encodeURIComponent(cid), { method: 'DELETE' });
              toast(t('连接器已移除', 'Connector deleted'), 'success');
              await loadConnectors();
              render();
            } catch (e) { toast(e.message, 'danger'); }
          }
        });
      };
    }
    var toolBtns = document.querySelectorAll('[data-toggle-tool]');
    for (var tb = 0; tb < toolBtns.length; tb++) {
      toolBtns[tb].onclick = async function () {
        var cid = this.getAttribute('data-toggle-tool');
        var tName = this.getAttribute('data-tool-name');
        var inst = (state.connectors || []).find(function (c) { return c.id === cid || c.catalogId === cid; });
        var curDisabled = (inst && inst.disabledTools) ? inst.disabledTools.slice() : [];
        var idx = curDisabled.indexOf(tName);
        if (idx >= 0) curDisabled.splice(idx, 1); else curDisabled.push(tName);
        try {
          await api('/connectors', { method: 'POST', body: JSON.stringify({ id: cid, catalogId: cid, name: (inst && inst.name) || cid, enabled: true, disabledTools: curDisabled }) });
          await loadConnectors();
          render();
        } catch (e) { toast(e.message, 'danger'); }
      };
    }
  }

  function bindSkillsAndAutomationsEvents() {
    var addSkillBtn = document.getElementById('addSkillBtn');
    if (addSkillBtn) addSkillBtn.onclick = function () {
      var body =
        '<form id="newSkillForm">' +
        '<div class="field-group"><label class="field-label">' + esc(t('技能名称', 'Skill Name')) + '</label><input class="input" id="skName" required /></div>' +
        '<div class="field-group"><label class="field-label">' + esc(t('描述', 'Description')) + '</label><input class="input" id="skDesc" /></div>' +
        '<div class="field-group"><label class="field-label">' + esc(t('指令内容 (Markdown)', 'Instructions (Markdown)')) + '</label><textarea class="textarea" id="skBody" required></textarea></div>' +
        '<div class="row" style="justify-content:flex-end;margin-top:12px"><button type="submit" class="btn">' + esc(t('创建技能', 'Create Skill')) + '</button></div>' +
        '</form>';
      openModal(t('新建技能', 'New Skill'), body, function (close) {
        document.getElementById('newSkillForm').onsubmit = async function (e) {
          e.preventDefault();
          try {
            await api('/skills', {
              method: 'POST',
              body: JSON.stringify({
                name: document.getElementById('skName').value.trim(),
                description: document.getElementById('skDesc').value.trim(),
                instructions: document.getElementById('skBody').value
              })
            });
            close();
            toast(t('技能已创建', 'Skill created'), 'success');
            await loadSkillsAndAutomations();
            render();
          } catch (err) { toast(err.message, 'danger'); }
        };
      });
    };

    var skTogs = document.querySelectorAll('[data-skill-toggle]');
    for (var i = 0; i < skTogs.length; i++) {
      skTogs[i].onchange = async function () {
        var sid = this.getAttribute('data-skill-toggle');
        try {
          await api('/skills/' + encodeURIComponent(sid), { method: 'PATCH', body: JSON.stringify({ enabled: this.checked }) });
          toast(this.checked ? t('技能已启用', 'Skill enabled') : t('技能已停用', 'Skill disabled'), 'success');
        } catch (err) { toast(err.message, 'danger'); }
      };
    }

    var skDels = document.querySelectorAll('[data-skill-del]');
    for (var sd = 0; sd < skDels.length; sd++) {
      skDels[sd].onclick = function () {
        var sid = this.getAttribute('data-skill-del');
        confirmModal({
          title: t('删除技能', 'Delete Skill'),
          message: t('确定删除该技能吗？', 'Delete this skill?'),
          confirmLabel: t('删除', 'Delete'),
          cancelLabel: t('取消', 'Cancel'),
          danger: true,
          onConfirm: async function () {
            try {
              await api('/skills/' + encodeURIComponent(sid), { method: 'DELETE' });
              toast(t('技能已删除', 'Skill deleted'), 'success');
              await loadSkillsAndAutomations();
              render();
            } catch (err) { toast(err.message, 'danger'); }
          }
        });
      };
    }

    var addAutoBtn = document.getElementById('addAutomationBtn');
    if (addAutoBtn) addAutoBtn.onclick = function () {
      var bots = state.bots || [];
      var botOpts = bots.map(function (b) { return '<option value="' + esc(b.id) + '">' + esc(b.name || b.id) + '</option>'; }).join('');
      var body =
        '<form id="newAutoForm">' +
        '<div class="field-group"><label class="field-label">' + esc(t('任务名称', 'Name')) + '</label><input class="input" id="auName" required /></div>' +
        (bots.length > 0 ? '<div class="field-group"><label class="field-label">Bot</label><select class="select" id="auAgent">' + botOpts + '</select></div>' : '<div class="field-group"><label class="field-label">Bot ID</label><input class="input mono" id="auAgent" placeholder="default" required /></div>') +
        '<div class="field-group"><label class="field-label">' + esc(t('Cron 表达式', 'Cron Schedule')) + '</label><input class="input mono" id="auCron" value="0 9 * * *" required /></div>' +
        '<div class="field-group"><label class="field-label">' + esc(t('执行指令 / Prompt', 'Prompt')) + '</label><textarea class="textarea" id="auPrompt" required></textarea></div>' +
        '<div class="row" style="justify-content:flex-end;margin-top:12px"><button type="submit" class="btn">' + esc(t('创建定时任务', 'Create Automation')) + '</button></div>' +
        '</form>';
      openModal(t('新建定时任务', 'New Automation'), body, function (close) {
        document.getElementById('newAutoForm').onsubmit = async function (e) {
          e.preventDefault();
          try {
            await api('/automations', {
              method: 'POST',
              body: JSON.stringify({
                name: document.getElementById('auName').value.trim(),
                agentId: document.getElementById('auAgent').value.trim(),
                schedule: document.getElementById('auCron').value.trim(),
                prompt: document.getElementById('auPrompt').value
              })
            });
            close();
            toast(t('定时任务已创建', 'Automation created'), 'success');
            await loadSkillsAndAutomations();
            render();
          } catch (err) { toast(err.message, 'danger'); }
        };
      });
    };

    var auTogs = document.querySelectorAll('[data-auto-toggle]');
    for (var at = 0; at < auTogs.length; at++) {
      auTogs[at].onchange = async function () {
        var aid = this.getAttribute('data-auto-toggle');
        try {
          await api('/automations/' + encodeURIComponent(aid), { method: 'PATCH', body: JSON.stringify({ enabled: this.checked }) });
          toast(this.checked ? t('定时任务已启用', 'Automation enabled') : t('定时任务已暂停', 'Automation paused'), 'success');
        } catch (err) { toast(err.message, 'danger'); }
      };
    }

    var auRuns = document.querySelectorAll('[data-auto-run]');
    for (var ar = 0; ar < auRuns.length; ar++) {
      auRuns[ar].onclick = async function () {
        var aid = this.getAttribute('data-auto-run');
        try {
          await api('/automations/' + encodeURIComponent(aid) + '/run', { method: 'POST', body: '{}' });
          toast(t('已触发执行', 'Automation triggered'), 'success');
          await loadSkillsAndAutomations();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    }

    var auDels = document.querySelectorAll('[data-auto-del]');
    for (var ad = 0; ad < auDels.length; ad++) {
      auDels[ad].onclick = function () {
        var aid = this.getAttribute('data-auto-del');
        confirmModal({
          title: t('删除定时任务', 'Delete Automation'),
          message: t('确定删除该定时任务吗？', 'Delete this automation?'),
          confirmLabel: t('删除', 'Delete'),
          cancelLabel: t('取消', 'Cancel'),
          danger: true,
          onConfirm: async function () {
            try {
              await api('/automations/' + encodeURIComponent(aid), { method: 'DELETE' });
              toast(t('定时任务已删除', 'Automation deleted'), 'success');
              await loadSkillsAndAutomations();
              render();
            } catch (err) { toast(err.message, 'danger'); }
          }
        });
      };
    }
  }

  function bindConnectorEvents() {
    var extTabs = document.querySelectorAll('[data-ext-subtab]');
    for (var et = 0; et < extTabs.length; et++) {
      extTabs[et].onclick = async function () {
        var nextTab = this.getAttribute('data-ext-subtab') || 'connectors';
        state.extSubTab = nextTab;
        if (nextTab === 'plugins' && (!state.pluginCatalog || state.pluginCatalog.length === 0)) {
          await loadPlugins().catch(function () {});
        } else if (nextTab === 'skills') {
          await loadSkillsAndAutomations().catch(function () {});
        }
        render();
      };
    }

    var addMcpBtn = document.getElementById('addCustomMcpBtn');
    if (addMcpBtn) addMcpBtn.onclick = function () { openCustomMcpModal(); };
    var impBtn = document.getElementById('importRokAppBtn');
    if (impBtn) impBtn.onclick = function () { openImportAppModal(); };

    if (state.extSubTab === 'plugins') {
      bindPluginsEvents();
      return;
    }
    if (state.extSubTab === 'skills') {
      bindSkillsAndAutomationsEvents();
      return;
    }

    var searchEl = document.getElementById('connSearchInput');
    if (searchEl) {
      var connComposing = false;
      var updateConnGrid = function () {
        state.connectorSearch = searchEl.value;
        renderPartial('connectorsGridWrap', renderConnectorsGridHtml(), bindConnectorGridItemEvents);
      };
      searchEl.addEventListener('compositionstart', function () { connComposing = true; });
      searchEl.addEventListener('compositionend', function () { connComposing = false; updateConnGrid(); });
      searchEl.oninput = function () {
        if (connComposing) return;
        updateConnGrid();
      };
    }

    var catBtns = document.querySelectorAll('[data-conn-cat]');
    for (var i = 0; i < catBtns.length; i++) {
      catBtns[i].onclick = function () {
        state.connectorCategory = this.getAttribute('data-conn-cat');
        render();
      };
    }

    var cuaSw = document.getElementById('cuaDriverSwitch');
    if (cuaSw) cuaSw.onchange = async function () {
      try {
        await api('/connectors', { method: 'POST', body: JSON.stringify({ id: 'cua-driver', catalogId: 'cua-driver', name: 'CUA GUI Driver', kind: 'builtin', category: 'local', enabled: this.checked }) });
        toast(this.checked ? t('CUA 驱动已启用', 'CUA driver enabled') : t('CUA 驱动已暂停', 'CUA driver paused'), 'success');
        await loadConnectors();
        render();
      } catch (e) { toast(e.message, 'danger'); }
    };

    var testCua = document.getElementById('testCuaBtn');
    if (testCua) testCua.onclick = async function () {
      try {
        var res = await api('/connectors/cua-driver/test', { method: 'POST', body: '{}' }).catch(function () { return localApi('/computers'); });
        toast(t('CUA 图形驱动状态正常', 'CUA Driver healthy') + (res.computers ? (' (' + res.computers.length + ' nodes)') : ''), 'success');
      } catch (e) { toast(e.message, 'danger'); }
    };

    bindConnectorGridItemEvents();
  }

  function bindPluginsMarketItemEvents() {
    var instBtns = document.querySelectorAll('[data-plugin-install]');
    for (var j = 0; j < instBtns.length; j++) {
      instBtns[j].onclick = async function () {
        var pid = this.getAttribute('data-plugin-install');
        try {
          await api('/plugins/install', { method: 'POST', body: JSON.stringify({ pluginId: pid }) });
          toast(t('插件已安装: ', 'Installed plugin: ') + pid, 'success');
          await loadPlugins();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    }
  }

  function bindPluginsEvents() {
    var goConnBtn = document.getElementById('pluginsGoConnectorsBtn');
    if (goConnBtn) goConnBtn.onclick = function () {
      state.extSubTab = 'connectors';
      if (typeof navigate === 'function') {
        navigate('connectors');
      } else {
        state.page = 'connectors';
        render();
        if (typeof loadPageData === 'function') loadPageData('connectors');
      }
    };

    var searchEl = document.getElementById('pluginSearchInput');
    if (searchEl) {
      var plugComposing = false;
      var updatePlugGrid = function () {
        state.pluginSearch = searchEl.value;
        renderPartial('pluginsMarketWrap', renderPluginsMarketGridHtml(), bindPluginsMarketItemEvents);
      };
      searchEl.addEventListener('compositionstart', function () { plugComposing = true; });
      searchEl.addEventListener('compositionend', function () { plugComposing = false; updatePlugGrid(); });
      searchEl.oninput = function () {
        if (plugComposing) return;
        updatePlugGrid();
      };
    }

    var catBtns = document.querySelectorAll('[data-plugin-cat]');
    for (var i = 0; i < catBtns.length; i++) {
      catBtns[i].onclick = function () {
        state.pluginCategory = this.getAttribute('data-plugin-cat');
        render();
      };
    }

    bindPluginsMarketItemEvents();

    var togEls = document.querySelectorAll('[data-plugin-toggle]');
    for (var k = 0; k < togEls.length; k++) {
      togEls[k].onchange = async function () {
        var pid = this.getAttribute('data-plugin-toggle');
        try {
          await api('/plugins/toggle', { method: 'POST', body: JSON.stringify({ pluginId: pid, enabled: this.checked }) });
          toast(this.checked ? t('插件已启用', 'Plugin enabled') : t('插件已停用', 'Plugin disabled'), 'success');
          await loadPlugins();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    }

    var uninstBtns = document.querySelectorAll('[data-plugin-uninstall]');
    for (var u = 0; u < uninstBtns.length; u++) {
      uninstBtns[u].onclick = function () {
        var pid = this.getAttribute('data-plugin-uninstall');
        confirmModal({
          title: t('卸载插件', 'Uninstall Plugin'),
          message: t('确定卸载插件「' + pid + '」吗？', 'Uninstall plugin "' + pid + '"?'),
          confirmLabel: t('卸载', 'Uninstall'),
          cancelLabel: t('取消', 'Cancel'),
          danger: true,
          onConfirm: async function () {
            try {
              await api('/plugins/uninstall', { method: 'POST', body: JSON.stringify({ pluginId: pid }) });
              toast(t('插件已卸载', 'Plugin uninstalled'), 'success');
              await loadPlugins();
              render();
            } catch (err) { toast(err.message, 'danger'); }
          }
        });
      };
    }

    var customBtn = document.getElementById('installCustomPluginBtn');
    if (customBtn) customBtn.onclick = function () { openCustomPluginModal(); };
  }

  function openCustomPluginModal() {
    var starter = JSON.stringify({
      id: 'custom-hello-slot',
      name: { zh: '自定义欢迎扩展', en: 'Custom Greeting Plugin' },
      description: { zh: '在聊天顶部展示自定义状态横幅', en: 'Adds a custom banner slot in chat' },
      version: '1.0.0',
      category: 'ui',
      ui: {
        slots: [
          {
            id: 'greeting-badge',
            slot: 'chat.banner',
            title: { zh: '自定义扩展就绪', en: 'Custom Extension Ready' },
            kind: 'badge'
          }
        ]
      }
    }, null, 2);
    var body =
      '<form id="customPluginForm">' +
      '<div class="field-group"><label class="field-label">' + esc(t('选择或粘贴插件 Manifest JSON', 'Upload or paste Plugin Manifest JSON')) + '</label>' +
      '<input type="file" id="cpFilePick" accept=".json,application/json" style="margin-bottom:8px" />' +
      '<textarea class="textarea mono" id="cpJsonText" style="min-height:220px">' + esc(starter) + '</textarea></div>' +
      '<div class="row" style="justify-content:flex-end;margin-top:12px"><button type="submit" class="btn">' + esc(t('安装自定义插件', 'Install Custom Plugin')) + '</button></div>' +
      '</form>';
    openModal(t('安装自定义插件 JSON', 'Install Custom Plugin JSON'), body, function (close) {
      document.getElementById('cpFilePick').onchange = function () {
        var f = this.files && this.files[0];
        if (!f) return;
        var reader = new FileReader();
        reader.onload = function () { document.getElementById('cpJsonText').value = String(reader.result || ''); };
        reader.readAsText(f);
      };
      document.getElementById('customPluginForm').onsubmit = async function (e) {
        e.preventDefault();
        try {
          var parsed = JSON.parse(document.getElementById('cpJsonText').value);
          await api('/plugins/custom', { method: 'POST', body: JSON.stringify({ manifest: parsed }) });
          close();
          toast(t('自定义插件已安装', 'Custom plugin installed'), 'success');
          await loadPlugins();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    });
  }

  function openConnectorConfigModal(cid) {
    var cat = (state.connectorCatalog || []).find(function (c) { return c.id === cid; }) || { id: cid, name: cid, transport: 'http', authType: 'api-key' };
    var inst = (state.connectors || []).find(function (c) { return c.id === cid || c.catalogId === cid; });
    var body =
      '<form id="connCfgForm">' +
      '<div class="field-group"><label class="field-label">' + esc(t('名称', 'Name')) + '</label><input class="input" id="ccName" value="' + esc((inst && inst.name) || cat.name) + '" required /></div>' +
      (cat.transport === 'stdio'
        ? '<div class="field-group"><label class="field-label">' + esc(t('工作目录 / 参数 (JSON 或路径)', 'Root Dir / Path')) + '</label><input class="input mono" id="ccRootDir" value="' + esc((inst && inst.url) || '') + '" placeholder="/workspace" /></div>'
        : '<div class="field-group"><label class="field-label">URL / Endpoint</label><input class="input mono" id="ccUrl" value="' + esc((inst && inst.url) || cat.endpointUrl || '') + '" placeholder="https://mcp.example.com/sse" /></div>') +
      '<div class="field-group"><label class="field-label">' + esc(t('账号标签 / 邮箱 (OAuth 或 PAT)', 'Account Label / Email')) + '</label><input class="input" id="ccAccLabel" placeholder="work@company.com" /></div>' +
      '<div class="field-group"><label class="field-label">' + esc(t('凭据 / Token / API Key', 'Token / API Key')) + '</label><input class="input" id="ccToken" type="password" placeholder="ghp_... / pat_..." /></div>' +
      '<div class="row" style="justify-content:flex-end;margin-top:14px"><button type="submit" class="btn">' + esc(t('保存并启用', 'Save & Enable')) + '</button></div>' +
      '</form>';
    openModal(t('配置连接器: ', 'Configure: ') + cat.name, body, function (close) {
      document.getElementById('connCfgForm').onsubmit = async function (e) {
        e.preventDefault();
        var rootEl = document.getElementById('ccRootDir');
        var urlEl = document.getElementById('ccUrl');
        var token = document.getElementById('ccToken').value.trim();
        var accLabel = document.getElementById('ccAccLabel').value.trim();
        try {
          await api('/connectors', {
            method: 'POST',
            body: JSON.stringify({
              id: cid,
              catalogId: cid,
              name: document.getElementById('ccName').value.trim(),
              kind: cat.transport === 'stdio' ? 'mcp-stdio' : (cat.transport || 'oauth'),
              category: cat.category || 'custom',
              enabled: true,
              url: urlEl ? urlEl.value.trim() : (rootEl ? rootEl.value.trim() : ''),
              config: rootEl ? { rootDir: rootEl.value.trim() } : {}
            })
          });
          if (accLabel || token) {
            await api('/connectors/' + encodeURIComponent(cid) + '/accounts', {
              method: 'POST',
              body: JSON.stringify({ label: accLabel || 'default', token: token || 'demo-oauth-token' })
            }).catch(function () {});
          }
          close();
          toast(t('连接器配置已保存', 'Connector saved'), 'success');
          await loadConnectors();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    });
  }

  function openCustomMcpModal() {
    var body =
      '<form id="customMcpForm">' +
      '<div class="field-group"><label class="field-label">' + esc(t('MCP 服务名称', 'Server Name')) + '</label><input class="input" id="cmName" placeholder="My Internal MCP" required /></div>' +
      '<div class="field-group"><label class="field-label">' + esc(t('传输方式', 'Transport')) + '</label><select class="select" id="cmKind"><option value="mcp-http">HTTP / Streamable HTTP</option><option value="mcp-sse">SSE</option><option value="mcp-stdio">Stdio</option></select></div>' +
      '<div class="field-group"><label class="field-label">' + esc(t('Endpoint URL 或命令', 'URL or Command')) + '</label><input class="input mono" id="cmUrl" placeholder="http://127.0.0.1:8080/mcp" required /></div>' +
      '<div class="field-group"><label class="field-label">Bearer Token (' + esc(t('可选', 'Optional')) + ')</label><input class="input" id="cmToken" type="password" /></div>' +
      '<div class="row" style="justify-content:flex-end;margin-top:14px"><button type="submit" class="btn">' + esc(t('添加服务', 'Add MCP Server')) + '</button></div>' +
      '</form>';
    openModal(t('添加自定义 MCP', 'Add Custom MCP'), body, function (close) {
      document.getElementById('customMcpForm').onsubmit = async function (e) {
        e.preventDefault();
        var name = document.getElementById('cmName').value.trim();
        var kind = document.getElementById('cmKind').value;
        var url = document.getElementById('cmUrl').value.trim();
        var token = document.getElementById('cmToken').value.trim();
        try {
          await api('/connectors', { method: 'POST', body: JSON.stringify({ id: 'mcp-' + Date.now().toString(36), name: name, kind: kind, category: 'custom', url: url, enabled: true, config: token ? { token: token } : {} }) });
          close();
          toast(t('自定义 MCP 已添加', 'Custom MCP added'), 'success');
          await loadConnectors();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    });
  }

  function openImportAppModal() {
    var body =
      '<form id="importAppForm">' +
      '<div class="field-group"><label class="field-label">' + esc(t('选择或粘贴 rokbot-app JSON 包', 'Select or paste rokbot-app JSON')) + '</label>' +
      '<input type="file" id="appFilePick" accept=".json,application/json" style="margin-bottom:8px" />' +
      '<textarea class="textarea" id="appJsonText" placeholder="{&quot;id&quot;:&quot;my-app&quot;,&quot;name&quot;:&quot;My App&quot;,&quot;version&quot;:&quot;1.0.0&quot;,&quot;connectors&quot;:[]}"></textarea></div>' +
      '<div class="row" style="justify-content:flex-end;margin-top:12px"><button type="submit" class="btn">' + esc(t('导入应用包', 'Import Package')) + '</button></div>' +
      '</form>';
    openModal(t('导入 rokbot-app', 'Import rokbot-app'), body, function (close) {
      document.getElementById('appFilePick').onchange = function () {
        var f = this.files && this.files[0];
        if (!f) return;
        var reader = new FileReader();
        reader.onload = function () { document.getElementById('appJsonText').value = String(reader.result || ''); };
        reader.readAsText(f);
      };
      document.getElementById('importAppForm').onsubmit = async function (e) {
        e.preventDefault();
        try {
          var parsed = JSON.parse(document.getElementById('appJsonText').value);
          await api('/connectors/import-app', { method: 'POST', body: JSON.stringify(parsed) });
          close();
          toast(t('rokbot-app 已导入', 'rokbot-app imported'), 'success');
          await loadConnectors();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    });
  }

  /* ========================== 5. GLOBAL WEBHOOKS PAGE ========================== */
  async function loadWebhooks() {
    var res = await Promise.all([
      api('/webhooks').catch(function () { return { webhooks: [] }; }),
      (state.bots && state.bots.length > 0) ? Promise.resolve(null) : api('/agents').catch(function () { return { agents: [] }; })
    ]);
    state.webhooks = res[0].webhooks || [];
    if (res[1] && res[1].agents) state.bots = res[1].agents;
  }

  function renderWebhooksPage() {
    var webhooks = state.webhooks || [];
    var bots = state.bots || [];
    var filterBot = state.webhooksBotFilter || '';
    var pubBase = ((state.sessionMeta && state.sessionMeta.publicUrl) || window.location.origin || '').replace(/\\/+$/, '');

    var filtered = filterBot
      ? webhooks.filter(function (w) { return (w.agent_id || w.agentId || '') === filterBot; })
      : webhooks;

    var botNameMap = {};
    bots.forEach(function (b) { botNameMap[b.id] = b.name || b.id; });

    var rowsHtml = filtered.map(function (w) {
      var aid = w.agent_id || w.agentId || '';
      var inboundUrl = pubBase + '/hooks/' + encodeURIComponent(w.id);
      var targetUrl = w.target_url || w.targetUrl || '';
      return (
        '<tr>' +
        '<td><strong>' + esc(w.name || w.id) + '</strong><div class="mono" style="font-size:11px;color:var(--text-muted)">' + esc(w.id) + '</div></td>' +
        '<td>' + (aid ? ('<span class="badge">' + esc(botNameMap[aid] || aid) + '</span>') : '<span class="badge">' + esc(t('全局', 'Global')) + '</span>') + '</td>' +
        '<td><div class="row" style="gap:6px;flex-wrap:nowrap"><span class="mono" style="font-size:11.5px;max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(inboundUrl) + '">' + esc(inboundUrl) + '</span><button type="button" class="btn btn-ghost btn-xs" data-copy-wh-url="' + esc(inboundUrl) + '">' + esc(t('复制', 'Copy')) + '</button></div>' +
        (targetUrl ? '<div class="mono" style="font-size:11px;color:var(--text-muted);max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(t('出站: ', 'Out: ') + targetUrl) + '</div>' : '') +
        '</td>' +
        '<td>' + switchHtml('', Boolean(w.enabled), 'data-toggle-wh="' + esc(w.id) + '"') + '</td>' +
        '<td style="font-size:12px">' + esc(w.last_status || '-') + '</td>' +
        '<td class="row" style="gap:6px">' +
        '<button type="button" class="btn btn-secondary btn-xs" data-test-wh="' + esc(w.id) + '">' + esc(t('测试', 'Test')) + '</button>' +
        '<button type="button" class="btn btn-secondary btn-xs" data-logs-wh="' + esc(w.id) + '">' + esc(t('日志', 'Logs')) + '</button>' +
        '<button type="button" class="btn btn-danger btn-xs" data-del-wh="' + esc(w.id) + '">' + esc(t('删除', 'Delete')) + '</button>' +
        '</td>' +
        '</tr>'
      );
    }).join('');

    return (
      '<section data-page="webhooks">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + esc(t('全局 Webhooks', 'Global Webhooks')) + '</h1><p class="page-sub">' + esc(t('跨 Bot 管理全部入站触发 URL 与出站回调通知', 'Manage inbound trigger URLs and outbound event deliveries across all Bots')) + '</p></div>' +
      '<div class="row" style="gap:8px">' +
      '<select class="select" id="whBotFilter" style="min-width:170px"><option value="">' + esc(t('全部 Bot', 'All Bots')) + '</option>' +
      bots.map(function (b) { return '<option value="' + esc(b.id) + '"' + (filterBot === b.id ? ' selected' : '') + '>' + esc(b.name || b.id) + '</option>'; }).join('') +
      '</select>' +
      '<button type="button" class="btn btn-sm" id="addGlobalWebhookBtn">+ ' + esc(t('新建 Webhook', 'New Webhook')) + '</button>' +
      '</div>' +
      '</div>' +
      '<div class="card-flush table-wrap"><table><thead><tr>' +
      '<th>' + esc(t('名称', 'Name')) + '</th><th>Bot</th><th>' + esc(t('入站触发 URL / 出站地址', 'Inbound URL / Outbound')) + '</th><th>' + esc(t('启用', 'Enabled')) + '</th><th>' + esc(t('状态', 'Status')) + '</th><th></th>' +
      '</tr></thead><tbody>' +
      (rowsHtml || '<tr><td colspan="6" style="color:var(--text-muted);text-align:center;padding:24px">' + esc(t('暂无 Webhook 记录', 'No webhooks found')) + '</td></tr>') +
      '</tbody></table></div>' +
      '</section>'
    );
  }

  function bindWebhooksEvents() {
    var filterEl = document.getElementById('whBotFilter');
    if (filterEl) filterEl.onchange = function () {
      state.webhooksBotFilter = this.value;
      render();
    };

    var copyBtns = document.querySelectorAll('[data-copy-wh-url]');
    for (var c = 0; c < copyBtns.length; c++) {
      copyBtns[c].onclick = function () {
        copyText(this.getAttribute('data-copy-wh-url'));
      };
    }

    var addBtn = document.getElementById('addGlobalWebhookBtn');
    if (addBtn) addBtn.onclick = function () {
      var bots = state.bots || [];
      var body =
        '<form id="globalWhForm">' +
        '<div class="field-group"><label class="field-label">' + esc(t('绑定 Bot', 'Target Bot')) + '</label><select class="select" id="gwhAgent">' +
        '<option value="">' + esc(t('全局 (不限 Bot)', 'Global (Any Bot)')) + '</option>' +
        bots.map(function (b) { return '<option value="' + esc(b.id) + '">' + esc(b.name || b.id) + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="field-group"><label class="field-label">' + esc(t('名称', 'Name')) + '</label><input class="input" id="gwhName" placeholder="GitHub Deploy Hook" required /></div>' +
        '<div class="field-group"><label class="field-label">' + esc(t('出站 Target URL (可选，留空仅作入站触发)', 'Outbound Target URL (optional)')) + '</label><input class="input mono" id="gwhUrl" placeholder="https://example.com/hooks/rokbot" /></div>' +
        '<div class="row" style="justify-content:flex-end;margin-top:14px"><button type="submit" class="btn">' + esc(t('创建 Webhook', 'Create Webhook')) + '</button></div>' +
        '</form>';
      openModal(t('新建 Webhook', 'New Webhook'), body, function (close) {
        document.getElementById('globalWhForm').onsubmit = async function (e) {
          e.preventDefault();
          try {
            var r = await api('/webhooks', {
              method: 'POST',
              body: JSON.stringify({
                agentId: document.getElementById('gwhAgent').value || null,
                name: document.getElementById('gwhName').value.trim(),
                targetUrl: document.getElementById('gwhUrl').value.trim()
              })
            });
            close();
            openModal(
              t('Webhook 已创建', 'Webhook Created'),
              '<p style="font-size:13px">' + esc(t('请妥善保存签名 Secret：', 'Save your signing secret:')) + '</p><div class="otp-display" style="font-size:14px;letter-spacing:0.04em;width:100%;word-break:break-all">' + esc(r.secret) + '</div>'
            );
            await loadWebhooks();
            render();
          } catch (err) { toast(err.message, 'danger'); }
        };
      });
    };

    var togWh = document.querySelectorAll('[data-toggle-wh]');
    for (var tw = 0; tw < togWh.length; tw++) {
      togWh[tw].onchange = async function () {
        var wid = this.getAttribute('data-toggle-wh');
        try {
          await api('/webhooks/' + encodeURIComponent(wid), { method: 'PATCH', body: JSON.stringify({ enabled: this.checked }) });
          toast(this.checked ? t('Webhook 已启用', 'Webhook enabled') : t('Webhook 已停用', 'Webhook disabled'), 'success');
        } catch (e) { toast(e.message, 'danger'); }
      };
    }

    var testWh = document.querySelectorAll('[data-test-wh]');
    for (var ti = 0; ti < testWh.length; ti++) {
      testWh[ti].onclick = async function () {
        var wid = this.getAttribute('data-test-wh');
        try {
          var r = await api('/webhooks/' + encodeURIComponent(wid) + '/test', { method: 'POST', body: '{}' });
          toast(t('Webhook 测试投递: ', 'Webhook test: ') + (r.ok ? 'OK' : (r.error || 'Done')), r.ok !== false ? 'success' : 'danger');
        } catch (e) { toast(e.message, 'danger'); }
      };
    }

    var logWh = document.querySelectorAll('[data-logs-wh]');
    for (var li = 0; li < logWh.length; li++) {
      logWh[li].onclick = async function () {
        var wid = this.getAttribute('data-logs-wh');
        try {
          var r = await api('/webhooks/' + encodeURIComponent(wid) + '/logs');
          var logs = r.logs || r.deliveries || [];
          var html = logs.length
            ? '<table><thead><tr><th>Time</th><th>Status</th><th>Latency</th></tr></thead><tbody>' + logs.map(function (l) {
                return '<tr><td>' + esc(fmtTime(l.receivedAtMs || l.createdAtMs)) + '</td><td>' + esc(String(l.statusCode || l.status || '-')) + '</td><td>' + esc(String(l.latencyMs || 0)) + 'ms</td></tr>';
              }).join('') + '</tbody></table>'
            : '<div style="color:var(--text-muted)">' + esc(t('暂无投递日志', 'No delivery logs yet')) + '</div>';
          openModal(t('Webhook 投递日志', 'Webhook Delivery Logs'), html);
        } catch (e) { toast(e.message, 'danger'); }
      };
    }

    var delWh = document.querySelectorAll('[data-del-wh]');
    for (var dw = 0; dw < delWh.length; dw++) {
      delWh[dw].onclick = function () {
        var wid = this.getAttribute('data-del-wh');
        confirmModal({
          title: t('删除 Webhook', 'Delete Webhook'),
          message: t('确定删除该 Webhook 吗？删除后入站触发 URL 将立即失效。', 'Delete this webhook? Its inbound trigger URL will stop working immediately.'),
          confirmLabel: t('删除', 'Delete'),
          cancelLabel: t('取消', 'Cancel'),
          danger: true,
          onConfirm: async function () {
            try {
              await api('/webhooks/' + encodeURIComponent(wid), { method: 'DELETE' });
              toast(t('Webhook 已删除', 'Webhook deleted'), 'success');
              await loadWebhooks();
              render();
            } catch (e) { toast(e.message, 'danger'); }
          }
        });
      };
    }
  }
`;
