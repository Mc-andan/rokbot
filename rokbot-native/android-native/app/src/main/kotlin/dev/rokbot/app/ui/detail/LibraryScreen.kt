package dev.rokbot.app.ui.detail

import android.net.Uri
import android.provider.OpenableColumns
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import coil3.network.NetworkHeaders
import coil3.network.httpHeaders
import coil3.request.ImageRequest
import dev.rokbot.app.data.model.AttachmentRef
import dev.rokbot.app.data.model.LibraryDoc
import dev.rokbot.app.data.model.LibraryPin
import dev.rokbot.app.data.model.LocalFileItem
import dev.rokbot.app.data.repo.ChatRepository
import dev.rokbot.app.ui.chat.FilePreviewSheet
import dev.rokbot.app.ui.chat.MediaLightboxDialog
import dev.rokbot.app.ui.chat.MediaLightboxItem
import dev.rokbot.app.ui.components.CircleIconButton
import dev.rokbot.app.ui.components.InsetDivider
import dev.rokbot.app.ui.components.InsetGroup
import dev.rokbot.app.ui.components.RokBotSegmentedTabs
import dev.rokbot.app.ui.components.rememberRokBotHaptics
import dev.rokbot.app.ui.theme.LocalIsChinese
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import dev.rokbot.design.tokens.RokBotRadius
import dev.rokbot.nativeapp.Storage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale

private const val MAX_LIBRARY_UPLOAD_BYTES = 20L * 1024L * 1024L

private enum class LibraryFilterTab { ALL, FILES, MEDIA, DOCS, PINNED }

private fun isMediaFile(item: LocalFileItem): Boolean {
    val mime = item.contentType.lowercase(Locale.US)
    val ext = item.name.substringAfterLast('.', "").lowercase(Locale.US)
    return mime.startsWith("image/") ||
        mime.startsWith("video/") ||
        ext in setOf("png", "jpg", "jpeg", "gif", "webp", "heic", "bmp", "mp4", "mov", "webm", "mkv")
}

