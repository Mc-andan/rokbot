package dev.rokbot.app.ui.detail

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.*
import dev.rokbot.app.ui.theme.AvatarHelpers
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.BotAvatarStyle
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.launch

@Composable
fun AvatarStyleScreen(
    repository: ChatRepository,
    agentId: String? = null,
    onBack: () -> Unit
) {
    val state by repository.homeState.collectAsState()
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val targetAgent = remember(state.agents, agentId) {
        agentId?.let { id -> state.agents.find { it.id == id } }
    }

    var selectedStyle by remember(state.avatarStyle, targetAgent?.avatarStyle) {
        mutableStateOf(
            BotAvatarStyle.fromId(
                targetAgent?.avatarStyle?.takeIf { it.isNotBlank() } ?: state.avatarStyle
            )
        )
    }
    var selectedShape by remember(targetAgent?.avatarShape) {
        mutableStateOf(
            targetAgent?.avatarShape?.takeIf {
                it.isNotBlank() && it != "circle"
            }?.let { normalizeProfileShape(it) } ?: "blob"
        )
    }
    var selectedColor by remember(targetAgent?.avatarColor, targetAgent?.id) {
        mutableStateOf(
            runCatching {
                targetAgent?.avatarColor?.takeIf { it.startsWith("#") }?.let {
                    Color(android.graphics.Color.parseColor(it))
                }
            }.getOrNull() ?: AvatarHelpers.colorFor(agentId ?: "rokbot")
        )
    }

    val haptics = rememberRokBotHaptics()

    /**
     * Persist the per-Bot appearance. [HostApiService.patchAgentAppearance] returns null instead of
     * throwing, so check the result explicitly and revert the optimistic selection on failure.
     */
    fun persistAppearance(style: BotAvatarStyle, shape: String, color: Color, revert: () -> Unit) {
        val id = agentId ?: return
        scope.launch {
            val result = runCatching {
                repository.api.patchAgentAppearance(
                    id = id,
                    avatarStyle = style.id,
                    avatarShape = shape,
                    avatarColor = colorToHex(color)
                ) ?: error(if (isZh) "Host 未接受修改" else "Host rejected the change")
            }
            result.onSuccess {
                haptics.confirm()
                runCatching { repository.updateAgentAppearance(id, style.id, shape, colorToHex(color)) }
            }.onFailure { err ->
                haptics.reject()
                revert()
                Toast.makeText(
                    context,
                    (if (isZh) "外观保存失败: " else "Couldn't save appearance: ") + (err.message ?: ""),
                    Toast.LENGTH_LONG
                ).show()
            }
        }
    }

    val previewShapes = remember {
        listOf(
            "blob" to Color(0xFF1084FE),
            "cloud" to Color(0xFF9159FE),
            "hex" to Color(0xFFFF6700),
            "heart" to Color(0xFFFF309B)
        )
    }

    Scaffold(containerColor = colors.bgPaper) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                CircleIconButton(
                    icon = Icons.AutoMirrored.Rounded.ArrowBack,
                    contentDescription = tr("返回", "Back"),
                    onClick = onBack
                )
                Spacer(Modifier.width(12.dp))
                Text(
                    text = if (targetAgent != null) {
                        "${targetAgent.name} · ${tr("外观样式", "Appearance")}"
                    } else {
                        tr("Bot 图标样式", "Bot Icon Style")
                    },
                    color = colors.textPrimary,
                    fontSize = 19.sp,
                    fontWeight = FontWeight.Bold
                )
            }

            Spacer(Modifier.height(6.dp))

            // Elevated 4-shape live animated preview stage (matches android-avatar-style.webp)
            Surface(
                shape = RoundedCornerShape(RokBotRadius.card),
                color = colors.bgCard,
                border = BorderStroke(RokBotSize.border, colors.border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(16.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        previewShapes.forEachIndexed { idx, (shapeKey, shapeColor) ->
                            val stageColor = if (targetAgent != null && idx == 0) selectedColor else shapeColor
                            RokBotLivingAvatar(
                                id = "stage_${selectedStyle.id}_$shapeKey",
                                style = selectedStyle,
                                shapeKey = if (targetAgent != null && idx == 0) selectedShape else shapeKey,
                                baseColor = stageColor,
                                size = 54.dp,
                                isActive = idx == 0
                            )
                        }
                    }

                    Spacer(Modifier.height(14.dp))
                    Text(
                        text = if (isZh) selectedStyle.nameZh else selectedStyle.nameEn,
                        color = colors.textPrimary,
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = if (isZh) selectedStyle.subtitleZh else selectedStyle.subtitleEn,
                        color = colors.textSecondary,
                        fontSize = 13.sp,
                        textAlign = TextAlign.Center
                    )
                }
            }

            SectionLabel(tr("样式", "Style"))

            InsetGroup {
                BotAvatarStyle.all.forEachIndexed { idx, item ->
                    if (idx > 0) InsetDivider()
                    val isSelected = item == selectedStyle
                    val rowPreviewShape = when (item) {
                        BotAvatarStyle.orb -> "blob"
                        BotAvatarStyle.chassis -> "blob"
                        BotAvatarStyle.antenna -> "cloud"
                        BotAvatarStyle.visor -> "hex"
                        BotAvatarStyle.pixel -> "star"
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .defaultMinSize(minHeight = 68.dp)
                            .clickable {
                                val previous = selectedStyle
                                selectedStyle = item
                                if (agentId == null) {
                                    repository.setAvatarStyle(item.id)
                                    haptics.confirm()
                                    Toast.makeText(
                                        context,
                                        (if (isZh) "已应用：" else "Applied: ") + (if (isZh) item.nameZh else item.nameEn),
                                        Toast.LENGTH_SHORT
                                    ).show()
                                } else {
                                    haptics.tick()
                                    persistAppearance(item, selectedShape, selectedColor) { selectedStyle = previous }
                                }
                            }
                            .padding(horizontal = 16.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        RokBotLivingAvatar(
                            id = "picker_${item.id}",
                            style = item,
                            shapeKey = rowPreviewShape,
                            baseColor = item.accent,
                            size = 42.dp,
                            isActive = isSelected
                        )
                        Spacer(Modifier.width(14.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(
                                    text = if (isZh) item.nameZh else item.nameEn,
                                    color = colors.textPrimary,
                                    fontSize = 16.sp,
                                    fontWeight = FontWeight.Medium
                                )
                                if (item.isDefault) {
                                    Spacer(Modifier.width(6.dp))
                                    Surface(
                                        shape = RoundedCornerShape(8.dp),
                                        color = colors.bgSurface2
                                    ) {
                                        Text(
                                            text = tr("官方默认", "Official"),
                                            color = colors.textSecondary,
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                        )
                                    }
                                }
                            }
                            Spacer(Modifier.height(2.dp))
                            Text(
                                text = if (isZh) item.subtitleZh else item.subtitleEn,
                                color = colors.textSecondary,
                                fontSize = 13.sp
                            )
                        }
                        if (isSelected) {
                            Icon(
                                imageVector = Icons.Rounded.Check,
                                contentDescription = tr("已选", "Selected"),
                                tint = colors.accent,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                }
            }

            if (agentId != null) {
                SectionLabel(tr("轮廓与配色", "Shape & Accent"))
                InsetGroup {
                    val shapes = listOf(
                        "blob" to tr("流体球", "Blob"),
                        "cloud" to tr("云朵", "Cloud"),
                        "hex" to tr("六边形", "Hex"),
                        "heart" to tr("心形", "Heart"),
                        "star" to tr("星形", "Star"),
                        "square" to tr("圆角", "Tile")
                    )
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            shapes.forEach { (key, label) ->
                                val active = selectedShape == key
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(12.dp))
                                        .clickable {
                                            val previous = selectedShape
                                            selectedShape = key
                                            haptics.tick()
                                            persistAppearance(selectedStyle, key, selectedColor) { selectedShape = previous }
                                        }
                                        .padding(6.dp)
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(40.dp)
                                            .clip(CircleShape)
                                            .background(if (active) colors.bgSurface2 else Color.Transparent)
                                            .then(
                                                if (active) Modifier.border(1.5.dp, colors.accent, CircleShape) else Modifier
                                            ),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        RokBotLivingAvatar(
                                            id = "shape_$key",
                                            style = selectedStyle,
                                            shapeKey = key,
                                            baseColor = selectedColor,
                                            size = 32.dp
                                        )
                                    }
                                    Spacer(Modifier.height(4.dp))
                                    Text(
                                        text = label,
                                        color = if (active) colors.textPrimary else colors.textMuted,
                                        fontSize = 11.sp,
                                        fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal
                                    )
                                }
                            }
                        }

                        HorizontalDivider(thickness = RokBotSize.divider, color = colors.border)

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceEvenly
                        ) {
                            BOT_PROFILE_COLORS.mapNotNull { hexToColorOrNull(it) }.forEach { c ->
                                val isColorPicked = colorToHex(c) == colorToHex(selectedColor)
                                Box(
                                    modifier = Modifier
                                        .size(32.dp)
                                        .clip(CircleShape)
                                        .background(c)
                                        .then(
                                            if (isColorPicked) Modifier.border(2.5.dp, colors.textPrimary, CircleShape) else Modifier
                                        )
                                        .clickable {
                                            val previous = selectedColor
                                            selectedColor = c
                                            haptics.tick()
                                            persistAppearance(selectedStyle, selectedShape, c) { selectedColor = previous }
                                        }
                                )
                            }
                        }
                    }
                }
            }

            Spacer(Modifier.height(10.dp))
            Text(
                text = tr(
                    "作用于 App 内所有 Bot 图标：Bot 列表、对话页、Bot 详情、搜索与通知。默认采用「流体光球」官方灵动样式。",
                    "Applies across Bot list, chats, Bot detail, search, and notifications. Fluid Orb is the official default."
                ),
                color = colors.textMuted,
                fontSize = 12.sp,
                lineHeight = 17.sp,
                modifier = Modifier.padding(horizontal = 4.dp)
            )
            Spacer(Modifier.height(28.dp))
        }
    }
}

private fun colorToHex(color: Color): String {
    val rgb = color.toArgb() and 0xFFFFFF
    return "#%06X".format(rgb)
}
