import PhotosUI
import RokBotCore
import SwiftUI
import UIKit
import UniformTypeIdentifiers

struct ChatView: View {
    let agentId: String
    @Bindable var session: AppSessionViewModel
    let onBack: () -> Void
    let onOpenDetail: (String) -> Void

    @State private var vm: ChatViewModel
    @Environment(\.colorScheme) private var scheme

    @State private var showAttachSheet = false
    @State private var showPhotosPicker = false
    @State private var selectedPhotoItems: [PhotosPickerItem] = []
    @State private var showFileImporter = false
    @State private var showVoiceCall = false
    @State private var showTaskProgressCard = false
    @State private var showSearchInChat = false
    @State private var showStartFreshConfirm = false
    @State private var showDeleteConfirm = false
    @State private var showVNC = false
    @State private var vncURL: URL?
    @State private var vncToken: String?
    @State private var showContextSheet = false
    @State private var contextJSON: JSONValue?
    @State private var lightboxImage: UIImage?
    @State private var timestampPeekOffset: CGFloat = 0
    @State private var isNearBottom: Bool = true
    @State private var overlayEntryId: String?
    @State private var jumpTargetId: String?
    @State private var highlightedEntryId: String?
    @FocusState private var composerFocused: Bool

    init(agentId: String, session: AppSessionViewModel, onBack: @escaping () -> Void, onOpenDetail: @escaping (String) -> Void) {
        self.agentId = agentId
        self.session = session
        self.onBack = onBack
        self.onOpenDetail = onOpenDetail
        _vm = State(initialValue: ChatViewModel(agentId: agentId, session: session))
    }

    private var agent: AgentSummary? { session.home.agent(for: agentId) }

    private var resolvedActiveProgress: AgentActiveProgress? {
        vm.activeProgress ?? agent?.activeProgress
    }

    private var isAgentActiveRunning: Bool {
        vm.isRunning || (agent?.isRunning ?? false)
    }

    private var shouldShowTaskCapsule: Bool {
        isAgentActiveRunning || resolvedActiveProgress != nil || (vm.taskProgressText?.isEmpty == false)
    }

    private var resolvedTaskHeadline: String {
        if let step = resolvedActiveProgress?.currentStep, !step.isEmpty { return step }
        if let title = resolvedActiveProgress?.title, !title.isEmpty { return title }
        if let summary = resolvedActiveProgress?.summary, !summary.isEmpty { return summary }
        if let txt = vm.taskProgressText, !txt.isEmpty { return txt }
        return L10n.t("正在处理…", "Working…")
    }