private fun isVideoFile(item: LocalFileItem): Boolean {
    val mime = item.contentType.lowercase(Locale.US)
    val ext = item.name.substringAfterLast('.', "").lowercase(Locale.US)
    return mime.startsWith("video/") || ext in setOf("mp4", "mov", "webm", "mkv")
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LibraryScreen(
    agentId: String,
    agentName: String,
    repository: ChatRepository,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    val colors = RokBotPalette
    val isZh = LocalIsChinese.current
    val haptics = rememberRokBotHaptics()
    val scope = rememberCoroutineScope()

    var filter by remember { mutableStateOf(LibraryFilterTab.ALL) }
    var searchQuery by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var uploading by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    var files by remember { mutableStateOf<List<LocalFileItem>>(emptyList()) }
    var canEditFiles by remember { mutableStateOf(true) }
    var pins by remember { mutableStateOf<List<LibraryPin>>(emptyList()) }
    var docs by remember { mutableStateOf<List<LibraryDoc>>(emptyList()) }

    var previewAttachment by remember { mutableStateOf<AttachmentRef?>(null) }
    var lightboxState by remember { mutableStateOf<Pair<List<MediaLightboxItem>, Int>?>(null) }
    var editingDoc by remember { mutableStateOf<LibraryDoc?>(null) }
    var creatingTextDoc by remember { mutableStateOf(false) }
    var pendingDeleteFile by remember { mutableStateOf<LocalFileItem?>(null) }
    var pendingDeleteDoc by remember { mutableStateOf<LibraryDoc?>(null) }

    val gatewayUrl = remember(context) { Storage.getGatewayUrl(context).orEmpty() }
    val authToken = remember(context) { Storage.getToken(context).orEmpty() }
    val authHeaders = remember(authToken) {
        if (authToken.isNotBlank()) mapOf("Authorization" to "Bearer $authToken") else emptyMap()
    }

    suspend fun refreshAll() {
        loading = true
        errorMessage = null
        runCatching {
            coroutineScope {
                val filesDef = async { repository.api.listLibraryFiles(agentId) }
                val pinsDef = async { runCatching { repository.api.listLibraryPins(agentId) }.getOrDefault(emptyList()) }
                val docsDef = async { runCatching { repository.api.listLibraryDocs(agentId) }.getOrDefault(emptyList()) }
                val filesRes = filesDef.await()
                Triple(filesRes, pinsDef.await(), docsDef.await())
            }
        }.onSuccess { (filesRes, pinList, docList) ->
            files = filesRes.files
            canEditFiles = filesRes.canEdit
            pins = pinList
            docs = docList
        }.onFailure { err ->
            errorMessage = err.message ?: (if (isZh) "加载资料库失败" else "Failed to load library")
        }
        loading = false
    }

    LaunchedEffect(agentId) {
        refreshAll()
    }

    val filePicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            uploading = true
            runCatching {
                val (fileName, mimeType, bytes) = withContext(Dispatchers.IO) {
                    val cr = context.contentResolver
                    var name = "upload.bin"
                    cr.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                        if (c.moveToFirst()) {
                            val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                            if (idx >= 0) {
                                name = c.getString(idx)?.takeIf { it.isNotBlank() } ?: name
                            }
                        }
                    }
                    val mime = cr.getType(uri) ?: "application/octet-stream"
                    val raw = cr.openInputStream(uri)?.use { it.readBytes() }
                        ?: throw IllegalStateException("Cannot read selected file")
                    if (raw.size.toLong() > MAX_LIBRARY_UPLOAD_BYTES) {
                        throw IllegalStateException("File exceeds 20 MB limit")
                    }
                    Triple(name, mime, raw)
                }
                repository.api.uploadLibraryFile(agentId, fileName, mimeType, bytes)
            }.onSuccess {
                haptics.confirm()
                Toast.makeText(context, if (isZh) "已上传" else "Uploaded", Toast.LENGTH_SHORT).show()
                refreshAll()
            }.onFailure { err ->
                Toast.makeText(
                    context,
                    err.message ?: (if (isZh) "上传失败" else "Upload failed"),
                    Toast.LENGTH_SHORT
                ).show()
            }
            uploading = false
        }
    }

    val q = searchQuery.trim().lowercase(Locale.US)
    val pinnedTargetKeys = remember(pins) {
        pins.map { "${it.targetKind}:${it.targetId}" }.toSet()
    }

    val filteredFiles = remember(files, filter, q, pinnedTargetKeys) {
        files.filter { item ->
            val tabMatch = when (filter) {
                LibraryFilterTab.ALL, LibraryFilterTab.FILES -> true
                LibraryFilterTab.MEDIA -> isMediaFile(item)
                LibraryFilterTab.DOCS -> false
                LibraryFilterTab.PINNED -> pinnedTargetKeys.contains("file:${item.name}") || pinnedTargetKeys.contains("file:${item.path}")
            }
            val queryMatch = q.isEmpty() || item.name.lowercase(Locale.US).contains(q)
            tabMatch && queryMatch
        }
    }

    val filteredDocs = remember(docs, filter, q, pinnedTargetKeys) {
        docs.filter { doc ->
            val tabMatch = when (filter) {
                LibraryFilterTab.ALL, LibraryFilterTab.DOCS -> true
                LibraryFilterTab.FILES, LibraryFilterTab.MEDIA -> false
                LibraryFilterTab.PINNED -> pinnedTargetKeys.contains("doc:${doc.id}")
            }
            val queryMatch = q.isEmpty() ||
                doc.title.lowercase(Locale.US).contains(q) ||
                doc.content.lowercase(Locale.US).contains(q)
            tabMatch && queryMatch
        }
    }

    val pageBg = if (colors.isDark) colors.bgPaper else colors.bgSidebar
    Scaffold(containerColor = pageBg) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                CircleIconButton(
                    icon = Icons.AutoMirrored.Rounded.ArrowBack,
                    contentDescription = tr("返回", "Back"),
                    onClick = onBack
                )
                Spacer(Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = tr("资料库", "Library"),
                        color = colors.textPrimary,
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1
                    )
                    if (agentName.isNotBlank()) {
                        Text(
                            text = agentName,
                            color = colors.textMuted,
                            fontSize = 12.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
                CircleIconButton(
                    icon = Icons.Rounded.NoteAdd,
                    contentDescription = tr("新建文档", "New note"),
                    onClick = {
                        haptics.tick()
                        creatingTextDoc = true
                    }
                )
                if (canEditFiles) {
                    Spacer(Modifier.width(8.dp))
                    CircleIconButton(
                        icon = Icons.Rounded.UploadFile,
                        contentDescription = tr("上传文件", "Upload file"),
                        onClick = {
                            if (!uploading) {
                                haptics.tick()
                                filePicker.launch(arrayOf("*/*"))
                            }
                        }
                    )
                }
            }

            Column(
                modifier = Modifier.padding(horizontal = 16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = { searchQuery = it },
                    placeholder = { Text(tr("搜索文件名或文档内容", "Search files or docs"), fontSize = 14.sp) },
                    leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                    trailingIcon = {
                        if (searchQuery.isNotEmpty()) {
                            IconButton(onClick = { searchQuery = "" }) {
                                Icon(Icons.Rounded.Close, contentDescription = tr("清除", "Clear"))
                            }
                        }
                    },
                    singleLine = true,
                    shape = RoundedCornerShape(RokBotRadius.card),
                    modifier = Modifier.fillMaxWidth()
                )

                val tabs = listOf(
                    LibraryFilterTab.ALL,
                    LibraryFilterTab.FILES,
                    LibraryFilterTab.MEDIA,
                    LibraryFilterTab.DOCS,
                    LibraryFilterTab.PINNED
                )
                RokBotSegmentedTabs(
                    items = tabs,
                    selectedIndex = tabs.indexOf(filter).coerceAtLeast(0),
                    onSelect = { idx ->
                        haptics.tick()
                        filter = tabs[idx]
                    },
                    labelProvider = { tab ->
                        when (tab) {
                            LibraryFilterTab.ALL -> if (isZh) "全部" else "All"
                            LibraryFilterTab.FILES -> if (isZh) "文件" else "Files"
                            LibraryFilterTab.MEDIA -> if (isZh) "媒体" else "Media"
                            LibraryFilterTab.DOCS -> if (isZh) "文档" else "Docs"
                            LibraryFilterTab.PINNED -> if (isZh) "置顶" else "Pinned"
                        }
                    }
                )
            }

            if (uploading) {
                LinearProgressIndicator(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 6.dp),
                    color = colors.accent
                )
            }

            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                if (loading && files.isEmpty() && docs.isEmpty()) {
                    item {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 48.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            CircularProgressIndicator(color = colors.accent, strokeWidth = 2.5.dp)
                        }
                    }
                } else if (errorMessage != null && files.isEmpty() && docs.isEmpty()) {
                    item {
                        Surface(
                            shape = RoundedCornerShape(RokBotRadius.card),
                            color = colors.danger.copy(alpha = 0.1f),
                            border = BorderStroke(1.dp, colors.danger.copy(alpha = 0.25f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Text(errorMessage.orEmpty(), color = colors.danger, fontSize = 13.sp)
                                Button(
                                    onClick = { scope.launch { refreshAll() } },
                                    colors = ButtonDefaults.buttonColors(containerColor = colors.danger)
                                ) {
                                    Text(tr("重试", "Retry"), color = Color.White)
                                }
                            }
                        }
                    }
                } else if (filteredFiles.isEmpty() && filteredDocs.isEmpty()) {
                    item {
                        Surface(
                            shape = RoundedCornerShape(RokBotRadius.card),
                            color = colors.bgPaper,
                            border = BorderStroke(0.8.dp, colors.border),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                modifier = Modifier.padding(24.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Icon(
                                    Icons.Rounded.FolderOpen,
                                    contentDescription = null,
                                    tint = colors.textMuted,
                                    modifier = Modifier.size(32.dp)
                                )
                                Text(
                                    text = tr("暂无匹配项目", "Nothing here yet"),
                                    color = colors.textSecondary,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.Medium
                                )
                            }
                        }
                    }
                } else {
                    if (filteredDocs.isNotEmpty()) {
                        item {
                            Text(
                                text = tr("笔记与文档 (${filteredDocs.size})", "Docs (${filteredDocs.size})"),
                                color = colors.textMuted,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.padding(horizontal = 4.dp)
                            )
                        }
                        item {
                            InsetGroup {
                                filteredDocs.forEachIndexed { idx, doc ->
                                    val isPinned = pinnedTargetKeys.contains("doc:${doc.id}")
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clickable { editingDoc = doc }
                                            .padding(horizontal = 16.dp, vertical = 12.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Icon(
                                            Icons.Rounded.Description,
                                            contentDescription = null,
                                            tint = colors.accent,
                                            modifier = Modifier.size(22.dp)
                                        )
                                        Spacer(Modifier.width(12.dp))
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = doc.title.ifBlank { tr("未命名笔记", "Untitled note") },
                                                color = colors.textPrimary,
                                                fontSize = 15.sp,
                                                fontWeight = FontWeight.Medium,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                            Text(
                                                text = doc.content.lineSequence().firstOrNull()?.take(80).orEmpty(),
                                                color = colors.textMuted,
                                                fontSize = 12.sp,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                        IconButton(onClick = {
                                            scope.launch {
                                                runCatching {
                                                    val res = repository.api.setLibraryPin(
                                                        agentId = agentId,
                                                        targetKind = "doc",
                                                        targetId = doc.id,
                                                        pinned = !isPinned,
                                                        title = doc.title
                                                    )
                                                    pins = res.pins
                                                    haptics.tick()
                                                }
                                            }
                                        }) {
                                            Icon(
                                                imageVector = if (isPinned) Icons.Rounded.PushPin else Icons.Rounded.BookmarkBorder,
                                                contentDescription = tr("置顶", "Pin"),
                                                tint = if (isPinned) colors.accent else colors.textMuted,
                                                modifier = Modifier.size(18.dp)
                                            )
                                        }
                                        IconButton(onClick = { pendingDeleteDoc = doc }) {
                                            Icon(
                                                Icons.Rounded.DeleteOutline,
                                                contentDescription = tr("删除", "Delete"),
                                                tint = colors.danger,
                                                modifier = Modifier.size(18.dp)
                                            )
                                        }
                                    }
                                    if (idx < filteredDocs.lastIndex) InsetDivider()
                                }
                            }
                        }
                    }

                    if (filteredFiles.isNotEmpty()) {
                        item {
                            Text(
                                text = tr("文件与媒体 (${filteredFiles.size})", "Files & Media (${filteredFiles.size})"),
                                color = colors.textMuted,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.padding(horizontal = 4.dp)
                            )
                        }
                        item {
                            val mediaFiles = filteredFiles.filter { isMediaFile(it) }
                            val lightboxItems = mediaFiles.map { m ->
                                val url = repository.api.libraryFileContentUrl(gatewayUrl, agentId, m.name)
                                MediaLightboxItem(
                                    source = url,
                                    name = m.name,
                                    mimeType = m.contentType,
                                    headers = authHeaders,
                                    isVideo = isVideoFile(m)
                                )
                            }

                            InsetGroup {
                                filteredFiles.forEachIndexed { idx, file ->
                                    val media = isMediaFile(file)
                                    val isPinned = pinnedTargetKeys.contains("file:${file.name}") ||
                                        pinnedTargetKeys.contains("file:${file.path}")
                                    val contentUrl = repository.api.libraryFileContentUrl(gatewayUrl, agentId, file.name)

                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clickable {
                                                if (media) {
                                                    val mediaIdx = mediaFiles.indexOfFirst { it.name == file.name }.coerceAtLeast(0)
                                                    lightboxState = lightboxItems to mediaIdx
                                                } else {
                                                    previewAttachment = AttachmentRef(
                                                        kind = "file",
                                                        path = file.path.ifBlank { file.name },
                                                        url = contentUrl,
                                                        fileName = file.name,
                                                        name = file.name,
                                                        mimeType = file.contentType,
                                                        sizeBytes = file.sizeBytes
                                                    )
                                                }
                                            }
                                            .padding(horizontal = 16.dp, vertical = 12.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        if (media && !isVideoFile(file)) {
                                            AsyncImage(
                                                model = ImageRequest.Builder(context)
                                                    .data(contentUrl)
                                                    .apply {
                                                        if (authHeaders.isNotEmpty()) {
                                                            val hb = NetworkHeaders.Builder()
                                                            authHeaders.forEach { (k, v) -> hb[k] = v }
                                                            httpHeaders(hb.build())
                                                        }
                                                    }
                                                    .build(),
                                                contentDescription = file.name,
                                                contentScale = ContentScale.Crop,
                                                modifier = Modifier
                                                    .size(40.dp)
                                                    .clip(RoundedCornerShape(8.dp))
                                                    .background(colors.bgSurface2)
                                            )
                                        } else {
                                            Surface(
                                                shape = RoundedCornerShape(8.dp),
                                                color = colors.bgSurface2,
                                                modifier = Modifier.size(40.dp)
                                            ) {
                                                Box(contentAlignment = Alignment.Center) {
                                                    Icon(
                                                        imageVector = if (media) Icons.Rounded.PlayCircleOutline else Icons.Rounded.InsertDriveFile,
                                                        contentDescription = null,
                                                        tint = colors.accent,
                                                        modifier = Modifier.size(22.dp)
                                                    )
                                                }
                                            }
                                        }
                                        Spacer(Modifier.width(12.dp))
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = file.name,
                                                color = colors.textPrimary,
                                                fontSize = 14.sp,
                                                fontWeight = FontWeight.Medium,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                            Text(
                                                text = formatLibrarySize(file.sizeBytes, isZh),
                                                color = colors.textMuted,
                                                fontSize = 12.sp
                                            )
                                        }
                                        IconButton(onClick = {
                                            scope.launch {
                                                runCatching {
                                                    val res = repository.api.setLibraryPin(
                                                        agentId = agentId,
                                                        targetKind = "file",
                                                        targetId = file.name,
                                                        pinned = !isPinned,
                                                        title = file.name
                                                    )
                                                    pins = res.pins
                                                    haptics.tick()
                                                }
                                            }
                                        }) {
                                            Icon(
                                                imageVector = if (isPinned) Icons.Rounded.PushPin else Icons.Rounded.BookmarkBorder,
                                                contentDescription = tr("置顶", "Pin"),
                                                tint = if (isPinned) colors.accent else colors.textMuted,
                                                modifier = Modifier.size(18.dp)
                                            )
                                        }
                                        if (canEditFiles) {
                                            IconButton(onClick = { pendingDeleteFile = file }) {
                                                Icon(
                                                    Icons.Rounded.DeleteOutline,
                                                    contentDescription = tr("删除", "Delete"),
                                                    tint = colors.danger,
                                                    modifier = Modifier.size(18.dp)
                                                )
                                            }
                                        }
                                    }
                                    if (idx < filteredFiles.lastIndex) InsetDivider()
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // Pinch-zoomable MediaLightbox for images/video
    lightboxState?.let { (items, idx) ->
        MediaLightboxDialog(
            images = items,
            initialIndex = idx,
            onDismiss = { lightboxState = null }
        )
    }

    // FilePreviewSheet for documents/text/code/pdf/audio
    previewAttachment?.let { ref ->
        FilePreviewSheet(
            ref = ref,
            agentId = agentId,
            repository = repository,
            onDismiss = { previewAttachment = null }
        )
    }

    // Text doc create / edit dialog
    if (creatingTextDoc || editingDoc != null) {
        val current = editingDoc
        var docTitle by remember(current) { mutableStateOf(current?.title.orEmpty()) }
        var docContent by remember(current) { mutableStateOf(current?.content.orEmpty()) }
        var savingDoc by remember { mutableStateOf(false) }

        AlertDialog(
            onDismissRequest = {
                if (!savingDoc) {
                    creatingTextDoc = false
                    editingDoc = null
                }
            },
            title = {
                Text(
                    if (current == null) tr("新建笔记", "New note") else tr("编辑笔记", "Edit note")
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = docTitle,
                        onValueChange = { docTitle = it },
                        label = { Text(tr("标题", "Title")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = docContent,
                        onValueChange = { docContent = it },
                        label = { Text(tr("内容", "Content")) },
                        minLines = 5,
                        maxLines = 10,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    enabled = !savingDoc && docTitle.isNotBlank(),
                    onClick = {
                        savingDoc = true
                        scope.launch {
                            runCatching {
                                if (current == null) {
                                    repository.api.createLibraryDoc(agentId, docTitle.trim(), docContent)
                                } else {
                                    repository.api.updateLibraryDoc(current.id, docTitle.trim(), docContent)
                                }
                            }.onSuccess {
                                haptics.confirm()
                                creatingTextDoc = false
                                editingDoc = null
                                refreshAll()
                            }.onFailure { err ->
                                Toast.makeText(context, err.message ?: "Error", Toast.LENGTH_SHORT).show()
                            }
                            savingDoc = false
                        }
                    }
                ) {
                    Text(if (savingDoc) tr("保存中…", "Saving…") else tr("保存", "Save"))
                }
            },
            dismissButton = {
                TextButton(
                    enabled = !savingDoc,
                    onClick = {
                        creatingTextDoc = false
                        editingDoc = null
                    }
                ) {
                    Text(tr("取消", "Cancel"))
                }
            }
        )
    }

    pendingDeleteFile?.let { file ->
        AlertDialog(
            onDismissRequest = { pendingDeleteFile = null },
            title = { Text(tr("删除文件", "Delete file")) },
            text = { Text(tr("确认从资料库永久删除「${file.name}」？", "Permanently delete \"${file.name}\" from library?")) },
            confirmButton = {
                TextButton(onClick = {
                    val target = file
                    pendingDeleteFile = null
                    scope.launch {
                        runCatching {
                            repository.api.deleteLibraryFile(agentId, target.name)
                        }.onSuccess {
                            haptics.destructiveConfirm()
                            refreshAll()
                        }.onFailure { err ->
                            Toast.makeText(context, err.message ?: "Delete failed", Toast.LENGTH_SHORT).show()
                        }
                    }
                }) {
                    Text(tr("删除", "Delete"), color = colors.danger)
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteFile = null }) {
                    Text(tr("取消", "Cancel"))
                }
            }
        )
    }

    pendingDeleteDoc?.let { doc ->
        AlertDialog(
            onDismissRequest = { pendingDeleteDoc = null },
            title = { Text(tr("删除笔记", "Delete note")) },
            text = { Text(tr("确认删除「${doc.title}」？", "Delete \"${doc.title}\"?")) },
            confirmButton = {
                TextButton(onClick = {
                    val target = doc
                    pendingDeleteDoc = null
                    scope.launch {
                        runCatching {
                            repository.api.deleteLibraryDoc(target.id)
                        }.onSuccess {
                            haptics.destructiveConfirm()
                            refreshAll()
                        }.onFailure { err ->
                            Toast.makeText(context, err.message ?: "Delete failed", Toast.LENGTH_SHORT).show()
                        }
                    }
                }) {
                    Text(tr("删除", "Delete"), color = colors.danger)
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteDoc = null }) {
                    Text(tr("取消", "Cancel"))
                }
            }
        )
    }
}

private fun formatLibrarySize(bytes: Long, isZh: Boolean): String {
    if (bytes <= 0L) return if (isZh) "0 B" else "0 B"
    if (bytes < 1024L) return "$bytes B"
    val kb = bytes / 1024.0
    if (kb < 1024.0) return String.format(Locale.US, "%.1f KB", kb)
    val mb = kb / 1024.0
    return String.format(Locale.US, "%.1f MB", mb)
}
