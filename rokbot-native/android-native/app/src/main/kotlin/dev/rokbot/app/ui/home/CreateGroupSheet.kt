package dev.rokbot.app.ui.home

import android.view.WindowManager
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusEvent
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.DialogWindowProvider
import dev.rokbot.app.data.model.AgentSummary
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.components.AgentAvatar
import dev.rokbot.app.ui.components.LocalAvatarStyle
import dev.rokbot.app.ui.components.RokBotLivingAvatar
import dev.rokbot.app.ui.components.SectionLabel
import dev.rokbot.app.ui.components.normalizeShapeKey
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.AvatarHelpers
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.BotAvatarStyle
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private const val GROUP_MIN_MEMBERS = 2
private const val GROUP_MAX_MEMBERS = 6

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CreateGroupSheet(
    repository: ChatRepository,
    agents: List<AgentSummary>,
    gatewayUrl: String?,
    onDismiss: () -> Unit,
    onCreated: (groupId: String) -> Unit
) {
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = rememberRokBotHaptics()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    val candidates = remember(agents) { agents.filter { !it.isGroup && it.id.isNotBlank() } }
    var name by remember { mutableStateOf("") }
    val selectedIds = remember { mutableStateListOf<String>() }
    var creating by remember { mutableStateOf(false) }

    val selectedAgents = selectedIds.mapNotNull { id -> candidates.find { it.id == id } }
    val autoName = selectedAgents.take(3).joinToString(if (isZh) "、" else ", ") { it.name.ifBlank { it.id } }
    val canCreate = selectedIds.size in GROUP_MIN_MEMBERS..GROUP_MAX_MEMBERS && !creating

    ModalBottomSheet(
        onDismissRequest = { if (!creating) onDismiss() },
        sheetState = sheetState,
        containerColor = colors.bgHeader,
        shape = RoundedCornerShape(topStart = RokBotRadius.sheet, topEnd = RokBotRadius.sheet)
    ) {
        val dialogView = LocalView.current
        DisposableEffect(dialogView) {
            (dialogView.parent as? DialogWindowProvider)?.window?.let { w ->
                @Suppress("DEPRECATION")
                w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
            }
            onDispose {}
        }
        val nameBringIntoView = remember { BringIntoViewRequester() }

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .fillMaxHeight(0.9f)
                .windowInsetsPadding(WindowInsets.navigationBars.union(WindowInsets.ime))
                .padding(horizontal = 16.dp)
        ) {
            Text(
                text = tr("新建群组", "New Group"),
                color = colors.textPrimary,
                fontSize = 19.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(horizontal = 4.dp, vertical = 4.dp)
            )

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 12.dp),
                contentAlignment = Alignment.Center
            ) {
                GroupLivePreview(members = selectedAgents, size = 88.dp)
            }
            Text(
                text = name.trim().ifBlank { autoName.ifBlank { tr("未命名群组", "Untitled group") } },
                color = colors.textPrimary,
                fontSize = 16.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.align(Alignment.CenterHorizontally)
            )
            Text(
                text = tr(
                    "已选 ${selectedIds.size} / $GROUP_MAX_MEMBERS · 至少 $GROUP_MIN_MEMBERS 个 Bot",
                    "${selectedIds.size} / $GROUP_MAX_MEMBERS selected · at least $GROUP_MIN_MEMBERS Bots"
                ),
                color = if (selectedIds.size < GROUP_MIN_MEMBERS) colors.textMuted else colors.success,
                fontSize = 12.sp,
                modifier = Modifier
                    .align(Alignment.CenterHorizontally)
                    .padding(top = 2.dp)
            )

            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                value = name,
                onValueChange = { name = it },
                label = { Text(tr("群组名称（可选）", "Group name (optional)")) },
                placeholder = { if (autoName.isNotBlank()) Text(autoName, maxLines = 1) },
                singleLine = true,
                enabled = !creating,
                shape = RoundedCornerShape(RokBotRadius.input),
                modifier = Modifier
                    .fillMaxWidth()
                    .bringIntoViewRequester(nameBringIntoView)
                    .onFocusEvent { fs ->
                        if (fs.isFocused) {
                            scope.launch {
                                delay(200L)
                                nameBringIntoView.bringIntoView()
                            }
                        }
                    }
            )

            SectionLabel(tr("选择成员", "Choose members"), modifier = Modifier.padding(top = 12.dp))

            if (candidates.size < GROUP_MIN_MEMBERS) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = tr("至少需要 2 个 Bot 才能创建群组，请先新建 Bot。", "You need at least 2 Bots to create a group. Create a Bot first."),
                        color = colors.textMuted,
                        fontSize = 14.sp
                    )
                }
            } else {
                Surface(
                    shape = RoundedCornerShape(RokBotRadius.card),
                    color = colors.bgCard,
                    border = BorderStroke(RokBotSize.border, colors.border),
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f)
                        .padding(top = 6.dp)
                ) {
                    LazyColumn {
                        items(candidates, key = { it.id }) { agent ->
                            val selected = agent.id in selectedIds
                            val atLimit = !selected && selectedIds.size >= GROUP_MAX_MEMBERS
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable(enabled = !creating) {
                                        if (selected) {
                                            haptics.tick()
                                            selectedIds.remove(agent.id)
                                        } else if (atLimit) {
                                            haptics.reject()
                                            Toast.makeText(
                                                context,
                                                if (isZh) "群组最多 $GROUP_MAX_MEMBERS 个 Bot" else "A group can have at most $GROUP_MAX_MEMBERS Bots",
                                                Toast.LENGTH_SHORT
                                            ).show()
                                        } else {
                                            haptics.tick()
                                            selectedIds.add(agent.id)
                                        }
                                    }
                                    .padding(horizontal = 14.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                AgentAvatar(
                                    agent = agent,
                                    allAgents = agents,
                                    gatewayUrl = gatewayUrl,
                                    size = 40.dp,
                                    dimmed = atLimit
                                )
                                Spacer(Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = agent.name.ifBlank { agent.id },
                                        color = if (atLimit) colors.textMuted else colors.textPrimary,
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.Medium,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    if (agent.title.isNotBlank()) {
                                        Text(
                                            text = agent.title,
                                            color = colors.textSecondary,
                                            fontSize = 12.sp,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                                SelectionDot(selected = selected)
                            }
                        }
                    }
                }
            }

            Spacer(Modifier.height(12.dp))
            Button(
                onClick = {
                    if (!canCreate) return@Button
                    creating = true
                    haptics.tick()
                    val members = selectedIds.toList()
                    scope.launch {
                        runCatching {
                            repository.createGroup(name.trim().ifBlank { null }, members)
                        }.onSuccess { created ->
                            haptics.confirm()
                            creating = false
                            val label = created.name.ifBlank { autoName.ifBlank { created.id } }
                            Toast.makeText(
                                context,
                                if (isZh) "已创建群组「$label」" else "Created group \"$label\"",
                                Toast.LENGTH_SHORT
                            ).show()
                            onCreated(created.id)
                        }.onFailure { err ->
                            creating = false
                            haptics.reject()
                            Toast.makeText(
                                context,
                                (if (isZh) "创建群组失败：" else "Failed to create group: ") + (err.message ?: "unknown"),
                                Toast.LENGTH_LONG
                            ).show()
                        }
                    }
                },
                enabled = canCreate,
                shape = RoundedCornerShape(RokBotRadius.pill),
                colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentText),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp)
            ) {
                if (creating) {
                    CircularProgressIndicator(color = colors.accentText, strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(10.dp))
                    Text(tr("创建中…", "Creating…"), fontWeight = FontWeight.SemiBold)
                } else {
                    Text(tr("创建群组", "Create group"), fontWeight = FontWeight.SemiBold)
                }
            }
            Spacer(Modifier.height(20.dp))
        }
    }
}

