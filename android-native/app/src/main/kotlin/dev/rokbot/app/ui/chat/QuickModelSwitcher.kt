@file:OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)

package dev.rokbot.app.ui.chat

import android.widget.Toast
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import dev.rokbot.app.ui.components.holdBackSwipeWhileDragging
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.data.model.ModelSummaryProfile
import dev.rokbot.app.data.model.ModelSummaryResponse
import dev.rokbot.app.data.model.RouteInfo
import dev.rokbot.app.data.model.SetBotModelRouteResponse
import dev.rokbot.app.ui.components.SquircleSheetShape
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.connectors.ConnectorBrandTile
import dev.rokbot.app.ui.connectors.resolveModelBrandKey
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.RokBotSandTokens
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.launch

data class EffectiveBotModelState(
    val isGroup: Boolean,
    val activeProfile: ModelSummaryProfile?,
    val defaultProfile: ModelSummaryProfile?,
    val activeRoute: RouteInfo?,
    val isOverridden: Boolean,
    val activeEffort: String,
    val supportedEfforts: List<String>,
    val authType: String,
    val displayLabel: String
)

fun resolveEffectiveBotModelState(
    agentId: String,
    isGroup: Boolean,
    summary: ModelSummaryResponse?,
    isZh: Boolean = false
): EffectiveBotModelState {
    if (isGroup) {
        return EffectiveBotModelState(
            isGroup = true,
            activeProfile = null,
            defaultProfile = null,
            activeRoute = null,
            isOverridden = false,
            activeEffort = "default",
            supportedEfforts = emptyList(),
            authType = "api-key",
            displayLabel = if (isZh) "按发言 Bot 决定模型" else "Per-speaker model"
        )
    }
    val profiles = summary?.profiles.orEmpty()
    val defaultRoute = summary?.defaultRoute
    val botRoute = summary?.botRoutes?.get(agentId)?.takeIf { it.profileId.isNotBlank() }
    val activeRoute = botRoute ?: defaultRoute
    val defaultProfile = profiles.firstOrNull { it.id == defaultRoute?.profileId }
    val activeProfile = profiles.firstOrNull { it.id == activeRoute?.profileId } ?: defaultProfile
    val isOverridden = botRoute != null
    val activeEffort = activeRoute?.effort?.takeIf { it.isNotBlank() } ?: "default"
    val supportedEfforts = activeProfile?.efforts.orEmpty()
    val authType = activeProfile?.authType?.ifBlank { "api-key" } ?: "api-key"
    val displayLabel = activeProfile?.let { p ->
        p.name.ifBlank { p.model }.ifBlank { p.id }
    } ?: if (isZh) "Host 默认" else "Host Default"
    return EffectiveBotModelState(
        isGroup = false,
        activeProfile = activeProfile,
        defaultProfile = defaultProfile,
        activeRoute = activeRoute,
        isOverridden = isOverridden,
        activeEffort = activeEffort,
        supportedEfforts = supportedEfforts,
        authType = authType,
        displayLabel = displayLabel
    )
}

fun filterQuickModelProfiles(
    profiles: List<ModelSummaryProfile>,
    query: String
): List<ModelSummaryProfile> {
    val needle = query.trim().lowercase()
    if (needle.isEmpty()) return profiles
    return profiles.filter { profile ->
        profile.name.lowercase().contains(needle) ||
            profile.model.lowercase().contains(needle) ||
            profile.providerName.lowercase().contains(needle) ||
            profile.providerId.lowercase().contains(needle) ||
            (profile.accountLabel?.lowercase()?.contains(needle) == true) ||
            formatAuthBadgeLabel(profile.authType, profile.accountLabel).lowercase().contains(needle)
    }
}

fun groupQuickModelProfilesByProvider(
    profiles: List<ModelSummaryProfile>
): List<Pair<String, List<ModelSummaryProfile>>> {
    if (profiles.isEmpty()) return emptyList()
    val grouped = linkedMapOf<String, MutableList<ModelSummaryProfile>>()
    for (profile in profiles) {
        val label = profile.providerName.ifBlank { profile.providerId }.ifBlank { "Models" }
        grouped.getOrPut(label) { mutableListOf() }.add(profile)
    }
    return grouped.entries.map { it.key to it.value.toList() }
}