    private var resolvedTaskSubtitle: String {
        if let prog = resolvedActiveProgress, prog.total > 0 {
            return "\(prog.done)/\(prog.total) · \(isAgentActiveRunning ? L10n.t("后台运行中", "Running") : L10n.t("任务进度", "Progress"))"
        }
        if isAgentActiveRunning {
            return "• \(L10n.t("后台运行中", "Running"))"
        }
        return L10n.t("任务进度", "Task progress")
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        VStack(spacing: 0) {
            // Top bar or Multi-select bar
            if vm.isMultiSelectMode {
                multiSelectHeader(palette: p)
            } else {
                chatHeader(palette: p)
            }

            // Floating Voice Call Dock pinned at top above live conversation (messages & composer stay 100% visible!)
            if showVoiceCall && !vm.isMultiSelectMode {
                VoiceCallView(
                    agent: agent,
                    agentId: agentId,
                    session: session,
                    engine: vm.voiceCall,
                    onEndCall: {
                        withAnimation(.spring(response: 0.28, dampingFraction: 0.85)) {
                            showVoiceCall = false
                        }
                    }
                )
                .transition(.move(edge: .top).combined(with: .opacity))
            }

            // Transcript
            ZStack(alignment: .bottomTrailing) {
                ScrollViewReader { proxy in
                    ScrollView {
                        LazyVStack(spacing: 10) {
                            if vm.nextBeforeSeq != nil {
                                HStack {
                                    Spacer()
                                    if vm.isLoadingOlder {
                                        ProgressView()
                                    } else {
                                        Button(L10n.t("加载更早消息", "Load older")) {
                                            Task { await vm.loadOlderPage() }
                                        }
                                        .font(.system(size: 13))
                                        .foregroundStyle(p.textSecondary)
                                    }
                                    Spacer()
                                }
                                .padding(.vertical, 8)
                                .onAppear {
                                    Task { await vm.loadOlderPage() }
                                }
                            }

                            if vm.isLoadingInitial && vm.visibleEntries.isEmpty {
                                ProgressView()
                                    .padding(.top, 60)
                            }

                            let items = vm.visibleEntries
                            ForEach(Array(items.enumerated()), id: \.element.id) { index, entry in
                                let prev = index > 0 ? items[index - 1] : nil
                                if shouldShowTimestamp(entry: entry, previous: prev) {
                                    Text(RokBotDateFormatter.chatSeparator(entry.timestampMs))
                                        .font(.system(size: RokBotType.timestampSize))
                                        .foregroundStyle(p.textMuted)
                                        .padding(.top, 8)
                                }

                                if vm.firstNewEntryId == entry.id {
                                    newDivider(palette: p)
                                }

                                TranscriptRowView(
                                    entry: entry,
                                    agent: agent,
                                    authorAgent: entry.author.flatMap { session.home.agent(for: $0.id) },
                                    globalStyle: session.globalAvatarStyle,
                                    isGroup: agent?.isGroup ?? false,
                                    showGroupAuthor: shouldShowGroupAuthor(entry: entry, previous: prev),
                                    toolResult: entry.toolCallId.flatMap { vm.toolResultsByCallId[$0] },
                                    isMultiSelect: vm.isMultiSelectMode,
                                    isSelected: vm.selectedIds.contains(entry.id),
                                    timestampPeekOffset: timestampPeekOffset,
                                    http: session.http,
                                    onToggleSelect: { vm.toggleSelect(entry) },
                                    onQuote: {
                                        vm.quoteEntry(entry)
                                        composerFocused = true
                                    },
                                    onEnterMultiSelect: { vm.enterMultiSelect(initialId: entry.id) },
                                    onDeleteSingle: {
                                        vm.enterMultiSelect(initialId: entry.id)
                                        showDeleteConfirm = true
                                    },
                                    onReadAloud: { text in Task { await vm.readAloud(text) } },
                                    myReactorId: vm.myReactorId,
                                    isHighlighted: highlightedEntryId == entry.id,
                                    onToggleReaction: { emoji in Task { await vm.toggleReaction(entryId: entry.id, emoji: emoji) } },
                                    onLongPress: {
                                        withAnimation(.spring(response: 0.38, dampingFraction: 0.8)) {
                                            overlayEntryId = entry.id
                                        }
                                    },
                                    onRetryFailed: { Task { await vm.retryFailedEntry(entry) } },
                                    onDiscardFailed: { Task { await vm.discardFailedEntry(entry) } },
                                    onResolveApproval: { decision in Task { await vm.resolveApproval(entry, decision: decision) } },
                                    onRespondWidget: { val in Task { await vm.respondWidget(entry, value: val) } },
                                    onDismissWidget: { Task { await vm.dismissWidget(entry) } },
                                    onSubmitForm: { vals in Task { await vm.submitForm(entry, values: vals) } },
                                    onTakeOverComputer: { Task { await openComputerVNC() } },
                                    onOpenImage: { img in lightboxImage = img }
                                )
                                .id(entry.id)
                            }

                            Color.clear
                                .frame(height: 4)
                                .id("bottom-anchor")
                                .onAppear { isNearBottom = true; vm.resetUnreadBelow() }
                                .onDisappear { isNearBottom = false }
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                    }
                    .scrollDismissesKeyboard(.interactively)
                    .simultaneousGesture(
                        DragGesture(minimumDistance: 16)
                            .onChanged { val in
                                if !vm.isMultiSelectMode && val.translation.width < -12 && abs(val.translation.width) > abs(val.translation.height) * 1.5 {
                                    timestampPeekOffset = max(-72, val.translation.width * 0.6)
                                }
                            }
                            .onEnded { _ in
                                withAnimation(.easeOut(duration: RokBotMotion.durBase)) {
                                    timestampPeekOffset = 0
                                }
                            }
                    )
                    .onChange(of: jumpTargetId) { _, target in
                        guard let target else { return }
                        withAnimation(.easeInOut(duration: 0.45)) {
                            proxy.scrollTo(target, anchor: .center)
                        }
                        withAnimation(.easeIn(duration: 0.2)) { highlightedEntryId = target }
                        jumpTargetId = nil
                        Task {
                            try? await Task.sleep(nanoseconds: 1_600_000_000)
                            withAnimation(.easeOut(duration: 0.4)) {
                                if highlightedEntryId == target { highlightedEntryId = nil }
                            }
                        }
                    }
                    .onChange(of: vm.visibleEntries.count) { _, _ in
                        if isNearBottom {
                            withAnimation(.easeOut(duration: 0.18)) {
                                proxy.scrollTo("bottom-anchor", anchor: .bottom)
                            }
                        }
                    }

                    if !isNearBottom {
                        Button {
                            withAnimation(.easeOut(duration: 0.2)) {
                                proxy.scrollTo("bottom-anchor", anchor: .bottom)
                            }
                            isNearBottom = true
                        } label: {
                            Image(systemName: "arrow.down")
                                .font(.system(size: 16, weight: .semibold))
                                .foregroundStyle(p.textPrimary)
                                .frame(width: 40, height: 40)
                                .background(p.bgCard)
                                .clipShape(Circle())
                                .overlay(Circle().stroke(p.border, lineWidth: 1))
                                .shadow(color: Color.black.opacity(0.12), radius: 4, y: 2)
                        }
                        .padding(.trailing, 16)
                        .padding(.bottom, 12)
                    }
                }

                if showTaskProgressCard && shouldShowTaskCapsule {
                    Color.black.opacity(0.001)
                        .ignoresSafeArea()
                        .onTapGesture {
                            withAnimation(.spring(response: 0.25, dampingFraction: 0.85)) {
                                showTaskProgressCard = false
                            }
                        }
                        .overlay(alignment: .topTrailing) {
                            taskProgressCard(palette: p)
                                .padding(.top, 4)
                                .padding(.trailing, 14)
                        }
                        .transition(.opacity.combined(with: .move(edge: .top)))
                        .zIndex(20)
                }
            }

            // Group @Bot mention chips (when chatting in a Group)
            if let agent, agent.isGroup, !vm.isMultiSelectMode {
                let members = session.home.groupMembers(for: agent)
                if !members.isEmpty {
                    groupMentionStrip(members: members, palette: p)
                }
            }

            // Suggestions bar (UX_SPEC §4.3)
            if !vm.isSuggestionsDismissed && vm.composerText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !vm.suggestions.isEmpty {
                suggestionsBar(palette: p)
            }

            // Composer (UX_SPEC §4.4)
            if !vm.isMultiSelectMode {
                composerBar(palette: p)
            }
        }
        .background(p.bgPaper.ignoresSafeArea())
        .overlay { messageOverlay }
        .navigationBarBackButtonHidden(true)
        .task(id: agentId) {
            if vm.agentId != agentId {
                vm.onDisappear()
                vm = ChatViewModel(agentId: agentId, session: session)
            }
            await vm.onAppear()
        }
        .onChange(of: agentId) { _, nextId in
            if vm.agentId != nextId {
                vm.onDisappear()
                vm = ChatViewModel(agentId: nextId, session: session)
                Task { await vm.onAppear() }
            }
        }
        .onDisappear {
            if vm.voiceCall.isCallActive {
                vm.voiceCall.stopCall()
            }
            showVoiceCall = false
            vm.onDisappear()
        }
        .sheet(isPresented: $showAttachSheet) {
            attachSheet(palette: p)
                .presentationDetents([.height(260)])
                .presentationCornerRadius(RokBotRadius.sheet)
        }
        .photosPicker(isPresented: $showPhotosPicker, selection: $selectedPhotoItems, maxSelectionCount: 5, matching: .any(of: [.images, .videos]))
        .onChange(of: selectedPhotoItems) { _, items in
            Task {
                for item in items {
                    if let data = try? await item.loadTransferable(type: Data.self) {
                        let name = "photo-\(UUID().uuidString.prefix(6)).jpg"
                        vm.addAttachment(data: data, filename: name, mimeType: "image/jpeg")
                    }
                }
                selectedPhotoItems = []
            }
        }
        .fileImporter(isPresented: $showFileImporter, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            if case .success(let urls) = result {
                for url in urls {
                    let secured = url.startAccessingSecurityScopedResource()
                    defer { if secured { url.stopAccessingSecurityScopedResource() } }
                    if let data = try? Data(contentsOf: url) {
                        vm.addAttachment(data: data, filename: url.lastPathComponent, mimeType: "application/octet-stream")
                    }
                }
            }
        }
        .sheet(isPresented: $showSearchInChat) {
            ChatSearchSheet(vm: vm) { hit in
                showSearchInChat = false
                guard let eid = hit.entryId else { return }
                Task {
                    try? await Task.sleep(nanoseconds: 350_000_000)
                    if !vm.visibleEntries.contains(where: { $0.id == eid }) {
                        // Older than the loaded window: page backwards until it appears.
                        var pages = 0
                        while !vm.visibleEntries.contains(where: { $0.id == eid }), vm.nextBeforeSeq != nil, pages < 12 {
                            await vm.loadOlderPage()
                            pages += 1
                        }
                        try? await Task.sleep(nanoseconds: 120_000_000)
                    }
                    if vm.visibleEntries.contains(where: { $0.id == eid }) {
                        jumpTargetId = eid
                    } else {
                        session.showToast(L10n.t("未找到该消息", "Message not found"))
                    }
                }
            }
        }
        .sheet(isPresented: $showVNC) {
            if let vncURL {
                VNCWebViewSheet(
                    title: agent?.name ?? L10n.t("Bot 电脑", "Bot computer"),
                    vncURL: vncURL,
                    token: vncToken,
                    onHandBack: {
                        Task { try? await session.http.handBackForeverBox(id: agentId) }
                    }
                )
            }
        }
        .sheet(isPresented: $showContextSheet) {
            ContextInspectorSheet(agentId: agentId, session: session)
        }
        .fullScreenCover(isPresented: Binding(get: { lightboxImage != nil }, set: { if !$0 { lightboxImage = nil } })) {
            if let img = lightboxImage {
                ZStack(alignment: .topTrailing) {
                    Color.black.ignoresSafeArea()
                    Image(uiImage: img)
                        .resizable()
                        .scaledToFit()
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                    Button {
                        lightboxImage = nil
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 18, weight: .bold))
                            .foregroundStyle(.white)
                            .frame(width: 44, height: 44)
                            .background(Color.white.opacity(0.18))
                            .clipShape(Circle())
                    }
                    .padding(16)
                }
            }
        }
        .confirmationDialog(
            L10n.t("开始新对话？", "Start fresh conversation?"),
            isPresented: $showStartFreshConfirm,
            titleVisibility: .visible
        ) {
            Button(L10n.t("开始新对话", "Start fresh"), role: .destructive) {
                Task { await vm.startFreshConversation() }
            }
            Button(L10n.t("取消", "Cancel"), role: .cancel) {}
        }
        .confirmationDialog(
            L10n.t("删除 \(vm.selectedIds.count) 条消息？仅从本会话记录中移除，Bot 的记忆不受影响。",
                   "Delete \(vm.selectedIds.count) messages? They are removed from this conversation history only."),
            isPresented: $showDeleteConfirm,
            titleVisibility: .visible
        ) {
            Button(L10n.t("删除", "Delete"), role: .destructive) {
                Task { await vm.deleteSelectedMessages() }
            }
            Button(L10n.t("取消", "Cancel"), role: .cancel) {}
        }
    }

    // MARK: - Long-press message overlay

    @ViewBuilder
    private var messageOverlay: some View {
        if let id = overlayEntryId, let entry = vm.entry(withId: id) {
            let text = entry.content?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            let deletable = TranscriptNormaliser.isDeletable(entry)
            let failed = entry.localSendStatus == .failed
            MessageActionOverlay(
                entry: entry,
                myReactorId: vm.myReactorId,
                actions: MessageOverlayActions(
                    canCopy: !text.isEmpty,
                    canQuote: deletable && !failed,
                    canReadAloud: entry.role != "user" && !text.isEmpty,
                    canSelect: deletable && !failed,
                    canDelete: deletable && !failed,
                    canRetryDiscard: failed,
                    canReact: entry.localSendStatus == nil,
                    onReact: { emoji in Task { await vm.toggleReaction(entryId: entry.id, emoji: emoji) } },
                    onCopy: {
                        UIPasteboard.general.string = entry.content ?? ""
                        session.showToast(L10n.t("已复制", "Copied"))
                    },
                    onQuote: {
                        vm.quoteEntry(entry)
                        composerFocused = true
                    },
                    onReadAloud: { Task { await vm.readAloud(entry.content ?? "") } },
                    onSelect: { vm.enterMultiSelect(initialId: entry.id) },
                    onDelete: {
                        vm.enterMultiSelect(initialId: entry.id)
                        showDeleteConfirm = true
                    },
                    onRetry: { Task { await vm.retryFailedEntry(entry) } },
                    onDiscard: { Task { await vm.discardFailedEntry(entry) } }
                ),
                onDismiss: {
                    withAnimation(.easeOut(duration: 0.18)) { overlayEntryId = nil }
                }
            )
            .transition(.opacity)
            .zIndex(50)
        }
    }

    // MARK: - Top Bars

    private func chatHeader(palette p: RokBotPalette) -> some View {
        HStack(spacing: 8) {
            CircleIconButton(systemName: "chevron.left", accessibilityLabel: L10n.t("返回", "Back"), action: onBack)

            Button {
                onOpenDetail(agentId)
            } label: {
                HStack(spacing: 8) {
                    if let agent {
                        AgentAvatarView(
                            agent: agent,
                            members: session.home.memberAvatars(for: agent),
                            size: 28,
                            showRunningDot: isAgentActiveRunning,
                            globalStyle: session.globalAvatarStyle,
                            http: session.http
                        )
                    }
                    Text(agent?.name ?? agentId)
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(p.textPrimary)
                        .lineLimit(1)
                }
                .padding(.leading, 6)
                .padding(.trailing, 14)
                .frame(height: RokBotSize.circleButton)
                .background(p.bgGlass)
                .clipShape(Capsule())
                .overlay(Capsule().stroke(p.borderSubtle, lineWidth: RokBotSize.border))
                .shadow(color: p.shadowAmbient, radius: 4, y: 2)
            }
            .buttonStyle(.plain)

            if shouldShowTaskCapsule {
                taskProgressCapsuleButton(palette: p)
                    .transition(.scale(scale: 0.92).combined(with: .opacity))
            }

            Spacer(minLength: 2)

            Menu {
                Button {
                    showSearchInChat = true
                } label: {
                    Label(L10n.t("搜索", "Search in chat"), systemImage: "magnifyingglass")
                }
                if agent?.isGroup != true {
                    Button {
                        Task { await openComputerVNC() }
                    } label: {
                        Label(L10n.t("电脑", "Computer"), systemImage: "desktopcomputer")
                    }
                }
                Button {
                    showContextSheet = true
                } label: {
                    Label(L10n.t("上下文", "Context"), systemImage: "square.stack.3d.up")
                }
                Button {
                    vm.enterMultiSelect()
                } label: {
                    Label(L10n.t("删除消息", "Delete messages"), systemImage: "trash")
                }
                Button {
                    if let agent {
                        Task { try? await session.home.toggleNotifications(agent) }
                    }
                } label: {
                    Label(
                        (agent?.notifyOnUpdatesEnabled ?? false) ? L10n.t("关闭通知", "Mute notifications") : L10n.t("开启通知", "Notifications"),
                        systemImage: (agent?.notifyOnUpdatesEnabled ?? false) ? "bell.slash" : "bell"
                    )
                }
                Divider()
                Button(role: .destructive) {
                    showStartFreshConfirm = true
                } label: {
                    Label(L10n.t("新对话", "Start fresh"), systemImage: "arrow.counterclockwise")
                }
            } label: {
                Image(systemName: "ellipsis")
                    .font(.system(size: 17, weight: .medium))
                    .foregroundStyle(p.textPrimary)
                    .frame(width: RokBotSize.circleButton, height: RokBotSize.circleButton)
                    .background(p.bgCard)
                    .clipShape(Circle())
                    .overlay(Circle().stroke(p.border, lineWidth: RokBotSize.border))
            }
            .accessibilityLabel(L10n.t("更多", "More"))
        }
        .padding(.horizontal, RokBotPad.headerHorizontal)
        .padding(.vertical, RokBotPad.headerVertical)
    }

    private func taskProgressCapsuleButton(palette p: RokBotPalette) -> some View {
        Button {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            withAnimation(.spring(response: 0.28, dampingFraction: 0.8)) {
                showTaskProgressCard.toggle()
            }
        } label: {
            HStack(spacing: 6) {
                if isAgentActiveRunning {
                    ProgressView()
                        .scaleEffect(0.72)
                        .tint(p.textPrimary)
                        .frame(width: 14, height: 14)
                } else {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(p.success)
                }
                VStack(alignment: .leading, spacing: 0) {
                    Text(resolvedTaskHeadline)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(p.textPrimary)
                        .lineLimit(1)
                    Text(resolvedTaskSubtitle)
                        .font(.system(size: 10, weight: .medium))
                        .foregroundStyle(p.textSecondary)
                        .lineLimit(1)
                }
                Image(systemName: "chevron.down")
                    .font(.system(size: 10, weight: .semibold))
                    .foregroundStyle(p.textMuted)
                    .rotationEffect(.degrees(showTaskProgressCard ? 180 : 0))
            }
            .padding(.horizontal, 10)
            .frame(height: RokBotSize.circleButton)
            .frame(maxWidth: 168)
            .background(p.bgCard)
            .clipShape(Capsule())
            .overlay(Capsule().stroke(p.border, lineWidth: RokBotSize.border))
            .shadow(color: p.shadowAmbient, radius: 4, y: 2)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(L10n.t("任务进度", "Task progress"))
    }

    private func taskProgressCard(palette p: RokBotPalette) -> some View {
        let progress = resolvedActiveProgress
        let fraction = progress?.progressFraction
        let steps = progress?.steps ?? []

        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                if isAgentActiveRunning {
                    ProgressView()
                        .scaleEffect(0.75)
                        .tint(p.textPrimary)
                } else {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(p.success)
                }
                Text(progress?.cardTitle ?? resolvedTaskHeadline)
                    .font(.system(size: 14, weight: .bold))
                    .foregroundStyle(p.textPrimary)
                    .lineLimit(2)
                Spacer(minLength: 4)
                Button {
                    withAnimation(.spring(response: 0.25, dampingFraction: 0.85)) {
                        showTaskProgressCard = false
                    }
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(p.textSecondary)
                        .frame(width: 26, height: 26)
                        .background(p.bgSurface2)
                        .clipShape(Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(L10n.t("关闭", "Close"))
            }

            if let fraction {
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Capsule().fill(p.bgSurface2)
                        Capsule()
                            .fill(p.accent)
                            .frame(width: max(6, geo.size.width * fraction))
                    }
                }
                .frame(height: 3)
            } else {
                Capsule()
                    .fill(p.borderSubtle)
                    .frame(height: 1)
            }

            if !steps.isEmpty {
                VStack(spacing: 6) {
                    ForEach(steps.prefix(6)) { step in
                        HStack(alignment: .top, spacing: 8) {
                            Group {
                                if step.isDone {
                                    Image(systemName: "checkmark.circle.fill")
                                        .foregroundStyle(p.textPrimary)
                                } else if step.isActive {
                                    ProgressView()
                                        .scaleEffect(0.62)
                                        .tint(p.blueAccent)
                                } else if step.isFailed {
                                    Image(systemName: "xmark.circle.fill")
                                        .foregroundStyle(p.danger)
                                } else {
                                    Image(systemName: "circle.dashed")
                                        .foregroundStyle(p.textMuted)
                                }
                            }
                            .font(.system(size: 14))
                            .frame(width: 18, height: 18)

                            VStack(alignment: .leading, spacing: 2) {
                                Text(step.title)
                                    .font(.system(size: 13, weight: .medium))
                                    .foregroundStyle(p.textPrimary)
                                    .lineLimit(2)
                                if let detail = step.detail, !detail.isEmpty {
                                    Text(detail)
                                        .font(.system(size: 11))
                                        .foregroundStyle(p.textSecondary)
                                        .lineLimit(1)
                                }
                            }
                            Spacer(minLength: 0)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 7)
                        .background(p.bgSurface2)
                        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }
                }
            } else {
                HStack(spacing: 8) {
                    MiniProgressOrb(size: 16)
                    Text(progress?.summary ?? vm.taskProgressText ?? L10n.t("正在处理当前请求并推进子步骤…", "Executing active run steps…"))
                        .font(.system(size: 12.5))
                        .foregroundStyle(p.textSecondary)
                        .lineLimit(3)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(p.bgSurface2)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            }

            HStack(spacing: 10) {
                if let agent {
                    Button {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        Task { try? await session.home.toggleNotifications(agent) }
                    } label: {
                        Image(systemName: agent.notifyOnUpdatesEnabled ? "bell.fill" : "bell")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(agent.notifyOnUpdatesEnabled ? p.accentText : p.textPrimary)
                            .frame(width: 30, height: 30)
                            .background(agent.notifyOnUpdatesEnabled ? p.accent : p.bgSurface2)
                            .clipShape(Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(agent.notifyOnUpdatesEnabled ? L10n.t("关闭任务提醒", "Mute updates") : L10n.t("开启任务提醒", "Notify on updates"))
                }

                if isAgentActiveRunning {
                    Button {
                        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                        showTaskProgressCard = false
                        Task { await vm.stopRun() }
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: "stop.fill")
                                .font(.system(size: 10))
                            Text(L10n.t("停止", "Stop"))
                                .font(.system(size: 12, weight: .semibold))
                        }
                        .foregroundStyle(p.danger)
                        .padding(.horizontal, 10)
                        .frame(height: 30)
                        .background(p.danger.opacity(0.12))
                        .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                }

                Spacer()

                if let fraction {
                    Text("\(Int(round(fraction * 100)))%")
                        .font(.system(size: 12, weight: .semibold, design: .monospaced))
                        .foregroundStyle(p.textSecondary)
                } else if isAgentActiveRunning {
                    Text(L10n.t("进行中", "Running"))
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(p.textSecondary)
                }
            }
        }
        .padding(14)
        .frame(width: 296)
        .background(p.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(p.border, lineWidth: 1))
        .shadow(color: p.shadowAmbient.opacity(1.6), radius: 14, y: 6)
    }

    private func multiSelectHeader(palette p: RokBotPalette) -> some View {
        HStack(spacing: 12) {
            CircleIconButton(systemName: "xmark", accessibilityLabel: L10n.t("取消多选", "Cancel selection")) {
                vm.exitMultiSelect()
            }
            Text(L10n.t("已选 \(vm.selectedIds.count) 条", "\(vm.selectedIds.count) selected"))
                .font(.system(size: 17, weight: .bold))
                .foregroundStyle(p.textPrimary)
            Spacer()
            Button(L10n.t("全选", "Select all")) {
                vm.selectAllDeletable()
            }
            .font(.system(size: 15, weight: .medium))
            .foregroundStyle(p.blueAccent)

            CircleIconButton(systemName: "trash", accessibilityLabel: L10n.t("删除", "Delete"), tint: p.danger) {
                showDeleteConfirm = true
            }
            .disabled(vm.selectedIds.isEmpty)
        }
        .padding(.horizontal, RokBotPad.headerHorizontal)
        .padding(.vertical, RokBotPad.headerVertical)
    }

    private func newDivider(palette p: RokBotPalette) -> some View {
        HStack(spacing: 10) {
            Rectangle().fill(p.blueAccent.opacity(0.6)).frame(height: 1)
            Text(L10n.t("新消息", "NEW"))
                .font(.system(size: 11, weight: .bold))
                .foregroundStyle(p.blueAccent)
            Rectangle().fill(p.blueAccent.opacity(0.6)).frame(height: 1)
        }
        .padding(.vertical, 6)
    }

    // MARK: - Suggestions & Composer

    // MARK: - Group @Bot Mention Strip & Suggestions

    private func groupMentionStrip(members: [AgentSummary], palette p: RokBotPalette) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(members) { member in
                    Button {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        let token = "@\(member.name) "
                        if !vm.composerText.contains(token) {
                            vm.composerText = vm.composerText.isEmpty ? token : "\(vm.composerText) \(token)"
                        }
                        composerFocused = true
                    } label: {
                        HStack(spacing: 5) {
                            AgentAvatarView(
                                agent: member,
                                size: 18,
                                globalStyle: session.globalAvatarStyle,
                                http: session.http
                            )
                            Text("@\(member.name)")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(p.textPrimary)
                        }
                        .padding(.horizontal, 10)
                        .frame(height: 28)
                        .background(p.bgCard)
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(p.border, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 14)
        }
        .padding(.bottom, 4)
    }

    private func suggestionsBar(palette p: RokBotPalette) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "sparkles")
                .font(.system(size: 13))
                .foregroundStyle(p.blueAccent)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(vm.suggestions) { chip in
                        Button {
                            vm.tapSuggestion(chip)
                        } label: {
                            Text(chip.text)
                                .font(.system(size: 12, weight: .medium))
                                .foregroundStyle(p.textPrimary)
                                .lineLimit(1)
                                .frame(maxWidth: 200)
                                .padding(.horizontal, 10)
                                .frame(height: 26)
                                .background(p.bgCard)
                                .clipShape(Capsule())
                                .overlay(Capsule().stroke(p.border, lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            Button {
                vm.dismissSuggestions()
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(p.textMuted)
                    .frame(width: 24, height: 24)
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 14)
        .frame(height: 36)
    }

    private func composerBar(palette p: RokBotPalette) -> some View {
        VStack(spacing: 6) {
            if let q = vm.quote {
                HStack(spacing: 8) {
                    RoundedRectangle(cornerRadius: 2)
                        .fill(p.blueAccent)
                        .frame(width: 3, height: 24)
                    Text(q.excerpt)
                        .font(.system(size: 13))
                        .foregroundStyle(p.textSecondary)
                        .lineLimit(1)
                    Spacer()
                    Button {
                        vm.clearQuote()
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(p.textMuted)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 6)
                .background(p.bgSurface2)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .padding(.horizontal, 14)
            }

            if !vm.attachments.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 10) {
                        ForEach(vm.attachments) { att in
                            ZStack(alignment: .topTrailing) {
                                VStack(spacing: 4) {
                                    Image(systemName: att.mimeType.hasPrefix("image/") ? "photo" : "doc")
                                        .font(.system(size: 20))
                                        .foregroundStyle(p.textPrimary)
                                    Text(att.name)
                                        .font(.system(size: 10))
                                        .lineLimit(1)
                                        .foregroundStyle(p.textSecondary)
                                }
                                .padding(6)
                                .frame(width: 64, height: 64)
                                .background(p.bgSurface2)
                                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                                .overlay(
                                    Group {
                                        if !att.isUploaded {
                                            ProgressView(value: att.progress)
                                                .progressViewStyle(.circular)
                                        }
                                    }
                                )

                                Button {
                                    vm.removeAttachment(id: att.id)
                                } label: {
                                    Image(systemName: "xmark.circle.fill")
                                        .font(.system(size: 16))
                                        .foregroundStyle(p.textPrimary)
                                        .background(p.bgCard.clipShape(Circle()))
                                }
                                .offset(x: 4, y: -4)
                            }
                        }
                    }
                    .padding(.horizontal, 14)
                }
            }

            if let ghost = vm.ghostCompletion, !ghost.isEmpty {
                HStack {
                    Button {
                        vm.acceptGhostCompletion()
                    } label: {
                        HStack(spacing: 4) {
                            Text(ghost)
                                .font(.system(size: 13))
                                .foregroundStyle(p.textMuted)
                                .lineLimit(1)
                            Image(systemName: "arrow.right.to.line")
                                .font(.system(size: 11))
                                .foregroundStyle(p.blueAccent)
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 4)
                        .background(p.bgSurface2)
                        .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    Spacer()
                }
                .padding(.horizontal, 14)
            }

            HStack(alignment: .bottom, spacing: 8) {
                Button {
                    showAttachSheet = true
                } label: {
                    Image(systemName: "plus")
                        .font(.system(size: 18, weight: .medium))
                        .foregroundStyle(p.textPrimary)
                        .frame(width: 36, height: 36)
                        .background(p.bgSurface2)
                        .clipShape(Circle())
                }
                .accessibilityLabel(L10n.t("添加附件或通话", "Attach or voice call"))

                TextField(
                    L10n.t("向 \(agent?.name ?? "Bot") 提问", "Ask \(agent?.name ?? "Bot")"),
                    text: $vm.composerText,
                    axis: .vertical
                )
                .lineLimit(1...6)
                .font(.system(size: RokBotType.inputSize))
                .focused($composerFocused)
                .padding(.vertical, 8)
                .gesture(
                    DragGesture(minimumDistance: 20).onEnded { val in
                        if val.translation.width > 40, vm.ghostCompletion != nil {
                            vm.acceptGhostCompletion()
                        }
                    }
                )

                trailingComposerButton(palette: p)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 7)
            .frame(minHeight: 52)
            .background(p.bgCard)
            .clipShape(RoundedRectangle(cornerRadius: 26, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 26, style: .continuous).stroke(p.border, lineWidth: RokBotSize.border))
            .padding(.horizontal, 12)
            .padding(.bottom, 8)
        }
    }

    @ViewBuilder
    private func trailingComposerButton(palette p: RokBotPalette) -> some View {
        let hasContent = !vm.composerText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !vm.attachments.isEmpty
        if hasContent {
            Button {
                let text = vm.composerText.trimmingCharacters(in: .whitespacesAndNewlines)
                if showVoiceCall && vm.voiceCall.isReadyForTurns && vm.attachments.isEmpty && vm.quote == nil && !text.isEmpty {
                    vm.voiceCall.sendVoiceTextTurn(text)
                    vm.composerText = ""
                } else {
                    Task { await vm.sendMessage() }
                }
            } label: {
                Image(systemName: "arrow.up")
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(p.accentText)
                    .frame(width: 36, height: 36)
                    .background(vm.canSend ? p.accent : p.textMuted.opacity(0.4))
                    .clipShape(Circle())
            }
            .disabled(!vm.canSend)
            .accessibilityLabel(L10n.t("发送", "Send"))
        } else if vm.isRunning {
            HStack(spacing: 8) {
                Button {
                    UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                    Task { await vm.stopRun() }
                } label: {
                    Image(systemName: "stop.fill")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(p.textPrimary)
                        .frame(width: 36, height: 36)
                        .background(p.bgSurface2)
                        .clipShape(Circle())
                }
                .accessibilityLabel(L10n.t("停止", "Stop"))

                voiceCallWaveformButton(palette: p)
            }
        } else {
            HStack(spacing: 8) {
                Button {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                    if vm.audioHelper.isRecording {
                        Task { await vm.stopDictationAndTranscribe() }
                    } else {
                        try? vm.audioHelper.startDictationRecording()
                    }
                } label: {
                    Image(systemName: vm.audioHelper.isRecording ? "stop.fill" : "mic")
                        .font(.system(size: 16, weight: .medium))
                        .foregroundStyle(vm.audioHelper.isRecording ? .white : p.textPrimary)
                        .frame(width: 36, height: 36)
                        .background(vm.audioHelper.isRecording ? p.danger : p.bgSurface2)
                        .clipShape(Circle())
                }
                .accessibilityLabel(L10n.t("语音输入", "Voice dictation"))

                voiceCallWaveformButton(palette: p)
            }
        }
    }

    private func voiceCallWaveformButton(palette p: RokBotPalette) -> some View {
        Button {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            withAnimation(.spring(response: 0.28, dampingFraction: 0.82)) {
                if showVoiceCall {
                    vm.voiceCall.stopCall()
                    showVoiceCall = false
                } else {
                    showVoiceCall = true
                }
            }
        } label: {
            Image(systemName: showVoiceCall ? "phone.down.fill" : "waveform")
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(showVoiceCall ? .white : p.accentText)
                .frame(width: 36, height: 36)
                .background(showVoiceCall ? p.danger : p.accent)
                .clipShape(Circle())
        }
        .accessibilityLabel(showVoiceCall ? L10n.t("挂断语音通话", "End voice call") : L10n.t("语音通话", "Voice call"))
    }

    private func attachSheet(palette p: RokBotPalette) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(L10n.t("更多操作", "More"))
                .font(.system(size: 18, weight: .bold))
                .foregroundStyle(p.textPrimary)
            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible()), GridItem(.flexible()), GridItem(.flexible())], spacing: 16) {
                attachTile(icon: "photo", label: L10n.t("照片", "Photos"), palette: p) {
                    showAttachSheet = false
                    showPhotosPicker = true
                }
                attachTile(icon: "doc", label: L10n.t("文件", "Files"), palette: p) {
                    showAttachSheet = false
                    showFileImporter = true
                }
                attachTile(icon: "phone.fill", label: L10n.t("语音通话", "Voice call"), palette: p) {
                    showAttachSheet = false
                    showVoiceCall = true
                }
                if agent?.isGroup != true {
                    attachTile(icon: "desktopcomputer", label: L10n.t("电脑", "Computer"), palette: p) {
                        showAttachSheet = false
                        Task { await openComputerVNC() }
                    }
                }
            }
            Spacer()
        }
        .padding(20)
        .background(p.bgPaper.ignoresSafeArea())
    }

    private func attachTile(icon: String, label: String, palette p: RokBotPalette, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 8) {
                Image(systemName: icon)
                    .font(.system(size: 22))
                    .foregroundStyle(p.textPrimary)
                    .frame(width: 56, height: 56)
                    .background(p.bgCard)
                    .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(p.border, lineWidth: 1))
                Text(label)
                    .font(.system(size: 12))
                    .foregroundStyle(p.textSecondary)
            }
        }
        .buttonStyle(.plain)
    }

    private func shouldShowTimestamp(entry: TranscriptEntry, previous: TranscriptEntry?) -> Bool {
        guard let previous else { return true }
        let cal = Calendar.current
        let d1 = Date(timeIntervalSince1970: previous.timestampMs / 1000)
        let d2 = Date(timeIntervalSince1970: entry.timestampMs / 1000)
        if !cal.isDate(d1, inSameDayAs: d2) { return true }
        return (entry.timestampMs - previous.timestampMs) > 15 * 60 * 1000
    }

    private func shouldShowGroupAuthor(entry: TranscriptEntry, previous: TranscriptEntry?) -> Bool {
        guard let authorId = entry.author?.id else { return false }
        return previous?.author?.id != authorId
    }

    private func openComputerVNC() async {
        guard let status = try? await session.http.ensureForeverBox(id: agentId),
              let path = status.vncUrl,
              let url = await session.http.resolveAbsoluteURL(pathOrUrl: path) else {
            session.showToast(L10n.t("电脑尚未就绪", "Computer not ready"))
            return
        }
        vncToken = await session.http.currentToken()
        vncURL = url
        showVNC = true
    }
}

