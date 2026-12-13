package dev.rokbot.app.ui.chat

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.data.repo.FormFieldSpec
import dev.rokbot.app.data.repo.NormalizedChatItem
import dev.rokbot.app.ui.components.LocalBotTint
import dev.rokbot.app.ui.components.RokBotSwitch
import dev.rokbot.app.ui.components.dampedColorSpring
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotMotion
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.design.tokens.RokBotSize
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlin.math.roundToInt

private fun isOtherOption(opt: String): Boolean {
    val norm = opt.trim().lowercase()
    return norm == "其他" || norm == "other" || norm.startsWith("其他（") || norm.startsWith("other (")
}

private fun formatSubmittedSummary(raw: String?): String {
    if (raw.isNullOrBlank()) return ""
    val trimmed = raw.trim()
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
        val parsed = runCatching { Json.parseToJsonElement(trimmed) as? JsonObject }.getOrNull()
        if (parsed != null && parsed.isNotEmpty()) {
            return parsed.entries.joinToString(" · ") { (k, v) ->
                val vStr = when (v) {
                    is JsonPrimitive -> v.content
                    is JsonArray -> v.joinToString(", ") { (it as? JsonPrimitive)?.content ?: it.toString() }
                    else -> v.toString()
                }
                "$k: $vStr"
            }
        }
    }
    return trimmed
}

/**
 * Rich interactive form card supporting:
 * - 1:1 choice cards with rounded `A/B/C` square badges
 * - Multi-select choice cards
 * - Text & multiline textarea inputs
 * - Number stepper & slider controls
 * - `RokBotSwitch` boolean toggles
 * - Custom `"其他"` inline input
 * - Required/numeric validation
 * - Live submit & locked submitted receipt
 */
@Composable
fun InteractiveFormCard(
    item: NormalizedChatItem.FormCard,
    onRespondWidget: (String) -> Unit,
    onSubmitForm: (JsonObject) -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    val botTint = LocalBotTint.current
    val haptics = rememberRokBotHaptics()
    val accentColor = if (botTint.enabled) botTint.strong else colors.blueAccent
    val onAccentColor = if (botTint.enabled) botTint.onSolid else Color.White

    var localSubmittedSummary by remember(item.entryId) { mutableStateOf<String?>(null) }
    val isLocked = item.resolved || localSubmittedSummary != null
    val receiptSummary = remember(item.resolvedSummary, localSubmittedSummary) {
        formatSubmittedSummary(localSubmittedSummary ?: item.resolvedSummary)
    }

    Surface(
        shape = RoundedCornerShape(RokBotRadius.card),
        color = colors.bgCard,
        border = BorderStroke(RokBotSize.border, colors.border),
        shadowElevation = if (colors.isDark) 0.dp else 2.5.dp,
        modifier = modifier.fillMaxWidth()
    ) {
        AnimatedContent(targetState = isLocked, label = "form_lock_state") { locked ->
            if (locked) {
                LockedSubmittedReceipt(
                    prompt = item.prompt,
                    summary = receiptSummary
                )
            } else if (item.formType == "widget") {
                val widgetDismissLabel = tr("已跳过", "Dismissed")
                WidgetFormBody(
                    item = item,
                    accentColor = accentColor,
                    onAccentColor = onAccentColor,
                    onSubmit = { value ->
                        haptics.confirm()
                        localSubmittedSummary = value
                        onRespondWidget(value)
                    },
                    onDismiss = {
                        haptics.tick()
                        localSubmittedSummary = widgetDismissLabel
                        onDismiss()
                    }
                )
            } else {
                val formDismissLabel = tr("已取消", "Dismissed")
                StructuredFormBody(
                    item = item,
                    accentColor = accentColor,
                    onAccentColor = onAccentColor,
                    onSubmit = { obj, summary ->
                        haptics.confirm()
                        localSubmittedSummary = summary
                        onSubmitForm(obj)
                    },
                    onDismiss = {
                        haptics.tick()
                        localSubmittedSummary = formDismissLabel
                        onDismiss()
                    }
                )
            }
        }
    }
}