@Composable
private fun SelectionDot(selected: Boolean) {
    val colors = RokBotPalette
    Box(
        modifier = Modifier
            .size(24.dp)
            .clip(CircleShape)
            .background(if (selected) colors.blueAccent else Color.Transparent)
            .then(
                if (selected) Modifier else Modifier.background(colors.bgSurface2, CircleShape)
            ),
        contentAlignment = Alignment.Center
    ) {
        if (selected) {
            Icon(Icons.Rounded.Check, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp))
        }
    }
}

/** 2x2 live mosaic of the selected Bots (single avatar for 1, placeholder for 0). */
@Composable
internal fun GroupLivePreview(members: List<AgentSummary>, size: Dp) {
    val colors = RokBotPalette
    val globalStyle = LocalAvatarStyle.current
    val shown = members.take(4)
    Box(
        modifier = Modifier
            .size(size)
            .clip(CircleShape)
            .background(colors.bgSurface2),
        contentAlignment = Alignment.Center
    ) {
        when (shown.size) {
            0 -> Icon(
                Icons.Rounded.Groups,
                contentDescription = null,
                tint = colors.textMuted,
                modifier = Modifier.size(size * 0.45f)
            )
            1 -> MemberLeaf(shown[0], globalStyle, size * 0.82f)
            else -> {
                val cell = size * 0.42f
                Column(
                    verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    shown.chunked(2).forEach { rowMembers ->
                        Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                            rowMembers.forEach { m -> MemberLeaf(m, globalStyle, cell) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun MemberLeaf(agent: AgentSummary, globalStyle: BotAvatarStyle, size: Dp) {
    val style = BotAvatarStyle.fromId(agent.avatarStyle?.takeIf { it.isNotBlank() } ?: globalStyle.id)
    val color = remember(agent.id, agent.avatarColor) { previewAgentColor(agent) }
    val shape = remember(agent.id, agent.avatarShape) { previewShapeKey(agent) }
    RokBotLivingAvatar(
        id = agent.id,
        style = style,
        shapeKey = shape,
        baseColor = color,
        size = size
    )
}

internal fun previewAgentColor(agent: AgentSummary): Color {
    return AvatarHelpers.parseColor(agent.avatarColor) ?: AvatarHelpers.colorFor(agent.id)
}

internal fun previewShapeKey(agent: AgentSummary): String {
    val clean = agent.avatarShape.trim().lowercase()
    if (clean.isNotEmpty()) return normalizeShapeKey(clean)
    val shapes = listOf("blob", "cloud", "hex", "heart")
    return shapes[kotlin.math.abs(agent.id.hashCode()) % shapes.size]
}