// MARK: - Transcript Row & Special Cards

private struct TranscriptRowView: View {
    let entry: TranscriptEntry
    let agent: AgentSummary?
    let authorAgent: AgentSummary?
    let globalStyle: BotAvatarStyle
    let isGroup: Bool
    let showGroupAuthor: Bool
    let toolResult: TranscriptEntry?
    let isMultiSelect: Bool
    let isSelected: Bool
    let timestampPeekOffset: CGFloat
    let http: RokBotHTTPClient

    let onToggleSelect: () -> Void
    let onQuote: () -> Void
    let onEnterMultiSelect: () -> Void
    let onDeleteSingle: () -> Void
    let onReadAloud: (String) -> Void
    let myReactorId: String
    let isHighlighted: Bool
    let onToggleReaction: (String) -> Void
    let onLongPress: () -> Void
    let onRetryFailed: () -> Void
    let onDiscardFailed: () -> Void
    let onResolveApproval: (String) -> Void
    let onRespondWidget: (String) -> Void
    let onDismissWidget: () -> Void
    let onSubmitForm: ([String: String]) -> Void
    let onTakeOverComputer: () -> Void
    let onOpenImage: (UIImage) -> Void

    @Environment(\.colorScheme) private var scheme
    @State private var dragX: CGFloat = 0
    @State private var hapticFired = false
    @State private var pressed = false