@Composable
private fun LockedSubmittedReceipt(
    prompt: String,
    summary: String
) {
    val colors = RokBotPalette
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Icon(
                imageVector = Icons.Rounded.CheckCircle,
                contentDescription = null,
                tint = colors.success,
                modifier = Modifier.size(18.dp)
            )
            Text(
                text = prompt.ifBlank { tr("表单反馈", "Form response") },
                color = colors.textPrimary,
                fontSize = 14.5.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f)
            )
            Surface(
                shape = RoundedCornerShape(RokBotRadius.pill),
                color = colors.success.copy(alpha = 0.14f)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Lock,
                        contentDescription = null,
                        tint = colors.success,
                        modifier = Modifier.size(11.dp)
                    )
                    Text(
                        text = tr("已提交", "Submitted"),
                        color = colors.success,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
        }
        if (summary.isNotBlank()) {
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = colors.bgSurface2,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = summary,
                    color = colors.textSecondary,
                    fontSize = 13.sp,
                    lineHeight = 18.sp,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                )
            }
        }
    }
}

@Composable
private fun WidgetFormBody(
    item: NormalizedChatItem.FormCard,
    accentColor: Color,
    onAccentColor: Color,
    onSubmit: (String) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = RokBotPalette
    val haptics = rememberRokBotHaptics()
    var selectedOption by remember(item.entryId) { mutableStateOf<String?>(null) }
    var useCustomOther by remember(item.entryId) { mutableStateOf(false) }
    var customOtherText by remember(item.entryId) { mutableStateOf("") }
    var freeText by remember(item.entryId) { mutableStateOf("") }
    var validationError by remember(item.entryId) { mutableStateOf<String?>(null) }

    val hasExplicitOther = remember(item.options) { item.options.any(::isOtherOption) }

    Column(
        modifier = Modifier.padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        if (item.prompt.isNotBlank()) {
            Text(
                text = item.prompt,
                color = colors.textPrimary,
                fontSize = 15.5.sp,
                fontWeight = FontWeight.SemiBold,
                lineHeight = 22.sp
            )
        }

        if (item.options.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                item.options.forEachIndexed { idx, opt ->
                    val isOther = isOtherOption(opt)
                    val isSelected = if (isOther) useCustomOther else (!useCustomOther && selectedOption == opt)
                    val badgeChar = ('A' + (idx % 26)).toString()
                    ChoiceOptionCard(
                        badge = badgeChar,
                        label = opt,
                        selected = isSelected,
                        accentColor = accentColor,
                        onAccentColor = onAccentColor,
                        onClick = {
                            haptics.tick()
                            validationError = null
                            if (isOther) {
                                useCustomOther = true
                                selectedOption = opt
                            } else {
                                useCustomOther = false
                                selectedOption = opt
                                onSubmit(opt)
                            }
                        }
                    )
                }
                if (!hasExplicitOther) {
                    val otherBadge = ('A' + (item.options.size % 26)).toString()
                    ChoiceOptionCard(
                        badge = otherBadge,
                        label = tr("其他", "Other"),
                        selected = useCustomOther,
                        accentColor = accentColor,
                        onAccentColor = onAccentColor,
                        onClick = {
                            haptics.tick()
                            validationError = null
                            useCustomOther = !useCustomOther
                            if (!useCustomOther) selectedOption = null
                        }
                    )
                }
            }

            AnimatedVisibility(visible = useCustomOther) {
                OutlinedTextField(
                    value = customOtherText,
                    onValueChange = {
                        customOtherText = it
                        validationError = null
                    },
                    placeholder = { Text(tr("请输入其他内容…", "Enter custom answer…")) },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                )
            }
        } else {
            OutlinedTextField(
                value = freeText,
                onValueChange = {
                    freeText = it
                    validationError = null
                },
                placeholder = { Text(tr("输入回答…", "Type your reply…")) },
                minLines = 2,
                maxLines = 5,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            )
        }

        if (!validationError.isNullOrBlank()) {
            Text(
                text = validationError.orEmpty(),
                color = colors.danger,
                fontSize = 12.sp
            )
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.End,
            verticalAlignment = Alignment.CenterVertically
        ) {
            TextButton(onClick = onDismiss) {
                Text(tr("跳过", "Dismiss"), color = colors.textMuted)
            }
            if (item.options.isEmpty() || useCustomOther) {
                val emptyResponseErr = tr("请输入内容后再提交", "Please enter a response")
                Spacer(Modifier.width(6.dp))
                Button(
                    onClick = {
                        val answer = if (useCustomOther) customOtherText.trim() else freeText.trim()
                        if (answer.isEmpty()) {
                            validationError = emptyResponseErr
                        } else {
                            onSubmit(answer)
                        }
                    },
                    shape = RoundedCornerShape(RokBotRadius.pill),
                    colors = ButtonDefaults.buttonColors(containerColor = accentColor, contentColor = onAccentColor)
                ) {
                    Text(tr("提交", "Submit"), color = onAccentColor)
                }
            }
        }
    }
}

