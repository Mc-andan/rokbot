package dev.rokbot.app.ui.detail

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.ui.components.RokBotLivingAvatar
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.AvatarHelpers
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.BotAvatarStyle
import dev.rokbot.design.tokens.RokBotRadius

/** Organic Bot silhouettes, shared 1:1 with iOS/Web (canonical id `tile`; legacy `square` still reads as Tile). */
internal val BOT_PROFILE_SHAPES: List<Pair<String, Pair<String, String>>> = listOf(
    "blob" to ("流体球" to "Blob"),
    "cloud" to ("云朵" to "Cloud"),
    "hex" to ("六边形" to "Hex"),
    "heart" to ("心形" to "Heart"),
    "star" to ("星形" to "Star"),
    "tile" to ("圆角" to "Tile")
)

internal val BOT_PROFILE_COLORS: List<String> = listOf(
    "#3B82F6", "#8B5CF6", "#EC4899", "#F59E0B", "#10B981", "#06B6D4", "#EF4444"
)

internal fun normalizeProfileShape(raw: String?): String = when (raw?.trim()?.lowercase()) {
    "blob", "circle", null, "" -> "blob"
    "cloud" -> "cloud"
    "hex", "hexagon" -> "hex"
    "heart" -> "heart"
    "star" -> "star"
    "square", "tile", "rounded", "squircle" -> "tile"
    else -> "blob"
}

internal fun hexToColorOrNull(hex: String?): Color? = AvatarHelpers.parseColor(hex)

internal fun colorToProfileHex(color: Color): String = "#%06X".format(color.toArgb() and 0xFFFFFF)

data class BotProfileDraft(
    val name: String,
    val title: String,
    val description: String,
    val avatarStyle: String,
    val avatarShape: String,
    val avatarColor: String
)