    private var isMessageLike: Bool {
        guard entry.localSendStatus == nil || entry.localSendStatus == .failed else { return false }
        switch entry.kind {
        case "message", "send-message", "agent-message":
            return !(entry.content ?? "").isEmpty || !entry.attachments.isEmpty
        case "user-attachment":
            return true
        default:
            return false
        }
    }

    private var isUserSide: Bool { entry.role == "user" || entry.kind == "user-attachment" }

    private var deletable: Bool { TranscriptNormaliser.isDeletable(entry) }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        ZStack(alignment: .trailing) {
            if timestampPeekOffset < -4 {
                Text(RokBotDateFormatter.exactHourMinute(entry.timestampMs))
                    .font(.system(size: 12))
                    .foregroundStyle(p.textMuted)
                    .padding(.trailing, 4)
            }

            HStack(spacing: 10) {
                if isMultiSelect {
                    Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                        .font(.system(size: 22))
                        .foregroundStyle(deletable ? (isSelected ? p.blueAccent : p.textMuted) : p.textMuted.opacity(0.3))
                        .opacity(deletable ? 1.0 : 0.4)
                }

                ZStack(alignment: .leading) {
                    if dragX > 10 {
                        Image(systemName: dragX >= 64 ? "arrowshape.turn.up.left.fill" : "arrowshape.turn.up.left")
                            .font(.system(size: 16))
                            .foregroundStyle(dragX >= 64 ? p.blueAccent : p.textMuted)
                            .opacity(min(1, dragX / 64))
                            .padding(.leading, 4)
                    }

                    VStack(alignment: isUserSide ? .trailing : .leading, spacing: 4) {
                        contentBody(palette: p)
                        if isMessageLike, !entry.reactions.isEmpty {
                            ReactionPillsRow(
                                summaries: entry.reactionSummaries,
                                myReactorId: myReactorId,
                                alignTrailing: isUserSide,
                                onToggle: onToggleReaction
                            )
                            .padding(.horizontal, 4)
                        }
                    }
                    .scaleEffect(pressed ? 0.97 : 1.0)
                    .background(
                        RoundedRectangle(cornerRadius: RokBotRadius.bubble, style: .continuous)
                            .fill(p.blueAccent.opacity(isHighlighted ? 0.18 : 0))
                            .padding(-4)
                    )
                    .offset(x: dragX)
                }
            }
            .offset(x: timestampPeekOffset)
            .contentShape(Rectangle())
            .onTapGesture {
                if isMultiSelect {
                    onToggleSelect()
                }
            }
            .gesture(
                DragGesture(minimumDistance: 12)
                    .onChanged { val in
                        guard !isMultiSelect && deletable else { return }
                        if val.startLocation.x > 24 && val.translation.width > 0 && abs(val.translation.width) > abs(val.translation.height) * 1.5 {
                            let clamped = min(96, val.translation.width * 0.6)
                            dragX = clamped
                            if clamped >= 64 && !hapticFired {
                                hapticFired = true
                                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                            } else if clamped < 64 {
                                hapticFired = false
                            }
                        }
                    }
                    .onEnded { _ in
                        if dragX >= 64 {
                            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                            onQuote()
                        }
                        withAnimation(.spring(response: 0.28, dampingFraction: 0.78)) {
                            dragX = 0
                        }
                        hapticFired = false
                    }
            )
            .onLongPressGesture(minimumDuration: 0.38, maximumDistance: 14, perform: {
                guard isMessageLike, !isMultiSelect else { return }
                UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                withAnimation(.spring(response: 0.3, dampingFraction: 0.7)) { pressed = false }
                onLongPress()
            }, onPressingChanged: { isPressing in
                guard isMessageLike, !isMultiSelect else { return }
                withAnimation(.spring(response: 0.26, dampingFraction: 0.62)) { pressed = isPressing }
            })
        }
    }

    @ViewBuilder
    private func contentBody(palette p: RokBotPalette) -> some View {
        switch entry.kind {
        case "reasoning":
            ReasoningCard(entry: entry, palette: p)
        case "tool-call":
            ToolCallCard(entry: entry, result: toolResult, palette: p)
        case "approval":
            if let apr = entry.approval {
                ApprovalCard(approval: apr, palette: p, onResolve: onResolveApproval)
            }
        case "form":
            if let form = entry.form {
                FormCard(form: form, palette: p, onRespondWidget: onRespondWidget, onDismiss: onDismissWidget, onSubmitForm: onSubmitForm)
            }
        case "handoff":
            HandoffBannerCard(reason: entry.handoffReason ?? L10n.t("接管电脑", "Take over computer"), palette: p, onTap: onTakeOverComputer)
        case "subagent":
            SubagentRowCard(entry: entry, palette: p)
        case "context-compaction":
            HStack(spacing: 10) {
                Rectangle().fill(p.border).frame(height: 1)
                Text(L10n.t("上下文已压缩", "Context compacted"))
                    .font(.system(size: 12))
                    .foregroundStyle(p.textMuted)
                Rectangle().fill(p.border).frame(height: 1)
            }
            .padding(.vertical, 6)
        case "turn-ended":
            if entry.turnStatus == "error" {
                HStack(spacing: 6) {
                    Image(systemName: "exclamationmark.triangle.fill")
                    Text(entry.turnError ?? L10n.t("生成出错", "Run error"))
                }
                .font(.system(size: 13))
                .foregroundStyle(p.danger)
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(p.danger.opacity(0.1))
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
        case "user-attachment":
            HStack {
                Spacer()
                AttachmentBubbleList(attachments: entry.attachments, isUser: true, http: http, palette: p, onOpenImage: onOpenImage)
            }
        default:
            messageBubble(palette: p)
        }
    }

    @ViewBuilder
    private func messageBubble(palette p: RokBotPalette) -> some View {
        let isUser = entry.role == "user"
        let text = entry.content ?? ""

        if isUser {
            HStack {
                Spacer(minLength: 48)
                VStack(alignment: .trailing, spacing: 4) {
                    if !entry.attachments.isEmpty {
                        AttachmentBubbleList(attachments: entry.attachments, isUser: true, http: http, palette: p, onOpenImage: onOpenImage)
                    }
                    if !text.isEmpty {
                        Text(text)
                            .font(.system(size: 16))
                            .foregroundStyle(p.userBubbleText)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 10)
                            .background(p.userBubble)
                            .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.bubble, style: .continuous))
                            .opacity(entry.localSendStatus == .sending ? 0.6 : 1.0)
                    }
                    if entry.localSendStatus == .sending {
                        Image(systemName: "clock")
                            .font(.system(size: 11))
                            .foregroundStyle(p.textMuted)
                    } else if entry.localSendStatus == .failed {
                        Button(action: onRetryFailed) {
                            HStack(spacing: 4) {
                                Image(systemName: "exclamationmark.triangle.fill")
                                Text(L10n.t("点按重试", "Tap to retry"))
                            }
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(p.danger)
                        }
                    }
                }
            }
        } else if isGroup {
            HStack(alignment: .top, spacing: 8) {
                if showGroupAuthor {
                    if let authorAgent {
                        AgentAvatarView(
                            agent: authorAgent,
                            size: 24,
                            globalStyle: globalStyle,
                            http: http
                        )
                        .padding(.top, 2)
                    } else if let author = entry.author {
                        RokBotLivingAvatar(
                            style: globalStyle,
                            seed: author.id,
                            name: author.name,
                            size: 24
                        )
                        .padding(.top, 2)
                    } else {
                        Color.clear.frame(width: 24, height: 1)
                    }
                } else {
                    Color.clear.frame(width: 24, height: 1)
                }

                VStack(alignment: .leading, spacing: 4) {
                    if showGroupAuthor, let speakerName = authorAgent?.name ?? entry.author?.name, !speakerName.isEmpty {
                        Text(speakerName)
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(p.textSecondary)
                            .padding(.leading, 2)
                    }
                    if !entry.attachments.isEmpty {
                        AttachmentBubbleList(attachments: entry.attachments, isUser: false, http: http, palette: p, onOpenImage: onOpenImage)
                    }
                    if !text.isEmpty || entry.isStreaming {
                        MarkdownRenderer(
                            text: entry.isStreaming ? "\(text) ▍" : text,
                            textColor: p.assistantBubbleText,
                            accentColor: p.blueAccent,
                            surfaceColor: p.bgSurface2,
                            borderColor: p.border
                        )
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .background(p.assistantBubble)
                        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.bubble, style: .continuous))
                    }
                }
                Spacer(minLength: 28)
            }
        } else {
            HStack {
                VStack(alignment: .leading, spacing: 6) {
                    if !entry.attachments.isEmpty {
                        AttachmentBubbleList(attachments: entry.attachments, isUser: false, http: http, palette: p, onOpenImage: onOpenImage)
                    }
                    if !text.isEmpty || entry.isStreaming {
                        MarkdownRenderer(
                            text: entry.isStreaming ? "\(text) ▍" : text,
                            textColor: p.assistantBubbleText,
                            accentColor: p.blueAccent,
                            surfaceColor: p.bgSurface2,
                            borderColor: p.border
                        )
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .background(p.assistantBubble)
                        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.bubble, style: .continuous))
                    }
                }
                Spacer(minLength: 36)
            }
        }
    }
}