@Composable
private fun StructuredFormBody(
    item: NormalizedChatItem.FormCard,
    accentColor: Color,
    onAccentColor: Color,
    onSubmit: (JsonObject, String) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = RokBotPalette
    val haptics = rememberRokBotHaptics()
    val textValues = remember(item.entryId) { mutableStateMapOf<String, String>() }
    val multiValues = remember(item.entryId) { mutableStateMapOf<String, Set<String>>() }
    val boolValues = remember(item.entryId) { mutableStateMapOf<String, Boolean>() }
    val sliderValues = remember(item.entryId) { mutableStateMapOf<String, Float>() }
    val otherTextValues = remember(item.entryId) { mutableStateMapOf<String, String>() }
    val otherSelectedFlags = remember(item.entryId) { mutableStateMapOf<String, Boolean>() }
    val fieldErrors = remember(item.entryId) { mutableStateMapOf<String, String>() }

    Column(
        modifier = Modifier.padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        if (item.prompt.isNotBlank()) {
            Text(
                text = item.prompt,
                color = colors.textPrimary,
                fontSize = 15.5.sp,
                fontWeight = FontWeight.SemiBold,
                lineHeight = 22.sp
            )
        }

        item.fields.forEach { field ->
            val fType = field.type.lowercase().trim()
            val error = fieldErrors[field.id]
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                val labelText = if (field.required) "${field.label} *" else field.label
                when {
                    fType in setOf("boolean", "bool", "switch", "toggle") -> {
                        val checked = boolValues[field.id] ?: false
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = colors.bgSurface2.copy(alpha = 0.55f),
                            border = BorderStroke(RokBotSize.border, colors.borderSubtle),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 12.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(
                                    text = labelText,
                                    color = colors.textPrimary,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.Medium,
                                    modifier = Modifier.weight(1f).padding(end = 10.dp)
                                )
                                RokBotSwitch(
                                    checked = checked,
                                    onCheckedChange = { next ->
                                        boolValues[field.id] = next
                                        fieldErrors.remove(field.id)
                                    }
                                )
                            }
                        }
                    }

                    fType in setOf("multi-select", "multiselect", "multi_select", "multi", "checkbox", "checkboxes") -> {
                        Text(labelText, color = colors.textSecondary, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                        val selectedSet = multiValues[field.id].orEmpty()
                        val useOther = otherSelectedFlags[field.id] == true
                        val hasExplicitOther = field.options.any(::isOtherOption)
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            field.options.forEachIndexed { idx, opt ->
                                val isOther = isOtherOption(opt)
                                val checked = if (isOther) useOther else (opt in selectedSet)
                                ChoiceOptionCard(
                                    badge = ('A' + (idx % 26)).toString(),
                                    label = opt,
                                    selected = checked,
                                    accentColor = accentColor,
                                    onAccentColor = onAccentColor,
                                    showCheckWhenSelected = true,
                                    onClick = {
                                        haptics.tick()
                                        fieldErrors.remove(field.id)
                                        if (isOther) {
                                            otherSelectedFlags[field.id] = !useOther
                                        } else {
                                            multiValues[field.id] = if (opt in selectedSet) selectedSet - opt else selectedSet + opt
                                        }
                                    }
                                )
                            }
                            if (!hasExplicitOther) {
                                ChoiceOptionCard(
                                    badge = ('A' + (field.options.size % 26)).toString(),
                                    label = tr("其他", "Other"),
                                    selected = useOther,
                                    accentColor = accentColor,
                                    onAccentColor = onAccentColor,
                                    showCheckWhenSelected = true,
                                    onClick = {
                                        haptics.tick()
                                        fieldErrors.remove(field.id)
                                        otherSelectedFlags[field.id] = !useOther
                                    }
                                )
                            }
                        }
                        AnimatedVisibility(visible = useOther) {
                            OutlinedTextField(
                                value = otherTextValues[field.id].orEmpty(),
                                onValueChange = {
                                    otherTextValues[field.id] = it
                                    fieldErrors.remove(field.id)
                                },
                                placeholder = { Text(tr("请输入其他选项…", "Specify other…")) },
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }

                    fType in setOf("choice", "select", "radio", "single", "single-select") || field.options.isNotEmpty() -> {
                        Text(labelText, color = colors.textSecondary, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                        val selected = textValues[field.id]
                        val useOther = otherSelectedFlags[field.id] == true
                        val hasExplicitOther = field.options.any(::isOtherOption)
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            field.options.forEachIndexed { idx, opt ->
                                val isOther = isOtherOption(opt)
                                val isSelected = if (isOther) useOther else (!useOther && selected == opt)
                                ChoiceOptionCard(
                                    badge = ('A' + (idx % 26)).toString(),
                                    label = opt,
                                    selected = isSelected,
                                    accentColor = accentColor,
                                    onAccentColor = onAccentColor,
                                    onClick = {
                                        haptics.tick()
                                        fieldErrors.remove(field.id)
                                        if (isOther) {
                                            otherSelectedFlags[field.id] = true
                                            textValues.remove(field.id)
                                        } else {
                                            otherSelectedFlags[field.id] = false
                                            textValues[field.id] = opt
                                        }
                                    }
                                )
                            }
                            if (!hasExplicitOther) {
                                ChoiceOptionCard(
                                    badge = ('A' + (field.options.size % 26)).toString(),
                                    label = tr("其他", "Other"),
                                    selected = useOther,
                                    accentColor = accentColor,
                                    onAccentColor = onAccentColor,
                                    onClick = {
                                        haptics.tick()
                                        fieldErrors.remove(field.id)
                                        otherSelectedFlags[field.id] = !useOther
                                        if (otherSelectedFlags[field.id] == true) {
                                            textValues.remove(field.id)
                                        }
                                    }
                                )
                            }
                        }
                        AnimatedVisibility(visible = useOther) {
                            OutlinedTextField(
                                value = otherTextValues[field.id].orEmpty(),
                                onValueChange = {
                                    otherTextValues[field.id] = it
                                    fieldErrors.remove(field.id)
                                },
                                placeholder = { Text(tr("请输入其他选项…", "Specify other…")) },
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }

                    fType in setOf("slider", "range") -> {
                        val minVal = field.options.getOrNull(0)?.toFloatOrNull() ?: 0f
                        val maxVal = field.options.getOrNull(1)?.toFloatOrNull()?.takeIf { it > minVal } ?: 100f
                        val current = sliderValues[field.id] ?: ((minVal + maxVal) / 2f).roundToInt().toFloat()
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(labelText, color = colors.textSecondary, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                            Surface(
                                shape = RoundedCornerShape(RokBotRadius.pill),
                                color = accentColor.copy(alpha = 0.14f)
                            ) {
                                Text(
                                    text = current.roundToInt().toString(),
                                    color = accentColor,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    fontFamily = FontFamily.Monospace,
                                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp)
                                )
                            }
                        }
                        Slider(
                            value = current.coerceIn(minVal, maxVal),
                            onValueChange = { next ->
                                sliderValues[field.id] = next.roundToInt().toFloat()
                                fieldErrors.remove(field.id)
                            },
                            valueRange = minVal..maxVal,
                            colors = SliderDefaults.colors(
                                thumbColor = accentColor,
                                activeTrackColor = accentColor
                            )
                        )
                    }

                    fType in setOf("number", "int", "float", "numeric") -> {
                        val rawNum = textValues[field.id].orEmpty()
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            OutlinedTextField(
                                value = rawNum,
                                onValueChange = {
                                    textValues[field.id] = it
                                    fieldErrors.remove(field.id)
                                },
                                label = { Text(labelText) },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                isError = error != null,
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.weight(1f)
                            )
                            Surface(
                                onClick = {
                                    haptics.tick()
                                    val cur = rawNum.toIntOrNull() ?: 0
                                    textValues[field.id] = (cur - 1).toString()
                                    fieldErrors.remove(field.id)
                                },
                                shape = RoundedCornerShape(10.dp),
                                color = colors.bgSurface2,
                                border = BorderStroke(RokBotSize.border, colors.border),
                                modifier = Modifier.size(40.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(Icons.Rounded.Remove, contentDescription = null, tint = colors.textPrimary, modifier = Modifier.size(18.dp))
                                }
                            }
                            Surface(
                                onClick = {
                                    haptics.tick()
                                    val cur = rawNum.toIntOrNull() ?: 0
                                    textValues[field.id] = (cur + 1).toString()
                                    fieldErrors.remove(field.id)
                                },
                                shape = RoundedCornerShape(10.dp),
                                color = colors.bgSurface2,
                                border = BorderStroke(RokBotSize.border, colors.border),
                                modifier = Modifier.size(40.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(Icons.Rounded.Add, contentDescription = null, tint = colors.textPrimary, modifier = Modifier.size(18.dp))
                                }
                            }
                        }
                    }

                    fType in setOf("textarea", "multiline", "longtext") -> {
                        OutlinedTextField(
                            value = textValues[field.id].orEmpty(),
                            onValueChange = {
                                textValues[field.id] = it
                                fieldErrors.remove(field.id)
                            },
                            label = { Text(labelText) },
                            minLines = 3,
                            maxLines = 6,
                            isError = error != null,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth()
                        )
                    }

                    else -> {
                        OutlinedTextField(
                            value = textValues[field.id].orEmpty(),
                            onValueChange = {
                                textValues[field.id] = it
                                fieldErrors.remove(field.id)
                            },
                            label = { Text(labelText) },
                            singleLine = true,
                            isError = error != null,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                }

                if (!error.isNullOrBlank()) {
                    Text(
                        text = error,
                        color = colors.danger,
                        fontSize = 11.5.sp
                    )
                }
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.End,
            verticalAlignment = Alignment.CenterVertically
        ) {
            TextButton(onClick = onDismiss) {
                Text(tr("取消", "Dismiss"), color = colors.textMuted)
            }
            Spacer(Modifier.width(6.dp))
            Button(
                onClick = {
                    val errors = validateStructuredForm(
                        fields = item.fields,
                        textValues = textValues,
                        multiValues = multiValues,
                        boolValues = boolValues,
                        sliderValues = sliderValues,
                        otherSelectedFlags = otherSelectedFlags,
                        otherTextValues = otherTextValues
                    )
                    fieldErrors.clear()
                    fieldErrors.putAll(errors)
                    if (errors.isEmpty()) {
                        val payload = buildStructuredFormPayload(
                            fields = item.fields,
                            textValues = textValues,
                            multiValues = multiValues,
                            boolValues = boolValues,
                            sliderValues = sliderValues,
                            otherSelectedFlags = otherSelectedFlags,
                            otherTextValues = otherTextValues
                        )
                        onSubmit(payload, formatSubmittedSummary(payload.toString()))
                    } else {
                        haptics.reject()
                    }
                },
                shape = RoundedCornerShape(RokBotRadius.pill),
                colors = ButtonDefaults.buttonColors(containerColor = accentColor, contentColor = onAccentColor)
            ) {
                Text(tr("提交", "Submit"), color = onAccentColor)
            }
        }
    }
}

@Composable
private fun ChoiceOptionCard(
    badge: String,
    label: String,
    selected: Boolean,
    accentColor: Color,
    onAccentColor: Color,
    showCheckWhenSelected: Boolean = false,
    onClick: () -> Unit
) {
    val colors = RokBotPalette
    val bg by animateColorAsState(
        targetValue = if (selected) accentColor.copy(alpha = 0.11f) else colors.bgSurface2.copy(alpha = 0.55f),
        animationSpec = RokBotMotion.dampedColorSpring,
        label = "choice_card_bg"
    )
    val borderCol by animateColorAsState(
        targetValue = if (selected) accentColor else colors.border,
        animationSpec = RokBotMotion.dampedColorSpring,
        label = "choice_card_border"
    )
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(12.dp),
        color = bg,
        border = BorderStroke(if (selected) 1.5.dp else RokBotSize.border, borderCol),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(26.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(if (selected) accentColor else colors.bgCard),
                contentAlignment = Alignment.Center
            ) {
                if (selected && showCheckWhenSelected) {
                    Icon(
                        imageVector = Icons.Rounded.Check,
                        contentDescription = null,
                        tint = onAccentColor,
                        modifier = Modifier.size(15.dp)
                    )
                } else {
                    Text(
                        text = badge,
                        color = if (selected) onAccentColor else colors.textSecondary,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
            Text(
                text = label,
                color = colors.textPrimary,
                fontSize = 14.sp,
                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                modifier = Modifier.weight(1f)
            )
        }
    }
}

private fun validateStructuredForm(
    fields: List<FormFieldSpec>,
    textValues: Map<String, String>,
    multiValues: Map<String, Set<String>>,
    boolValues: Map<String, Boolean>,
    sliderValues: Map<String, Float>,
    otherSelectedFlags: Map<String, Boolean>,
    otherTextValues: Map<String, String>
): Map<String, String> {
    val errs = mutableMapOf<String, String>()
    for (field in fields) {
        val fType = field.type.lowercase().trim()
        val useOther = otherSelectedFlags[field.id] == true
        val otherText = otherTextValues[field.id].orEmpty().trim()
        if (useOther && otherText.isEmpty()) {
            errs[field.id] = "请填写“其他”内容 / Please specify 'Other'"
            continue
        }
        if (fType in setOf("number", "int", "float", "numeric")) {
            val raw = textValues[field.id].orEmpty().trim()
            if (raw.isNotEmpty() && raw.toDoubleOrNull() == null) {
                errs[field.id] = "请输入有效数字 / Enter a valid number"
                continue
            }
            if (field.required && raw.isEmpty()) {
                errs[field.id] = "此项为必填 / Required"
            }
            continue
        }
        if (!field.required) continue
        when {
            fType in setOf("boolean", "bool", "switch", "toggle") -> {
                if (field.id !in boolValues) {
                    // Boolean defaults cleanly to false if untouched
                }
            }
            fType in setOf("slider", "range") -> {
                // Slider always has a valid midpoint/selected value
            }
            fType in setOf("multi-select", "multiselect", "multi_select", "multi", "checkbox", "checkboxes") -> {
                val chosen = multiValues[field.id].orEmpty()
                if (chosen.isEmpty() && !(useOther && otherText.isNotEmpty())) {
                    errs[field.id] = "请至少选择一项 / Select at least one"
                }
            }
            else -> {
                val v = if (useOther) otherText else textValues[field.id].orEmpty().trim()
                if (v.isEmpty()) {
                    errs[field.id] = "此项为必填 / Required"
                }
            }
        }
    }
    return errs
}

private fun buildStructuredFormPayload(
    fields: List<FormFieldSpec>,
    textValues: Map<String, String>,
    multiValues: Map<String, Set<String>>,
    boolValues: Map<String, Boolean>,
    sliderValues: Map<String, Float>,
    otherSelectedFlags: Map<String, Boolean>,
    otherTextValues: Map<String, String>
): JsonObject = buildJsonObject {
    for (field in fields) {
        val fType = field.type.lowercase().trim()
        val useOther = otherSelectedFlags[field.id] == true
        val otherText = otherTextValues[field.id].orEmpty().trim()
        when {
            fType in setOf("boolean", "bool", "switch", "toggle") -> {
                put(field.id, JsonPrimitive(boolValues[field.id] ?: false))
            }
            fType in setOf("slider", "range") -> {
                val minVal = field.options.getOrNull(0)?.toFloatOrNull() ?: 0f
                val maxVal = field.options.getOrNull(1)?.toFloatOrNull()?.takeIf { it > minVal } ?: 100f
                val v = (sliderValues[field.id] ?: ((minVal + maxVal) / 2f)).roundToInt()
                put(field.id, JsonPrimitive(v))
            }
            fType in setOf("number", "int", "float", "numeric") -> {
                val raw = textValues[field.id].orEmpty().trim()
                val asDouble = raw.toDoubleOrNull()
                if (asDouble != null) {
                    if (asDouble % 1.0 == 0.0) put(field.id, JsonPrimitive(asDouble.toLong()))
                    else put(field.id, JsonPrimitive(asDouble))
                } else {
                    put(field.id, JsonPrimitive(raw))
                }
            }
            fType in setOf("multi-select", "multiselect", "multi_select", "multi", "checkbox", "checkboxes") -> {
                val combined = buildList {
                    addAll(multiValues[field.id].orEmpty())
                    if (useOther && otherText.isNotEmpty()) add(otherText)
                }
                put(field.id, JsonArray(combined.map { JsonPrimitive(it) }))
            }
            else -> {
                val v = if (useOther) otherText else textValues[field.id].orEmpty()
                put(field.id, JsonPrimitive(v))
            }
        }
    }
}