/**
 * Full Bot profile editor (replaces the old AlertDialog): name / title / instructions plus organic
 * shape chips and accent swatches with a live, animated avatar preview.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EditBotProfileSheet(
    agent: AgentSummary,
    avatarStyle: BotAvatarStyle,
    saving: Boolean,
    onDismiss: () -> Unit,
    onSave: (BotProfileDraft) -> Unit
) {
    val colors = RokBotPalette
    val haptics = rememberRokBotHaptics()
    var name by remember(agent.id) { mutableStateOf(agent.name) }
    var title by remember(agent.id) { mutableStateOf(agent.title) }
    var desc by remember(agent.id) { mutableStateOf(agent.description) }
    var style by remember(agent.id, avatarStyle) { mutableStateOf(avatarStyle) }
    var shape by remember(agent.id) { mutableStateOf(normalizeProfileShape(agent.avatarShape)) }
    var colorHex by remember(agent.id) {
        mutableStateOf(
            hexToColorOrNull(agent.avatarColor)?.let { colorToProfileHex(it) }
                ?: colorToProfileHex(AvatarHelpers.colorFor(agent.id))
        )
    }
    val previewColor = hexToColorOrNull(colorHex) ?: AvatarHelpers.colorFor(agent.id)

    ModalBottomSheet(
        onDismissRequest = { if (!saving) onDismiss() },
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 680.dp)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                TextButton(onClick = onDismiss, enabled = !saving) { Text(tr("取消", "Cancel")) }
                Text(
                    text = tr("编辑 Bot", "Edit Bot"),
                    color = colors.textPrimary,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.weight(1f),
                    textAlign = androidx.compose.ui.text.style.TextAlign.Center
                )
                Button(
                    enabled = name.isNotBlank() && !saving,
                    onClick = {
                        haptics.confirm()
                        onSave(
                            BotProfileDraft(
                                name = name.trim(),
                                title = title.trim(),
                                description = desc.trim(),
                                avatarStyle = style.id,
                                avatarShape = shape,
                                avatarColor = colorHex
                            )
                        )
                    },
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText)
                ) {
                    if (saving) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(16.dp),
                            strokeWidth = 2.dp,
                            color = colors.accentText
                        )
                    } else {
                        Text(tr("保存", "Save"))
                    }
                }
            }

            // Live preview
            Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                Surface(
                    shape = RoundedCornerShape(RokBotRadius.card),
                    color = colors.bgCard,
                    border = BorderStroke(1.dp, colors.border),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(vertical = 18.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        RokBotLivingAvatar(
                            id = "edit_${agent.id}",
                            style = style,
                            shapeKey = shape,
                            baseColor = previewColor,
                            size = 88.dp,
                            isActive = true
                        )
                        Spacer(Modifier.height(10.dp))
                        Text(
                            text = name.ifBlank { tr("未命名 Bot", "Untitled Bot") },
                            color = colors.textPrimary,
                            fontSize = 17.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                        if (title.isNotBlank()) {
                            Text(title, color = colors.textSecondary, fontSize = 13.sp)
                        }
                    }
                }
            }

            OutlinedTextField(
                value = name,
                onValueChange = { name = it.take(120) },
                label = { Text(tr("名称 *", "Name *")) },
                singleLine = true,
                enabled = !saving,
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = title,
                onValueChange = { title = it.take(200) },
                label = { Text(tr("标题", "Title")) },
                singleLine = true,
                enabled = !saving,
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = desc,
                onValueChange = { desc = it.take(1000) },
                label = { Text(tr("指令", "Instructions")) },
                minLines = 3,
                maxLines = 8,
                enabled = !saving,
                modifier = Modifier.fillMaxWidth()
            )

            Text(tr("灵动样式", "Living Style"), color = colors.textSecondary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                BotAvatarStyle.all.forEach { st ->
                    val active = style == st
                    Surface(
                        onClick = {
                            if (style != st) haptics.tick()
                            style = st
                        },
                        enabled = !saving,
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        color = if (active) colors.accent.copy(alpha = 0.14f) else colors.bgCard,
                        border = BorderStroke(if (active) 1.5.dp else 1.dp, if (active) colors.accent else colors.border)
                    ) {
                        Row(
                            modifier = Modifier.padding(start = 6.dp, end = 12.dp, top = 5.dp, bottom = 5.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            RokBotLivingAvatar(
                                id = "edit_style_${st.id}",
                                style = st,
                                shapeKey = shape,
                                baseColor = previewColor,
                                size = 24.dp
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = tr(st.nameZh, st.nameEn),
                                color = if (active) colors.textPrimary else colors.textSecondary,
                                fontSize = 13.sp,
                                fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal
                            )
                        }
                    }
                }
            }

            Text(tr("轮廓", "Shape"), color = colors.textSecondary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                BOT_PROFILE_SHAPES.forEach { (key, labels) ->
                    val active = shape == key
                    Surface(
                        onClick = {
                            if (shape != key) haptics.tick()
                            shape = key
                        },
                        enabled = !saving,
                        shape = RoundedCornerShape(RokBotRadius.pill),
                        color = if (active) colors.accent.copy(alpha = 0.14f) else colors.bgCard,
                        border = BorderStroke(if (active) 1.5.dp else 1.dp, if (active) colors.accent else colors.border)
                    ) {
                        Row(
                            modifier = Modifier.padding(start = 6.dp, end = 12.dp, top = 5.dp, bottom = 5.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            RokBotLivingAvatar(
                                id = "edit_shape_$key",
                                style = style,
                                shapeKey = key,
                                baseColor = previewColor,
                                size = 26.dp
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = tr(labels.first, labels.second),
                                color = if (active) colors.textPrimary else colors.textSecondary,
                                fontSize = 13.sp,
                                fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal
                            )
                        }
                    }
                }
            }

            Text(tr("配色", "Color"), color = colors.textSecondary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                BOT_PROFILE_COLORS.forEach { hex ->
                    val c = hexToColorOrNull(hex) ?: Color.Gray
                    val picked = hex.equals(colorHex, ignoreCase = true)
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(c)
                            .then(if (picked) Modifier.border(2.5.dp, colors.textPrimary, CircleShape) else Modifier)
                            .clickable(enabled = !saving) {
                                if (!picked) haptics.tick()
                                colorHex = hex
                            },
                        contentAlignment = Alignment.Center
                    ) {
                        if (picked) {
                            Icon(Icons.Rounded.Check, contentDescription = tr("已选", "Selected"), tint = Color.White, modifier = Modifier.size(18.dp))
                        }
                    }
                }
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}