// MARK: - Subviews: Reasoning, Tool, Approval, Form, Attachments

private struct ReasoningCard: View {
    let entry: TranscriptEntry
    let palette: RokBotPalette
    private var p: RokBotPalette { palette }
    @State private var expanded = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button {
                withAnimation(.easeInOut(duration: RokBotMotion.durFast)) {
                    expanded.toggle()
                }
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "brain")
                        .font(.system(size: 12))
                    Text(entry.isStreaming
                         ? L10n.t("思考中…", "Thinking…")
                         : L10n.t("已思考 \(Int((entry.durationMs ?? 1000) / 1000))s", "Thought for \(Int((entry.durationMs ?? 1000) / 1000))s"))
                        .font(.system(size: 13, weight: .medium))
                    Image(systemName: "chevron.down")
                        .font(.system(size: 11))
                        .rotationEffect(.degrees(expanded ? 180 : 0))
                }
                .foregroundStyle(p.textSecondary)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(p.toolBubble)
                .clipShape(Capsule())
            }
            .buttonStyle(.plain)

            if expanded, let text = entry.content, !text.isEmpty {
                Text(text)
                    .font(.system(size: 13))
                    .foregroundStyle(p.textSecondary)
                    .padding(12)
                    .background(p.toolBubble)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct ToolCallCard: View {
    let entry: TranscriptEntry
    let result: TranscriptEntry?
    let palette: RokBotPalette
    private var p: RokBotPalette { palette }
    @State private var expanded = false

    var body: some View {
        let isError = result?.toolIsError ?? false
        let status = result != nil ? (isError ? "error" : "done") : (entry.toolStatus ?? "running")

        VStack(alignment: .leading, spacing: 8) {
            Button {
                withAnimation(.easeInOut(duration: RokBotMotion.durFast)) {
                    expanded.toggle()
                }
            } label: {
                HStack(spacing: 8) {
                    Image(systemName: "wrench.and.screwdriver")
                        .font(.system(size: 13))
                        .foregroundStyle(p.textSecondary)
                    Text(entry.toolName ?? "tool")
                        .font(.system(size: 13, weight: .semibold, design: .monospaced))
                        .foregroundStyle(p.textPrimary)
                    Spacer()
                    if status == "running" {
                        ProgressView().scaleEffect(0.75)
                    } else {
                        Image(systemName: isError ? "xmark.circle.fill" : "checkmark.circle.fill")
                            .font(.system(size: 13))
                            .foregroundStyle(isError ? p.danger : p.success)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(p.toolBubble)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
            .buttonStyle(.plain)

            if expanded {
                VStack(alignment: .leading, spacing: 6) {
                    if let inp = entry.toolInput, let d = try? inp.encoded(), let s = String(data: d, encoding: .utf8) {
                        Text(s)
                            .font(.system(size: 12, design: .monospaced))
                            .foregroundStyle(p.textSecondary)
                            .padding(10)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(p.bgSurface2)
                            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }
                    if let out = result?.toolOutput {
                        Text(out)
                            .font(.system(size: 12, design: .monospaced))
                            .foregroundStyle(isError ? p.danger : p.textPrimary)
                            .padding(10)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(p.bgSurface2)
                            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }
                }
            }
        }
    }
}

private struct ApprovalCard: View {
    let approval: NormalisedApproval
    let palette: RokBotPalette
    private var p: RokBotPalette { palette }
    let onResolve: (String) -> Void
    @State private var remainingSec: Int = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Image(systemName: "desktopcomputer")
                    .font(.system(size: 13))
                    .foregroundStyle(p.textSecondary)
                    .frame(width: 24, height: 24)
                    .background(p.bgSurface2)
                    .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
                Text(L10n.t("电脑", "Computer"))
                    .font(.system(size: 14, weight: .medium))
                    .foregroundStyle(p.textPrimary)
                Spacer()
                if approval.status == .pending && remainingSec > 0 {
                    Text("\(remainingSec / 60):\(String(format: "%02d", remainingSec % 60))")
                        .font(.system(size: 12, design: .monospaced))
                        .foregroundStyle(p.warning)
                }
            }

            Text(approval.title)
                .font(.system(size: 18, weight: .bold))
                .foregroundStyle(p.textPrimary)

            if let sub = approval.subtitle, !sub.isEmpty {
                Text(sub)
                    .font(.system(size: 14))
                    .foregroundStyle(p.textSecondary)
            }

            if let detail = approval.detail, !detail.isEmpty {
                Text(detail)
                    .font(.system(size: 13, design: .monospaced))
                    .foregroundStyle(p.success)
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(p.bgSurface2)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            }

            if approval.status == .pending {
                HStack(spacing: 8) {
                    Spacer()
                    Menu {
                        Button(L10n.t("始终允许 (24小时)", "Always allow (24h)")) {
                            onResolve("always")
                        }
                    } label: {
                        Image(systemName: "ellipsis")
                            .frame(width: 34, height: 34)
                            .background(p.bgSurface2)
                            .clipShape(Circle())
                    }

                    Button {
                        onResolve("deny")
                    } label: {
                        Text(L10n.t("拒绝", "Deny"))
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(p.textPrimary)
                            .padding(.horizontal, 16)
                            .frame(height: 36)
                            .background(p.bgSurface2)
                            .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)

                    Button {
                        onResolve("allow-once")
                    } label: {
                        Text(L10n.t("允许一次", "Allow once"))
                            .font(.system(size: 14, weight: .bold))
                            .foregroundStyle(p.accentText)
                            .padding(.horizontal, 16)
                            .frame(height: 36)
                            .background(p.accent)
                            .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                }
            } else {
                Text(statusLabel)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(approval.status == .denied || approval.status == .expired ? p.danger : p.success)
            }
        }
        .padding(16)
        .background(p.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous).stroke(p.border, lineWidth: 1))
        .task(id: approval.expiresAtMs) {
            guard approval.status == .pending, let exp = approval.expiresAtMs else { return }
            while !Task.isCancelled {
                let left = Int((exp - Date().timeIntervalSince1970 * 1000) / 1000)
                remainingSec = max(0, left)
                if left <= 0 { break }
                try? await Task.sleep(nanoseconds: 1_000_000_000)
            }
        }
    }

    private var statusLabel: String {
        switch approval.status {
        case .approved: return L10n.t("已允许", "Allowed")
        case .alwaysAllowed: return L10n.t("已始终允许", "Always allowed")
        case .denied: return L10n.t("已拒绝", "Denied")
        case .expired: return L10n.t("已过期", "Expired")
        case .pending: return ""
        }
    }
}

private struct FormCard: View {
    let form: NormalisedForm
    let palette: RokBotPalette
    private var p: RokBotPalette { palette }
    let onRespondWidget: (String) -> Void
    let onDismiss: () -> Void
    let onSubmitForm: ([String: String]) -> Void

    @State private var fieldValues: [String: String] = [:]

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top) {
                Text(form.prompt.isEmpty ? (form.title ?? L10n.t("请确认", "Question")) : form.prompt)
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(p.textPrimary)
                Spacer()
                if !form.resolved {
                    Button(action: onDismiss) {
                        Image(systemName: "xmark")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(p.textMuted)
                    }
                    .buttonStyle(.plain)
                }
            }

            if form.resolved {
                Text(form.dismissed ? L10n.t("已跳过", "Dismissed") : (form.valueText ?? L10n.t("已提交", "Submitted")))
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(p.textSecondary)
            } else if !form.options.isEmpty {
                VStack(spacing: 8) {
                    ForEach(Array(form.options.enumerated()), id: \.element.id) { idx, opt in
                        let letter = String(UnicodeScalar(65 + (idx % 26))!)
                        Button {
                            onRespondWidget(opt.value)
                        } label: {
                            HStack(spacing: 10) {
                                Text(letter)
                                    .font(.system(size: 12, weight: .bold))
                                    .foregroundStyle(p.textSecondary)
                                    .frame(width: 24, height: 24)
                                    .background(p.bgSurface2)
                                    .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
                                Text(opt.label)
                                    .font(.system(size: 15))
                                    .foregroundStyle(p.textPrimary)
                                Spacer()
                            }
                            .padding(.vertical, 6)
                        }
                        .buttonStyle(.plain)
                    }
                }
            } else if !form.fields.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(form.fields) { f in
                        Text(f.label)
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(p.textSecondary)
                        TextField(f.label, text: Binding(
                            get: { fieldValues[f.id] ?? "" },
                            set: { fieldValues[f.id] = $0 }
                        ))
                        .padding(10)
                        .background(p.bgSurface2)
                        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }
                    Button {
                        onSubmitForm(fieldValues)
                    } label: {
                        Text(L10n.t("提交", "Submit"))
                            .font(.system(size: 14, weight: .bold))
                            .foregroundStyle(p.accentText)
                            .padding(.horizontal, 20)
                            .frame(height: 36)
                            .background(p.accent)
                            .clipShape(Capsule())
                    }
                }
            }
        }
        .padding(16)
        .background(p.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous).stroke(p.border, lineWidth: 1))
    }
}