fun resolveEffortForProfileSwitch(
    currentEffort: String,
    nextProfile: ModelSummaryProfile?
): String {
    if (nextProfile == null) return "default"
    val clean = currentEffort.ifBlank { "default" }
    if (clean == "default") return "default"
    return if (nextProfile.efforts.contains(clean)) clean else "default"
}

fun isOAuthTokenExpired(
    authType: String?,
    oauthStatus: String?,
    oauthExpiresAtMs: Long?,
    nowMs: Long = System.currentTimeMillis()
): Boolean {
    if (!authType.equals("oauth", ignoreCase = true)) return false
    if (oauthStatus.equals("expired", ignoreCase = true) || oauthStatus.equals("error", ignoreCase = true)) {
        return true
    }
    return oauthExpiresAtMs != null && oauthExpiresAtMs > 0L && oauthExpiresAtMs <= nowMs
}

fun canShowAdminOAuthRefreshAction(
    canEditDefaultRoute: Boolean,
    profile: ModelSummaryProfile,
    hasCallback: Boolean = true
): Boolean =
    canEditDefaultRoute &&
        hasCallback &&
        isOAuthTokenExpired(profile.authType, profile.oauthStatus, profile.oauthExpiresAtMs)

fun formatAuthBadgeLabel(authType: String?, accountLabel: String? = null): String {
    if (!authType.equals("oauth", ignoreCase = true)) return "API"
    val cleanLabel = accountLabel?.trim().orEmpty()
    return if (cleanLabel.isNotEmpty()) "OAuth · $cleanLabel" else "OAuth"
}

fun formatEffortLabel(effort: String, isZh: Boolean): String = when (effort.lowercase()) {
    "", "default" -> if (isZh) "自动" else "Auto"
    "none" -> if (isZh) "关" else "Off"
    "minimal" -> if (isZh) "极低" else "Min"
    "low" -> if (isZh) "低" else "Low"
    "medium" -> if (isZh) "中" else "Med"
    "high" -> if (isZh) "高" else "High"
    "xhigh" -> if (isZh) "极高" else "XHigh"
    "max" -> if (isZh) "最大" else "Max"
    else -> effort
}

fun formatModelSwitchNotice(
    response: SetBotModelRouteResponse,
    targetProfileName: String?,
    isZh: Boolean
): String {
    if (response.applied == "next_turn" || response.wasBusy) {
        return if (isZh) "已设为下轮生效" else "Applied for next turn"
    }
    val clearedToDefault = response.route == null || response.route.profileId.isBlank()
    if (clearedToDefault) {
        return if (isZh) "已切换至 Host 默认" else "Switched to Host Default"
    }
    val label = targetProfileName?.takeIf { it.isNotBlank() } ?: response.route?.profileId.orEmpty()
    return if (label.isNotBlank()) {
        if (isZh) "已切换至 $label" else "Switched to $label"
    } else {
        if (isZh) "模型已切换" else "Model updated"
    }
}