private struct HandoffBannerCard: View {
    let reason: String
    let palette: RokBotPalette
    private var p: RokBotPalette { palette }
    let onTap: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "hand.raised.fill")
                .foregroundStyle(p.warning)
            Text(reason)
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(p.textPrimary)
            Spacer()
            Button(L10n.t("接管电脑", "Take over")) {
                onTap()
            }
            .font(.system(size: 13, weight: .bold))
            .foregroundStyle(p.accentText)
            .padding(.horizontal, 12)
            .frame(height: 32)
            .background(p.accent)
            .clipShape(Capsule())
        }
        .padding(14)
        .background(p.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous).stroke(p.border, lineWidth: 1))
    }
}

private struct SubagentRowCard: View {
    let entry: TranscriptEntry
    let palette: RokBotPalette
    private var p: RokBotPalette { palette }
    @State private var expanded = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button {
                expanded.toggle()
            } label: {
                HStack(spacing: 8) {
                    Image(systemName: "person.badge.clock")
                        .foregroundStyle(p.blueAccent)
                    Text(entry.subagentName ?? "Subagent")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(p.textPrimary)
                    Text(entry.subagentStatus ?? "running")
                        .font(.system(size: 12))
                        .foregroundStyle(p.textSecondary)
                    Spacer()
                }
                .padding(10)
                .background(p.toolBubble)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
            .buttonStyle(.plain)

            if expanded, let s = entry.subagentSummary {
                Text(s).font(.system(size: 13)).foregroundStyle(p.textSecondary)
            }
        }
    }
}

private struct AttachmentBubbleList: View {
    let attachments: [AttachmentRef]
    let isUser: Bool
    let http: RokBotHTTPClient
    let palette: RokBotPalette
    private var p: RokBotPalette { palette }
    let onOpenImage: (UIImage) -> Void

    var body: some View {
        VStack(alignment: isUser ? .trailing : .leading, spacing: 6) {
            ForEach(attachments) { att in
                if att.kind == "image" {
                    RemoteAttachmentImage(att: att, http: http, palette: p, onOpenImage: onOpenImage)
                } else {
                    HStack(spacing: 8) {
                        Image(systemName: "doc.fill")
                            .foregroundStyle(isUser ? p.userBubbleText : p.textPrimary)
                        Text(att.name)
                            .font(.system(size: 14))
                            .foregroundStyle(isUser ? p.userBubbleText : p.textPrimary)
                            .lineLimit(1)
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .background(isUser ? p.userBubble : p.bgCard)
                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(p.border, lineWidth: isUser ? 0 : 1))
                }
            }
        }
    }
}

private struct RemoteAttachmentImage: View {
    let att: AttachmentRef
    let http: RokBotHTTPClient
    let palette: RokBotPalette
    private var p: RokBotPalette { palette }
    let onOpenImage: (UIImage) -> Void
    @State private var image: UIImage?