@Composable
fun QuickModelTriggerChip(
    state: EffectiveBotModelState,
    isSwitching: Boolean,
    statusNotice: String?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    val sand = RokBotSandTokens
    val isZh = LocalIsChinese.current
    val isOAuth = state.authType.equals("oauth", ignoreCase = true)

    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        Surface(
            onClick = { if (!state.isGroup && !isSwitching) onClick() },
            enabled = !state.isGroup,
            shape = RoundedCornerShape(RokBotRadius.pill),
            color = if (state.isGroup) {
                sand.quaternaryFill.copy(alpha = 0.65f)
            } else {
                sand.surfaceElevated.copy(alpha = 0.92f)
            },
            border = BorderStroke(RokBotSize.border, sand.hairlineRing),
            modifier = Modifier
                .height(28.dp)
                .semantics {
                    contentDescription = if (state.isGroup) "quick_model_switcher_group_disabled" else "quick_model_switcher_trigger"
                }
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp)
            ) {
                if (isSwitching) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(12.dp),
                        strokeWidth = 1.6.dp,
                        color = colors.textPrimary
                    )
                } else {
                    Icon(
                        imageVector = if (state.isGroup) Icons.Rounded.Groups else Icons.Rounded.AutoAwesome,
                        contentDescription = null,
                        tint = if (state.isGroup) colors.textMuted else if (state.isOverridden) colors.textPrimary else colors.textSecondary,
                        modifier = Modifier.size(13.dp)
                    )
                }
                Text(
                    text = state.displayLabel,
                    color = if (state.isGroup) colors.textMuted else colors.textPrimary,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.widthIn(max = 160.dp)
                )
                if (!state.isGroup && state.activeProfile != null) {
                    val activeP = state.activeProfile
                    QuickAuthBadge(
                        authType = state.authType,
                        isOAuth = isOAuth,
                        accountLabel = activeP.accountLabel,
                        oauthStatus = activeP.oauthStatus,
                        oauthExpiresAtMs = activeP.oauthExpiresAtMs
                    )
                }
                if (!state.isGroup && state.activeEffort != "default") {
                    Surface(
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        color = colors.bgSurface2
                    ) {
                        Text(
                            text = formatEffortLabel(state.activeEffort, isZh),
                            color = colors.textPrimary,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(horizontal = 5.dp, vertical = 1.dp)
                        )
                    }
                }
                if (!state.isGroup) {
                    Icon(
                        imageVector = Icons.Rounded.KeyboardArrowDown,
                        contentDescription = null,
                        tint = colors.textMuted,
                        modifier = Modifier.size(14.dp)
                    )
                }
            }
        }

        AnimatedVisibility(
            visible = !statusNotice.isNullOrBlank(),
            enter = fadeIn(tween(150)),
            exit = fadeOut(tween(180))
        ) {
            Surface(
                shape = RoundedCornerShape(RokBotRadius.pill),
                color = colors.bgSurface2,
                border = BorderStroke(RokBotSize.border, colors.border)
            ) {
                Text(
                    text = statusNotice.orEmpty(),
                    color = colors.textPrimary,
                    fontSize = 10.5.sp,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                )
            }
        }
    }
}

@Composable
fun QuickAuthBadge(
    authType: String,
    isOAuth: Boolean = authType.equals("oauth", ignoreCase = true),
    accountLabel: String? = null,
    oauthStatus: String? = null,
    oauthExpiresAtMs: Long? = null,
    onClickExpired: (() -> Unit)? = null
) {
    val colors = RokBotPalette
    val context = LocalContext.current
    val isZh = LocalIsChinese.current
    val haptics = rememberRokBotHaptics()
    val expired = isOAuth && isOAuthTokenExpired(authType, oauthStatus, oauthExpiresAtMs)
    val bg = when {
        expired -> colors.warning.copy(alpha = if (colors.isDark) 0.22f else 0.14f)
        isOAuth -> colors.accent.copy(alpha = if (colors.isDark) 0.16f else 0.08f)
        else -> colors.bgSurface2
    }
    val fg = when {
        expired -> colors.warning
        isOAuth -> colors.textPrimary
        else -> colors.textMuted
    }
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Surface(
            shape = RoundedCornerShape(RokBotRadius.pill),
            color = bg
        ) {
            Text(
                text = formatAuthBadgeLabel(authType, accountLabel),
                color = fg,
                fontSize = 9.5.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier
                    .widthIn(max = 136.dp)
                    .padding(horizontal = 5.dp, vertical = 1.dp)
            )
        }
        if (expired) {
            Surface(
                onClick = {
                    haptics.tick()
                    if (onClickExpired != null) {
                        onClickExpired()
                    } else {
                        Toast.makeText(
                            context,
                            if (isZh) "OAuth 授权已过期，请在 Host 管理后台 (/admin/#models) 重新授权" else "OAuth expired — re-auth in Host Admin (/admin/#models)",
                            Toast.LENGTH_SHORT
                        ).show()
                    }
                },
                shape = RoundedCornerShape(RokBotRadius.pill),
                color = colors.danger.copy(alpha = if (colors.isDark) 0.24f else 0.12f),
                border = BorderStroke(RokBotSize.border, colors.danger.copy(alpha = 0.40f))
            ) {
                Text(
                    text = tr("已过期", "Expired"),
                    color = colors.danger,
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    modifier = Modifier.padding(horizontal = 5.dp, vertical = 1.dp)
                )
            }
        }
    }
}