    var body: some View {
        Group {
            if let image {
                Button {
                    onOpenImage(image)
                } label: {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                        .frame(maxWidth: 220, maxHeight: 220)
                        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                }
                .buttonStyle(.plain)
            } else {
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(p.bgSurface2)
                    .frame(width: 180, height: 120)
                    .overlay(ProgressView())
            }
        }
        .task(id: att.path ?? att.name) {
            if let urlStr = att.dataUrl, let img = DataURLImageDecoder.decode(urlStr) {
                image = img
                return
            }
            if let path = att.path, let dataUrl = try? await http.readAttachmentImage(path: path),
               let img = DataURLImageDecoder.decode(dataUrl) {
                image = img
            }
        }
    }
}

private struct ChatSearchSheet: View {
    @Bindable var vm: ChatViewModel
    let onSelect: (SearchHit) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List(vm.searchHits) { hit in
                Button {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                    onSelect(hit)
                } label: {
                    HStack(spacing: 8) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(hit.snippet)
                                .font(.subheadline)
                                .foregroundStyle(.primary)
                                .multilineTextAlignment(.leading)
                                .lineLimit(3)
                            Text(RokBotDateFormatter.listTime(hit.timestampMs))
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        Spacer(minLength: 0)
                        Image(systemName: "arrow.up.forward")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(.tertiary)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(hit.entryId == nil)
            }
            .searchable(text: $vm.searchQuery, prompt: L10n.t("搜索当前会话", "Search in chat"))
            .onChange(of: vm.searchQuery) { _, _ in
                Task { await vm.searchInChat() }
            }
            .navigationTitle(L10n.t("搜索消息", "Search in chat"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("关闭", "Close")) { dismiss() }
                }
            }
        }
    }
}

struct ContextInspectorSheet: View {
    let agentId: String
    let session: AppSessionViewModel
    @Environment(\.dismiss) private var dismiss
    @State private var info: JSONValue?
    @State private var isCompacting = false

    var body: some View {
        NavigationStack {
            List {
                if let info {
                    let used = info["usedTokens"]?.int ?? 0
                    let window = max(1, info["contextWindowTokens"]?.int ?? 1)
                    Section(L10n.t("上下文用量", "Context usage")) {
                        VStack(alignment: .leading, spacing: 8) {
                            ProgressView(value: Double(used), total: Double(window))
                            Text("\(used) / \(window) tokens")
                                .font(.subheadline.monospacedDigit())
                        }
                    }
                    if let items = info["items"]?.array, !items.isEmpty {
                        Section(L10n.t("构成明细", "Breakdown")) {
                            ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                                HStack {
                                    Text(item["category"]?.text ?? item["label"]?.text ?? "Item")
                                    Spacer()
                                    Text("\(item["tokens"]?.int ?? 0)")
                                        .foregroundStyle(.secondary)
                                        .monospacedDigit()
                                }
                            }
                        }
                    }
                } else {
                    ProgressView()
                }
            }
            .navigationTitle(L10n.t("上下文", "Context"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("关闭", "Close")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.t("压缩", "Compact")) {
                        Task {
                            isCompacting = true
                            _ = try? await session.http.compactContext(agentId: agentId)
                            info = try? await session.http.getContextInspection(agentId: agentId, includeItems: true)
                            isCompacting = false
                        }
                    }
                    .disabled(isCompacting)
                }
            }
            .task {
                info = try? await session.http.getContextInspection(agentId: agentId, includeItems: true)
            }
        }
    }
}