@Composable
fun QuickModelSwitcherSheet(
    agentName: String,
    summary: ModelSummaryResponse?,
    state: EffectiveBotModelState,
    isBusy: Boolean,
    errorMessage: String?,
    onSelectProfile: (profileId: String?, effort: String) -> Unit,
    onSelectEffort: (effort: String) -> Unit,
    onRefresh: () -> Unit,
    onDismiss: () -> Unit,
    canEditDefaultRoute: Boolean = false,
    onRefreshOAuth: (suspend (ModelSummaryProfile) -> Result<Unit>)? = null
) {
    val colors = RokBotPalette
    val sand = RokBotSandTokens
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = rememberRokBotHaptics()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var searchQuery by remember { mutableStateOf("") }
    var refreshingOAuthProfileId by remember { mutableStateOf<String?>(null) }
    var oauthRefreshNotice by remember { mutableStateOf<Pair<Boolean, String>?>(null) }

    fun triggerOAuthRefresh(prof: ModelSummaryProfile) {
        val cb = onRefreshOAuth ?: return
        if (!canEditDefaultRoute || refreshingOAuthProfileId != null) return
        refreshingOAuthProfileId = prof.id
        oauthRefreshNotice = null
        haptics.tick()
        scope.launch {
            val res = cb(prof)
            refreshingOAuthProfileId = null
            res.onSuccess {
                haptics.confirm()
                val msg = if (isZh) "OAuth 授权已刷新" else "OAuth credentials refreshed"
                oauthRefreshNotice = true to msg
                Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()
                onRefresh()
            }.onFailure { err ->
                haptics.reject()
                val detail = err.message?.takeIf { it.isNotBlank() }
                val msg = if (detail != null) {
                    if (isZh) "刷新失败：$detail（如授权已失效请前往 /admin/#models 重新登录）"
                    else "Refresh failed: $detail (re-auth in /admin/#models if revoked)"
                } else {
                    if (isZh) "OAuth 刷新失败，请前往 /admin/#models 重新授权"
                    else "OAuth refresh failed — re-auth in /admin/#models"
                }
                oauthRefreshNotice = false to msg
                Toast.makeText(context, msg, Toast.LENGTH_LONG).show()
            }
        }
    }

    val profiles = summary?.profiles.orEmpty()
    val filteredProfiles = remember(profiles, searchQuery) {
        filterQuickModelProfiles(profiles, searchQuery)
    }
    val grouped = remember(filteredProfiles) {
        groupQuickModelProfilesByProvider(filteredProfiles)
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = colors.bgHeader,
        shape = SquircleSheetShape()
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .heightIn(max = 580.dp)
                .padding(horizontal = 16.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            // Compact single-line fixed header (~44dp)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 38.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Text(
                    text = tr("模型与推理", "Model & Effort"),
                    color = colors.textPrimary,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1
                )
                Surface(
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    color = if (state.isOverridden) {
                        colors.accent.copy(alpha = if (colors.isDark) 0.16f else 0.08f)
                    } else {
                        colors.bgSurface2
                    }
                ) {
                    Text(
                        text = if (state.isOverridden) tr("专属", "Custom") else tr("默认", "Default"),
                        color = if (state.isOverridden) colors.textPrimary else colors.textMuted,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.5.dp)
                    )
                }
                if (agentName.isNotBlank()) {
                    Text(
                        text = "· $agentName",
                        color = colors.textMuted,
                        fontSize = 12.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                } else {
                    Spacer(Modifier.weight(1f))
                }
                val refreshSpin = rememberInfiniteTransition(label = "quick_model_refresh")
                val refreshAngle by refreshSpin.animateFloat(
                    initialValue = 0f,
                    targetValue = 360f,
                    animationSpec = infiniteRepeatable(
                        animation = tween(durationMillis = 850, easing = LinearEasing),
                        repeatMode = RepeatMode.Restart
                    ),
                    label = "quick_model_refresh_angle"
                )
                val isHeaderSpinning = isBusy || refreshingOAuthProfileId != null
                IconButton(
                    onClick = { haptics.tick(); onRefresh() },
                    enabled = !isBusy,
                    modifier = Modifier.size(34.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Refresh,
                        contentDescription = tr("刷新模型列表", "Refresh models"),
                        tint = colors.textSecondary,
                        modifier = Modifier
                            .size(18.dp)
                            .graphicsLayer { rotationZ = if (isHeaderSpinning) refreshAngle else 0f }
                    )
                }
            }

            // Unified scrollable area containing effort strip, search, banners, default & provider groups
            LazyColumn(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f, fill = false),
                contentPadding = PaddingValues(bottom = 14.dp),
                verticalArrangement = Arrangement.spacedBy(7.dp)
            ) {
                val expiredOAuthProfiles = profiles.filter {
                    isOAuthTokenExpired(it.authType, it.oauthStatus, it.oauthExpiresAtMs)
                }
                if (expiredOAuthProfiles.isNotEmpty()) {
                    item(key = "expired_oauth_banner") {
                        val targetOAuthProfile = expiredOAuthProfiles.first()
                        val isRefreshingBanner = refreshingOAuthProfileId == targetOAuthProfile.id
                        Surface(
                            shape = RoundedCornerShape(11.dp),
                            color = colors.warning.copy(alpha = if (colors.isDark) 0.16f else 0.10f),
                            border = BorderStroke(RokBotSize.border, colors.warning.copy(alpha = 0.40f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 10.dp, vertical = 7.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Text(
                                    text = if (canEditDefaultRoute && onRefreshOAuth != null) {
                                        tr(
                                            "部分 OAuth 凭证已过期，点击刷新或前往 /admin/#models 续期。",
                                            "OAuth expired. Refresh or re-auth in /admin/#models."
                                        )
                                    } else {
                                        tr(
                                            "部分 OAuth 凭证已过期，请联系管理员续期。",
                                            "OAuth expired — contact admin to re-auth."
                                        )
                                    },
                                    color = colors.warning,
                                    fontSize = 11.5.sp,
                                    modifier = Modifier.weight(1f)
                                )
                                if (canEditDefaultRoute && onRefreshOAuth != null) {
                                    Surface(
                                        onClick = { triggerOAuthRefresh(targetOAuthProfile) },
                                        enabled = !isBusy && refreshingOAuthProfileId == null,
                                        shape = RoundedCornerShape(RokBotRadius.pill),
                                        color = colors.warning.copy(alpha = if (colors.isDark) 0.28f else 0.20f),
                                        border = BorderStroke(RokBotSize.border, colors.warning.copy(alpha = 0.50f))
                                    ) {
                                        Text(
                                            text = if (isRefreshingBanner) "…" else tr("刷新", "Refresh"),
                                            color = colors.warning,
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                oauthRefreshNotice?.let { (ok, msg) ->
                    item(key = "oauth_refresh_notice") {
                        val bannerColor = if (ok) colors.success else colors.danger
                        Surface(
                            shape = RoundedCornerShape(11.dp),
                            color = bannerColor.copy(alpha = 0.12f),
                            border = BorderStroke(RokBotSize.border, bannerColor.copy(alpha = 0.35f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = msg,
                                color = bannerColor,
                                fontSize = 11.5.sp,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                            )
                        }
                    }
                }

                if (!errorMessage.isNullOrBlank()) {
                    item(key = "error_banner") {
                        Surface(
                            shape = RoundedCornerShape(11.dp),
                            color = colors.danger.copy(alpha = 0.12f),
                            border = BorderStroke(RokBotSize.border, colors.danger.copy(alpha = 0.35f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = errorMessage,
                                color = colors.danger,
                                fontSize = 12.sp,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                            )
                        }
                    }
                }

                // Compact single-row horizontal Effort strip (no bulky multi-row card box)
                val activeEfforts = state.supportedEfforts
                if (activeEfforts.isNotEmpty()) {
                    item(key = "effort_strip") {
                        val allOptions = remember(activeEfforts) {
                            (listOf("default") + activeEfforts).distinct()
                        }
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 2.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text(
                                text = tr("推理", "Effort"),
                                color = colors.textMuted,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                                maxLines = 1
                            )
                            Row(
                                modifier = Modifier
                                    .weight(1f)
                                    .holdBackSwipeWhileDragging()
                                    .horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(5.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                allOptions.forEach { eff ->
                                    val selected = state.activeEffort == eff
                                    Surface(
                                        onClick = {
                                            if (!selected && !isBusy) {
                                                haptics.tick()
                                                onSelectEffort(eff)
                                            }
                                        },
                                        enabled = !isBusy,
                                        shape = RoundedCornerShape(RokBotRadius.pill),
                                        color = if (selected) colors.accent else colors.bgSurface2
                                    ) {
                                        Text(
                                            text = formatEffortLabel(eff, isZh),
                                            color = if (selected) colors.accentText else colors.textPrimary,
                                            fontSize = 11.5.sp,
                                            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                                            maxLines = 1,
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                // Slim search bar when profiles > 4
                if (profiles.size > 4) {
                    item(key = "search_bar") {
                        Surface(
                            shape = RoundedCornerShape(RokBotRadius.pill),
                            color = colors.bgCard,
                            border = BorderStroke(RokBotSize.border, colors.border),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(38.dp)
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.Search,
                                    contentDescription = null,
                                    tint = colors.textMuted,
                                    modifier = Modifier.size(15.dp)
                                )
                                Box(modifier = Modifier.weight(1f)) {
                                    if (searchQuery.isEmpty()) {
                                        Text(
                                            text = tr("搜索模型或服务商…", "Search models or providers…"),
                                            color = colors.textMuted,
                                            fontSize = 13.sp
                                        )
                                    }
                                    BasicTextField(
                                        value = searchQuery,
                                        onValueChange = { searchQuery = it },
                                        singleLine = true,
                                        textStyle = TextStyle(color = colors.textPrimary, fontSize = 13.sp),
                                        cursorBrush = SolidColor(colors.textPrimary),
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                }
                                if (searchQuery.isNotEmpty()) {
                                    Icon(
                                        imageVector = Icons.Rounded.Close,
                                        contentDescription = tr("清空", "Clear"),
                                        tint = colors.textMuted,
                                        modifier = Modifier
                                            .size(15.dp)
                                            .clip(CircleShape)
                                            .clickable { searchQuery = "" }
                                    )
                                }
                            }
                        }
                    }
                }

                // "Use Host Default" option
                item(key = "host_default") {
                    val isDefaultSelected = !state.isOverridden
                    val defSub = state.defaultProfile?.let { p ->
                        listOfNotNull(
                            p.name.ifBlank { p.model }.takeIf { it.isNotBlank() },
                            formatAuthBadgeLabel(p.authType)
                        ).joinToString(" · ")
                    } ?: tr("由 Host 管理员指定默认模型", "Follows Host default route")
                    Surface(
                        onClick = {
                            if (!isBusy) {
                                haptics.tick()
                                onSelectProfile(null, "default")
                            }
                        },
                        enabled = !isBusy,
                        shape = RoundedCornerShape(13.dp),
                        color = if (isDefaultSelected) {
                            colors.accent.copy(alpha = if (colors.isDark) 0.16f else 0.08f)
                        } else {
                            colors.bgCard
                        },
                        border = BorderStroke(
                            RokBotSize.border,
                            if (isDefaultSelected) colors.accent.copy(alpha = 0.40f) else colors.border
                        ),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = tr("使用 Host 默认", "Use Host Default"),
                                    color = colors.textPrimary,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.SemiBold
                                )
                                Text(
                                    text = defSub,
                                    color = colors.textMuted,
                                    fontSize = 12.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            if (isDefaultSelected) {
                                Icon(
                                    imageVector = Icons.Rounded.Check,
                                    contentDescription = null,
                                    tint = colors.accent,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                    }
                }

                if (summary == null) {
                    item(key = "loading_summary") {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 20.dp),
                            horizontalArrangement = Arrangement.Center,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = tr("正在加载可用模型…", "Loading available models…"),
                                color = colors.textMuted,
                                fontSize = 13.sp
                            )
                        }
                    }
                } else if (grouped.isEmpty()) {
                    item(key = "empty_models") {
                        Text(
                            text = if (profiles.isEmpty()) {
                                tr("Host 尚未配置可用模型。", "No model profiles configured on Host yet.")
                            } else {
                                tr("未找到匹配的模型。", "No matching models found.")
                            },
                            color = colors.textMuted,
                            fontSize = 13.sp,
                            modifier = Modifier.padding(vertical = 14.dp, horizontal = 4.dp)
                        )
                    }
                } else {
                    items(grouped, key = { it.first }) { (providerLabel, itemsForProvider) ->
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = colors.bgCard,
                            border = BorderStroke(RokBotSize.border, colors.border),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.fillMaxWidth()) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .background(colors.bgSurface2.copy(alpha = 0.55f))
                                        .padding(horizontal = 12.dp, vertical = 6.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    val firstModel = itemsForProvider.firstOrNull()?.model.orEmpty()
                                    ConnectorBrandTile(
                                        id = resolveModelBrandKey(providerLabel, extra = firstModel),
                                        name = providerLabel,
                                        size = 20.dp
                                    )
                                    Spacer(Modifier.width(8.dp))
                                    Text(
                                        text = providerLabel,
                                        color = colors.textSecondary,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        modifier = Modifier.weight(1f)
                                    )
                                    itemsForProvider.firstOrNull()?.let { sample ->
                                        QuickAuthBadge(
                                            authType = sample.authType,
                                            accountLabel = sample.accountLabel,
                                            oauthStatus = sample.oauthStatus,
                                            oauthExpiresAtMs = sample.oauthExpiresAtMs
                                        )
                                    }
                                }
                                itemsForProvider.forEach { prof ->
                                    HorizontalDivider(color = colors.border)
                                    val selected = state.isOverridden && state.activeRoute?.profileId == prof.id
                                    val nextEffort = resolveEffortForProfileSwitch(state.activeEffort, prof)
                                    val ctxK = ((prof.contextWindowTokens ?: 0) / 1000)
                                    val showRowOAuthRefresh = canShowAdminOAuthRefreshAction(
                                        canEditDefaultRoute = canEditDefaultRoute,
                                        profile = prof,
                                        hasCallback = onRefreshOAuth != null
                                    )
                                    val isRefreshingRow = refreshingOAuthProfileId == prof.id
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(horizontal = 12.dp, vertical = 8.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Column(
                                            modifier = Modifier
                                                .weight(1f)
                                                .clickable(enabled = !isBusy) {
                                                    haptics.tick()
                                                    onSelectProfile(prof.id, nextEffort)
                                                }
                                        ) {
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                                            ) {
                                                Text(
                                                    text = prof.name.ifBlank { prof.model },
                                                    color = colors.textPrimary,
                                                    fontSize = 14.sp,
                                                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis,
                                                    modifier = Modifier.weight(1f, fill = false)
                                                )
                                                QuickAuthBadge(
                                                    authType = prof.authType,
                                                    accountLabel = prof.accountLabel,
                                                    oauthStatus = prof.oauthStatus,
                                                    oauthExpiresAtMs = prof.oauthExpiresAtMs
                                                )
                                            }
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                                            ) {
                                                Text(
                                                    text = prof.model,
                                                    color = colors.textMuted,
                                                    fontSize = 11.5.sp,
                                                    fontFamily = FontFamily.Monospace,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis,
                                                    modifier = Modifier.weight(1f, fill = false)
                                                )
                                                if (ctxK > 0) {
                                                    Text(
                                                        text = if (ctxK >= 1000) "${ctxK / 1000}M" else "${ctxK}K",
                                                        color = colors.textMuted,
                                                        fontSize = 10.5.sp
                                                    )
                                                }
                                            }
                                        }
                                        if (showRowOAuthRefresh) {
                                            Spacer(Modifier.width(8.dp))
                                            Surface(
                                                onClick = { triggerOAuthRefresh(prof) },
                                                enabled = !isBusy && refreshingOAuthProfileId == null,
                                                shape = RoundedCornerShape(RokBotRadius.pill),
                                                color = colors.warning.copy(alpha = if (colors.isDark) 0.22f else 0.14f)
                                            ) {
                                                Text(
                                                    text = if (isRefreshingRow) "…" else tr("刷新", "Refresh"),
                                                    color = colors.warning,
                                                    fontSize = 11.sp,
                                                    fontWeight = FontWeight.SemiBold,
                                                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                                                )
                                            }
                                        }
                                        if (selected) {
                                            Spacer(Modifier.width(8.dp))
                                            Icon(
                                                imageVector = Icons.Rounded.Check,
                                                contentDescription = null,
                                                tint = colors.accent,
                                                modifier = Modifier.size(18.dp)
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
