import AVFoundation
import AVKit
import Photos
import PhotosUI
import QuickLook
import RokBotCore
import SwiftUI
import UIKit
import UniformTypeIdentifiers

struct ChatView: View {
    let agentId: String
    @Bindable var session: AppSessionViewModel
    let onBack: () -> Void
    let onOpenDetail: (String) -> Void

    private var agent: AgentSummary? { session.home.agent(for: agentId) }

    var body: some View {
        ChatContentView(
            agentId: agentId,
            session: session,
            onBack: onBack,
            onOpenDetail: onOpenDetail
        )
        .botTintScope(agent: agent, enabled: session.botColorInChat)
    }
}

// MARK: - Inline Chat Find Match Model

private struct ChatFindMatch: Equatable {
    let entryId: String
    let occurrenceInEntry: Int
    let isRemoteOlder: Bool
}

private struct ChatBottomOffsetKey: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = nextValue()
    }
}

private enum ActivityLivingState: Equatable {
    case spawning
    case thinking
    case working
    case typing
    case needsYou
    case turnFailed
}

private struct IdentifiableString: Identifiable, Hashable {
    let id: String
}

private struct ChatContentView: View {
    let agentId: String
    @Bindable var session: AppSessionViewModel
    let onBack: () -> Void
    let onOpenDetail: (String) -> Void

    @State private var vm: ChatViewModel
    @Environment(\.colorScheme) private var scheme
    @Environment(\.botTint) private var botTint

    @State private var showPhotosPicker = false
    @State private var showCameraPicker = false
    @State private var selectedPhotoItems: [PhotosPickerItem] = []
    @State private var showFileImporter = false
    @State private var showVoiceCall = false
    @State private var showTaskProgressCard = false
    @State private var showStartFreshConfirm = false
    @State private var showDeleteConfirm = false
    @State private var singleDeleteCandidate: TranscriptEntry?
    @State private var selectTextContent: String?
    @State private var editingEntry: TranscriptEntry?
    @State private var activeVoiceReceipt: VoiceCallReceipt?
    @State private var memberQuickMenuAgent: AgentSummary?
    @State private var vncPayload: VNCLaunchPayload? = nil
    @State private var isOpeningVNC = false
    @State private var showContextSheet = false
    @State private var lightboxSession: LightboxSessionState?
    @State private var timestampPeekOffset: CGFloat = 0
    @State private var scrollViewportHeight: CGFloat = 0
    @State private var distanceFromBottom: CGFloat = 0
    @State private var isPinnedToBottom: Bool = true
    @State private var isUserDraggingScroll: Bool = false
    @State private var forceScrollTrigger: Int = 0
    @State private var overlayEntryId: String?
    @State private var jumpTargetId: String?
    @State private var highlightedEntryId: String?
    @State private var exchangePeerAgentId: IdentifiableString?

    // In-transcript Activity Pacing State Machine (5s working / 2.5s thinking / 0ms tool / 800ms debounce / 140ms exit)
    @State private var showInTranscriptActivity: Bool = false
    @State private var activityLivingState: ActivityLivingState = .working
    @State private var activityDisplayTool: String? = nil
    @State private var activityStartedAt: Date = Date()
    @State private var activityGraceTask: Task<Void, Never>? = nil
    @State private var activityToolDebounceTask: Task<Void, Never>? = nil
    @State private var headerFinishedHold: Bool = false
    @State private var headerFinishedTask: Task<Void, Never>? = nil
    @State private var settledEntryIds: Set<String> = []
    @State private var hasSeededEntries: Bool = false

    // Inline docked ChatFindBar state
    @State private var showFindBar = false
    @State private var findQuery = ""
    @State private var findMatchIndex = 0
    @State private var isFindingRemote = false

    // Focus-gated Suggestions & Inline Ghost Completion (>= 2 chars)
    @State private var suggestionSettings = SuggestionSettings()
    @State private var inlineGhostText = ""
    @State private var localGhostTask: Task<Void, Never>?
    @State private var suppressSuggestionsUntilRefocus = false

    @FocusState private var composerFocused: Bool

    init(agentId: String, session: AppSessionViewModel, onBack: @escaping () -> Void, onOpenDetail: @escaping (String) -> Void) {
        self.agentId = agentId
        self.session = session
        self.onBack = onBack
        self.onOpenDetail = onOpenDetail
        _vm = State(initialValue: ChatViewModel(agentId: agentId, session: session))
    }

    private var agent: AgentSummary? { session.home.agent(for: agentId) }

    private var otherUnreadCount: Int {
        session.home.agents.filter {
            !$0.isHiddenFromSidebar && $0.id != agentId && HomeArrangement.matchesUnreadFilter($0, filter: .unread)
        }.count
    }

    private var resolvedActiveProgress: AgentActiveProgress? {
        vm.activeProgress ?? agent?.activeProgress
    }

    private var isAgentActiveRunning: Bool {
        vm.isRunning || (agent?.isRunning ?? false) || (agent?.isComposingMessage ?? false)
    }

    private var headerBotLivingState: BotLivingState {
        if isAgentActiveRunning {
            if vm.isStreamingAssistantText { return .streaming }
            if let tool = vm.activeToolName?.lowercased(), !tool.isEmpty {
                if tool.contains("search") || tool.contains("grep") || tool.contains("fetch") || tool.contains("web") {
                    return .searching
                }
                return .thinking
            }
            if agent?.pendingAction != nil || agent?.awaitingUserResponse == true {
                return .waiting
            }
            return .thinking
        }
        if headerFinishedHold { return .finished }
        return .idle
    }

    private var shouldShowTaskCapsule: Bool {
        vm.activeBackgroundTasks > 0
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

    private var effectiveGhostCompletion: String {
        if !inlineGhostText.isEmpty { return inlineGhostText }
        return sanitizeGhostCompletion(draft: vm.composerText, raw: vm.ghostCompletion ?? "")
    }

    // MARK: Inline Find Matches

    private var findMatches: [ChatFindMatch] {
        let q = findQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard showFindBar, !q.isEmpty else { return [] }
        var localMatches: [ChatFindMatch] = []
        var localIds = Set<String>()
        for entry in vm.visibleEntries {
            localIds.insert(entry.id)
            let searchable = searchableText(for: entry)
            guard !searchable.isEmpty else { continue }
            var searchStart = searchable.startIndex
            var occ = 0
            while searchStart < searchable.endIndex,
                  let range = searchable.range(of: q, options: [.caseInsensitive, .diacriticInsensitive], range: searchStart..<searchable.endIndex) {
                localMatches.append(ChatFindMatch(entryId: entry.id, occurrenceInEntry: occ, isRemoteOlder: false))
                occ += 1
                searchStart = range.upperBound
            }
        }
        var out = Array(localMatches.reversed())
        var seenRemote = Set<String>()
        for hit in vm.searchHits {
            guard let eid = hit.entryId, !eid.isEmpty, !localIds.contains(eid), seenRemote.insert(eid).inserted else { continue }
            out.append(ChatFindMatch(entryId: eid, occurrenceInEntry: 0, isRemoteOlder: true))
        }
        return out
    }

    private var activeFindMatch: ChatFindMatch? {
        guard !findMatches.isEmpty else { return nil }
        let idx = min(max(0, findMatchIndex), findMatches.count - 1)
        return findMatches[idx]
    }

    private func searchableText(for entry: TranscriptEntry) -> String {
        if let receipt = entry.voiceCallReceipt {
            return ([receipt.summary ?? ""] + receipt.turns.map(\.text)).joined(separator: "\n")
        }
        if let apr = entry.approval {
            return [apr.title, apr.subtitle ?? "", apr.detail ?? ""].joined(separator: "\n")
        }
        if let form = entry.form {
            return form.prompt
        }
        if !entry.attachments.isEmpty && (entry.content ?? "").isEmpty {
            return entry.attachments.map(\.name).joined(separator: " ")
        }
        return entry.content ?? ""
    }

    // MARK: Body

    var body: some View {
        withSecondaryPresentations(withLifecycleAndPickers(chatCoreColumn))
    }

    @ViewBuilder
    private var chatCoreColumn: some View {
        let p = RokBotPalette.forScheme(scheme)
        VStack(spacing: 0) {
            if vm.isMultiSelectMode {
                multiSelectHeader(palette: p)
            }

            // Transcript + Floating Frosted Header over Top Scroll Fade
            ZStack(alignment: .top) {
                ZStack(alignment: .bottomTrailing) {
                    ScrollViewReader { proxy in
                        ScrollView {
                            LazyVStack(spacing: 0) {
                                if !vm.isMultiSelectMode {
                                    Color.clear.frame(height: 60)
                                }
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
                                let knownBots = session.home.agents.filter { !$0.isHiddenFromSidebar }
                                ForEach(Array(items.enumerated()), id: \.element.id) { index, entry in
                                    let prev = index > 0 ? items[index - 1] : nil
                                    let next = index + 1 < items.count ? items[index + 1] : nil
                                    let showTs = shouldShowTimestamp(entry: entry, previous: prev)
                                    let firstInRun = showTs || !isSameSenderRun(entry, prev)
                                    let lastInRun = (next.map { shouldShowTimestamp(entry: $0, previous: entry) } ?? true) || !isSameSenderRun(entry, next)

                                    if showTs {
                                        Text(RokBotDateFormatter.chatSeparator(entry.timestampMs))
                                            .font(.system(size: RokBotType.timestampSize))
                                            .foregroundStyle(p.textMuted)
                                            .padding(.top, prev == nil ? 6 : 20)
                                            .padding(.bottom, 12)
                                    } else {
                                        Spacer().frame(height: firstInRun ? 12 : 8)
                                    }

                                    if vm.firstNewEntryId == entry.id {
                                        newDivider(palette: p)
                                            .padding(.vertical, 6)
                                    }

                                    let speakerAgent = entry.author.flatMap { session.home.agent(for: $0.id) }
                                    let isGroup = agent?.isGroup ?? false
                                    let quotedEntry = entry.replyTo.flatMap { vm.entry(withId: $0) }
                                    let activeMatch = activeFindMatch

                                    TranscriptRowView(
                                        entry: entry,
                                        agent: agent,
                                        authorAgent: speakerAgent,
                                        quotedEntry: quotedEntry,
                                        knownBots: knownBots,
                                        globalStyle: session.globalAvatarStyle,
                                        isGroup: isGroup,
                                        isFirstInRun: firstInRun,
                                        isLastInRun: lastInRun,
                                        showGroupAuthor: shouldShowGroupAuthor(entry: entry, previous: prev),
                                        showGroupBottomAvatar: shouldShowGroupBottomAvatar(entry: entry, next: next),
                                        toolResult: entry.toolCallId.flatMap { vm.toolResultsByCallId[$0] },
                                        isMultiSelect: vm.isMultiSelectMode,
                                        isSelected: vm.selectedIds.contains(entry.id),
                                        timestampPeekOffset: timestampPeekOffset,
                                        findQuery: showFindBar ? findQuery : "",
                                        isActiveFindEntry: activeMatch?.entryId == entry.id,
                                        activeFindOccurrence: activeMatch?.entryId == entry.id ? activeMatch?.occurrenceInEntry ?? 0 : 0,
                                        animateEntrance: hasSeededEntries && !settledEntryIds.contains(entry.id),
                                        vm: vm,
                                        http: session.http,
                                        onEntranceAnimated: { settledEntryIds.insert(entry.id) },
                                        onToggleSelect: { vm.toggleSelect(entry) },
                                        onQuote: {
                                            vm.quoteEntry(entry)
                                            composerFocused = true
                                        },
                                        onTapReplyQuote: { targetId in
                                            Task { await jumpToEntryId(targetId) }
                                        },
                                        onDoubleTapHeart: {
                                            guard entry.localSendStatus == nil else { return }
                                            RokBotHaptics.emojiPop()
                                            Task { await vm.toggleReaction(entryId: entry.id, emoji: "❤️") }
                                        },
                                        onTapMemberAvatar: { member in
                                            RokBotHaptics.lightClick()
                                            memberQuickMenuAgent = member
                                        },
                                        onTapBotChip: { bot in
                                            session.activeChatAgentId = bot.id
                                        },
                                        onOpenExchange: { peerId in
                                            exchangePeerAgentId = IdentifiableString(id: peerId)
                                        },
                                        onOpenVoiceReceipt: { receipt in
                                            activeVoiceReceipt = receipt
                                        },
                                        myReactorId: vm.myReactorId,
                                        isHighlighted: highlightedEntryId == entry.id,
                                        onToggleReaction: { emoji in Task { await vm.toggleReaction(entryId: entry.id, emoji: emoji) } },
                                        onLongPress: {
                                            withAnimation(.spring(response: 0.36, dampingFraction: 0.82)) {
                                                overlayEntryId = entry.id
                                            }
                                        },
                                        onRetryFailed: { Task { await vm.retryFailedEntry(entry) } },
                                        onResolveApproval: { decision in Task { await vm.resolveApproval(entry, decision: decision) } },
                                        onRespondWidget: { val in await vm.respondWidget(entry, value: val) },
                                        onDismissWidget: { await vm.dismissWidget(entry) },
                                        onSubmitForm: { vals in await vm.submitForm(entry, values: vals) },
                                        onTakeOverComputer: { Task { await openComputerVNC(interactive: true) } },
                                        onOpenImage: { att, img in
                                            openImageLightbox(entryId: entry.id, attachment: att, tappedImage: img)
                                        },
                                        onCopyUrlToast: { session.showToast(L10n.t("已复制链接", "Link copied")) }
                                    )
                                    .authorTintScope(speaker: speakerAgent, enabled: isGroup)
                                    .id(entry.id)
                                }

                                // In-Transcript Bottom-Left Living Bot Activity Row (hidden immediately when streaming!)
                                if !vm.isMultiSelectMode && showInTranscriptActivity && !vm.isStreamingAssistantText && !vm.tailUserMessageFailed {
                                    ActiveThinkingStatusRow(
                                        agent: agent,
                                        agentId: agentId,
                                        members: agent.map { session.home.memberAvatars(for: $0) } ?? [],
                                        globalStyle: session.globalAvatarStyle,
                                        http: session.http,
                                        livingState: activityLivingState,
                                        toolName: activityDisplayTool,
                                        startedAt: activityStartedAt,
                                        palette: p
                                    )
                                    .padding(.top, 10)
                                    .transition(
                                        .asymmetric(
                                            insertion: .scale(scale: 0.72, anchor: .leading)
                                                .combined(with: .opacity)
                                                .animation(.spring(response: 0.34, dampingFraction: 0.72)),
                                            removal: .opacity.animation(.easeOut(duration: 0.14))
                                        )
                                    )
                                    .id("in-transcript-activity")
                                }

                                // Tail anchor + scroll-offset measurement
                                Color.clear
                                    .frame(height: 16)
                                    .background(
                                        GeometryReader { geo in
                                            Color.clear.preference(
                                                key: ChatBottomOffsetKey.self,
                                                value: geo.frame(in: .named("chat-scroll")).maxY
                                            )
                                        }
                                    )
                                    .id("transcript-tail")
                            }
                            .padding(.horizontal, 14)
                            .padding(.top, 10)
                            .padding(.bottom, 12)
                        }
                        .coordinateSpace(name: "chat-scroll")
                        .background(
                            GeometryReader { geo in
                                Color.clear
                                    .onAppear { scrollViewportHeight = geo.size.height }
                                    .onChange(of: geo.size.height) { _, h in scrollViewportHeight = h }
                            }
                        )
                        .onPreferenceChange(ChatBottomOffsetKey.self) { bottomMaxY in
                            guard scrollViewportHeight > 0 else { return }
                            let dist = max(0, bottomMaxY - scrollViewportHeight)
                            distanceFromBottom = dist
                            if isUserDraggingScroll && dist > 48 {
                                if isPinnedToBottom {
                                    isPinnedToBottom = false
                                    vm.isReaderPinnedToBottom = false
                                }
                            } else if dist <= 24 {
                                if !isPinnedToBottom {
                                    isPinnedToBottom = true
                                    vm.isReaderPinnedToBottom = true
                                }
                                vm.resetUnreadBelow()
                            }
                        }
                        .scrollDismissesKeyboard(.interactively)
                        .simultaneousGesture(
                            DragGesture(minimumDistance: 6)
                                .onChanged { val in
                                    let isVert = abs(val.translation.height) >= abs(val.translation.width)
                                    if isVert {
                                        isUserDraggingScroll = true
                                        if val.translation.height > 12 && distanceFromBottom > 36 {
                                            isPinnedToBottom = false
                                            vm.isReaderPinnedToBottom = false
                                        }
                                    } else if !vm.isMultiSelectMode && val.translation.width < -12 && abs(val.translation.width) > abs(val.translation.height) * 1.5 {
                                        timestampPeekOffset = rokBotRubberBand(val.translation.width * 0.72, limit: -88)
                                    }
                                }
                                .onEnded { _ in
                                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                                        isUserDraggingScroll = false
                                    }
                                    withAnimation(.spring(response: 0.28, dampingFraction: 0.84)) {
                                        timestampPeekOffset = 0
                                    }
                                }
                        )
                        .onChange(of: jumpTargetId) { _, target in
                            guard let target else { return }
                            withAnimation(.easeInOut(duration: 0.42)) {
                                proxy.scrollTo(target, anchor: .center)
                            }
                            withAnimation(.easeIn(duration: 0.2)) { highlightedEntryId = target }
                            jumpTargetId = nil
                            Task {
                                try? await Task.sleep(nanoseconds: 1_800_000_000)
                                withAnimation(.easeOut(duration: 0.4)) {
                                    if highlightedEntryId == target { highlightedEntryId = nil }
                                }
                            }
                        }
                        .onChange(of: vm.visibleEntries.count) { _, _ in
                            if isPinnedToBottom && !showFindBar && highlightedEntryId == nil {
                                proxy.scrollTo("transcript-tail", anchor: .bottom)
                            }
                        }
                        .onChange(of: vm.bottomStreamingLength) { _, _ in
                            if isPinnedToBottom && !showFindBar && highlightedEntryId == nil {
                                proxy.scrollTo("transcript-tail", anchor: .bottom)
                            }
                        }
                        .onChange(of: showInTranscriptActivity) { _, _ in
                            if isPinnedToBottom && !showFindBar && highlightedEntryId == nil {
                                proxy.scrollTo("transcript-tail", anchor: .bottom)
                            }
                        }
                        .onChange(of: composerFocused) { _, focused in
                            if focused && isPinnedToBottom {
                                DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) {
                                    proxy.scrollTo("transcript-tail", anchor: .bottom)
                                }
                            }
                        }
                        .onChange(of: forceScrollTrigger) { _, _ in
                            isPinnedToBottom = true
                            vm.isReaderPinnedToBottom = true
                            vm.resetUnreadBelow()
                            withAnimation(.easeOut(duration: 0.2)) {
                                proxy.scrollTo("transcript-tail", anchor: .bottom)
                            }
                        }

                        // "N 条新消息" New Arrivals Pill OR Jump-to-Bottom Button
                        if !isPinnedToBottom && (vm.unreadBelowCount > 0 || distanceFromBottom > 80) {
                            if vm.unreadBelowCount > 0 {
                                Button {
                                    RokBotHaptics.lightClick()
                                    if let firstId = vm.firstArrivalEntryId {
                                        jumpTargetId = firstId
                                        vm.resetUnreadBelow()
                                    } else {
                                        forceScrollTrigger += 1
                                    }
                                } label: {
                                    HStack(spacing: 6) {
                                        Image(systemName: "arrow.down")
                                            .font(.system(size: 12.5, weight: .bold))
                                        Text(L10n.t("\(vm.unreadBelowCount) 条新消息", "\(vm.unreadBelowCount) new"))
                                            .font(.system(size: 13, weight: .semibold))
                                            .monospacedDigit()
                                    }
                                    .foregroundStyle(p.accentText)
                                    .padding(.horizontal, 14)
                                    .frame(height: 36)
                                    .background(p.accent)
                                    .clipShape(Capsule())
                                    .shadow(color: Color.black.opacity(0.16), radius: 6, y: 2)
                                }
                                .buttonStyle(RokBotTactileButtonStyle())
                                .padding(.trailing, 16)
                                .padding(.bottom, 12)
                                .transition(.scale(scale: 0.9).combined(with: .opacity))
                            } else {
                                Button {
                                    RokBotHaptics.lightClick()
                                    forceScrollTrigger += 1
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
                                .buttonStyle(RokBotTactileButtonStyle())
                                .padding(.trailing, 16)
                                .padding(.bottom, 12)
                            }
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
                                .padding(.top, 60)
                                .padding(.trailing, 14)
                        }
                        .transition(.opacity.combined(with: .move(edge: .top)))
                        .zIndex(20)
                }
                }

                if !vm.isMultiSelectMode {
                    VStack(spacing: 0) {
                        ZStack(alignment: .top) {
                            GeometryReader { geo in
                                LinearGradient(
                                    colors: [
                                        p.bgPaper.opacity(0.96),
                                        p.bgPaper.opacity(0.78),
                                        p.bgPaper.opacity(0.0)
                                    ],
                                    startPoint: .top,
                                    endPoint: .bottom
                                )
                                .frame(width: geo.size.width, height: geo.safeAreaInsets.top + 68)
                                .offset(y: -geo.safeAreaInsets.top)
                            }
                            .frame(height: 68)
                            .allowsHitTesting(false)

                            chatHeader(palette: p)
                        }

                        if showFindBar {
                            ChatFindBar(
                                query: $findQuery,
                                currentIndex: findMatchIndex,
                                totalMatches: findMatches.count,
                                isSearchingOlder: isFindingRemote,
                                onStepPrevious: { stepFind(delta: 1) },
                                onStepNext: { stepFind(delta: -1) },
                                onClose: {
                                    showFindBar = false
                                    findQuery = ""
                                    findMatchIndex = 0
                                }
                            )
                        }

                        if showVoiceCall {
                            VoiceCallView(
                                agent: agent,
                                agentId: agentId,
                                session: session,
                                engine: vm.voiceCall,
                                onEndCall: {
                                    endVoiceCall()
                                }
                            )
                            .transition(.move(edge: .top).combined(with: .opacity))
                        }
                    }
                    .animation(.spring(response: 0.34, dampingFraction: 0.82), value: showVoiceCall)
                    .zIndex(15)
                }
            }

            // Sticky Failed-Sends Banner above composer
            if !vm.isMultiSelectMode && vm.failedOutboxCount > 0 {
                FailedSendsBanner(
                    count: vm.failedOutboxCount,
                    firstError: vm.failedOutboxItems.first?.lastError,
                    onJump: {
                        if let firstFailed = vm.visibleEntries.first(where: { $0.localSendStatus == .failed }) {
                            jumpTargetId = firstFailed.id
                        }
                    },
                    onRetryAll: {
                        RokBotHaptics.tick()
                        Task { await vm.retryAllFailedEntries() }
                    },
                    onDiscardAll: {
                        RokBotHaptics.tick()
                        Task {
                            let failed = vm.entries.filter { $0.localSendStatus == .failed }
                            for f in failed { await vm.discardFailedEntry(f) }
                        }
                    }
                )
            }

            // Group @ mention popup (1:1 r7-android-group-chat.png)
            if !vm.isMultiSelectMode, let trigger = activeMentionTrigger {
                mentionPopup(prefix: trigger.prefix, query: trigger.query, palette: p)
            } else if !vm.isMultiSelectMode, let slashQuery = activeSlashQuery {
                slashCommandPopup(query: slashQuery, palette: p)
            }

            // Focus-gated Suggestions Strip (Quick Phrases + AI Suggestions OR typing Local-Match chips)
            if !vm.isMultiSelectMode && editingEntry == nil {
                focusGatedSuggestionsStrip(palette: p)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }

            // Group @Bot quick-mention strip (when composer not showing suggestions or @ popup)
            if let agent, agent.isGroup, !vm.isMultiSelectMode, activeMentionTrigger == nil, !shouldShowSuggestionsStrip {
                let members = session.home.groupMembers(for: agent)
                if !members.isEmpty {
                    groupMentionStrip(members: members, palette: p)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }

            // Composer (UX_SPEC §4.4 + R7 Edit Mode + Ghost Completion)
            if !vm.isMultiSelectMode {
                composerBar(palette: p)
            }
        }
        .animation(.spring(response: 0.30, dampingFraction: 0.84), value: shouldShowSuggestionsStrip)
        .animation(.spring(response: 0.30, dampingFraction: 0.84), value: vm.quote)
        .animation(.spring(response: 0.30, dampingFraction: 0.84), value: vm.attachments.count)
        .animation(.spring(response: 0.30, dampingFraction: 0.84), value: editingEntry?.id)
        .animation(.spring(response: 0.30, dampingFraction: 0.84), value: effectiveGhostCompletion.isEmpty)
        .background(p.bgPaper.ignoresSafeArea())
        .overlay { messageOverlay }
        .navigationBarBackButtonHidden(true)
        .enableInteractivePopGesture()
        .onChange(of: isAgentActiveRunning) { wasRunning, nowRunning in
            recomputeActivityPacing()
            headerFinishedTask?.cancel()
            if nowRunning {
                headerFinishedHold = false
            } else if wasRunning && !vm.tailUserMessageFailed {
                headerFinishedHold = true
                headerFinishedTask = Task {
                    try? await Task.sleep(nanoseconds: 8_000_000_000)
                    guard !Task.isCancelled else { return }
                    headerFinishedHold = false
                }
            }
        }
        .onChange(of: vm.visibleEntries.count) { _, _ in
            if !hasSeededEntries && !vm.isLoadingInitial {
                settledEntryIds = Set(vm.visibleEntries.map(\.id))
                hasSeededEntries = true
            }
        }
        .onChange(of: vm.isLoadingInitial) { _, loading in
            if !loading && !hasSeededEntries {
                settledEntryIds = Set(vm.visibleEntries.map(\.id))
                hasSeededEntries = true
            }
        }
        .onChange(of: vm.activeToolName) { _, _ in
            recomputeActivityPacing()
        }
        .onChange(of: vm.isThinkingActive) { _, _ in
            recomputeActivityPacing()
        }
        .onChange(of: vm.isStreamingAssistantText) { _, _ in
            recomputeActivityPacing()
        }
    }

    @ViewBuilder
    private func withLifecycleAndPickers<Content: View>(_ content: Content) -> some View {
        content
            .sheet(item: $exchangePeerAgentId) { peer in
                AgentExchangeSheet(
                    agentId: agentId,
                    peerAgentId: peer.id,
                    session: session,
                    onOpenPeerChat: { targetId in
                        exchangePeerAgentId = nil
                        session.activeChatAgentId = targetId
                    }
                )
            }
            .task(id: agentId) {
                await runAgentAppearTask()
            }
            .onChange(of: composerFocused) { _, focused in
                if focused {
                    suppressSuggestionsUntilRefocus = false
                    if vm.suggestions.isEmpty && !vm.isSuggestionsDismissed {
                        Task { await vm.loadSuggestionsIfNeeded() }
                    }
                }
            }
            .onChange(of: vm.composerText) { _, next in
                scheduleLocalGhostCompletion(for: next)
            }
            .task(id: "\(showFindBar)|\(findQuery)") {
                await runFindQueryTask()
            }
            .onDisappear {
                localGhostTask?.cancel()
                headerFinishedTask?.cancel()
                endVoiceCall()
                vm.onDisappear()
            }
            .photosPicker(isPresented: $showPhotosPicker, selection: $selectedPhotoItems, maxSelectionCount: 5, matching: .any(of: [.images, .videos]))
            .onChange(of: selectedPhotoItems) { _, items in
                handleSelectedPhotoItems(items)
            }
    }

    @ViewBuilder
    private func withSecondaryPresentations<Content: View>(_ content: Content) -> some View {
        content
            .fullScreenCover(isPresented: $showCameraPicker) {
                CameraCapturePicker(
                    onPicked: { img in
                        showCameraPicker = false
                        if let jpeg = img.jpegData(compressionQuality: 0.88) {
                            let name = "camera-\(UUID().uuidString.prefix(6)).jpg"
                            vm.addAttachment(data: jpeg, filename: name, mimeType: "image/jpeg")
                        }
                    },
                    onCancel: {
                        showCameraPicker = false
                    }
                )
                .ignoresSafeArea()
            }
            .fileImporter(isPresented: $showFileImporter, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
                handleFileImporterResult(result)
            }
            .fullScreenCover(item: $vncPayload) { payload in
                VNCWebViewSheet(
                    title: agent?.name ?? L10n.t("Bot 电脑", "Bot computer"),
                    vncURL: payload.url,
                    token: payload.token,
                    interactive: payload.interactive,
                    onHandBack: {
                        Task {
                            try? await session.http.handBackForeverBox(id: agentId)
                            session.showToast(L10n.t("已交还控制权", "Control handed back"))
                        }
                    }
                )
            }
            .sheet(isPresented: $showContextSheet) {
                ContextInspectorSheet(agentId: agentId, session: session)
            }
            .sheet(item: $activeVoiceReceipt) { receipt in
                VoiceCallTranscriptSheet(
                    agentId: agentId,
                    agentName: agent?.name ?? agentId,
                    receipt: receipt,
                    session: session,
                    voiceId: vm.voiceCall.selectedVoiceId,
                    speed: vm.voiceCall.selectedSpeed
                )
                .presentationDetents([.medium, .large])
                .presentationCornerRadius(RokBotRadius.sheet)
            }
            .sheet(isPresented: Binding(get: { selectTextContent != nil }, set: { if !$0 { selectTextContent = nil } })) {
                if let txt = selectTextContent {
                    SelectMessageTextSheet(text: txt)
                }
            }
            .confirmationDialog(
                memberQuickMenuAgent?.name ?? "Bot",
                isPresented: Binding(get: { memberQuickMenuAgent != nil }, set: { if !$0 { memberQuickMenuAgent = nil } }),
                titleVisibility: .visible
            ) {
                if let member = memberQuickMenuAgent {
                    Button(L10n.t("@提及 \(member.name)", "@Mention \(member.name)")) {
                        let token = "@\(member.name) "
                        if !vm.composerText.contains(token) {
                            vm.composerText = vm.composerText.isEmpty ? token : "\(vm.composerText) \(token)"
                        }
                        memberQuickMenuAgent = nil
                        composerFocused = true
                    }
                    Button(L10n.t("打开单聊", "Open 1:1 Chat")) {
                        let id = member.id
                        memberQuickMenuAgent = nil
                        session.openAgent(id)
                    }
                    Button(L10n.t("查看 Bot 详情", "Bot Details")) {
                        let id = member.id
                        memberQuickMenuAgent = nil
                        onOpenDetail(id)
                    }
                    Button(L10n.t("取消", "Cancel"), role: .cancel) {
                        memberQuickMenuAgent = nil
                    }
                }
            }
            .fullScreenCover(item: $lightboxSession) { lbSession in
                ZoomableLightboxView(
                    items: lbSession.items,
                    initialIndex: lbSession.initialIndex,
                    sourceAgentId: agentId,
                    agents: session.home.agents.filter { !$0.isHiddenFromSidebar },
                    globalStyle: session.globalAvatarStyle,
                    http: session.http,
                    memberAvatars: { session.home.memberAvatars(for: $0) },
                    onSaveStatus: { saved in
                        session.showToast(
                            saved
                                ? L10n.t("已保存到相册", "Saved to Photos")
                                : L10n.t("保存失败，请检查相册权限", "Failed to save to Photos")
                        )
                    },
                    onForwardImage: { targetAgent, item, image in
                        Task {
                            await forwardLightboxImage(image: image, item: item, to: targetAgent)
                        }
                    },
                    onSendReply: { item, replyText in
                        lightboxSession = nil
                        if let targetEntry = vm.entry(withId: item.entryId) {
                            vm.quoteEntry(targetEntry)
                            vm.composerText = replyText
                        } else {
                            vm.composerText = "[\(item.displayName)] \(replyText)"
                        }
                        sendAndScrollToBottom()
                    },
                    onDismiss: { lightboxSession = nil }
                )
                .presentationBackground(.clear)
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
            // Single-message delete confirmation WITHOUT multi-select mode!
            .confirmationDialog(
                L10n.t("删除此消息？", "Delete this message?"),
                isPresented: Binding(get: { singleDeleteCandidate != nil }, set: { if !$0 { singleDeleteCandidate = nil } }),
                titleVisibility: .visible
            ) {
                Button(L10n.t("删除", "Delete"), role: .destructive) {
                    if let target = singleDeleteCandidate {
                        singleDeleteCandidate = nil
                        Task { await deleteSingleMessageWithoutMultiSelect(target) }
                    }
                }
                Button(L10n.t("取消", "Cancel"), role: .cancel) {
                    singleDeleteCandidate = nil
                }
            } message: {
                if let target = singleDeleteCandidate {
                    let preview = TranscriptNormaliser.stripMarkdownForPreview(target.content ?? target.attachments.first?.name ?? "")
                    Text(preview.isEmpty
                         ? L10n.t("仅从本会话记录中移除，Bot 的记忆不受影响。", "Removed from this conversation history only.")
                         : "「\(String(preview.prefix(80)))」")
                }
            }
    }

    private func runFindQueryTask() async {
        guard showFindBar else { return }
        let trimmed = findQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        findMatchIndex = 0
        if trimmed.isEmpty {
            vm.searchQuery = ""
            await vm.searchInChat()
            return
        }
        try? await Task.sleep(nanoseconds: 250_000_000)
        guard !Task.isCancelled else { return }
        isFindingRemote = true
        vm.searchQuery = trimmed
        await vm.searchInChat()
        isFindingRemote = false
        if let first = findMatches.first {
            await jumpToFindMatch(first)
        }
    }

    private func handleSelectedPhotoItems(_ items: [PhotosPickerItem]) {
        guard !items.isEmpty else { return }
        Task {
            for item in items {
                if let picked = try? await item.loadTransferable(type: PickedMediaTransferable.self) {
                    let resolvedType = item.supportedContentTypes.first(where: {
                        $0.conforms(to: .movie) || $0.conforms(to: .video) || $0.conforms(to: .image)
                    }) ?? item.supportedContentTypes.first
                    let ext = resolvedType?.preferredFilenameExtension ?? picked.filenameExtension
                    let mime = resolvedType?.preferredMIMEType ?? picked.mimeType
                    let prefix = mime.hasPrefix("video/") ? "video" : "photo"
                    let name = "\(prefix)-\(UUID().uuidString.prefix(6)).\(ext)"
                    vm.addAttachment(data: picked.data, filename: name, mimeType: mime)
                } else if let data = try? await item.loadTransferable(type: Data.self) {
                    let resolvedType = item.supportedContentTypes.first
                    let ext = resolvedType?.preferredFilenameExtension ?? "jpg"
                    let mime = resolvedType?.preferredMIMEType ?? "image/jpeg"
                    let prefix = mime.hasPrefix("video/") ? "video" : "photo"
                    let name = "\(prefix)-\(UUID().uuidString.prefix(6)).\(ext)"
                    vm.addAttachment(data: data, filename: name, mimeType: mime)
                }
            }
            selectedPhotoItems = []
        }
    }

    // MARK: - Voice Call, Single Delete & Jump Helpers

    private func openImageLightbox(entryId: String, attachment: AttachmentRef, tappedImage: UIImage) {
        var collected: [LightboxImageItem] = []
        var initialIdx = 0
        for entry in vm.visibleEntries {
            for att in entry.attachments where attachmentKindResolved(att) == "image" {
                let itemId = "\(entry.id):\(att.id)"
                let isTapped = (entry.id == entryId && att.id == attachment.id)
                if isTapped {
                    initialIdx = collected.count
                }
                collected.append(
                    LightboxImageItem(
                        id: itemId,
                        entryId: entry.id,
                        attachment: att,
                        displayName: LightboxImageItem.cleanDisplayName(from: att.name),
                        initialImage: isTapped ? tappedImage : nil
                    )
                )
            }
        }
        if collected.isEmpty {
            collected.append(
                LightboxImageItem(
                    id: "\(entryId):\(attachment.id)",
                    entryId: entryId,
                    attachment: attachment,
                    displayName: LightboxImageItem.cleanDisplayName(from: attachment.name),
                    initialImage: tappedImage
                )
            )
            initialIdx = 0
        }
        lightboxSession = LightboxSessionState(items: collected, initialIndex: initialIdx)
    }

    private func forwardLightboxImage(image: UIImage, item: LightboxImageItem, to target: AgentSummary) async {
        guard let data = image.jpegData(compressionQuality: 0.92) ?? image.pngData() else {
            session.showToast(L10n.t("无法导出图片", "Unable to export image"))
            return
        }
        let filename = item.attachment.name.isEmpty ? "\(item.displayName).jpg" : item.attachment.name
        do {
            let committedPath = try await session.http.uploadAttachmentChunked(
                agentId: target.id,
                filename: filename,
                data: data
            )
            _ = try await session.http.sendPrompt(
                agentId: target.id,
                clientNonce: UUID().uuidString.lowercased(),
                prompt: "",
                attachmentPaths: [committedPath],
                attachmentNames: [filename]
            )
            RokBotHaptics.confirm()
            session.showToast(L10n.t("已转发给 \(target.name)", "Forwarded to \(target.name)"))
        } catch {
            RokBotHaptics.reject()
            session.showToast(error.localizedDescription)
        }
    }

    private func endVoiceCall() {
        if vm.voiceCall.isCallActive {
            // Host VoiceGateway persists the canonical voice-call receipt on WS close;
            // passing recordReceipt: false prevents duplicate synthetic client receipts.
            vm.voiceCall.stopCall(ending: "hung-up", recordReceipt: false)
        }
        if showVoiceCall {
            showVoiceCall = false
        }
    }

    private func deleteSingleMessageWithoutMultiSelect(_ entry: TranscriptEntry) async {
        if entry.localSendStatus != nil {
            await vm.discardFailedEntry(entry)
            return
        }
        do {
            _ = try await session.http.deleteMessages(agentId: agentId, ids: [entry.id])
            await vm.loadInitialWindow()
            session.showToast(L10n.t("已删除消息", "Message deleted"))
        } catch {
            session.showToast(error.localizedDescription)
        }
    }

    private func handleFileImporterResult(_ result: Result<[URL], Error>) {
        guard case .success(let urls) = result else { return }
        for url in urls {
            let secured = url.startAccessingSecurityScopedResource()
            defer { if secured { url.stopAccessingSecurityScopedResource() } }
            if let data = try? Data(contentsOf: url) {
                let mime = mimeTypeForFilename(url.lastPathComponent)
                vm.addAttachment(data: data, filename: url.lastPathComponent, mimeType: mime)
            }
        }
    }

    private func runAgentAppearTask() async {
        if vm.agentId != agentId {
            endVoiceCall()
            jumpTargetId = nil
            highlightedEntryId = nil
            vm.onDisappear()
            vm = ChatViewModel(agentId: agentId, session: session)
        }
        await vm.onAppear()
        guard !Task.isCancelled, vm.agentId == agentId else { return }
        if !vm.isLoading && vm.agentId == agentId,
           let pending = vm.consumePendingJumpEntryId(for: agentId) {
            await jumpToEntryId(pending, expectedAgentId: agentId)
        }
        if let fetched = try? await session.http.fetchSuggestionSettings() {
            guard !Task.isCancelled, vm.agentId == agentId else { return }
            suggestionSettings = fetched
        }
        await session.refreshPluginRuntime(agentId: agentId)
    }

    private func jumpToEntryId(_ eid: String, expectedAgentId: String? = nil) async {
        let targetAgent = expectedAgentId ?? agentId
        guard !Task.isCancelled, !vm.isLoading, vm.agentId == agentId, agentId == targetAgent else { return }
        if !vm.visibleEntries.contains(where: { $0.id == eid }) {
            var pages = 0
            while !vm.visibleEntries.contains(where: { $0.id == eid }), vm.nextBeforeSeq != nil, pages < 12 {
                guard !Task.isCancelled, vm.agentId == agentId, agentId == targetAgent else { return }
                await vm.loadOlderPage()
                pages += 1
            }
            try? await Task.sleep(nanoseconds: 120_000_000)
        }
        guard !Task.isCancelled, !vm.isLoading, vm.agentId == agentId, agentId == targetAgent else { return }
        if vm.visibleEntries.contains(where: { $0.id == eid }) {
            jumpTargetId = eid
        } else {
            session.showToast(L10n.t("未找到该消息", "Message not found"))
        }
    }

    private func stepFind(delta: Int) {
        let matches = findMatches
        guard !matches.isEmpty else { return }
        let next = (findMatchIndex + delta + matches.count) % matches.count
        findMatchIndex = next
        let target = matches[next]
        Task { await jumpToFindMatch(target) }
    }

    private func jumpToFindMatch(_ match: ChatFindMatch) async {
        await jumpToEntryId(match.entryId)
    }

    // MARK: - Long-press message overlay (`MessageLiftMenu`)

    @ViewBuilder
    private var messageOverlay: some View {
        if let id = overlayEntryId, let entry = vm.entry(withId: id) {
            let text = entry.content?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            let deletable = TranscriptNormaliser.isDeletable(entry)
            let isUser = entry.role == "user" || entry.kind == "user-attachment"
            let failed = entry.localSendStatus == .failed
            let pending = entry.localSendStatus == .sending

            MessageActionOverlay(
                entry: entry,
                myReactorId: vm.myReactorId,
                actions: MessageOverlayActions(
                    canReply: deletable && !failed && !pending,
                    canMarkUnread: entry.localSendStatus == nil,
                    canBranchThread: entry.localSendStatus == nil && deletable && agent?.isGroup != true,
                    canCopy: !text.isEmpty,
                    canSelectText: !text.isEmpty,
                    canReadAloud: !isUser && !text.isEmpty,
                    canEdit: isUser && !text.isEmpty && entry.localSendStatus == nil,
                    canRegenerate: !isUser && entry.localSendStatus == nil && deletable,
                    canResend: failed,
                    canCancelSend: failed || pending,
                    canSelect: deletable && !failed && !pending,
                    canDelete: deletable && !failed && !pending,
                    canReact: entry.localSendStatus == nil,
                    onReact: { emoji in Task { await vm.toggleReaction(entryId: entry.id, emoji: emoji) } },
                    onReply: {
                        vm.quoteEntry(entry)
                        composerFocused = true
                    },
                    onMarkUnread: {
                        Task {
                            try? await session.http.setAgentUnread(id: agentId, unread: true)
                            session.showToast(L10n.t("已标为未读", "Marked as unread"))
                        }
                    },
                    onBranchThread: {
                        Task {
                            if let branched = await vm.branchConversation(toEntryId: entry.id) {
                                session.openAgent(branched.id)
                            }
                        }
                    },
                    onCopy: {
                        UIPasteboard.general.string = entry.content ?? ""
                        session.showToast(L10n.t("已复制", "Copied"))
                    },
                    onSelectText: {
                        selectTextContent = entry.content ?? ""
                    },
                    onReadAloud: { Task { await vm.readAloud(entry.content ?? "") } },
                    onEdit: {
                        editingEntry = entry
                        vm.composerText = entry.content ?? ""
                        composerFocused = true
                    },
                    onRegenerate: {
                        Task { _ = await vm.regenerateMessage(entryId: entry.id) }
                    },
                    onResend: { Task { await vm.retryFailedEntry(entry) } },
                    onCancelSend: { Task { await vm.cancelFailedEntry(entry) } },
                    onSelect: { vm.enterMultiSelect(initialId: entry.id) },
                    onDelete: {
                        singleDeleteCandidate = entry
                    }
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
            // Back pill with unread badge count (floating frosted glass)
            Button {
                RokBotHaptics.lightClick()
                onBack()
            } label: {
                HStack(spacing: 5) {
                    Image(systemName: "chevron.left")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(p.textPrimary)
                    if otherUnreadCount > 0 {
                        Text("\(otherUnreadCount)")
                            .font(.system(size: 11.5, weight: .bold).monospacedDigit())
                            .foregroundStyle(p.accentText)
                            .padding(.horizontal, 6)
                            .frame(minWidth: 20, minHeight: 20)
                            .background(p.accent)
                            .clipShape(Capsule())
                    }
                }
                .padding(.horizontal, otherUnreadCount > 0 ? 10 : 0)
                .frame(minWidth: RokBotSize.circleButton, minHeight: RokBotSize.circleButton)
                .background(.ultraThinMaterial, in: Capsule())
                .overlay(Capsule().stroke(p.glassStroke, lineWidth: 0.75))
                .shadow(color: p.shadowAmbient, radius: 6, y: 2)
            }
            .buttonStyle(RokBotTactileButtonStyle())
            .accessibilityLabel(L10n.t("返回", "Back"))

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
                            http: session.http,
                            livingState: headerBotLivingState
                        )
                    }
                    VStack(alignment: .leading, spacing: 0) {
                        Text(agent?.name ?? agentId)
                            .font(.system(size: 15.5, weight: .semibold))
                            .foregroundStyle(p.textPrimary)
                            .lineLimit(1)
                        if let agent, agent.isGroup {
                            let count = max(agent.memberIds.count, session.home.groupMembers(for: agent).count)
                            Text(L10n.t("\(count) 位成员", "\(count) members"))
                                .font(.system(size: 11))
                                .foregroundStyle(p.textSecondary)
                                .lineLimit(1)
                        }
                    }
                }
                .padding(.leading, 6)
                .padding(.trailing, 14)
                .frame(height: RokBotSize.circleButton)
                .background(.ultraThinMaterial, in: Capsule())
                .overlay(Capsule().stroke(p.glassStroke, lineWidth: 0.75))
                .shadow(color: p.shadowAmbient, radius: 6, y: 2)
            }
            .buttonStyle(RokBotTactileButtonStyle())

            if shouldShowTaskCapsule {
                taskProgressCapsuleButton(palette: p)
                    .transition(.scale(scale: 0.92).combined(with: .opacity))
            }

            Spacer(minLength: 2)

            PluginSlotRenderer(
                slot: PluginSlotLocation.chatHeaderActions,
                agentId: agentId,
                session: session,
                compact: true,
                onInsertText: { insertPluginText($0) }
            )

            if agent?.isGroup != true {
                Button {
                    RokBotHaptics.lightClick()
                    if showVoiceCall {
                        endVoiceCall()
                    } else {
                        showVoiceCall = true
                    }
                } label: {
                    Image(systemName: showVoiceCall ? "phone.down.fill" : "phone.fill")
                        .font(.system(size: 16, weight: .medium))
                        .foregroundStyle(showVoiceCall ? p.danger : p.textPrimary)
                        .frame(width: RokBotSize.circleButton, height: RokBotSize.circleButton)
                        .background(.ultraThinMaterial, in: Circle())
                        .overlay(Circle().stroke(p.glassStroke, lineWidth: 0.75))
                        .shadow(color: p.shadowAmbient, radius: 6, y: 2)
                }
                .buttonStyle(RokBotTactileButtonStyle())
                .frame(minWidth: RokBotSize.minTouchTarget, minHeight: RokBotSize.minTouchTarget)
                .accessibilityLabel(showVoiceCall ? L10n.t("挂断语音通话", "End voice call") : L10n.t("语音通话", "Voice call"))
            }
        }
        .padding(.horizontal, RokBotPad.headerHorizontal)
        .padding(.vertical, RokBotPad.headerVertical)
    }

    private func taskProgressCapsuleButton(palette p: RokBotPalette) -> some View {
        Button {
            RokBotHaptics.tick()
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
            .frame(maxWidth: 148)
            .background(.ultraThinMaterial, in: Capsule())
            .overlay(Capsule().stroke(p.glassStroke, lineWidth: 0.75))
            .shadow(color: p.shadowAmbient, radius: 6, y: 2)
        }
        .buttonStyle(RokBotTactileButtonStyle())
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
                            .fill(botTint.enabled ? botTint.strong : p.accent)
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
                        RokBotHaptics.tick()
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
                }

                if isAgentActiveRunning {
                    Button {
                        RokBotHaptics.heavyClick()
                        showTaskProgressCard = false
                        Task { await vm.stopRun() }
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: "stop.fill").font(.system(size: 10))
                            Text(L10n.t("停止", "Stop")).font(.system(size: 12, weight: .semibold))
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
        let color = botTint.enabled ? botTint.strong : p.blueAccent
        return HStack(spacing: 10) {
            Rectangle().fill(color.opacity(0.6)).frame(height: 1)
            Text(L10n.t("新消息", "NEW"))
                .font(.system(size: 11, weight: .bold))
                .foregroundStyle(color)
            Rectangle().fill(color.opacity(0.6)).frame(height: 1)
        }
        .padding(.vertical, 6)
    }

    // MARK: - Group @ Mention Popup (1:1 r7-android-group-chat.png)

    private var activeMentionTrigger: (prefix: String, query: String)? {
        let text = vm.composerText
        let lastToken = text.split(omittingEmptySubsequences: false, whereSeparator: { $0 == " " || $0 == "\n" }).last.map(String.init) ?? ""
        if lastToken.hasPrefix("@") {
            return ("@", String(lastToken.dropFirst()))
        }
        return nil
    }

    @ViewBuilder
    private func mentionPopup(prefix: String, query: String, palette p: RokBotPalette) -> some View {
        let isGroup = agent?.isGroup == true
        let memberIdSet = Set(agent?.memberIds ?? [])
        let nonGroups = session.home.agents.filter { !$0.isGroup && !$0.isHiddenFromSidebar }
        let ordered: [AgentSummary] = {
            if isGroup, !memberIdSet.isEmpty {
                let membersFirst = (agent?.memberIds ?? []).compactMap { id in nonGroups.first(where: { $0.id == id }) }
                let others = nonGroups.filter { !memberIdSet.contains($0.id) }
                return membersFirst + others
            }
            return nonGroups
        }()
        let filtered = ordered.filter {
            query.isEmpty || $0.name.localizedCaseInsensitiveContains(query) || $0.id.localizedCaseInsensitiveContains(query)
        }
        let showEveryone = isGroup && (query.isEmpty || "everyone".localizedCaseInsensitiveContains(query) || "所有人".contains(query))

        if showEveryone || !filtered.isEmpty {
            VStack(spacing: 0) {
                if showEveryone {
                    Button {
                        insertMention("@everyone")
                    } label: {
                        HStack(spacing: 10) {
                            Image(systemName: "person.3.fill")
                                .font(.system(size: 13))
                                .foregroundStyle(p.textSecondary)
                                .frame(width: 28, height: 28)
                                .background(p.bgSurface2)
                                .clipShape(Circle())
                            Text("everyone")
                                .font(.system(size: 15, weight: .medium))
                                .foregroundStyle(p.textPrimary)
                            Spacer()
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }

                ForEach(filtered.prefix(6)) { candidate in
                    Rectangle().fill(p.border.opacity(0.65)).frame(height: 0.6).padding(.leading, 52)
                    Button {
                        insertMention("@\(candidate.name)")
                    } label: {
                        HStack(spacing: 10) {
                            AgentAvatarView(
                                agent: candidate,
                                size: 28,
                                globalStyle: session.globalAvatarStyle,
                                http: session.http
                            )
                            Text(candidate.name)
                                .font(.system(size: 15, weight: .medium))
                                .foregroundStyle(p.textPrimary)
                                .lineLimit(1)
                            if memberIdSet.contains(candidate.id) {
                                Text(L10n.t("成员", "Member"))
                                    .font(.system(size: 11, weight: .semibold))
                                    .foregroundStyle(p.blueAccent)
                                    .padding(.horizontal, 7)
                                    .padding(.vertical, 2)
                                    .background(p.blueAccent.opacity(0.12))
                                    .clipShape(Capsule())
                            }
                            if !candidate.title.isEmpty {
                                Text(candidate.title)
                                    .font(.system(size: 12))
                                    .foregroundStyle(p.textMuted)
                                    .lineLimit(1)
                            }
                            Spacer(minLength: 4)
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 9)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
            .background(p.bgCard)
            .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(p.border, lineWidth: RokBotSize.border))
            .shadow(color: p.shadowAmbient, radius: 10, y: 4)
            .padding(.horizontal, 12)
            .padding(.bottom, 6)
        }
    }

    private func insertMention(_ replacement: String) {
        RokBotHaptics.tick()
        let text = vm.composerText
        if let idx = text.lastIndex(where: { $0 == " " || $0 == "\n" }) {
            let head = String(text[...idx])
            vm.composerText = "\(head)\(replacement) "
        } else {
            vm.composerText = "\(replacement) "
        }
        composerFocused = true
    }

    private func insertPluginText(_ text: String) {
        let trimmed = vm.composerText.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty || trimmed.hasPrefix("/") {
            vm.composerText = text
        } else {
            vm.composerText = "\(vm.composerText) \(text)"
        }
        composerFocused = true
    }

    private var activeSlashQuery: String? {
        let trimmed = vm.composerText.trimmingCharacters(in: .whitespaces)
        guard trimmed.hasPrefix("/"), !trimmed.contains(" "), !trimmed.contains("\n") else { return nil }
        return String(trimmed.dropFirst()).lowercased()
    }

    @ViewBuilder
    private func slashCommandPopup(query: String, palette p: RokBotPalette) -> some View {
        let cmds = (session.pluginRuntime?.slashCommands ?? []).filter {
            query.isEmpty
                || $0.command.lowercased().contains(query)
                || $0.title.localized.lowercased().contains(query)
        }
        if !cmds.isEmpty {
            VStack(spacing: 0) {
                ForEach(Array(cmds.prefix(6).enumerated()), id: \.element.id) { idx, cmd in
                    if idx > 0 {
                        Rectangle().fill(p.border.opacity(0.65)).frame(height: 0.6).padding(.leading, 14)
                    }
                    Button {
                        RokBotHaptics.tick()
                        if let insert = cmd.insertText, !insert.isEmpty {
                            vm.composerText = insert
                            composerFocused = true
                        } else if let actionId = cmd.actionId {
                            vm.composerText = ""
                            Task {
                                if let res = try? await session.executePluginAction(
                                    pluginId: cmd.pluginId,
                                    actionId: actionId,
                                    agentId: agentId
                                ), let insert = res.insertText {
                                    insertPluginText(insert)
                                }
                            }
                        } else {
                            vm.composerText = "\(cmd.command) "
                            composerFocused = true
                        }
                    } label: {
                        HStack(spacing: 10) {
                            Text(cmd.command)
                                .font(.system(size: 13.5, weight: .bold, design: .monospaced))
                                .foregroundStyle(PluginVisualHelper.accentColor(session: session, fallback: p.blueAccent))
                            VStack(alignment: .leading, spacing: 1) {
                                Text(cmd.title.localized)
                                    .font(.system(size: 14, weight: .medium))
                                    .foregroundStyle(p.textPrimary)
                                Text(cmd.description.localized)
                                    .font(.system(size: 11.5))
                                    .foregroundStyle(p.textSecondary)
                                    .lineLimit(1)
                            }
                            Spacer()
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 9)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
            .background(p.bgCard)
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(p.border, lineWidth: RokBotSize.border))
            .shadow(color: p.shadowAmbient, radius: 10, y: 4)
            .padding(.horizontal, 12)
            .padding(.bottom, 6)
        }
    }

    // MARK: - Focus-Gated Suggestions Strip (Quick Phrases + AI + Local-Match)

    private struct ComposerSuggestionChip: Identifiable {
        enum Kind { case phrase, ai, frequent, localMatch }
        let id: String
        let text: String
        let kind: Kind
    }

    private var emptyModeChips: [ComposerSuggestionChip] {
        guard suggestionSettings.enabled else { return [] }
        var out: [ComposerSuggestionChip] = []
        var seen = Set<String>()

        // 1. Pale-blue ⚡ Quick Phrases (always first, tap sends immediately, long-press fills)
        let phrasesFromVM = vm.suggestions.filter { $0.kind == "phrase" || $0.kind == "quick_phrase" }.map(\.text)
        let phrasesFromSettings = suggestionSettings.quickPhrases.map(\.text)
        for raw in (phrasesFromVM.isEmpty ? phrasesFromSettings : phrasesFromVM) {
            let clean = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if !clean.isEmpty && seen.insert(clean).inserted {
                out.append(.init(id: "p-\(clean)", text: clean, kind: .phrase))
            }
        }

        // 2. White ✨ AI suggestions & frequent chips (hidden while running)
        if !isAgentActiveRunning && suggestionSettings.aiEnabled {
            var count = 0
            for chip in vm.suggestions where chip.kind != "phrase" && chip.kind != "quick_phrase" {
                let clean = chip.text.trimmingCharacters(in: .whitespacesAndNewlines)
                if clean.isEmpty || isAssistantOfferPhrase(clean) { continue }
                if seen.insert(clean).inserted {
                    out.append(.init(id: "ai-\(clean)", text: clean, kind: chip.kind == "frequent" ? .frequent : .ai))
                    count += 1
                    if count >= 3 { break }
                }
            }
        }
        return out
    }

    private var localMatchChips: [ComposerSuggestionChip] {
        guard suggestionSettings.enabled, suggestionSettings.localCompletionEnabled else { return [] }
        let q = vm.composerText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty, effectiveGhostCompletion.isEmpty else { return [] }
        var pool: [String] = []
        var seen = Set<String>()
        for s in suggestionSettings.quickPhrases.map(\.text) + vm.suggestions.map(\.text) {
            let clean = s.trimmingCharacters(in: .whitespacesAndNewlines)
            if !clean.isEmpty && seen.insert(clean).inserted { pool.append(clean) }
        }
        let lowerQ = q.lowercased()
        var prefix: [String] = []
        var substr: [String] = []
        var fuzzy: [String] = []
        for cand in pool {
            let lowerC = cand.lowercased()
            if lowerC == lowerQ { continue }
            if lowerC.hasPrefix(lowerQ) { prefix.append(cand) }
            else if lowerC.contains(lowerQ) { substr.append(cand) }
            else if isOrderedFuzzyMatch(query: lowerQ, target: lowerC) { fuzzy.append(cand) }
        }
        return (prefix + substr + fuzzy).prefix(3).map {
            ComposerSuggestionChip(id: "lm-\($0)", text: $0, kind: .localMatch)
        }
    }

    private var shouldShowSuggestionsStrip: Bool {
        guard composerFocused, !suppressSuggestionsUntilRefocus, activeMentionTrigger == nil else { return false }
        if vm.composerText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return !vm.isSuggestionsDismissed && !emptyModeChips.isEmpty
        }
        return !localMatchChips.isEmpty
    }

    @ViewBuilder
    private func focusGatedSuggestionsStrip(palette p: RokBotPalette) -> some View {
        if shouldShowSuggestionsStrip {
            let isTypingMode = !vm.composerText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            let chips = isTypingMode ? localMatchChips : emptyModeChips

            HStack(spacing: 6) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(chips) { chip in
                            suggestionPillView(chip: chip, palette: p)
                        }
                    }
                    .padding(.leading, 14)
                    .padding(.trailing, 4)
                }

                if !isTypingMode {
                    Button {
                        RokBotHaptics.tick()
                        suppressSuggestionsUntilRefocus = true
                        vm.dismissSuggestions()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(p.textMuted)
                            .frame(width: 24, height: 24)
                    }
                    .buttonStyle(.plain)
                    .padding(.trailing, 12)
                }
            }
            .frame(height: 36)
            .padding(.bottom, 4)
        }
    }

    private func suggestionPillView(chip: ComposerSuggestionChip, palette p: RokBotPalette) -> some View {
        let isPhrase = chip.kind == .phrase
        let isLocal = chip.kind == .localMatch
        let iconName: String? = switch chip.kind {
        case .phrase: "bolt"
        case .ai: "sparkles"
        case .frequent: "clock.arrow.circlepath"
        case .localMatch: nil
        }

        return HStack(spacing: 5) {
            if let iconName {
                Image(systemName: iconName)
                    .font(.system(size: 11, weight: .medium))
                    .foregroundStyle(p.textSecondary)
            }
            Text(chip.text)
                .font(.system(size: 12.5, weight: .medium))
                .foregroundStyle(p.textPrimary)
                .lineLimit(1)
        }
        .padding(.horizontal, 11)
        .frame(height: 29)
        .frame(maxWidth: 210)
        .background(p.bgCard)
        .clipShape(Capsule())
        .overlay(Capsule().stroke(p.border, lineWidth: RokBotSize.border))
        .contentShape(Capsule())
        .onTapGesture {
            RokBotHaptics.tick()
            if isLocal {
                vm.composerText = chip.text
            } else if isPhrase {
                // Quick Phrase: tap sends immediately!
                suppressSuggestionsUntilRefocus = true
                vm.composerText = chip.text
                sendAndScrollToBottom()
            } else {
                suppressSuggestionsUntilRefocus = true
                if let matched = vm.suggestions.first(where: { $0.text.trimmingCharacters(in: .whitespacesAndNewlines) == chip.text }) {
                    vm.tapSuggestion(matched)
                } else {
                    vm.composerText = chip.text
                }
                sendAndScrollToBottom()
            }
        }
        .onLongPressGesture(minimumDuration: 0.4) {
            // Long-press fills composer without sending!
            RokBotHaptics.lightClick()
            suppressSuggestionsUntilRefocus = true
            vm.composerText = chip.text
            composerFocused = true
        }
    }

    // MARK: - Group @Bot Quick-Mention Strip

    private func groupMentionStrip(members: [AgentSummary], palette p: RokBotPalette) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(members) { member in
                    Button {
                        RokBotHaptics.tick()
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

    // MARK: - Composer Bar (Edit Mode + Quote + Inline Gray Ghost Completion >= 2 chars)

    private func composerBar(palette p: RokBotPalette) -> some View {
        let accent = botTint.enabled ? botTint.strong : p.blueAccent

        return VStack(spacing: 6) {
            // Edit Mode banner
            if let editing = editingEntry {
                HStack(spacing: 8) {
                    RoundedRectangle(cornerRadius: 2)
                        .fill(accent)
                        .frame(width: 3, height: 28)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(L10n.t("正在编辑消息", "Editing message"))
                            .font(.system(size: 11.5, weight: .semibold))
                            .foregroundStyle(accent)
                        Text(TranscriptNormaliser.stripMarkdownForPreview(editing.content ?? ""))
                            .font(.system(size: 12.5))
                            .foregroundStyle(p.textSecondary)
                            .lineLimit(1)
                    }
                    Spacer()
                    Button {
                        editingEntry = nil
                        vm.composerText = ""
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(p.textMuted)
                    }
                    .buttonStyle(.plain)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(p.bgSurface2)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .padding(.horizontal, 12)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }

            // Quote preview strip
            if let q = vm.quote, editingEntry == nil {
                HStack(spacing: 8) {
                    RoundedRectangle(cornerRadius: 2)
                        .fill(accent)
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
                    .buttonStyle(RokBotTactileButtonStyle())
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(p.bgSurface2)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .padding(.horizontal, 12)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }

            // Attachments tray with real image & video poster thumbnails
            if !vm.attachments.isEmpty && editingEntry == nil {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 10) {
                        ForEach(vm.attachments) { att in
                            ZStack(alignment: .topTrailing) {
                                QueuedComposerAttachmentThumb(att: att, palette: p)

                                Button {
                                    vm.removeAttachment(id: att.id)
                                } label: {
                                    Image(systemName: "xmark.circle.fill")
                                        .font(.system(size: 16))
                                        .foregroundStyle(p.textPrimary)
                                        .background(p.bgCard.clipShape(Circle()))
                                }
                                .buttonStyle(RokBotTactileButtonStyle())
                                .offset(x: 4, y: -4)
                            }
                        }
                    }
                    .padding(.horizontal, 14)
                    .padding(.top, 4)
                }
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }

            // Tap-to-accept Ghost Completion chip (`⇥ Accept` + dismiss)
            let ghost = effectiveGhostCompletion
            if !ghost.isEmpty && editingEntry == nil {
                HStack(spacing: 6) {
                    Button {
                        RokBotHaptics.tick()
                        acceptEffectiveGhostCompletion()
                    } label: {
                        HStack(spacing: 6) {
                            Text(L10n.t("⇥ 补全", "⇥ Accept"))
                                .font(.system(size: 11.5, weight: .semibold))
                                .foregroundStyle(p.blueAccent)
                            Text(ghost.trimmingCharacters(in: .whitespacesAndNewlines))
                                .font(.system(size: 12))
                                .foregroundStyle(p.textSecondary)
                                .lineLimit(1)
                        }
                        .padding(.horizontal, 11)
                        .padding(.vertical, 5)
                        .background(scheme == .dark ? Color(rokHex: "#1E293B") : Color(rokHex: "#EFF6FF"))
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(p.blueAccent.opacity(0.4), lineWidth: 1))
                    }
                    .buttonStyle(.plain)

                    Button {
                        inlineGhostText = ""
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(p.textMuted)
                            .frame(width: 22, height: 22)
                    }
                    .buttonStyle(.plain)

                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 14)
            }

            if editingEntry == nil {
                PluginSlotRenderer(
                    slot: PluginSlotLocation.chatComposerActions,
                    agentId: agentId,
                    session: session,
                    compact: true,
                    onInsertText: { insertPluginText($0) }
                )
            }

            HStack(alignment: .bottom, spacing: 8) {
                if editingEntry == nil {
                    Menu {
                        Button {
                            RokBotHaptics.lightClick()
                            showPhotosPicker = true
                        } label: {
                            Label(L10n.t("照片或视频", "Photo or video"), systemImage: "photo.on.rectangle")
                        }

                        Button {
                            RokBotHaptics.lightClick()
                            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                                showCameraPicker = true
                            } else {
                                session.showToast(L10n.t("当前设备不支持相机", "Camera unavailable on this device"))
                            }
                        } label: {
                            Label(L10n.t("拍照", "Take photo"), systemImage: "camera")
                        }

                        Button {
                            RokBotHaptics.lightClick()
                            showFileImporter = true
                        } label: {
                            Label(L10n.t("选择文件", "Choose file"), systemImage: "doc")
                        }
                    } label: {
                        Image(systemName: "plus")
                            .font(.system(size: 18, weight: .medium))
                            .foregroundStyle(p.textPrimary)
                            .frame(width: 36, height: 36)
                            .background(p.bgSurface2)
                            .clipShape(Circle())
                    }
                    .buttonStyle(RokBotTactileButtonStyle())
                    .accessibilityLabel(L10n.t("添加附件", "Add attachment"))
                }

                // TextField with inline gray ghost completion suffix overlay
                ZStack(alignment: .leading) {
                    if !ghost.isEmpty && !vm.composerText.contains("\n") {
                        HStack(spacing: 0) {
                            Text(vm.composerText)
                                .font(.system(size: RokBotType.inputSize))
                                .foregroundStyle(.clear)
                            Text(ghost)
                                .font(.system(size: RokBotType.inputSize))
                                .foregroundStyle(p.textMuted.opacity(0.6))
                                .lineLimit(1)
                            Spacer(minLength: 0)
                        }
                        .padding(.vertical, 8)
                        .allowsHitTesting(false)
                    }

                    TextField(
                        editingEntry != nil
                            ? L10n.t("编辑消息…", "Edit message…")
                            : L10n.t("向 \(agent?.name ?? "Bot") 提问", "Ask \(agent?.name ?? "Bot")"),
                        text: $vm.composerText,
                        axis: .vertical
                    )
                    .lineLimit(1...6)
                    .font(.system(size: RokBotType.inputSize))
                    .focused($composerFocused)
                    .padding(.vertical, 8)
                    .onKeyPress(.tab) {
                        if !effectiveGhostCompletion.isEmpty {
                            acceptEffectiveGhostCompletion()
                            return .handled
                        }
                        return .ignored
                    }
                    .gesture(
                        DragGesture(minimumDistance: 20).onEnded { val in
                            if val.translation.width > 36, !effectiveGhostCompletion.isEmpty {
                                RokBotHaptics.tick()
                                acceptEffectiveGhostCompletion()
                            }
                        }
                    )
                }

                trailingComposerButton(palette: p)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .frame(minHeight: 50)
            .background(p.bgCard)
            .clipShape(RoundedRectangle(cornerRadius: 25, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 25, style: .continuous).stroke(p.glassStroke, lineWidth: 0.75))
            .shadow(color: p.shadowAmbient, radius: 6, y: 2)
            .padding(.horizontal, 12)
            .padding(.bottom, 8)
        }
        .animation(.spring(response: 0.30, dampingFraction: 0.84), value: vm.quote)
        .animation(.spring(response: 0.30, dampingFraction: 0.84), value: vm.attachments.count)
        .animation(.spring(response: 0.30, dampingFraction: 0.84), value: editingEntry?.id)
        .animation(.spring(response: 0.30, dampingFraction: 0.84), value: effectiveGhostCompletion.isEmpty)
    }

    private func acceptEffectiveGhostCompletion() {
        let g = effectiveGhostCompletion
        guard !g.isEmpty else { return }
        vm.composerText += g
        inlineGhostText = ""
    }

    private func scheduleLocalGhostCompletion(for text: String) {
        localGhostTask?.cancel()
        inlineGhostText = ""
        guard suggestionSettings.enabled, suggestionSettings.completionEnabled, editingEntry == nil else { return }
        guard !text.contains("\n") else { return }
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count >= 2, !trimmed.hasPrefix("/"), !text.contains("```") else { return }
        localGhostTask = Task {
            try? await Task.sleep(nanoseconds: 250_000_000)
            guard !Task.isCancelled else { return }
            if let raw = try? await session.http.fetchCompletion(agentId: agentId, text: text),
               !Task.isCancelled,
               vm.composerText == text {
                let cleaned = sanitizeGhostCompletion(draft: text, raw: raw)
                if !cleaned.isEmpty {
                    inlineGhostText = cleaned
                }
            }
        }
    }

    private func isAssistantOfferPhrase(_ text: String) -> Bool {
        let lower = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let patterns = [
            "要不要我", "需要我帮", "我可以帮你", "我来帮你", "是否需要我", "要我帮你", "请问需要",
            "would you like me", "shall i ", "do you want me to", "can i help", "let me know if you"
        ]
        return patterns.contains { lower.contains($0) }
    }

    private func sanitizeGhostCompletion(draft: String, raw: String) -> String {
        let clean = raw.replacingOccurrences(of: "\r", with: " ").replacingOccurrences(of: "\n", with: " ")
        let trimmedEnd = clean.replacingOccurrences(of: #"\s+$"#, with: "", options: .regularExpression)
        guard !trimmedEnd.trimmingCharacters(in: .whitespaces).isEmpty else { return "" }
        if !isAssistantOfferPhrase(draft) && isAssistantOfferPhrase(draft + trimmedEnd) { return "" }
        let normDraft = draft.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let normComp = trimmedEnd.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if normDraft.count >= 4 {
            let prefixLen = max(1, (normDraft.count * 3) / 4)
            if normComp.hasPrefix(String(normDraft.prefix(prefixLen))) { return "" }
        }
        return trimmedEnd
    }

    private func isOrderedFuzzyMatch(query: String, target: String) -> Bool {
        guard query.count >= 2, query.count < target.count else { return false }
        var qi = query.startIndex
        for ch in target {
            if ch == query[qi] {
                qi = query.index(after: qi)
                if qi == query.endIndex { return true }
            }
        }
        return false
    }

    private enum TrailingComposerMode: Equatable {
        case edit(canSave: Bool)
        case send(canSend: Bool)
        case stop
        case dictation(recording: Bool)
    }

    @ViewBuilder
    private func trailingComposerButton(palette p: RokBotPalette) -> some View {
        let sendBg = botTint.enabled ? botTint.strong : p.accent
        let sendInk = botTint.enabled ? botTint.onSolid : p.accentText
        let hasContent = !vm.composerText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !vm.attachments.isEmpty
        let trimmed = vm.composerText.trimmingCharacters(in: .whitespacesAndNewlines)

        let mode: TrailingComposerMode = {
            if editingEntry != nil { return .edit(canSave: !trimmed.isEmpty) }
            if hasContent { return .send(canSend: vm.canSend) }
            if vm.isRunning { return .stop }
            return .dictation(recording: vm.audioHelper.isRecording)
        }()

        ZStack {
            if let editing = editingEntry {
                Button {
                    RokBotHaptics.confirm()
                    let entryId = editing.id
                    let updatedText = trimmed
                    editingEntry = nil
                    vm.composerText = ""
                    Task { _ = await vm.editMessage(entryId: entryId, content: updatedText, rerun: true) }
                } label: {
                    Image(systemName: "checkmark")
                        .font(.system(size: 16, weight: .bold))
                        .foregroundStyle(sendInk)
                        .frame(width: 36, height: 36)
                        .background(trimmed.isEmpty ? p.textMuted.opacity(0.4) : sendBg)
                        .clipShape(Circle())
                }
                .buttonStyle(RokBotTactileButtonStyle())
                .disabled(trimmed.isEmpty)
                .accessibilityLabel(L10n.t("保存编辑", "Save edit"))
                .transition(.scale(scale: 0.78).combined(with: .opacity))
            } else if hasContent {
                Button {
                    RokBotHaptics.lightClick()
                    inlineGhostText = ""
                    let text = trimmed
                    if showVoiceCall && vm.voiceCall.isReadyForTurns && vm.attachments.isEmpty && vm.quote == nil && !text.isEmpty {
                        vm.voiceCall.sendVoiceTextTurn(text)
                        vm.composerText = ""
                    } else {
                        sendAndScrollToBottom()
                    }
                } label: {
                    Image(systemName: "arrow.up")
                        .font(.system(size: 16, weight: .bold))
                        .foregroundStyle(sendInk)
                        .frame(width: 36, height: 36)
                        .background(vm.canSend ? sendBg : p.textMuted.opacity(0.4))
                        .clipShape(Circle())
                }
                .buttonStyle(RokBotTactileButtonStyle())
                .disabled(!vm.canSend)
                .accessibilityLabel(L10n.t("发送", "Send"))
                .transition(.scale(scale: 0.78).combined(with: .opacity))
            } else if vm.isRunning {
                Button {
                    RokBotHaptics.heavyClick()
                    Task { await vm.stopRun() }
                } label: {
                    Image(systemName: "stop.fill")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(p.textPrimary)
                        .frame(width: 36, height: 36)
                        .background(p.bgSurface2)
                        .clipShape(Circle())
                }
                .buttonStyle(RokBotTactileButtonStyle())
                .accessibilityLabel(L10n.t("停止", "Stop"))
                .transition(.scale(scale: 0.78).combined(with: .opacity))
            } else {
                Button {
                    RokBotHaptics.lightClick()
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
                .buttonStyle(RokBotTactileButtonStyle())
                .accessibilityLabel(L10n.t("语音输入", "Voice dictation"))
                .transition(.scale(scale: 0.78).combined(with: .opacity))
            }
        }
        .frame(width: 36, height: 36)
        .animation(.spring(response: 0.32, dampingFraction: 0.80), value: mode)
    }

    private func sendAndScrollToBottom() {
        forceScrollTrigger += 1
        Task { await vm.sendMessage() }
    }

    private func recomputeActivityPacing() {
        activityGraceTask?.cancel()
        activityToolDebounceTask?.cancel()

        if !isAgentActiveRunning || vm.tailUserMessageFailed {
            withAnimation(.easeOut(duration: 0.14)) {
                showInTranscriptActivity = false
            }
            activityDisplayTool = nil
            return
        }

        if activityStartedAt == .distantPast || !showInTranscriptActivity && activityDisplayTool == nil && !vm.isStreamingAssistantText {
            activityStartedAt = Date()
        }

        if let tool = vm.activeToolName, !tool.isEmpty {
            activityDisplayTool = tool
            activityLivingState = .working
            withAnimation(.spring(response: 0.34, dampingFraction: 0.72)) {
                showInTranscriptActivity = true
            }
            return
        }

        // 800ms debounce when reverting from a specific tool back to generic working
        if activityDisplayTool != nil {
            activityToolDebounceTask = Task {
                try? await Task.sleep(nanoseconds: 800_000_000)
                guard !Task.isCancelled else { return }
                activityDisplayTool = nil
                activityLivingState = vm.isThinkingActive ? .thinking : .working
            }
            return
        }

        if vm.isStreamingAssistantText {
            activityLivingState = .typing
            withAnimation(.easeOut(duration: 0.14)) {
                showInTranscriptActivity = false
            }
            return
        }

        if vm.isThinkingActive {
            activityLivingState = .thinking
            if showInTranscriptActivity { return }
            activityGraceTask = Task {
                try? await Task.sleep(nanoseconds: 2_500_000_000)
                guard !Task.isCancelled, isAgentActiveRunning, !vm.isStreamingAssistantText else { return }
                withAnimation(.spring(response: 0.34, dampingFraction: 0.72)) {
                    showInTranscriptActivity = true
                }
            }
            return
        }

        // 5000ms quiet-onset grace for generic working
        activityLivingState = .working
        if showInTranscriptActivity { return }
        activityGraceTask = Task {
            try? await Task.sleep(nanoseconds: 5_000_000_000)
            guard !Task.isCancelled, isAgentActiveRunning, !vm.isStreamingAssistantText else { return }
            withAnimation(.spring(response: 0.34, dampingFraction: 0.72)) {
                showInTranscriptActivity = true
            }
        }
    }

    private func shouldShowTimestamp(entry: TranscriptEntry, previous: TranscriptEntry?) -> Bool {
        guard let previous else { return true }
        let cal = Calendar.current
        let d1 = Date(timeIntervalSince1970: previous.timestampMs / 1000)
        let d2 = Date(timeIntervalSince1970: entry.timestampMs / 1000)
        if !cal.isDate(d1, inSameDayAs: d2) { return true }
        return (entry.timestampMs - previous.timestampMs) > 5 * 60 * 1000
    }

    private func isSameSenderRun(_ a: TranscriptEntry, _ b: TranscriptEntry?) -> Bool {
        guard let b else { return false }
        let aIsUser = a.role == "user" || a.kind == "user-attachment"
        let bIsUser = b.role == "user" || b.kind == "user-attachment"
        if aIsUser != bIsUser { return false }
        if a.author?.id != b.author?.id { return false }
        return true
    }

    private func shouldShowGroupAuthor(entry: TranscriptEntry, previous: TranscriptEntry?) -> Bool {
        guard let authorId = entry.author?.id else { return false }
        return previous?.author?.id != authorId
    }

    private func shouldShowGroupBottomAvatar(entry: TranscriptEntry, next: TranscriptEntry?) -> Bool {
        guard let authorId = entry.author?.id else { return false }
        return next?.author?.id != authorId
    }

    private func openComputerVNC(interactive: Bool = false) async {
        guard !isOpeningVNC else { return }
        isOpeningVNC = true
        defer { isOpeningVNC = false }
        guard let payload = await ensureRunningVncURL(http: session.http, agentId: agentId, interactive: interactive) else {
            session.showToast(L10n.t("电脑尚未就绪", "Computer not ready"))
            return
        }
        vncPayload = payload
    }
}

// MARK: - Inline Docked ChatFindBar (1:1 Android ChatFindBar)

private struct ChatFindBar: View {
    @Binding var query: String
    let currentIndex: Int
    let totalMatches: Int
    let isSearchingOlder: Bool
    let onStepPrevious: () -> Void
    let onStepNext: () -> Void
    let onClose: () -> Void

    @Environment(\.colorScheme) private var scheme
    @Environment(\.botTint) private var botTint
    @FocusState private var isFocused: Bool

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let accent = botTint.enabled ? botTint.strong : p.blueAccent
        let canStep = totalMatches > 0

        HStack(spacing: 6) {
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass")
                    .font(.system(size: 14))
                    .foregroundStyle(p.textMuted)
                TextField(L10n.t("查找聊天记录…", "Find in chat…"), text: $query)
                    .font(.system(size: 14))
                    .foregroundStyle(p.textPrimary)
                    .focused($isFocused)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.search)
                    .onSubmit {
                        if canStep { onStepPrevious() }
                    }

                if isSearchingOlder {
                    ProgressView().scaleEffect(0.65).tint(p.textMuted)
                }

                if !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    let ordinal = totalMatches > 0 ? currentIndex + 1 : 0
                    Text("\(ordinal)/\(totalMatches)")
                        .font(.system(size: 12, weight: .medium).monospacedDigit())
                        .foregroundStyle(totalMatches == 0 && !isSearchingOlder ? p.danger : p.textMuted)

                    Button {
                        query = ""
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 9, weight: .bold))
                            .foregroundStyle(p.textSecondary)
                            .frame(width: 18, height: 18)
                            .background(p.bgSurface2)
                            .clipShape(Circle())
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 10)
            .frame(height: 36)
            .background(p.bgCard)
            .clipShape(Capsule())
            .overlay(Capsule().stroke(p.border, lineWidth: RokBotSize.border))

            Button {
                RokBotHaptics.tick()
                onStepPrevious()
            } label: {
                Image(systemName: "chevron.up")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(canStep ? p.textPrimary : p.textMuted.opacity(0.4))
                    .frame(width: 32, height: 32)
                    .background(p.bgCard)
                    .clipShape(Circle())
                    .overlay(Circle().stroke(p.border, lineWidth: RokBotSize.border))
            }
            .buttonStyle(.plain)
            .disabled(!canStep)
            .accessibilityLabel(L10n.t("上一条匹配", "Previous match"))

            Button {
                RokBotHaptics.tick()
                onStepNext()
            } label: {
                Image(systemName: "chevron.down")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(canStep ? p.textPrimary : p.textMuted.opacity(0.4))
                    .frame(width: 32, height: 32)
                    .background(p.bgCard)
                    .clipShape(Circle())
                    .overlay(Circle().stroke(p.border, lineWidth: RokBotSize.border))
            }
            .buttonStyle(.plain)
            .disabled(!canStep)
            .accessibilityLabel(L10n.t("下一条匹配", "Next match"))

            Button {
                RokBotHaptics.tick()
                isFocused = false
                onClose()
            } label: {
                Text(L10n.t("完成", "Done"))
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(accent)
                    .padding(.horizontal, 4)
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
        .background(p.bgHeader)
        .overlay(alignment: .bottom) {
            Rectangle().fill(p.border).frame(height: RokBotSize.divider)
        }
        .onAppear {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) {
                isFocused = true
            }
        }
    }
}

// MARK: - Sticky Failed-Sends Banner above Composer

private struct FailedSendsBanner: View {
    let count: Int
    let firstError: String?
    let onJump: () -> Void
    let onRetryAll: () -> Void
    let onDiscardAll: () -> Void

    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        HStack(spacing: 8) {
            Button(action: onJump) {
                HStack(spacing: 6) {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .font(.system(size: 13))
                    VStack(alignment: .leading, spacing: 1) {
                        Text(L10n.t("\(count) 条消息发送失败", "\(count) failed to send"))
                            .font(.system(size: 12.5, weight: .semibold))
                        if let firstError, !firstError.isEmpty {
                            Text(firstError)
                                .font(.system(size: 11))
                                .lineLimit(1)
                                .opacity(0.85)
                        }
                    }
                }
                .foregroundStyle(p.danger)
            }
            .buttonStyle(.plain)

            Spacer(minLength: 4)

            Button(L10n.t("全部重试", "Retry all"), action: onRetryAll)
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(p.blueAccent)
                .buttonStyle(.plain)

            Button(L10n.t("丢弃", "Discard"), action: onDiscardAll)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(p.danger)
                .buttonStyle(.plain)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(p.danger.opacity(0.10))
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(p.danger.opacity(0.3), lineWidth: 1))
        .padding(.horizontal, 12)
        .padding(.bottom, 6)
    }
}

// MARK: - In-Transcript Bottom-Left Living Bot Activity Row (28pt mark + 25+ semantic shimmer labels + elapsed timer)

private struct ActiveThinkingStatusRow: View {
    let agent: AgentSummary?
    let agentId: String
    let members: [AgentSummary]
    let globalStyle: BotAvatarStyle
    let http: RokBotHTTPClient
    let livingState: ActivityLivingState
    let toolName: String?
    let startedAt: Date
    let palette: RokBotPalette

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var pokeScale: CGFloat = 1.0
    @State private var pokeBounceNonce: Int = 0
    @State private var markArrived: Bool = false

    private static let genericWorkingLabelsZh = [
        "正在一点点推进…",
        "正在整理思路…",
        "正在处理你的请求…",
        "马上就好…",
    ]
    private static let genericWorkingLabelsEn = [
        "Chipping away…",
        "Working on it…",
        "Putting pieces together…",
        "Almost there…",
    ]
    private static let thinkingLabelsZh = [
        "正在深度思考…",
        "正在推演方案…",
        "正在权衡细节…",
    ]
    private static let thinkingLabelsEn = [
        "Thinking deeply…",
        "Reasoning through options…",
        "Weighing details…",
    ]

    private func semanticLabel(elapsedSeconds: Int) -> String {
        if let raw = toolName?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(), !raw.isEmpty {
            // 25+ semantic tool shimmer labels
            if raw.contains("web_search") || raw.contains("search_web") || raw == "search" {
                return L10n.t("正在检索网页…", "Searching the web…")
            }
            if raw.contains("fetch") || raw.contains("read_url") || raw.contains("webpage") || raw.contains("crawl") {
                return L10n.t("正在阅读网页…", "Reading webpage…")
            }
            if raw.contains("browser") || raw.contains("navigate") || raw.contains("playwright") {
                return L10n.t("正在操作浏览器…", "Using browser…")
            }
            if raw.contains("read_file") || raw.contains("view_file") || raw.contains("cat") {
                return L10n.t("正在读取文件…", "Reading file…")
            }
            if raw.contains("write_file") || raw.contains("create_file") {
                return L10n.t("正在写入文件…", "Writing file…")
            }
            if raw.contains("edit_file") || raw.contains("replace") || raw.contains("patch") {
                return L10n.t("正在修改文件…", "Editing file…")
            }
            if raw.contains("list_dir") || raw.contains("find_by") || raw.contains("glob") || raw.contains("ls") {
                return L10n.t("正在浏览目录…", "Listing files…")
            }
            if raw.contains("grep") || raw.contains("ripgrep") || raw.contains("search_code") {
                return L10n.t("正在搜索代码…", "Searching code…")
            }
            if raw.contains("organize") || raw.contains("move_file") || raw.contains("rename") {
                return L10n.t("正在整理文件…", "Organizing files…")
            }
            if raw.contains("shell") || raw.contains("bash") || raw.contains("exec") || raw.contains("run_command") || raw.contains("terminal") {
                return L10n.t("正在运行命令…", "Running command…")
            }
            if raw.contains("python") || raw.contains("node") || raw.contains("code_eval") || raw.contains("sandbox") {
                return L10n.t("正在执行代码…", "Executing code…")
            }
            if raw.contains("cua_screenshot") || raw.contains("screenshot") {
                return L10n.t("正在查看屏幕…", "Capturing screen…")
            }
            if raw.contains("cua_ui_tree") || raw.contains("accessibility") {
                return L10n.t("正在读取界面结构…", "Inspecting UI tree…")
            }
            if raw.contains("cua_click") || raw.contains("cua_type") || raw.contains("cua_hotkey") || raw.contains("cua_scroll") || raw.contains("cua_") {
                return L10n.t("正在操控桌面…", "Controlling desktop…")
            }
            if raw.contains("image") || raw.contains("dall") || raw.contains("avatar") {
                return L10n.t("正在生成图片…", "Generating image…")
            }
            if raw.contains("video") {
                return L10n.t("正在生成视频…", "Generating video…")
            }
            if raw.contains("speech") || raw.contains("tts") || raw.contains("audio") || raw.contains("transcribe") {
                return L10n.t("正在处理语音…", "Processing audio…")
            }
            if raw.contains("message_agent") || raw.contains("delegate") || raw.contains("spawn") || raw.contains("subagent") {
                return L10n.t("正在联系其他 Bot…", "Coordinating with Bot…")
            }
            if raw.contains("memory") || raw.contains("recall") {
                return L10n.t("正在检索记忆…", "Recalling memory…")
            }
            if raw.contains("sql") || raw.contains("db") || raw.contains("query") {
                return L10n.t("正在查询数据…", "Querying database…")
            }
            if raw.contains("git") {
                return L10n.t("正在检查 Git 状态…", "Inspecting Git…")
            }
            if raw.contains("calendar") || raw.contains("schedule") || raw.contains("automation") {
                return L10n.t("正在安排日程任务…", "Scheduling task…")
            }
            if raw.contains("mail") || raw.contains("email") || raw.contains("gmail") {
                return L10n.t("正在处理邮件…", "Handling email…")
            }
            if raw.contains("emit_widget") || raw.contains("emit_user_form") {
                return L10n.t("正在准备确认卡片…", "Preparing prompt card…")
            }
            if raw.contains("mcp") || raw.contains("connector") {
                return L10n.t("正在调用连接器…", "Calling connector…")
            }
            return L10n.t("正在调用 \(raw)…", "Using \(raw)…")
        }

        switch livingState {
        case .spawning:
            return L10n.t("正在启动…", "Starting up…")
        case .thinking:
            let pool = L10n.isChinese ? Self.thinkingLabelsZh : Self.thinkingLabelsEn
            return pool[(elapsedSeconds / 4) % pool.count]
        case .typing:
            return L10n.t("正在输入…", "Typing…")
        case .needsYou:
            return L10n.t("等待你的确认…", "Waiting for you…")
        case .turnFailed:
            return L10n.t("运行遇到问题", "Run failed")
        case .working:
            let pool = L10n.isChinese ? Self.genericWorkingLabelsZh : Self.genericWorkingLabelsEn
            return pool[(elapsedSeconds / 5) % pool.count]
        }
    }

    private var stateBadgeDotColor: Color? {
        switch livingState {
        case .needsYou: return palette.warning
        case .turnFailed: return palette.danger
        default: return nil
        }
    }

    private var mappedBotLivingState: BotLivingState {
        switch livingState {
        case .spawning: return .spawning
        case .thinking: return .thinking
        case .typing: return .streaming
        case .needsYou: return .waiting
        case .turnFailed: return .idle
        case .working:
            if let raw = toolName?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(),
               raw.contains("search") || raw.contains("grep") || raw.contains("fetch") || raw.contains("web") {
                return .searching
            }
            return .thinking
        }
    }

    var body: some View {
        HStack(spacing: 12) {
            Button {
                RokBotHaptics.tick()
                pokeBounceNonce += 1
                withAnimation(.spring(response: 0.24, dampingFraction: 0.45)) {
                    pokeScale = 1.18
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.16) {
                    withAnimation(.spring(response: 0.30, dampingFraction: 0.62)) {
                        pokeScale = 1.0
                    }
                }
            } label: {
                ZStack(alignment: .bottomTrailing) {
                    if let agent, (agent.avatarDataUrl?.isEmpty == false || agent.avatarUrl?.isEmpty == false || agent.isGroup) {
                        AgentAvatarView(
                            agent: agent,
                            members: members,
                            size: 28,
                            showRunningDot: false,
                            globalStyle: globalStyle,
                            http: http,
                            livingState: mappedBotLivingState,
                            pokeCount: pokeBounceNonce
                        )
                    } else {
                        RokBotLivingAvatar(
                            style: agent?.explicitAvatarStyle ?? globalStyle,
                            seed: agent?.id ?? agentId,
                            name: agent?.name ?? agentId,
                            shape: agent?.avatarShape ?? "blob",
                            accentHex: agent?.avatarColor,
                            size: 28,
                            isActive: livingState != .turnFailed,
                            livingState: mappedBotLivingState,
                            pokeCount: pokeBounceNonce
                        )
                    }
                    if let dotColor = stateBadgeDotColor {
                        Circle()
                            .fill(dotColor)
                            .frame(width: 8, height: 8)
                            .overlay(Circle().stroke(palette.bgPaper, lineWidth: 1.5))
                    }
                }
                .scaleEffect(markArrived ? pokeScale : 0.68)
                .opacity(markArrived ? 1.0 : 0.0)
            }
            .buttonStyle(.plain)
            .onAppear {
                withAnimation(.spring(response: 0.34, dampingFraction: 0.72)) {
                    markArrived = true
                }
            }

            TimelineView(.periodic(from: startedAt, by: reduceMotion ? 1.0 : (RokBotMotion.shimmerPeriod / 60.0))) { timeline in
                let elapsed = max(0, Int(timeline.date.timeIntervalSince(startedAt)))
                let label = semanticLabel(elapsedSeconds: elapsed)
                let t = timeline.date.timeIntervalSinceReferenceDate
                let rawPhase = (t.truncatingRemainder(dividingBy: RokBotMotion.shimmerPeriod)) / RokBotMotion.shimmerPeriod
                let steppedPhase = floor(rawPhase * 60.0) / 60.0
                let origin = CGFloat(steppedPhase * 2.0 - 1.0)
                let s0 = min(1.0, max(0.0, origin + 0.25))
                let s1 = min(1.0, max(0.0, origin + 0.60))
                let s2 = min(1.0, max(0.0, origin + 0.75))

                HStack(spacing: 6) {
                    if reduceMotion {
                        Text(label)
                            .font(.system(size: 14, weight: .medium))
                            .foregroundStyle(palette.textSecondary)
                            .lineLimit(1)
                    } else {
                        Text(label)
                            .font(.system(size: 14, weight: .medium))
                            .foregroundStyle(
                                LinearGradient(
                                    stops: [
                                        .init(color: palette.textSecondary.opacity(0.62), location: s0),
                                        .init(color: palette.textPrimary.opacity(0.95), location: s1),
                                        .init(color: palette.textSecondary.opacity(0.62), location: s2)
                                    ],
                                    startPoint: .leading,
                                    endPoint: .trailing
                                )
                            )
                            .lineLimit(1)
                    }
                    if elapsed >= 2 {
                        Text("· \(elapsed)s")
                            .font(.system(size: 12.5, weight: .regular, design: .monospaced))
                            .monospacedDigit()
                            .foregroundStyle(palette.textMuted)
                    }
                }
            }

            Spacer(minLength: 24)
        }
        .padding(.vertical, 4)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: - Link Preview LRU Cache & CardView (`Rich` / `Compact` / `LoadPrompt`)

@MainActor
private final class LinkPreviewMemoryCache {
    static let shared = LinkPreviewMemoryCache()
    private struct CacheEntry {
        let data: LinkPreviewData?
        let savedAt: Date
        let failed: Bool
    }
    private var entries: [String: CacheEntry] = [:]
    private var order: [String] = []
    private let maxEntries = 64
    private let ttl: TimeInterval = 24 * 60 * 60

    func get(_ url: String) -> (found: Bool, failed: Bool, data: LinkPreviewData?) {
        guard let entry = entries[url] else { return (false, false, nil) }
        if Date().timeIntervalSince(entry.savedAt) > ttl {
            entries.removeValue(forKey: url)
            order.removeAll { $0 == url }
            return (false, false, nil)
        }
        return (true, entry.failed, entry.data)
    }

    func putSuccess(_ url: String, data: LinkPreviewData) {
        insert(url, entry: CacheEntry(data: data, savedAt: Date(), failed: false))
    }

    func putFailure(_ url: String) {
        insert(url, entry: CacheEntry(data: nil, savedAt: Date(), failed: true))
    }

    func invalidate(_ url: String) {
        entries.removeValue(forKey: url)
        order.removeAll { $0 == url }
    }

    private func insert(_ url: String, entry: CacheEntry) {
        entries[url] = entry
        order.removeAll { $0 == url }
        order.append(url)
        while order.count > maxEntries {
            let oldest = order.removeFirst()
            entries.removeValue(forKey: oldest)
        }
    }
}

private enum LinkPreviewExtractor {
    static func extractUrls(from raw: String, maxCount: Int = 3) -> [String] {
        guard raw.contains("http://") || raw.contains("https://") else { return [] }
        var stripped = raw
        if let fenced = try? NSRegularExpression(pattern: #"(?s)(```.*?```|~~~.*?~~~)"#) {
            stripped = fenced.stringByReplacingMatches(in: stripped, range: NSRange(stripped.startIndex..., in: stripped), withTemplate: " ")
        }
        if let inline = try? NSRegularExpression(pattern: #"`[^`\n]+`"#) {
            stripped = inline.stringByReplacingMatches(in: stripped, range: NSRange(stripped.startIndex..., in: stripped), withTemplate: " ")
        }
        guard let regex = try? NSRegularExpression(pattern: #"https?://[^\s<>()\[\]"'`,;]+"#) else { return [] }
        let ns = stripped as NSString
        let matches = regex.matches(in: stripped, range: NSRange(location: 0, length: ns.length))
        var out: [String] = []
        var seen = Set<String>()
        let trimChars = CharacterSet(charactersIn: ".,;:!?)]}。，！？")
        for m in matches {
            let cleaned = ns.substring(with: m.range).trimmingCharacters(in: trimChars)
            guard cleaned.count >= 10, let url = URL(string: cleaned), let host = url.host?.lowercased(), !host.isEmpty else { continue }
            if host == "localhost" || host == "127.0.0.1" || host == "::1" || host.hasPrefix("10.") || host.hasPrefix("192.168.") || host.hasPrefix("169.254.") {
                continue
            }
            if seen.insert(cleaned).inserted {
                out.append(cleaned)
                if out.count >= maxCount { break }
            }
        }
        return out
    }
}

private struct LinkPreviewCardView: View {
    let url: String
    let vm: ChatViewModel
    let onCopyUrl: () -> Void

    @Environment(\.colorScheme) private var scheme
    @Environment(\.openURL) private var openURL

    private enum LoadState { case idle, loading, loaded(LinkPreviewData), failed }
    @State private var loadState: LoadState = .idle

    private var hostname: String {
        if let host = URL(string: url)?.host {
            return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
        }
        return url
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        Group {
            switch loadState {
            case .loaded(let data):
                let targetUrl = !data.canonicalUrl.isEmpty ? data.canonicalUrl : (!data.url.isEmpty ? data.url : url)
                if let imgUrl = data.imageDataUrl, !imgUrl.isEmpty, let hero = DataURLImageDecoder.decode(imgUrl) {
                    richFace(data: data, hero: hero, targetUrl: targetUrl, palette: p)
                } else {
                    compactFace(data: data, targetUrl: targetUrl, palette: p)
                }
            case .loading:
                loadPromptFace(loading: true, palette: p)
            case .idle, .failed:
                loadPromptFace(loading: false, palette: p)
            }
        }
        .task(id: url) {
            let cached = LinkPreviewMemoryCache.shared.get(url)
            if cached.found {
                if !cached.failed, let data = cached.data {
                    loadState = .loaded(data)
                } else {
                    loadState = .failed
                }
                return
            }
            await fetch(force: false)
        }
    }

    private func fetch(force: Bool) async {
        if force { LinkPreviewMemoryCache.shared.invalidate(url) }
        loadState = .loading
        if let data = await vm.fetchLinkPreview(url: url, cacheOnly: false),
           !data.title.isEmpty || !data.description.isEmpty || !(data.imageDataUrl?.isEmpty ?? true) {
            LinkPreviewMemoryCache.shared.putSuccess(url, data: data)
            loadState = .loaded(data)
        } else {
            LinkPreviewMemoryCache.shared.putFailure(url)
            loadState = .failed
        }
    }

    private func openTarget(_ raw: String) {
        if let parsed = URL(string: raw) {
            openURL(parsed)
        }
    }

    private func richFace(data: LinkPreviewData, hero: UIImage, targetUrl: String, palette p: RokBotPalette) -> some View {
        let site = !data.siteName.isEmpty ? data.siteName : (!data.hostname.isEmpty ? data.hostname : hostname)
        return VStack(alignment: .leading, spacing: 0) {
            Image(uiImage: hero)
                .resizable()
                .scaledToFill()
                .frame(maxWidth: .infinity)
                .frame(height: 132)
                .clipped()
                .background(p.bgSurface2)

            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    if let fav = data.faviconDataUrl, let favImg = DataURLImageDecoder.decode(fav) {
                        Image(uiImage: favImg)
                            .resizable()
                            .scaledToFill()
                            .frame(width: 15, height: 15)
                            .clipShape(RoundedRectangle(cornerRadius: 4, style: .continuous))
                    } else {
                        Image(systemName: "link")
                            .font(.system(size: 11))
                            .foregroundStyle(p.textMuted)
                    }
                    Text(site)
                        .font(.system(size: 11.5))
                        .foregroundStyle(p.textMuted)
                        .lineLimit(1)
                    Spacer()
                    Image(systemName: "arrow.up.right.square")
                        .font(.system(size: 11.5))
                        .foregroundStyle(p.textMuted)
                }
                if !data.title.isEmpty {
                    Text(data.title)
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(p.textPrimary)
                        .lineLimit(2)
                }
                if !data.description.isEmpty {
                    Text(data.description)
                        .font(.system(size: 12.5))
                        .foregroundStyle(p.textSecondary)
                        .lineLimit(2)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
        }
        .background(p.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(p.border, lineWidth: RokBotSize.border))
        .contentShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .onTapGesture { openTarget(targetUrl) }
        .onLongPressGesture(minimumDuration: 0.4) {
            RokBotHaptics.lightClick()
            UIPasteboard.general.string = targetUrl
            onCopyUrl()
        }
    }

    private func compactFace(data: LinkPreviewData, targetUrl: String, palette p: RokBotPalette) -> some View {
        let site = !data.siteName.isEmpty ? data.siteName : (!data.hostname.isEmpty ? data.hostname : hostname)
        return HStack(spacing: 10) {
            if let fav = data.faviconDataUrl, let favImg = DataURLImageDecoder.decode(fav) {
                Image(uiImage: favImg)
                    .resizable()
                    .scaledToFill()
                    .frame(width: 24, height: 24)
                    .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
            } else {
                Image(systemName: "link")
                    .font(.system(size: 13))
                    .foregroundStyle(p.textSecondary)
                    .frame(width: 26, height: 26)
                    .background(p.bgSurface2)
                    .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(data.title.isEmpty ? site : data.title)
                    .font(.system(size: 13.5, weight: .semibold))
                    .foregroundStyle(p.textPrimary)
                    .lineLimit(2)
                Text(site)
                    .font(.system(size: 11.5))
                    .foregroundStyle(p.textMuted)
                    .lineLimit(1)
            }
            Spacer(minLength: 4)
            Image(systemName: "arrow.up.right.square")
                .font(.system(size: 13))
                .foregroundStyle(p.textMuted)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(p.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(p.border, lineWidth: RokBotSize.border))
        .contentShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .onTapGesture { openTarget(targetUrl) }
        .onLongPressGesture(minimumDuration: 0.4) {
            RokBotHaptics.lightClick()
            UIPasteboard.general.string = targetUrl
            onCopyUrl()
        }
    }

    private func loadPromptFace(loading: Bool, palette p: RokBotPalette) -> some View {
        HStack(spacing: 8) {
            if loading {
                ProgressView().scaleEffect(0.68).tint(p.textMuted)
            } else {
                Image(systemName: "link")
                    .font(.system(size: 13))
                    .foregroundStyle(p.textSecondary)
            }
            Text(hostname)
                .font(.system(size: 12.5, weight: .medium))
                .foregroundStyle(p.textPrimary)
                .lineLimit(1)
            Spacer(minLength: 4)
            Text(loading ? L10n.t("加载预览…", "Loading…") : L10n.t("加载预览", "Load preview"))
                .font(.system(size: 11.5))
                .foregroundStyle(p.textMuted)
        }
        .padding(.horizontal, 11)
        .padding(.vertical, 8)
        .background(p.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(p.border, lineWidth: RokBotSize.border))
        .contentShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .onTapGesture {
            if case .failed = loadState {
                Task { await fetch(force: true) }
            } else {
                openTarget(url)
            }
        }
        .onLongPressGesture(minimumDuration: 0.4) {
            RokBotHaptics.lightClick()
            UIPasteboard.general.string = url
            onCopyUrl()
        }
    }
}

// MARK: - Transcript Row & Special Cards

private struct TranscriptRowView: View {
    let entry: TranscriptEntry
    let agent: AgentSummary?
    let authorAgent: AgentSummary?
    let quotedEntry: TranscriptEntry?
    let knownBots: [AgentSummary]
    let globalStyle: BotAvatarStyle
    let isGroup: Bool
    let isFirstInRun: Bool
    let isLastInRun: Bool
    let showGroupAuthor: Bool
    let showGroupBottomAvatar: Bool
    let toolResult: TranscriptEntry?
    let isMultiSelect: Bool
    let isSelected: Bool
    let timestampPeekOffset: CGFloat
    let findQuery: String
    let isActiveFindEntry: Bool
    let activeFindOccurrence: Int
    let animateEntrance: Bool
    let vm: ChatViewModel
    let http: RokBotHTTPClient

    let onEntranceAnimated: () -> Void
    let onToggleSelect: () -> Void
    let onQuote: () -> Void
    let onTapReplyQuote: (String) -> Void
    let onDoubleTapHeart: () -> Void
    let onTapMemberAvatar: (AgentSummary) -> Void
    let onTapBotChip: (AgentSummary) -> Void
    let onOpenExchange: (String) -> Void
    let onOpenVoiceReceipt: (VoiceCallReceipt) -> Void
    let myReactorId: String
    let isHighlighted: Bool
    let onToggleReaction: (String) -> Void
    let onLongPress: () -> Void
    let onRetryFailed: () -> Void
    let onResolveApproval: (String) -> Void
    let onRespondWidget: (String) async -> Bool
    let onDismissWidget: () async -> Bool
    let onSubmitForm: ([String: String]) async -> Bool
    let onTakeOverComputer: () -> Void
    let onOpenImage: (AttachmentRef, UIImage) -> Void
    let onCopyUrlToast: () -> Void

    @Environment(\.colorScheme) private var scheme
    @Environment(\.botTint) private var botTint
    @Environment(\.authorTint) private var authorTint
    @State private var dragX: CGFloat = 0
    @State private var swipeAxisLock: SwipeAxis? = nil
    @State private var hapticFired = false
    @State private var pressed = false
    @State private var entranceAppeared: Bool = true
    @State private var didCheckEntrance = false

    private enum SwipeAxis {
        case horizontal
        case vertical
    }

    private var isMessageLike: Bool {
        guard entry.localSendStatus == nil || entry.localSendStatus == .failed || entry.localSendStatus == .sending else { return false }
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

    private var userBubbleShape: UnevenRoundedRectangle {
        UnevenRoundedRectangle(
            topLeadingRadius: 20,
            bottomLeadingRadius: 20,
            bottomTrailingRadius: isLastInRun ? 20 : 8,
            topTrailingRadius: isFirstInRun ? 20 : 8,
            style: .continuous
        )
    }

    private var assistantBubbleShape: UnevenRoundedRectangle {
        UnevenRoundedRectangle(
            topLeadingRadius: isFirstInRun ? 20 : 8,
            bottomLeadingRadius: isLastInRun ? 20 : 8,
            bottomTrailingRadius: 20,
            topTrailingRadius: 20,
            style: .continuous
        )
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        ZStack(alignment: .trailing) {
            if timestampPeekOffset < -4 {
                Text(RokBotDateFormatter.exactHourMinute(entry.timestampMs))
                    .font(.system(size: 12))
                    .monospacedDigit()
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
                    if dragX > 6 {
                        let threshold: CGFloat = 34
                        let progress = min(1.0, max(0.0, dragX / threshold))
                        let ready = dragX >= threshold
                        let accent = botTint.enabled ? botTint.strong : p.blueAccent
                        ZStack {
                            Circle()
                                .fill(ready ? accent : p.bgSurface2)
                                .frame(width: 28, height: 28)
                                .overlay(Circle().stroke(ready ? Color.clear : p.border, lineWidth: 1))
                            Image(systemName: "arrowshape.turn.up.left.fill")
                                .font(.system(size: 12.5, weight: .semibold))
                                .foregroundStyle(ready ? (botTint.enabled ? botTint.onSolid : .white) : p.textSecondary)
                        }
                        .scaleEffect(ready ? 1.08 : (0.45 + 0.55 * progress))
                        .opacity(progress)
                        .animation(RokBotMotion.tactile, value: ready)
                        .padding(.leading, 4)
                    }

                    VStack(alignment: isUserSide ? .trailing : .leading, spacing: 4) {
                        if let peerId = entry.fromAgent ?? entry.toAgent, !peerId.isEmpty {
                            interBotAttributionPill(
                                peerId: peerId,
                                isIncoming: entry.fromAgent != nil,
                                palette: p
                            )
                        }

                        contentBody(palette: p)
                        if isMessageLike, !entry.reactions.isEmpty {
                            ReactionPillsRow(
                                summaries: entry.reactionSummaries,
                                myReactorId: myReactorId,
                                alignTrailing: isUserSide,
                                onToggle: onToggleReaction
                            )
                            .padding(.horizontal, isGroup && !isUserSide ? 30 : 4)
                        }
                    }
                    .scaleEffect(pressed ? 0.97 : 1.0)
                    .background(
                        RoundedRectangle(cornerRadius: RokBotRadius.bubble, style: .continuous)
                            .fill((botTint.enabled ? botTint.strong : p.blueAccent).opacity(isHighlighted ? 0.18 : 0))
                            .padding(-4)
                    )
                    .offset(x: dragX)
                }
            }
            .offset(x: timestampPeekOffset)
            .contentShape(Rectangle())
            .onTapGesture(count: 2) {
                if !isMultiSelect && isMessageLike {
                    onDoubleTapHeart()
                }
            }
            .onTapGesture(count: 1) {
                if isMultiSelect {
                    onToggleSelect()
                }
            }
            .simultaneousGesture(
                DragGesture(minimumDistance: 12, coordinateSpace: .local)
                    .onChanged { val in
                        guard !isMultiSelect && deletable else { return }
                        if swipeAxisLock == nil {
                            // 20pt left-edge back exclusion so interactive pop gesture always wins
                            if val.startLocation.x > 20 && val.translation.width > 0 && abs(val.translation.width) > abs(val.translation.height) * 1.35 {
                                swipeAxisLock = .horizontal
                            } else {
                                swipeAxisLock = .vertical
                                return
                            }
                        }
                        guard swipeAxisLock == .horizontal else { return }
                        let damped = rokBotRubberBand(max(0, val.translation.width), limit: 54)
                        dragX = damped
                        if damped >= 34 && !hapticFired {
                            hapticFired = true
                            RokBotHaptics.selection()
                        } else if damped < 34 {
                            hapticFired = false
                        }
                    }
                    .onEnded { val in
                        let wasHorizontal = swipeAxisLock == .horizontal
                        swipeAxisLock = nil
                        guard wasHorizontal else {
                            hapticFired = false
                            return
                        }
                        let reached = dragX >= 34 || (dragX > 18 && val.predictedEndTranslation.width >= 54)
                        if reached {
                            RokBotHaptics.confirm()
                            onQuote()
                        }
                        withAnimation(.spring(response: 0.30, dampingFraction: 0.85)) {
                            dragX = 0
                        }
                        hapticFired = false
                    }
            )
            .onLongPressGesture(minimumDuration: 0.38, maximumDistance: 14, perform: {
                guard isMessageLike, !isMultiSelect else { return }
                RokBotHaptics.longPressTrigger()
                withAnimation(.spring(response: 0.3, dampingFraction: 0.7)) { pressed = false }
                onLongPress()
            }, onPressingChanged: { isPressing in
                guard isMessageLike, !isMultiSelect else { return }
                withAnimation(.spring(response: 0.26, dampingFraction: 0.62)) { pressed = isPressing }
            })
        }
        .offset(y: (!didCheckEntrance && animateEntrance) ? 12 : (entranceAppeared ? 0 : 12))
        .opacity((!didCheckEntrance && animateEntrance) ? 0 : (entranceAppeared ? 1 : 0))
        .onAppear {
            guard !didCheckEntrance else { return }
            didCheckEntrance = true
            if animateEntrance {
                entranceAppeared = false
                withAnimation(.timingCurve(0.22, 1.0, 0.36, 1.0, duration: 0.26)) {
                    entranceAppeared = true
                }
                onEntranceAnimated()
            } else {
                entranceAppeared = true
            }
        }
    }

    @ViewBuilder
    private func interBotAttributionPill(peerId: String, isIncoming: Bool, palette p: RokBotPalette) -> some View {
        let peerBot = knownBots.first(where: { $0.id == peerId })
        let peerName = peerBot?.name ?? peerId
        HStack {
            Spacer(minLength: 0)
            Button {
                RokBotHaptics.lightClick()
                onOpenExchange(peerId)
            } label: {
                HStack(spacing: 5) {
                    Text(isIncoming ? L10n.t("消息来自", "From") : L10n.t("联系了", "Messaged"))
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(p.textSecondary)
                    if let peerBot {
                        AgentAvatarView(
                            agent: peerBot,
                            size: 16,
                            globalStyle: globalStyle,
                            http: http
                        )
                    } else {
                        RokBotLivingAvatar(
                            style: globalStyle,
                            seed: peerId,
                            name: peerName,
                            size: 16
                        )
                    }
                    Text(peerName)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(p.textPrimary)
                        .lineLimit(1)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 4)
                .background(p.bgSurface2)
                .clipShape(Capsule())
                .overlay(Capsule().stroke(p.borderSubtle, lineWidth: 0.8))
            }
            .buttonStyle(.plain)
            Spacer(minLength: 0)
        }
        .padding(.bottom, 4)
    }

    @ViewBuilder
    private func contentBody(palette p: RokBotPalette) -> some View {
        if let receipt = entry.voiceCallReceipt {
            VoiceCallReceiptCard(receipt: receipt) {
                onOpenVoiceReceipt(receipt)
            }
        } else {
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
                    InteractiveFormCard(
                        entryId: entry.id,
                        form: form,
                        raw: entry.raw,
                        vm: vm,
                        palette: p,
                        onRespondWidget: onRespondWidget,
                        onDismiss: onDismissWidget,
                        onSubmitForm: onSubmitForm
                    )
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
                    Spacer(minLength: 44)
                    AttachmentBubbleList(
                        attachments: entry.attachments,
                        agentId: vm.agentId,
                        isUser: true,
                        http: http,
                        palette: p,
                        fallbackTranscript: entry.voiceMemo ? entry.content : nil,
                        onLongPress: isMessageLike ? onLongPress : nil,
                        onOpenImage: onOpenImage
                    )
                }
            default:
                messageBubble(palette: p)
            }
        }
    }

    @ViewBuilder
    private func replyToQuotePill(replyId: String, isUser: Bool, palette p: RokBotPalette) -> some View {
        let excerpt: String = {
            if let q = quotedEntry {
                let cleaned = TranscriptNormaliser.stripMarkdownForPreview(q.content ?? "")
                if !cleaned.isEmpty { return cleaned }
                if let att = q.attachments.first { return "📎 \(att.name)" }
            }
            return L10n.t("引用消息", "Quoted message")
        }()
        let barColor = botTint.enabled ? botTint.strong : p.blueAccent

        Button {
            RokBotHaptics.tick()
            onTapReplyQuote(replyId)
        } label: {
            HStack(spacing: 6) {
                RoundedRectangle(cornerRadius: 1.5)
                    .fill(barColor)
                    .frame(width: 2.5, height: 16)
                Text(excerpt)
                    .font(.system(size: 12.5))
                    .foregroundStyle(p.textSecondary)
                    .lineLimit(1)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .frame(maxWidth: 252, alignment: .leading)
            .background(p.bgSurface2)
            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private func linkPreviewsSection(for text: String) -> some View {
        if !entry.isStreaming {
            let urls = LinkPreviewExtractor.extractUrls(from: text, maxCount: 3)
            if !urls.isEmpty {
                VStack(spacing: 6) {
                    ForEach(urls, id: \.self) { url in
                        LinkPreviewCardView(url: url, vm: vm, onCopyUrl: onCopyUrlToast)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func userBubbleTextView(_ raw: String, userInk: Color, palette p: RokBotPalette) -> some View {
        let mentioned = InlineBotMentionHelper.resolveMentionedBots(in: raw, knownBots: knownBots)
        let baseAttr: AttributedString = {
            var a = AttributedString(raw)
            a.foregroundColor = userInk
            if !knownBots.isEmpty {
                a = InlineBotMentionHelper.applyBotMentions(to: a, knownBots: knownBots, isDark: p.isDark)
            }
            let q = findQuery.trimmingCharacters(in: .whitespacesAndNewlines)
            if !q.isEmpty {
                a = RokBotFindHighlightHelper.apply(
                    to: a,
                    query: q,
                    isActiveEntry: isActiveFindEntry,
                    activeOccurrence: activeFindOccurrence
                )
            }
            return a
        }()

        VStack(alignment: .leading, spacing: 6) {
            Text(baseAttr)
                .font(.system(size: 17))
                .lineSpacing(4)
                .foregroundStyle(userInk)
                .environment(\.openURL, OpenURLAction { url in
                    if url.scheme == InlineBotMentionHelper.scheme,
                       let host = url.host?.removingPercentEncoding,
                       let bot = knownBots.first(where: { $0.id == host }) {
                        RokBotHaptics.lightClick()
                        onTapBotChip(bot)
                        return .handled
                    }
                    return .systemAction
                })

            if !mentioned.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(mentioned) { bot in
                            InlineBotChipButton(bot: bot) {
                                onTapBotChip(bot)
                            }
                        }
                    }
                }
            }
        }
    }

    private func extractedTables(from text: String) -> [(headers: [String], alignments: [MarkdownTableAlignment], rows: [[String]])] {
        MarkdownBlockParser.parse(text).compactMap { block in
            if case .table(_, let headers, let alignments, let rows) = block {
                return (headers, alignments, rows)
            }
            return nil
        }
    }

    private func hasNonTableContent(in text: String) -> Bool {
        MarkdownBlockParser.parse(text).contains { block in
            if case .table = block { return false }
            return true
        }
    }

    @ViewBuilder
    private func messageBubble(palette p: RokBotPalette) -> some View {
        let isUser = entry.role == "user"
        let text = entry.content ?? ""
        let userBg = botTint.enabled ? botTint.strong : p.userBubble
        let userInk = botTint.enabled ? botTint.onSolid : p.userBubbleText
        let mdAccent = botTint.enabled ? botTint.strong : p.blueAccent
        let imageAtts = entry.attachments.filter { attachmentKindResolved($0) == "image" }
        let nonImageAtts = entry.attachments.filter { attachmentKindResolved($0) != "image" }

        if isUser {
            HStack {
                Spacer(minLength: 44)
                VStack(alignment: .trailing, spacing: 4) {
                    if let rid = entry.replyTo, !rid.isEmpty {
                        replyToQuotePill(replyId: rid, isUser: true, palette: p)
                    }

                    if !nonImageAtts.isEmpty {
                        AttachmentBubbleList(
                            attachments: nonImageAtts,
                            agentId: vm.agentId,
                            isUser: true,
                            http: http,
                            palette: p,
                            fallbackTranscript: entry.voiceMemo ? entry.content : nil,
                            onLongPress: isMessageLike ? onLongPress : nil,
                            onOpenImage: onOpenImage
                        )
                    }

                    if !text.isEmpty {
                        userBubbleTextView(text, userInk: userInk, palette: p)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .background(userBg)
                            .clipShape(userBubbleShape)
                            .opacity(entry.localSendStatus == .sending ? 0.6 : 1.0)
                    }

                    // AfterBubbleImages OUTSIDE below bubble (6pt gap)
                    if !imageAtts.isEmpty {
                        AttachmentBubbleList(attachments: imageAtts, agentId: vm.agentId, isUser: true, http: http, palette: p, onOpenImage: onOpenImage)
                            .padding(.top, text.isEmpty ? 0 : 2)
                    }

                    if entry.editedAtMs != nil {
                        Text(L10n.t("已编辑", "Edited"))
                            .font(.system(size: 10.5))
                            .foregroundStyle(p.textMuted)
                    }
                    linkPreviewsSection(for: text)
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
            // Group chat 22pt bottom-left mini avatar + AuthorTint speaker label
            HStack(alignment: .bottom, spacing: 8) {
                if showGroupBottomAvatar {
                    if let authorAgent {
                        Button {
                            onTapMemberAvatar(authorAgent)
                        } label: {
                            AgentAvatarView(
                                agent: authorAgent,
                                size: 22,
                                globalStyle: globalStyle,
                                http: http
                            )
                        }
                        .buttonStyle(.plain)
                        .padding(.bottom, 2)
                    } else if let author = entry.author {
                        RokBotLivingAvatar(
                            style: globalStyle,
                            seed: author.id,
                            name: author.name,
                            size: 22
                        )
                        .padding(.bottom, 2)
                    } else {
                        Color.clear.frame(width: 22, height: 1)
                    }
                } else {
                    Color.clear.frame(width: 22, height: 1)
                }

                VStack(alignment: .leading, spacing: 4) {
                    if showGroupAuthor, let speakerName = authorAgent?.name ?? entry.author?.name, !speakerName.isEmpty {
                        Text(speakerName)
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(authorTint?.strong ?? p.textSecondary)
                            .padding(.leading, 2)
                    }
                    if let rid = entry.replyTo, !rid.isEmpty {
                        replyToQuotePill(replyId: rid, isUser: false, palette: p)
                    }
                    if !nonImageAtts.isEmpty {
                        AttachmentBubbleList(
                            attachments: nonImageAtts,
                            agentId: vm.agentId,
                            isUser: false,
                            http: http,
                            palette: p,
                            fallbackTranscript: entry.voiceMemo ? entry.content : nil,
                            onLongPress: isMessageLike ? onLongPress : nil,
                            onOpenImage: onOpenImage
                        )
                    }
                    let tables = extractedTables(from: text)
                    let showProseBubble = (!text.isEmpty && (tables.isEmpty || hasNonTableContent(in: text))) || entry.isStreaming
                    if showProseBubble {
                        MarkdownRenderer(
                            text: text,
                            textColor: p.assistantBubbleText,
                            accentColor: authorTint?.strong ?? p.blueAccent,
                            surfaceColor: p.bgSurface2,
                            borderColor: p.border,
                            findQuery: findQuery,
                            isActiveFindEntry: isActiveFindEntry,
                            activeFindOccurrence: activeFindOccurrence,
                            excludeTables: !tables.isEmpty,
                            knownBots: knownBots,
                            onTapBotMention: onTapBotChip
                        )
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(p.assistantBubble)
                        .clipShape(assistantBubbleShape)
                        .animation(entry.isStreaming ? .easeOut(duration: 0.20) : nil, value: text)
                    }
                    // Standalone TableCards extracted outside text bubble
                    ForEach(Array(tables.enumerated()), id: \.offset) { _, tbl in
                        StandaloneMarkdownTableCard(
                            headers: tbl.headers,
                            alignments: tbl.alignments,
                            rows: tbl.rows,
                            textColor: p.assistantBubbleText,
                            accentColor: authorTint?.strong ?? p.blueAccent,
                            palette: p,
                            findQuery: findQuery,
                            isActiveFindEntry: isActiveFindEntry,
                            activeFindOccurrence: activeFindOccurrence
                        )
                    }
                    if !imageAtts.isEmpty {
                        AttachmentBubbleList(attachments: imageAtts, agentId: vm.agentId, isUser: false, http: http, palette: p, onOpenImage: onOpenImage)
                            .padding(.top, 2)
                    }
                    linkPreviewsSection(for: text)
                }
                Spacer(minLength: 44)
            }
        } else {
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    if let rid = entry.replyTo, !rid.isEmpty {
                        replyToQuotePill(replyId: rid, isUser: false, palette: p)
                    }
                    if !nonImageAtts.isEmpty {
                        AttachmentBubbleList(
                            attachments: nonImageAtts,
                            agentId: vm.agentId,
                            isUser: false,
                            http: http,
                            palette: p,
                            fallbackTranscript: entry.voiceMemo ? entry.content : nil,
                            onLongPress: isMessageLike ? onLongPress : nil,
                            onOpenImage: onOpenImage
                        )
                    }
                    let tables = extractedTables(from: text)
                    let showProseBubble = (!text.isEmpty && (tables.isEmpty || hasNonTableContent(in: text))) || entry.isStreaming
                    if showProseBubble {
                        MarkdownRenderer(
                            text: text,
                            textColor: p.assistantBubbleText,
                            accentColor: mdAccent,
                            surfaceColor: p.bgSurface2,
                            borderColor: p.border,
                            findQuery: findQuery,
                            isActiveFindEntry: isActiveFindEntry,
                            activeFindOccurrence: activeFindOccurrence,
                            excludeTables: !tables.isEmpty,
                            knownBots: knownBots,
                            onTapBotMention: onTapBotChip
                        )
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(p.assistantBubble)
                        .clipShape(assistantBubbleShape)
                        .animation(entry.isStreaming ? .easeOut(duration: 0.20) : nil, value: text)
                    }
                    ForEach(Array(tables.enumerated()), id: \.offset) { _, tbl in
                        StandaloneMarkdownTableCard(
                            headers: tbl.headers,
                            alignments: tbl.alignments,
                            rows: tbl.rows,
                            textColor: p.assistantBubbleText,
                            accentColor: mdAccent,
                            palette: p,
                            findQuery: findQuery,
                            isActiveFindEntry: isActiveFindEntry,
                            activeFindOccurrence: activeFindOccurrence
                        )
                    }
                    if !imageAtts.isEmpty {
                        AttachmentBubbleList(attachments: imageAtts, agentId: vm.agentId, isUser: false, http: http, palette: p, onOpenImage: onOpenImage)
                            .padding(.top, 2)
                    }
                    linkPreviewsSection(for: text)
                }
                Spacer(minLength: 44)
            }
        }
    }
}

// MARK: - Subviews: Reasoning, Tool, Approval, Form, Attachments

private struct ReasoningCard: View {
    let entry: TranscriptEntry
    let palette: RokBotPalette
    private var p: RokBotPalette { palette }
    @Environment(\.botTint) private var botTint
    @State private var expanded = false

    var body: some View {
        let accent = botTint.enabled ? botTint.strong : p.blueAccent
        VStack(alignment: .leading, spacing: 6) {
            Button {
                RokBotHaptics.tick()
                withAnimation(.spring(response: 0.30, dampingFraction: 0.82)) {
                    expanded.toggle()
                }
            } label: {
                HStack(spacing: 7) {
                    Image(systemName: "brain.head.profile")
                        .font(.system(size: 12.5, weight: .semibold))
                        .foregroundStyle(entry.isStreaming ? accent : p.textSecondary)
                    Text(entry.isStreaming
                         ? L10n.t("思考中…", "Thinking…")
                         : L10n.t("已思考 \(max(1, Int((entry.durationMs ?? 1000) / 1000)))s", "Thought for \(max(1, Int((entry.durationMs ?? 1000) / 1000)))s"))
                        .font(.system(size: 13, weight: .semibold))
                    if entry.isStreaming {
                        Circle()
                            .fill(accent)
                            .frame(width: 6, height: 6)
                    }
                    Image(systemName: "chevron.down")
                        .font(.system(size: 11, weight: .semibold))
                        .rotationEffect(.degrees(expanded ? 180 : 0))
                }
                .foregroundStyle(p.textSecondary)
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .background(p.toolBubble)
                .clipShape(Capsule())
                .overlay(Capsule().stroke(p.border.opacity(0.6), lineWidth: 0.7))
            }
            .buttonStyle(.plain)

            if expanded, let text = entry.content, !text.isEmpty {
                MarkdownRenderer(
                    text: text,
                    textColor: p.textSecondary,
                    accentColor: accent,
                    surfaceColor: p.bgSurface2,
                    borderColor: p.border
                )
                .padding(12)
                .background(p.toolBubble)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .stroke(p.border.opacity(0.6), lineWidth: 0.7)
                )
                .transition(.opacity.combined(with: .move(edge: .top)))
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

private struct InteractiveFormCard: View {
    let entryId: String
    let form: NormalisedForm
    let raw: JSONValue
    @Bindable var vm: ChatViewModel
    let palette: RokBotPalette
    private var p: RokBotPalette { palette }
    let onRespondWidget: (String) async -> Bool
    let onDismiss: () async -> Bool
    let onSubmitForm: ([String: String]) async -> Bool

    @Environment(\.botTint) private var botTint
    @State private var fieldValues: [String: String] = [:]
    @State private var multiFieldSelections: [String: [String]] = [:]
    @State private var stepIndex: Int = 0
    @State private var stepSelections: [Int: [String]] = [:]
    @State private var stepCustomInputs: [Int: String] = [:]
    @State private var settledBrowseIndex: Int = 0
    @State private var isSettledExpanded: Bool = false
    @State private var isSubmitting = false

    private var accentColor: Color {
        botTint.enabled ? botTint.strong : p.blueAccent
    }

    private var onAccentColor: Color {
        botTint.enabled ? botTint.onSolid : p.accentText
    }

    private var inlineError: String? {
        vm.formErrorByEntryId[entryId]
    }

    private struct StepOptionItem: Identifiable {
        let id: String
        let label: String
        let value: String
        let description: String?
    }

    private struct StepSpec {
        let prompt: String
        let helpText: String?
        let options: [StepOptionItem]
        let multiSelect: Bool
        let allowCustom: Bool
    }

    private var wireContainer: JSONValue? {
        if let msg = raw["message"] {
            return form.formType == "widget" ? (msg["widget"] ?? msg) : (msg["form"] ?? msg)
        }
        return raw
    }

    private var steps: [StepSpec]? {
        if form.steps.count >= 2 {
            return form.steps.map { st in
                StepSpec(
                    prompt: st.prompt,
                    helpText: st.helpText,
                    options: st.options.map { StepOptionItem(id: $0.id, label: $0.label, value: $0.value, description: $0.description) },
                    multiSelect: st.multiSelect,
                    allowCustom: st.allowCustom
                )
            }
        }
        guard let arr = wireContainer?["steps"]?.array, arr.count >= 2 else { return nil }
        return arr.enumerated().map { sIdx, item in
            let prompt = item["prompt"]?.text ?? item["title"]?.text ?? ""
            let rawOpts: [JSONValue] = item["options"]?.array ?? []
            let opts: [StepOptionItem] = rawOpts.enumerated().compactMap { oIdx, o in
                if let str = o.string {
                    return StepOptionItem(id: "\(sIdx)-\(oIdx)-\(str)", label: str, value: str, description: nil)
                }
                let lbl = o["label"]?.text ?? o["title"]?.text ?? o["value"]?.text
                let val = o["value"]?.text ?? o["id"]?.text ?? lbl
                guard let lbl, let val else { return nil }
                return StepOptionItem(id: o["id"]?.text ?? "\(sIdx)-\(oIdx)-\(val)", label: lbl, value: val, description: o["description"]?.text)
            }
            return StepSpec(
                prompt: prompt,
                helpText: item["helpText"]?.text,
                options: opts,
                multiSelect: item["multiSelect"]?.bool ?? false,
                allowCustom: item["allowCustom"]?.bool ?? false
            )
        }
    }

    private var rootMultiSelect: Bool {
        form.multiSelect || (wireContainer?["multiSelect"]?.bool ?? raw["multiSelect"]?.bool ?? false)
    }

    private var rootAllowCustom: Bool {
        form.allowCustom || (wireContainer?["allowCustom"]?.bool ?? raw["allowCustom"]?.bool ?? false)
    }

    private func fieldMetadata(for field: FormFieldDescriptor, index: Int) -> JSONValue? {
        guard let arr = wireContainer?["fields"]?.array else { return nil }
        return arr.first(where: { ($0["id"]?.text ?? $0["name"]?.text) == field.id }) ?? (arr.indices.contains(index) ? arr[index] : nil)
    }

    private func syncDraftToStore() {
        vm.formDrafts[entryId] = FormDraftState(
            stepIndex: stepIndex,
            stepSelections: stepSelections,
            stepCustomInputs: stepCustomInputs,
            fieldValues: fieldValues,
            multiFieldSelections: multiFieldSelections
        )
    }

    private func restoreDraftIfPresent() {
        guard let draft = vm.formDrafts[entryId] else { return }
        stepIndex = draft.stepIndex
        stepSelections = draft.stepSelections
        stepCustomInputs = draft.stepCustomInputs
        fieldValues = draft.fieldValues
        multiFieldSelections = draft.multiFieldSelections
    }

    private func matchedKeycapLetter(for valueText: String?, in options: [FormOptionDescriptor]) -> String? {
        guard let valueText, !valueText.isEmpty else { return nil }
        let clean = valueText.trimmingCharacters(in: .whitespacesAndNewlines)
        if let idx = options.firstIndex(where: { $0.value == clean || $0.label == clean }) {
            return String(UnicodeScalar(65 + (idx % 26))!)
        }
        return nil
    }

    var body: some View {
        Group {
            if form.resolved {
                resolvedReceiptView
            } else {
                activeFormView
            }
        }
        .onAppear { restoreDraftIfPresent() }
    }

    private var resolvedReceiptView: some View {
        let summary = form.dismissed
            ? L10n.t("已跳过", "Dismissed")
            : (form.valueText?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false
                ? form.valueText!
                : L10n.t("已提交", "Submitted"))
        let titleText = form.title?.isEmpty == false ? form.title! : (form.prompt.isEmpty ? L10n.t("已回答", "Answered") : form.prompt)
        let keycapLetter = form.dismissed ? nil : matchedKeycapLetter(for: form.valueText, in: form.options)
        let settledSteps = steps
        let settledSections: [(prompt: String, answer: String)] = {
            guard let settledSteps else { return [] }
            let blocks = summary.components(separatedBy: "\n\n")
            return settledSteps.enumerated().map { idx, st in
                if blocks.indices.contains(idx) {
                    let lines = blocks[idx].components(separatedBy: "\n")
                    let ans = lines.dropFirst().joined(separator: "\n")
                    return (st.prompt, ans.isEmpty ? blocks[idx] : ans)
                }
                return (st.prompt, "—")
            }
        }()

        return VStack(alignment: .leading, spacing: 8) {
            Button {
                if !settledSections.isEmpty {
                    RokBotHaptics.tick()
                    withAnimation(.spring(response: 0.28, dampingFraction: 0.82)) {
                        isSettledExpanded.toggle()
                    }
                }
            } label: {
                HStack(spacing: 8) {
                    Image(systemName: form.dismissed ? "minus.circle.fill" : "checkmark.circle.fill")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(form.dismissed ? p.textMuted : p.success)

                    if let keycapLetter {
                        Text(keycapLetter)
                            .font(.system(size: 11.5, weight: .bold, design: .rounded))
                            .foregroundStyle(onAccentColor)
                            .frame(width: 22, height: 22)
                            .background(accentColor)
                            .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
                    }

                    Text(titleText)
                        .font(.system(size: 13.5, weight: .semibold))
                        .foregroundStyle(p.textPrimary)
                        .lineLimit(1)

                    Text("· \(summary.replacingOccurrences(of: "\n", with: " "))")
                        .font(.system(size: 12.5))
                        .foregroundStyle(p.textSecondary)
                        .lineLimit(1)

                    if !settledSections.isEmpty {
                        Spacer(minLength: 4)
                        Image(systemName: "chevron.down")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(p.textMuted)
                            .rotationEffect(.degrees(isSettledExpanded ? 180 : 0))
                    }
                }
            }
            .buttonStyle(.plain)

            // Browsable settled stepper for resolved multi-step forms
            if isSettledExpanded && !settledSections.isEmpty {
                let idx = min(max(0, settledBrowseIndex), settledSections.count - 1)
                let cur = settledSections[idx]
                let stepOpts: [FormOptionDescriptor] = settledSteps?[idx].options.map {
                    FormOptionDescriptor(id: $0.id, label: $0.label, value: $0.value, description: $0.description)
                } ?? []
                let stepKeycap = matchedKeycapLetter(for: cur.answer, in: stepOpts)

                VStack(alignment: .leading, spacing: 8) {
                    RokBotDivider()
                    HStack {
                        Text(cur.prompt)
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(p.textPrimary)
                        Spacer()
                        HStack(spacing: 8) {
                            Button {
                                RokBotHaptics.tick()
                                settledBrowseIndex = max(0, idx - 1)
                            } label: {
                                Image(systemName: "chevron.left")
                                    .font(.system(size: 11, weight: .bold))
                                    .foregroundStyle(idx > 0 ? p.textPrimary : p.textMuted.opacity(0.4))
                            }
                            .buttonStyle(.plain)
                            .disabled(idx == 0)

                            Text("\(idx + 1) / \(settledSections.count)")
                                .font(.system(size: 11.5, weight: .semibold, design: .monospaced))
                                .monospacedDigit()
                                .foregroundStyle(p.textSecondary)

                            Button {
                                RokBotHaptics.tick()
                                settledBrowseIndex = min(settledSections.count - 1, idx + 1)
                            } label: {
                                Image(systemName: "chevron.right")
                                    .font(.system(size: 11, weight: .bold))
                                    .foregroundStyle(idx < settledSections.count - 1 ? p.textPrimary : p.textMuted.opacity(0.4))
                            }
                            .buttonStyle(.plain)
                            .disabled(idx >= settledSections.count - 1)
                        }
                    }

                    HStack(spacing: 8) {
                        if let stepKeycap {
                            Text(stepKeycap)
                                .font(.system(size: 11, weight: .bold, design: .rounded))
                                .foregroundStyle(onAccentColor)
                                .frame(width: 20, height: 20)
                                .background(accentColor)
                                .clipShape(RoundedRectangle(cornerRadius: 5, style: .continuous))
                        }
                        Text(cur.answer)
                            .font(.system(size: 13.5))
                            .foregroundStyle(p.textSecondary)
                    }
                }
                .padding(.top, 2)
            }
        }
        .padding(.horizontal, 13)
        .padding(.vertical, 9)
        .background(p.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(p.border, lineWidth: 1)
        )
    }

    private var activeFormView: some View {
        let activeSteps = steps
        let activeIdx = activeSteps.map { min(stepIndex, $0.count - 1) } ?? 0
        let currentStep = activeSteps?[activeIdx] ?? StepSpec(
            prompt: form.prompt,
            helpText: form.helpText,
            options: form.options.map { StepOptionItem(id: $0.id, label: $0.label, value: $0.value, description: $0.description) },
            multiSelect: rootMultiSelect,
            allowCustom: rootAllowCustom || (form.fields.isEmpty && form.options.isEmpty)
        )
        let isWidgetCard = form.fields.isEmpty && (form.formType == "widget" || !currentStep.options.isEmpty || activeSteps != nil)
        let selectedValues = stepSelections[activeIdx] ?? []
        let customText = stepCustomInputs[activeIdx] ?? ""

        return VStack(alignment: .leading, spacing: 12) {
            // Header
            HStack(alignment: .top, spacing: 8) {
                VStack(alignment: .leading, spacing: 3) {
                    if let title = form.title, !title.isEmpty {
                        Text(title)
                            .font(.system(size: 16, weight: .bold))
                            .foregroundStyle(p.textPrimary)
                    }
                    let heading = form.prompt.isEmpty ? (form.title == nil ? L10n.t("请确认", "Question") : "") : form.prompt
                    if !heading.isEmpty && (activeSteps == nil || heading != currentStep.prompt) {
                        Text(heading)
                            .font(.system(size: form.title == nil ? 16 : 14.5, weight: form.title == nil ? .bold : .medium))
                            .foregroundStyle(p.textPrimary)
                    }
                    if let desc = form.description ?? currentStep.helpText, !desc.isEmpty {
                        Text(desc)
                            .font(.system(size: 13))
                            .foregroundStyle(p.textSecondary)
                    }
                }

                Spacer(minLength: 4)

                Button {
                    RokBotHaptics.tick()
                    isSubmitting = true
                    Task {
                        let ok = await onDismiss()
                        if !ok { isSubmitting = false }
                    }
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 12.5, weight: .semibold))
                        .foregroundStyle(p.textMuted)
                        .frame(width: 26, height: 26)
                        .background(p.bgSurface2)
                        .clipShape(Circle())
                }
                .buttonStyle(.plain)
                .disabled(isSubmitting)
            }

            // Widget / Choice Cards
            if isWidgetCard {
                if let activeSteps {
                    HStack {
                        Text(currentStep.prompt)
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(p.textPrimary)
                        Spacer()
                        Text("\(activeIdx + 1) / \(activeSteps.count)")
                            .font(.system(size: 12, weight: .semibold, design: .monospaced))
                            .monospacedDigit()
                            .foregroundStyle(p.textMuted)
                    }
                }

                if !currentStep.options.isEmpty {
                    VStack(spacing: 8) {
                        ForEach(Array(currentStep.options.enumerated()), id: \.element.id) { idx, opt in
                            let letter = String(UnicodeScalar(65 + (idx % 26))!)
                            let isSelected = currentStep.multiSelect && selectedValues.contains(opt.value)
                            Button {
                                RokBotHaptics.tick()
                                if currentStep.multiSelect {
                                    var list = selectedValues
                                    if let pos = list.firstIndex(of: opt.value) {
                                        list.remove(at: pos)
                                    } else {
                                        list.append(opt.value)
                                    }
                                    withAnimation(.spring(response: 0.28, dampingFraction: 0.8)) {
                                        stepSelections[activeIdx] = list
                                    }
                                    syncDraftToStore()
                                } else {
                                    commitWidgetStep(answers: [opt.value], steps: activeSteps, activeIdx: activeIdx)
                                }
                            } label: {
                                HStack(spacing: 10) {
                                    Text(letter)
                                        .font(.system(size: 12, weight: .bold, design: .rounded))
                                        .foregroundStyle(isSelected ? onAccentColor : p.textSecondary)
                                        .frame(width: 26, height: 26)
                                        .background(isSelected ? accentColor : p.bgCard)
                                        .clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
                                        .overlay(
                                            RoundedRectangle(cornerRadius: 7, style: .continuous)
                                                .stroke(isSelected ? Color.clear : p.border, lineWidth: 0.8)
                                        )

                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(opt.label)
                                            .font(.system(size: 14.5, weight: .medium))
                                            .foregroundStyle(p.textPrimary)
                                        if let desc = opt.description, !desc.isEmpty {
                                            Text(desc)
                                                .font(.system(size: 12))
                                                .foregroundStyle(p.textSecondary)
                                        }
                                    }

                                    Spacer(minLength: 4)

                                    if isSelected {
                                        Image(systemName: "checkmark.circle.fill")
                                            .font(.system(size: 16))
                                            .foregroundStyle(accentColor)
                                    }
                                }
                                .padding(.horizontal, 11)
                                .padding(.vertical, 9)
                                .background(isSelected ? accentColor.opacity(0.10) : p.bgSurface2)
                                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                                        .stroke(isSelected ? accentColor.opacity(0.65) : Color.clear, lineWidth: 1.2)
                                )
                            }
                            .buttonStyle(.plain)
                            .disabled(isSubmitting)
                        }
                    }
                }

                if currentStep.allowCustom {
                    TextField(
                        L10n.t("输入回答…", "Type your reply…"),
                        text: Binding(
                            get: { stepCustomInputs[activeIdx] ?? "" },
                            set: {
                                stepCustomInputs[activeIdx] = $0
                                syncDraftToStore()
                            }
                        )
                    )
                    .font(.system(size: 14.5))
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                    .background(p.bgSurface2)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(p.border, lineWidth: 0.8))
                }

                // Per-step Back / Skip / Submit footer
                let hasAnswers = !selectedValues.isEmpty || !customText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                HStack(spacing: 8) {
                    if activeSteps != nil && activeIdx > 0 {
                        Button {
                            RokBotHaptics.tick()
                            withAnimation(.spring(response: 0.28, dampingFraction: 0.82)) {
                                stepIndex = max(0, activeIdx - 1)
                            }
                            syncDraftToStore()
                        } label: {
                            Text(L10n.t("上一步", "Back"))
                                .font(.system(size: 13.5, weight: .medium))
                                .foregroundStyle(p.textPrimary)
                                .padding(.horizontal, 14)
                                .frame(height: 36)
                                .background(p.bgSurface2)
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                    }

                    Button {
                        RokBotHaptics.tick()
                        if let activeSteps {
                            commitWidgetStep(answers: [L10n.t("已跳过", "Skipped")], steps: activeSteps, activeIdx: activeIdx)
                        } else {
                            isSubmitting = true
                            Task {
                                let ok = await onDismiss()
                                if !ok { isSubmitting = false }
                            }
                        }
                    } label: {
                        Text(L10n.t("跳过", "Skip"))
                            .font(.system(size: 13.5, weight: .medium))
                            .foregroundStyle(p.textSecondary)
                            .padding(.horizontal, 12)
                            .frame(height: 36)
                            .background(p.bgSurface2)
                            .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .disabled(isSubmitting)

                    Spacer()

                    if currentStep.allowCustom || currentStep.multiSelect {
                        Button {
                            var parts: [String] = currentStep.multiSelect ? selectedValues : []
                            let trimmedCustom = customText.trimmingCharacters(in: .whitespacesAndNewlines)
                            if !trimmedCustom.isEmpty { parts.append(trimmedCustom) }
                            commitWidgetStep(answers: parts, steps: activeSteps, activeIdx: activeIdx)
                        } label: {
                            Text(activeSteps != nil && activeIdx < (activeSteps?.count ?? 1) - 1
                                 ? L10n.t("下一步", "Next")
                                 : L10n.t("提交", "Submit"))
                                .font(.system(size: 14, weight: .bold))
                                .foregroundStyle(onAccentColor)
                                .padding(.horizontal, 18)
                                .frame(height: 36)
                                .background(hasAnswers ? accentColor : p.textMuted.opacity(0.4))
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                        .disabled(isSubmitting || !hasAnswers)
                    }
                }
            }

            // Structured Multi-Field Form
            if !form.fields.isEmpty {
                VStack(alignment: .leading, spacing: 12) {
                    ForEach(Array(form.fields.enumerated()), id: \.element.id) { fIdx, f in
                        let meta = fieldMetadata(for: f, index: fIdx)
                        let placeholder = meta?["placeholder"]?.text ?? f.label
                        let fieldType = f.type.lowercased()

                        VStack(alignment: .leading, spacing: 6) {
                            HStack(spacing: 3) {
                                Text(f.label)
                                    .font(.system(size: 12.5, weight: .semibold))
                                    .foregroundStyle(p.textSecondary)
                                if f.required {
                                    Text("*")
                                        .font(.system(size: 12.5, weight: .bold))
                                        .foregroundStyle(p.danger)
                                }
                            }

                            if fieldType == "boolean" || fieldType == "switch" || fieldType == "toggle" {
                                RokBotSwitch(
                                    label: placeholder == f.label ? L10n.t("启用", "Enable") : placeholder,
                                    isOn: Binding(
                                        get: {
                                            let rawVal = (fieldValues[f.id] ?? meta?["defaultValue"]?.text ?? "false").lowercased()
                                            return rawVal == "true" || rawVal == "1" || rawVal == "yes"
                                        },
                                        set: {
                                            fieldValues[f.id] = $0 ? "true" : "false"
                                            syncDraftToStore()
                                        }
                                    )
                                )
                                .padding(.horizontal, 12)
                                .padding(.vertical, 8)
                                .background(p.bgSurface2)
                                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                            } else if fieldType == "slider" || fieldType == "range" || (fieldType == "number" && (meta?["min"]?.double != nil || meta?["max"]?.double != nil)) {
                                let minVal = meta?["min"]?.double ?? 0
                                let maxVal = meta?["max"]?.double ?? 100
                                let stepVal = meta?["step"]?.double ?? 1
                                let curDouble = Double(fieldValues[f.id] ?? meta?["defaultValue"]?.text ?? "") ?? minVal

                                VStack(spacing: 6) {
                                    HStack {
                                        Slider(
                                            value: Binding(
                                                get: { min(max(curDouble, minVal), maxVal) },
                                                set: { newVal in
                                                    let snapped = stepVal > 0 ? (newVal / stepVal).rounded() * stepVal : newVal
                                                    fieldValues[f.id] = stepVal >= 1 ? String(Int(snapped.rounded())) : String(format: "%.2f", snapped)
                                                    syncDraftToStore()
                                                }
                                            ),
                                            in: minVal...maxVal
                                        )
                                        .tint(accentColor)

                                        Text(fieldValues[f.id] ?? (stepVal >= 1 ? "\(Int(curDouble))" : String(format: "%.1f", curDouble)))
                                            .font(.system(size: 13, weight: .semibold, design: .monospaced))
                                            .monospacedDigit()
                                            .foregroundStyle(p.textPrimary)
                                            .frame(minWidth: 42, alignment: .trailing)
                                    }
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 8)
                                    .background(p.bgSurface2)
                                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                                }
                            } else if (fieldType == "select" || fieldType == "multiselect") && !f.options.isEmpty {
                                let isMulti = fieldType == "multiselect"
                                VStack(spacing: 6) {
                                    ForEach(Array(f.options.enumerated()), id: \.offset) { oIdx, optLabel in
                                        let letter = String(UnicodeScalar(65 + (oIdx % 26))!)
                                        let selected: Bool = isMulti
                                            ? (multiFieldSelections[f.id] ?? []).contains(optLabel)
                                            : (fieldValues[f.id] == optLabel)
                                        Button {
                                            RokBotHaptics.tick()
                                            if isMulti {
                                                var list = multiFieldSelections[f.id] ?? []
                                                if let pos = list.firstIndex(of: optLabel) { list.remove(at: pos) } else { list.append(optLabel) }
                                                multiFieldSelections[f.id] = list
                                                fieldValues[f.id] = list.joined(separator: ", ")
                                            } else {
                                                fieldValues[f.id] = optLabel
                                            }
                                            syncDraftToStore()
                                        } label: {
                                            HStack(spacing: 10) {
                                                Text(letter)
                                                    .font(.system(size: 11.5, weight: .bold, design: .rounded))
                                                    .foregroundStyle(selected ? onAccentColor : p.textSecondary)
                                                    .frame(width: 24, height: 24)
                                                    .background(selected ? accentColor : p.bgCard)
                                                    .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
                                                Text(optLabel)
                                                    .font(.system(size: 14, weight: .medium))
                                                    .foregroundStyle(p.textPrimary)
                                                Spacer()
                                                if selected {
                                                    Image(systemName: "checkmark")
                                                        .font(.system(size: 12, weight: .bold))
                                                        .foregroundStyle(accentColor)
                                                }
                                            }
                                            .padding(.horizontal, 10)
                                            .padding(.vertical, 8)
                                            .background(selected ? accentColor.opacity(0.10) : p.bgSurface2)
                                            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                                            .overlay(
                                                RoundedRectangle(cornerRadius: 10, style: .continuous)
                                                    .stroke(selected ? accentColor.opacity(0.6) : Color.clear, lineWidth: 1)
                                            )
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                            } else if fieldType == "textarea" {
                                TextField(
                                    placeholder,
                                    text: Binding(
                                        get: { fieldValues[f.id] ?? "" },
                                        set: {
                                            fieldValues[f.id] = $0
                                            syncDraftToStore()
                                        }
                                    ),
                                    axis: .vertical
                                )
                                .lineLimit(3...6)
                                .font(.system(size: 14.5))
                                .padding(10)
                                .background(p.bgSurface2)
                                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                                .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(p.border, lineWidth: 0.8))
                            } else if fieldType == "secret" || fieldType == "password" {
                                SecureField(
                                    placeholder,
                                    text: Binding(
                                        get: { fieldValues[f.id] ?? "" },
                                        set: {
                                            fieldValues[f.id] = $0
                                            syncDraftToStore()
                                        }
                                    )
                                )
                                .font(.system(size: 14.5))
                                .padding(10)
                                .background(p.bgSurface2)
                                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                                .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(p.border, lineWidth: 0.8))
                            } else {
                                TextField(
                                    placeholder,
                                    text: Binding(
                                        get: { fieldValues[f.id] ?? "" },
                                        set: {
                                            fieldValues[f.id] = $0
                                            syncDraftToStore()
                                        }
                                    )
                                )
                                .keyboardType(fieldType == "number" ? .decimalPad : .default)
                                .font(.system(size: 14.5))
                                .padding(10)
                                .background(p.bgSurface2)
                                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                                .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(p.border, lineWidth: 0.8))
                            }
                        }
                    }

                    HStack(spacing: 10) {
                        Spacer()
                        Button {
                            RokBotHaptics.tick()
                            isSubmitting = true
                            Task {
                                let ok = await onDismiss()
                                if !ok { isSubmitting = false }
                            }
                        } label: {
                            Text(L10n.t("跳过", "Skip"))
                                .font(.system(size: 14, weight: .medium))
                                .foregroundStyle(p.textSecondary)
                                .padding(.horizontal, 16)
                                .frame(height: 38)
                                .background(p.bgSurface2)
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                        .disabled(isSubmitting)

                        Button {
                            submitStructuredForm()
                        } label: {
                            Text(L10n.t("提交", "Submit"))
                                .font(.system(size: 14, weight: .bold))
                                .foregroundStyle(onAccentColor)
                                .padding(.horizontal, 20)
                                .frame(height: 38)
                                .background(canSubmitStructuredForm ? accentColor : p.textMuted.opacity(0.4))
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                        .disabled(isSubmitting || !canSubmitStructuredForm)
                    }
                    .padding(.top, 2)
                }
            }

            // Inline error & "Try again" retry
            if let inlineError, !inlineError.isEmpty {
                HStack(spacing: 8) {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .font(.system(size: 12.5))
                        .foregroundStyle(p.danger)
                    Text(inlineError)
                        .font(.system(size: 12.5))
                        .foregroundStyle(p.danger)
                        .lineLimit(2)
                    Spacer()
                    Button(L10n.t("重试", "Try again")) {
                        RokBotHaptics.lightClick()
                        if !form.fields.isEmpty {
                            submitStructuredForm()
                        } else if let activeSteps {
                            let merged = activeSteps.enumerated().map { idx, st in
                                let promptLine = st.prompt.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
                                let ans = (stepSelections[idx] ?? []).joined(separator: "\n")
                                return "\(promptLine)\n\(ans)"
                            }.joined(separator: "\n\n")
                            isSubmitting = true
                            Task {
                                let ok = await onRespondWidget(merged)
                                if !ok { isSubmitting = false }
                            }
                        } else {
                            let fallbackAns = (stepSelections[0] ?? []).joined(separator: "\n")
                            if !fallbackAns.isEmpty {
                                isSubmitting = true
                                Task {
                                    let ok = await onRespondWidget(fallbackAns)
                                    if !ok { isSubmitting = false }
                                }
                            }
                        }
                    }
                    .font(.system(size: 12.5, weight: .bold))
                    .foregroundStyle(p.blueAccent)
                    .buttonStyle(.plain)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .background(p.danger.opacity(0.10))
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            }
        }
        .padding(16)
        .background(p.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous).stroke(p.border, lineWidth: 1))
        .shadow(color: p.isDark ? .clear : p.shadowAmbient, radius: 5, y: 2)
    }

    private func submitStructuredForm() {
        RokBotHaptics.confirm()
        isSubmitting = true
        var finalVals = fieldValues
        for (fIdx, f) in form.fields.enumerated() {
            let t = f.type.lowercased()
            if (t == "boolean" || t == "switch" || t == "toggle") && finalVals[f.id] == nil {
                finalVals[f.id] = fieldMetadata(for: f, index: fIdx)?["defaultValue"]?.text ?? "false"
            }
        }
        Task {
            let ok = await onSubmitForm(finalVals)
            if !ok { isSubmitting = false }
        }
    }

    private var canSubmitStructuredForm: Bool {
        for f in form.fields where f.required {
            let t = f.type.lowercased()
            if t == "boolean" || t == "switch" || t == "toggle" { continue }
            let val = (fieldValues[f.id] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if val.isEmpty { return false }
        }
        return true
    }

    private func commitWidgetStep(answers: [String], steps: [StepSpec]?, activeIdx: Int) {
        let cleaned = answers.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        guard !cleaned.isEmpty else { return }
        var nextMap = stepSelections
        nextMap[activeIdx] = cleaned
        stepSelections = nextMap
        syncDraftToStore()

        guard let steps else {
            RokBotHaptics.confirm()
            isSubmitting = true
            Task {
                let ok = await onRespondWidget(cleaned.joined(separator: "\n"))
                if !ok { isSubmitting = false }
            }
            return
        }
        if activeIdx < steps.count - 1 {
            withAnimation(.spring(response: 0.30, dampingFraction: 0.82)) {
                stepIndex = activeIdx + 1
            }
            syncDraftToStore()
            return
        }
        let merged = steps.enumerated().map { idx, st in
            let promptLine = st.prompt.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
            let ans = (nextMap[idx] ?? []).joined(separator: "\n")
            return "\(promptLine)\n\(ans)"
        }.joined(separator: "\n\n")
        RokBotHaptics.confirm()
        isSubmitting = true
        Task {
            let ok = await onRespondWidget(merged)
            if !ok { isSubmitting = false }
        }
    }
}

// MARK: - Agent Exchange Sheet (Inter-Bot Attribution Drill-Down)

private struct AgentExchangeSheet: View {
    let agentId: String
    let peerAgentId: String
    @Bindable var session: AppSessionViewModel
    let onOpenPeerChat: (String) -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    @State private var entries: [TranscriptEntry] = []
    @State private var isLoading = true
    @State private var errorMessage: String? = nil

    private var peerAgent: AgentSummary? { session.home.agent(for: peerAgentId) }
    private var currentAgent: AgentSummary? { session.home.agent(for: agentId) }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        NavigationStack {
            Group {
                if isLoading && entries.isEmpty {
                    ProgressView()
                } else if let errorMessage, entries.isEmpty {
                    VStack(spacing: 12) {
                        Text(errorMessage)
                            .font(.system(size: 13.5))
                            .foregroundStyle(p.danger)
                            .multilineTextAlignment(.center)
                        Button(L10n.t("重试", "Try again")) {
                            Task { await loadExchange() }
                        }
                        .buttonStyle(.bordered)
                    }
                    .padding(24)
                } else if entries.isEmpty {
                    ContentUnavailableView(
                        L10n.t("暂无协作消息", "No exchange messages"),
                        systemImage: "bubble.left.and.bubble.right"
                    )
                } else {
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 10) {
                            ForEach(entries) { item in
                                let isFromPeer = item.fromAgent == peerAgentId || item.author?.id == peerAgentId
                                let senderName = isFromPeer ? (peerAgent?.name ?? peerAgentId) : (currentAgent?.name ?? agentId)
                                VStack(alignment: isFromPeer ? .leading : .trailing, spacing: 3) {
                                    Text(senderName)
                                        .font(.system(size: 11.5, weight: .semibold))
                                        .foregroundStyle(p.textSecondary)
                                    Text(item.content ?? "")
                                        .font(.system(size: 15))
                                        .foregroundStyle(p.textPrimary)
                                        .padding(.horizontal, 12)
                                        .padding(.vertical, 8)
                                        .background(isFromPeer ? p.assistantBubble : p.bgSurface2)
                                        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                                }
                                .frame(maxWidth: .infinity, alignment: isFromPeer ? .leading : .trailing)
                            }
                        }
                        .padding(16)
                    }
                }
            }
            .background(p.bgPaper.ignoresSafeArea())
            .navigationTitle(peerAgent?.name ?? peerAgentId)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("关闭", "Close")) { dismiss() }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button(L10n.t("打开对话", "Open Chat")) {
                        onOpenPeerChat(peerAgentId)
                    }
                }
            }
            .task { await loadExchange() }
        }
        .presentationDetents([.medium, .large])
        .presentationCornerRadius(RokBotRadius.sheet)
    }

    private func loadExchange() async {
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }
        do {
            let raw = try await session.http.getAgentExchange(id: agentId, peerAgentId: peerAgentId, limit: 60)
            entries = raw.compactMap { TranscriptNormaliser.normalise($0) }
        } catch {
            errorMessage = error.localizedDescription
        }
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

private struct PickedMediaTransferable: Transferable {
    let data: Data
    let filenameExtension: String
    let mimeType: String

    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(importedContentType: .movie) { data in
            PickedMediaTransferable(data: data, filenameExtension: "mp4", mimeType: "video/mp4")
        }
        DataRepresentation(importedContentType: .mpeg4Movie) { data in
            PickedMediaTransferable(data: data, filenameExtension: "mp4", mimeType: "video/mp4")
        }
        DataRepresentation(importedContentType: .quickTimeMovie) { data in
            PickedMediaTransferable(data: data, filenameExtension: "mov", mimeType: "video/quicktime")
        }
        DataRepresentation(importedContentType: .png) { data in
            PickedMediaTransferable(data: data, filenameExtension: "png", mimeType: "image/png")
        }
        DataRepresentation(importedContentType: .gif) { data in
            PickedMediaTransferable(data: data, filenameExtension: "gif", mimeType: "image/gif")
        }
        DataRepresentation(importedContentType: .image) { data in
            PickedMediaTransferable(data: data, filenameExtension: "jpg", mimeType: "image/jpeg")
        }
    }
}

private func mimeTypeForFilename(_ name: String) -> String {
    let ext = URL(fileURLWithPath: name).pathExtension.lowercased()
    if !ext.isEmpty, let ut = UTType(filenameExtension: ext), let mime = ut.preferredMIMEType {
        return mime
    }
    switch ext {
    case "mp4", "m4v": return "video/mp4"
    case "mov": return "video/quicktime"
    case "webm": return "video/webm"
    case "mp3": return "audio/mpeg"
    case "m4a": return "audio/mp4"
    case "wav": return "audio/wav"
    case "ogg": return "audio/ogg"
    case "aac": return "audio/aac"
    case "png": return "image/png"
    case "jpg", "jpeg": return "image/jpeg"
    case "webp": return "image/webp"
    case "gif": return "image/gif"
    case "pdf": return "application/pdf"
    case "md", "markdown": return "text/markdown"
    case "txt", "log": return "text/plain"
    case "json": return "application/json"
    case "zip": return "application/zip"
    default: return "application/octet-stream"
    }
}

private func attachmentKindResolved(_ att: AttachmentRef) -> String {
    if att.kind == "image" || att.kind == "video" || att.kind == "audio" {
        return att.kind
    }
    let mime = (att.mimeType ?? "").lowercased()
    if mime.hasPrefix("image/") { return "image" }
    if mime.hasPrefix("video/") { return "video" }
    if mime.hasPrefix("audio/") { return "audio" }
    let lower = att.name.lowercased()
    if lower.hasSuffix(".png") || lower.hasSuffix(".jpg") || lower.hasSuffix(".jpeg") || lower.hasSuffix(".webp") || lower.hasSuffix(".gif") {
        return "image"
    }
    if lower.hasSuffix(".mp4") || lower.hasSuffix(".mov") || lower.hasSuffix(".webm") || lower.hasSuffix(".m4v") || lower.hasSuffix(".mkv") {
        return "video"
    }
    if lower.hasSuffix(".mp3") || lower.hasSuffix(".m4a") || lower.hasSuffix(".wav") || lower.hasSuffix(".ogg") || lower.hasSuffix(".aac") {
        return "audio"
    }
    return "file"
}

private struct QueuedComposerAttachmentThumb: View {
    let att: ComposerAttachment
    let palette: RokBotPalette

    @State private var thumb: UIImage?

    private var isImage: Bool {
        att.mimeType.lowercased().hasPrefix("image/")
    }

    private var isVideo: Bool {
        att.mimeType.lowercased().hasPrefix("video/")
    }

    var body: some View {
        ZStack {
            if let thumb {
                Image(uiImage: thumb)
                    .resizable()
                    .scaledToFill()
                    .frame(width: 64, height: 64)
                    .clipped()
                if isVideo {
                    Circle()
                        .fill(Color.black.opacity(0.55))
                        .frame(width: 26, height: 26)
                        .overlay(
                            Image(systemName: "play.fill")
                                .font(.system(size: 11, weight: .bold))
                                .foregroundStyle(.white)
                                .offset(x: 1)
                        )
                }
            } else {
                VStack(spacing: 4) {
                    Image(systemName: isVideo ? "video.fill" : (isImage ? "photo" : "doc"))
                        .font(.system(size: 20))
                        .foregroundStyle(palette.textPrimary)
                    Text(att.name)
                        .font(.system(size: 10))
                        .lineLimit(1)
                        .foregroundStyle(palette.textSecondary)
                }
                .padding(6)
            }
        }
        .frame(width: 64, height: 64)
        .background(palette.bgSurface2)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .stroke(palette.borderSubtle, lineWidth: 1)
        )
        .overlay(
            Group {
                if !att.isUploaded {
                    ZStack {
                        Color.black.opacity(0.32)
                            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                        ProgressView(value: att.progress)
                            .progressViewStyle(.circular)
                            .tint(.white)
                    }
                }
            }
        )
        .task(id: att.localPath) {
            guard !att.localPath.isEmpty else { return }
            if isImage {
                if let img = UIImage(contentsOfFile: att.localPath) {
                    thumb = img
                }
            } else if isVideo {
                let key = "queued|\(att.localPath)"
                if let cached = VideoThumbnailCache.shared.image(for: key) {
                    thumb = cached
                    return
                }
                let url = URL(fileURLWithPath: att.localPath)
                if let poster = await generateVideoPosterThumbnail(url: url, headers: [:]) {
                    VideoThumbnailCache.shared.setImage(poster, for: key)
                    thumb = poster
                }
            }
        }
    }
}

private struct LightboxImageItem: Identifiable, Equatable {
    let id: String
    let entryId: String
    let attachment: AttachmentRef
    let displayName: String
    var initialImage: UIImage?

    static func cleanDisplayName(from raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return "Image" }
        let url = URL(fileURLWithPath: trimmed)
        let ext = url.pathExtension.lowercased()
        if ["png", "jpg", "jpeg", "webp", "gif", "heic", "heif"].contains(ext) {
            let base = url.deletingPathExtension().lastPathComponent
            if !base.isEmpty { return base }
        }
        return trimmed
    }

    static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.id == rhs.id && lhs.entryId == rhs.entryId && lhs.displayName == rhs.displayName
    }
}

private struct LightboxSessionState: Identifiable {
    let id = UUID()
    let items: [LightboxImageItem]
    let initialIndex: Int
}

private struct ZoomableLightboxView: View {
    let items: [LightboxImageItem]
    let initialIndex: Int
    let sourceAgentId: String
    let agents: [AgentSummary]
    let globalStyle: BotAvatarStyle
    let http: RokBotHTTPClient
    let memberAvatars: (AgentSummary) -> [AgentSummary]
    let onSaveStatus: (Bool) -> Void
    let onForwardImage: (AgentSummary, LightboxImageItem, UIImage) -> Void
    let onSendReply: (LightboxImageItem, String) -> Void
    let onDismiss: () -> Void

    @State private var currentIndex: Int
    @State private var loadedImages: [String: UIImage] = [:]
    @State private var showChrome = true
    @State private var showMoreMenu = false
    @State private var showForwardSheet = false
    @State private var replyText = ""
    @State private var isPageZoomed = false
    @State private var dismissDragY: CGFloat = 0
    @State private var isDraggingToDismiss = false
    @FocusState private var replyFocused: Bool

    init(
        items: [LightboxImageItem],
        initialIndex: Int,
        sourceAgentId: String,
        agents: [AgentSummary],
        globalStyle: BotAvatarStyle,
        http: RokBotHTTPClient,
        memberAvatars: @escaping (AgentSummary) -> [AgentSummary],
        onSaveStatus: @escaping (Bool) -> Void,
        onForwardImage: @escaping (AgentSummary, LightboxImageItem, UIImage) -> Void,
        onSendReply: @escaping (LightboxImageItem, String) -> Void,
        onDismiss: @escaping () -> Void
    ) {
        self.items = items
        self.initialIndex = initialIndex
        self.sourceAgentId = sourceAgentId
        self.agents = agents
        self.globalStyle = globalStyle
        self.http = http
        self.memberAvatars = memberAvatars
        self.onSaveStatus = onSaveStatus
        self.onForwardImage = onForwardImage
        self.onSendReply = onSendReply
        self.onDismiss = onDismiss
        let clamped = min(max(0, initialIndex), max(0, items.count - 1))
        _currentIndex = State(initialValue: clamped)
        var initialMap: [String: UIImage] = [:]
        for item in items {
            if let img = item.initialImage {
                initialMap[item.id] = img
            }
        }
        _loadedImages = State(initialValue: initialMap)
    }

    private var activeItem: LightboxImageItem? {
        guard !items.isEmpty else { return nil }
        let idx = min(max(0, currentIndex), items.count - 1)
        return items[idx]
    }

    private var activeImage: UIImage? {
        guard let activeItem else { return nil }
        return loadedImages[activeItem.id] ?? activeItem.initialImage
    }

    var body: some View {
        let backdropOpacity = 1.0 - 0.85 * min(1.0, abs(dismissDragY) / 280.0)
        ZStack {
            Color.black.opacity(backdropOpacity).ignoresSafeArea()

            if !items.isEmpty {
                TabView(selection: $currentIndex) {
                    ForEach(Array(items.enumerated()), id: \.element.id) { idx, item in
                        LightboxZoomablePage(
                            item: item,
                            image: loadedImages[item.id] ?? item.initialImage,
                            agentId: sourceAgentId,
                            http: http,
                            dismissDragY: idx == currentIndex ? dismissDragY : 0,
                            onLoaded: { img in
                                loadedImages[item.id] = img
                            },
                            onZoomChanged: { zoomed in
                                if idx == currentIndex {
                                    isPageZoomed = zoomed
                                }
                            },
                            onSingleTap: {
                                if showMoreMenu {
                                    withAnimation(.easeOut(duration: 0.14)) {
                                        showMoreMenu = false
                                    }
                                } else {
                                    withAnimation(.easeInOut(duration: 0.18)) {
                                        showChrome.toggle()
                                    }
                                }
                            },
                            onDismissDragChanged: { translationY in
                                guard idx == currentIndex else { return }
                                if !isDraggingToDismiss {
                                    isDraggingToDismiss = true
                                }
                                dismissDragY = translationY
                            },
                            onDismissDragEnded: { translationY, predictedY in
                                guard idx == currentIndex else { return }
                                if abs(translationY) > 130 || abs(predictedY) > 260 {
                                    RokBotHaptics.lightClick()
                                    let exitY: CGFloat = translationY >= 0 ? 540 : -540
                                    withAnimation(.easeOut(duration: 0.18)) {
                                        dismissDragY = exitY
                                    }
                                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.14) {
                                        onDismiss()
                                    }
                                } else {
                                    withAnimation(RokBotMotion.sheet) {
                                        dismissDragY = 0
                                        isDraggingToDismiss = false
                                    }
                                }
                            }
                        )
                        .tag(idx)
                    }
                }
                .tabViewStyle(.page(indexDisplayMode: .never))
                .onChange(of: currentIndex) { _, _ in
                    isPageZoomed = false
                    showMoreMenu = false
                    dismissDragY = 0
                    isDraggingToDismiss = false
                }
            }

            if showMoreMenu {
                Color.black.opacity(0.001)
                    .ignoresSafeArea()
                    .onTapGesture {
                        withAnimation(.easeOut(duration: 0.14)) {
                            showMoreMenu = false
                        }
                    }
                    .zIndex(8)
            }

            if showChrome && !isDraggingToDismiss {
                VStack(spacing: 0) {
                    // Top bar: [X] --- [Pencil] --- [...]
                    ZStack(alignment: .topTrailing) {
                        HStack {
                            Button(action: onDismiss) {
                                Image(systemName: "xmark")
                                    .font(.system(size: 16, weight: .semibold))
                                    .foregroundStyle(.white)
                                    .frame(width: 42, height: 42)
                                    .background(Color.white.opacity(0.16))
                                    .clipShape(Circle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(L10n.t("关闭", "Close"))

                            Spacer()

                            Button {
                                RokBotHaptics.tick()
                                replyFocused = true
                            } label: {
                                Image(systemName: "pencil")
                                    .font(.system(size: 16, weight: .medium))
                                    .foregroundStyle(.white)
                                    .frame(width: 42, height: 42)
                                    .background(Color.white.opacity(0.16))
                                    .clipShape(Circle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(L10n.t("讨论此图片", "Message about image"))

                            Spacer()

                            Button {
                                RokBotHaptics.tick()
                                withAnimation(.spring(response: 0.22, dampingFraction: 0.86)) {
                                    showMoreMenu.toggle()
                                }
                            } label: {
                                Image(systemName: "ellipsis")
                                    .font(.system(size: 17, weight: .semibold))
                                    .foregroundStyle(.white)
                                    .frame(width: 42, height: 42)
                                    .background(Color.white.opacity(0.16))
                                    .clipShape(Circle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(L10n.t("更多", "More"))
                        }
                        .padding(.horizontal, 16)
                        .padding(.top, 10)

                        if showMoreMenu {
                            moreDropdownMenu
                                .padding(.top, 60)
                                .padding(.trailing, 16)
                                .transition(.scale(scale: 0.92, anchor: .topTrailing).combined(with: .opacity))
                        }
                    }

                    Spacer()

                    // Bottom stack: image title + 48pt thumbnail strip + dark composer pill
                    if let activeItem {
                        VStack(spacing: 12) {
                            Text(activeItem.displayName)
                                .font(.system(size: 14.5, weight: .medium))
                                .foregroundStyle(.white.opacity(0.92))
                                .lineLimit(1)
                                .padding(.horizontal, 24)

                            if items.count > 1 {
                                ScrollViewReader { thumbProxy in
                                    ScrollView(.horizontal, showsIndicators: false) {
                                        HStack(spacing: 8) {
                                            ForEach(Array(items.enumerated()), id: \.element.id) { idx, thumbItem in
                                                let isSelected = idx == currentIndex
                                                Button {
                                                    RokBotHaptics.tick()
                                                    withAnimation(.spring(response: 0.25, dampingFraction: 0.86)) {
                                                        currentIndex = idx
                                                    }
                                                } label: {
                                                    LightboxThumbnailCell(
                                                        item: thumbItem,
                                                        image: loadedImages[thumbItem.id] ?? thumbItem.initialImage,
                                                        isSelected: isSelected,
                                                        agentId: sourceAgentId,
                                                        http: http
                                                    ) { img in
                                                        loadedImages[thumbItem.id] = img
                                                    }
                                                }
                                                .buttonStyle(.plain)
                                                .id(idx)
                                            }
                                        }
                                        .padding(.horizontal, 20)
                                        .frame(minWidth: UIScreen.main.bounds.width)
                                    }
                                    .onChange(of: currentIndex) { _, next in
                                        withAnimation(.easeOut(duration: 0.2)) {
                                            thumbProxy.scrollTo(next, anchor: .center)
                                        }
                                    }
                                }
                            } else if let singleImg = activeImage {
                                HStack {
                                    Spacer()
                                    Image(uiImage: singleImg)
                                        .resizable()
                                        .scaledToFill()
                                        .frame(width: 48, height: 48)
                                        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                                        .overlay(
                                            RoundedRectangle(cornerRadius: 10, style: .continuous)
                                                .stroke(Color.white, lineWidth: 2)
                                        )
                                    Spacer()
                                }
                            }

                            // Bottom dark composer pill: "Message about \"<name>\"" + [Send ↑]
                            let trimmedReply = replyText.trimmingCharacters(in: .whitespacesAndNewlines)
                            HStack(spacing: 8) {
                                ZStack(alignment: .leading) {
                                    if replyText.isEmpty {
                                        Text(L10n.t(
                                            "关于「\(activeItem.displayName)」发消息",
                                            "Message about \"\(activeItem.displayName)\""
                                        ))
                                        .font(.system(size: 15))
                                        .foregroundStyle(Color.white.opacity(0.45))
                                        .lineLimit(1)
                                        .allowsHitTesting(false)
                                    }
                                    TextField("", text: $replyText)
                                        .font(.system(size: 15))
                                        .foregroundStyle(.white)
                                        .tint(.white)
                                        .focused($replyFocused)
                                        .submitLabel(.send)
                                        .onSubmit {
                                            submitReply(for: activeItem)
                                        }
                                }
                                .padding(.leading, 16)

                                Button {
                                    submitReply(for: activeItem)
                                } label: {
                                    Image(systemName: "arrow.up")
                                        .font(.system(size: 15, weight: .bold))
                                        .foregroundStyle(trimmedReply.isEmpty ? Color.white.opacity(0.45) : Color.black)
                                        .frame(width: 34, height: 34)
                                        .background(trimmedReply.isEmpty ? Color.white.opacity(0.16) : Color.white)
                                        .clipShape(Circle())
                                }
                                .buttonStyle(.plain)
                                .disabled(trimmedReply.isEmpty)
                                .padding(.trailing, 5)
                                .accessibilityLabel(L10n.t("发送", "Send"))
                            }
                            .frame(height: 44)
                            .background(Color(rokHex: "#1C1C1E"))
                            .clipShape(Capsule())
                            .overlay(
                                Capsule()
                                    .stroke(Color.white.opacity(0.14), lineWidth: 1)
                            )
                            .padding(.horizontal, 16)
                            .padding(.bottom, 12)
                        }
                        .padding(.top, 12)
                        .background(
                            LinearGradient(
                                colors: [Color.black.opacity(0), Color.black.opacity(0.82), Color.black],
                                startPoint: .top,
                                endPoint: .bottom
                            )
                            .allowsHitTesting(false)
                        )
                    }
                }
                .zIndex(10)
            }
        }
        .animation(.easeOut(duration: 0.14), value: isDraggingToDismiss)
        .sheet(isPresented: $showForwardSheet) {
            forwardTargetSheet
        }
    }

    private var moreDropdownMenu: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                RokBotHaptics.lightClick()
                showMoreMenu = false
                if activeImage != nil {
                    showForwardSheet = true
                }
            } label: {
                HStack(spacing: 12) {
                    Image(systemName: "arrowshape.turn.up.right")
                        .font(.system(size: 15, weight: .medium))
                        .frame(width: 20)
                    Text(L10n.t("转发", "Forward"))
                        .font(.system(size: 16, weight: .regular))
                    Spacer()
                }
                .foregroundStyle(Color(rokHex: "#141414"))
                .padding(.horizontal, 16)
                .frame(height: 48)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            Divider().opacity(0.35)

            if let currentImg = activeImage, let activeItem {
                ShareLink(
                    item: Image(uiImage: currentImg),
                    preview: SharePreview(activeItem.displayName, image: Image(uiImage: currentImg))
                ) {
                    HStack(spacing: 12) {
                        Image(systemName: "square.and.arrow.up")
                            .font(.system(size: 15, weight: .medium))
                            .frame(width: 20)
                        Text(L10n.t("分享", "Share"))
                            .font(.system(size: 16, weight: .regular))
                        Spacer()
                    }
                    .foregroundStyle(Color(rokHex: "#141414"))
                    .padding(.horizontal, 16)
                    .frame(height: 48)
                    .contentShape(Rectangle())
                }
                .simultaneousGesture(TapGesture().onEnded {
                    showMoreMenu = false
                })

                Divider().opacity(0.35)
            }

            Button {
                RokBotHaptics.lightClick()
                showMoreMenu = false
                if let currentImg = activeImage {
                    saveImageToPhotoLibrary(currentImg)
                }
            } label: {
                HStack(spacing: 12) {
                    Image(systemName: "square.and.arrow.down")
                        .font(.system(size: 15, weight: .medium))
                        .frame(width: 20)
                    Text(L10n.t("保存", "Save"))
                        .font(.system(size: 16, weight: .regular))
                    Spacer()
                }
                .foregroundStyle(Color(rokHex: "#141414"))
                .padding(.horizontal, 16)
                .frame(height: 48)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .frame(width: 184)
        .background(Color.white)
        .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        .shadow(color: Color.black.opacity(0.32), radius: 18, y: 8)
    }

    private var forwardTargetSheet: some View {
        NavigationStack {
            List {
                ForEach(agents) { target in
                    Button {
                        showForwardSheet = false
                        if let activeItem, let img = activeImage {
                            onForwardImage(target, activeItem, img)
                        }
                    } label: {
                        HStack(spacing: 12) {
                            AgentAvatarView(
                                agent: target,
                                members: memberAvatars(target),
                                size: 40,
                                globalStyle: globalStyle,
                                http: http
                            )
                            VStack(alignment: .leading, spacing: 2) {
                                Text(target.name)
                                    .font(.system(size: 16, weight: .semibold))
                                    .foregroundStyle(.primary)
                                if !target.title.isEmpty {
                                    Text(target.title)
                                        .font(.system(size: 13))
                                        .foregroundStyle(.secondary)
                                        .lineLimit(1)
                                }
                            }
                        }
                        .padding(.vertical, 4)
                    }
                }
            }
            .navigationTitle(L10n.t("转发图片给…", "Forward image to…"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("取消", "Cancel")) {
                        showForwardSheet = false
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func submitReply(for item: LightboxImageItem) {
        let trimmed = replyText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        RokBotHaptics.confirm()
        replyText = ""
        replyFocused = false
        onSendReply(item, trimmed)
    }

    private func saveImageToPhotoLibrary(_ img: UIImage) {
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else {
                DispatchQueue.main.async { onSaveStatus(false) }
                return
            }
            PHPhotoLibrary.shared().performChanges({
                PHAssetChangeRequest.creationRequestForAsset(from: img)
            }) { success, _ in
                DispatchQueue.main.async { onSaveStatus(success) }
            }
        }
    }
}

private struct LightboxZoomablePage: View {
    let item: LightboxImageItem
    let image: UIImage?
    let agentId: String
    let http: RokBotHTTPClient
    let dismissDragY: CGFloat
    let onLoaded: (UIImage) -> Void
    let onZoomChanged: (Bool) -> Void
    let onSingleTap: () -> Void
    let onDismissDragChanged: (CGFloat) -> Void
    let onDismissDragEnded: (CGFloat, CGFloat) -> Void

    @State private var scale: CGFloat = 1.0
    @State private var steadyScale: CGFloat = 1.0
    @State private var offset: CGSize = .zero
    @State private var steadyOffset: CGSize = .zero
    @State private var dragAxis: LightboxDragAxis? = nil

    private enum LightboxDragAxis {
        case vertical
        case horizontal
    }

    var body: some View {
        ZStack {
            if let image {
                let isZoomed = scale > 1.02
                let dismissFraction = isZoomed ? 0.0 : min(1.0, abs(dismissDragY) / 260.0)
                let dismissScale = 1.0 - 0.16 * dismissFraction
                let cornerRadius: CGFloat = isZoomed ? 0 : (16.0 + 8.0 * dismissFraction)

                let imageView = Image(uiImage: image)
                    .resizable()
                    .scaledToFit()
                    .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
                    .scaleEffect(scale * dismissScale)
                    .offset(x: isZoomed ? offset.width : 0, y: isZoomed ? offset.height : dismissDragY)
                    .gesture(
                        MagnificationGesture()
                            .onChanged { value in
                                scale = min(max(steadyScale * value, 1.0), 5.0)
                                onZoomChanged(scale > 1.02)
                            }
                            .onEnded { _ in
                                if scale <= 1.02 {
                                    withAnimation(.spring(response: 0.25)) {
                                        scale = 1.0
                                        steadyScale = 1.0
                                        offset = .zero
                                        steadyOffset = .zero
                                    }
                                    onZoomChanged(false)
                                } else {
                                    steadyScale = scale
                                    onZoomChanged(true)
                                }
                            }
                    )
                    .onTapGesture(count: 2) {
                        withAnimation(.spring(response: 0.25)) {
                            if scale > 1.05 {
                                scale = 1.0
                                steadyScale = 1.0
                                offset = .zero
                                steadyOffset = .zero
                                onZoomChanged(false)
                            } else {
                                scale = 2.5
                                steadyScale = 2.5
                                onZoomChanged(true)
                            }
                        }
                    }
                    .onTapGesture(count: 1) {
                        onSingleTap()
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)

                if isZoomed {
                    imageView.simultaneousGesture(
                        DragGesture()
                            .onChanged { value in
                                offset = CGSize(
                                    width: steadyOffset.width + value.translation.width,
                                    height: steadyOffset.height + value.translation.height
                                )
                            }
                            .onEnded { _ in
                                steadyOffset = offset
                            }
                    )
                } else {
                    imageView
                }
            } else {
                ProgressView()
                    .tint(.white)
            }
        }
        .contentShape(Rectangle())
        .simultaneousGesture(
            DragGesture(minimumDistance: 12, coordinateSpace: .global)
                .onChanged { value in
                    guard scale <= 1.02 else { return }
                    if dragAxis == nil {
                        if abs(value.translation.height) > abs(value.translation.width) * 1.2 {
                            dragAxis = .vertical
                        } else {
                            dragAxis = .horizontal
                            return
                        }
                    }
                    guard dragAxis == .vertical else { return }
                    onDismissDragChanged(value.translation.height)
                }
                .onEnded { value in
                    let wasVertical = dragAxis == .vertical
                    dragAxis = nil
                    guard wasVertical, scale <= 1.02 else { return }
                    onDismissDragEnded(value.translation.height, value.predictedEndTranslation.height)
                }
        )
        .task(id: item.id) {
            if image != nil { return }
            if let decoded = await loadLightboxAttachmentImage(att: item.attachment, agentId: agentId, http: http) {
                onLoaded(decoded)
            }
        }
    }
}

private struct LightboxThumbnailCell: View {
    let item: LightboxImageItem
    let image: UIImage?
    let isSelected: Bool
    let agentId: String
    let http: RokBotHTTPClient
    let onLoaded: (UIImage) -> Void

    var body: some View {
        ZStack {
            if let image {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFill()
                    .frame(width: 48, height: 48)
                    .clipped()
            } else {
                Color.white.opacity(0.14)
                    .overlay(ProgressView().scaleEffect(0.6).tint(.white))
            }
        }
        .frame(width: 48, height: 48)
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .stroke(isSelected ? Color.white : Color.white.opacity(0.22), lineWidth: isSelected ? 2 : 1)
        )
        .task(id: item.id) {
            if image != nil { return }
            if let decoded = await loadLightboxAttachmentImage(att: item.attachment, agentId: agentId, http: http) {
                onLoaded(decoded)
            }
        }
    }
}

private func loadLightboxAttachmentImage(
    att: AttachmentRef,
    agentId: String,
    http: RokBotHTTPClient
) async -> UIImage? {
    if let urlStr = att.dataUrl, let img = DataURLImageDecoder.decode(urlStr) {
        return img
    }
    if let path = att.path, let dataUrl = try? await http.readAttachmentImage(path: path),
       let img = DataURLImageDecoder.decode(dataUrl) {
        return img
    }
    if let spec = await resolveAttachmentStreamRequest(att: att, agentId: agentId, http: http) {
        var req = URLRequest(url: spec.url)
        spec.headers.forEach { req.setValue($1, forHTTPHeaderField: $0) }
        if let (data, _) = try? await URLSession.shared.data(for: req),
           let img = UIImage(data: data) {
            return img
        }
    }
    return nil
}

private struct AttachmentBubbleList: View {
    let attachments: [AttachmentRef]
    let agentId: String
    let isUser: Bool
    let http: RokBotHTTPClient
    let palette: RokBotPalette
    private var p: RokBotPalette { palette }
    var fallbackTranscript: String? = nil
    var onLongPress: (() -> Void)? = nil
    let onOpenImage: (AttachmentRef, UIImage) -> Void

    var body: some View {
        VStack(alignment: isUser ? .trailing : .leading, spacing: 6) {
            ForEach(attachments) { att in
                let kind = attachmentKindResolved(att)
                if kind == "image" {
                    RemoteAttachmentImage(att: att, agentId: agentId, http: http, palette: p) { img in
                        onOpenImage(att, img)
                    }
                } else if kind == "video" {
                    VideoAttachmentBubbleView(att: att, agentId: agentId, isUser: isUser, http: http, palette: p)
                } else if kind == "audio" {
                    AudioWaveformBubble(
                        att: att,
                        agentId: agentId,
                        isUser: isUser,
                        http: http,
                        palette: p,
                        fallbackTranscript: fallbackTranscript,
                        onLongPress: onLongPress
                    )
                } else {
                    ClickableFileAttachmentBubbleView(att: att, agentId: agentId, isUser: isUser, http: http, palette: p)
                }
            }
        }
    }
}

@MainActor
private final class VideoThumbnailCache {
    static let shared = VideoThumbnailCache()
    private let cache = NSCache<NSString, UIImage>()

    func image(for key: String) -> UIImage? {
        cache.object(forKey: key as NSString)
    }

    func setImage(_ image: UIImage, for key: String) {
        cache.setObject(image, forKey: key as NSString)
    }
}

private func generateVideoPosterThumbnail(url: URL, headers: [String: String]) async -> UIImage? {
    let options: [String: Any] = headers.isEmpty ? [:] : ["AVURLAssetHTTPHeaderFieldsKey": headers]
    let asset = AVURLAsset(url: url, options: options)
    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.maximumSize = CGSize(width: 640, height: 640)
    generator.requestedTimeToleranceBefore = .zero
    generator.requestedTimeToleranceAfter = CMTime(seconds: 1.5, preferredTimescale: 600)

    for time in [CMTime(seconds: 0.1, preferredTimescale: 600), CMTime.zero] {
        if Task.isCancelled { return nil }
        if let result = try? await generator.image(at: time) {
            return UIImage(cgImage: result.image)
        }
    }
    return nil
}

private struct VideoAttachmentBubbleView: View {
    let att: AttachmentRef
    let agentId: String
    let isUser: Bool
    let http: RokBotHTTPClient
    let palette: RokBotPalette

    @State private var player: AVPlayer?
    @State private var thumbnail: UIImage?
    @State private var showFullscreen = false

    private var cacheKey: String {
        "\(agentId)|\(att.path ?? att.id)|\(att.name)"
    }

    var body: some View {
        VStack(spacing: 0) {
            if let player {
                ZStack(alignment: .topTrailing) {
                    VideoPlayer(player: player)
                        .frame(width: 256, height: 180)
                    Button {
                        showFullscreen = true
                    } label: {
                        Image(systemName: "arrow.up.left.and.arrow.down.right")
                            .font(.system(size: 12, weight: .bold))
                            .foregroundStyle(.white)
                            .padding(8)
                            .background(Color.black.opacity(0.55))
                            .clipShape(Circle())
                    }
                    .padding(8)
                }
            } else {
                Button {
                    Task {
                        if let spec = await resolveAttachmentStreamRequest(att: att, agentId: agentId, http: http) {
                            let p = makeStreamingAVPlayer(url: spec.url, headers: spec.headers)
                            player = p
                            p.play()
                        }
                    }
                } label: {
                    ZStack {
                        palette.bgSurface2
                        if let thumbnail {
                            Image(uiImage: thumbnail)
                                .resizable()
                                .scaledToFill()
                                .frame(width: 256, height: 156)
                                .clipped()
                        } else {
                            Color.black.opacity(0.72)
                        }

                        Circle()
                            .fill(.ultraThinMaterial)
                            .frame(width: 52, height: 52)
                            .overlay(Circle().stroke(Color.white.opacity(0.35), lineWidth: 1))
                            .overlay(
                                Image(systemName: "play.fill")
                                    .font(.system(size: 20, weight: .semibold))
                                    .foregroundStyle(.white)
                                    .offset(x: 1.5)
                            )
                            .shadow(color: Color.black.opacity(0.28), radius: 8, y: 2)

                        VStack {
                            Spacer()
                            HStack {
                                Text(att.name)
                                    .font(.system(size: 11.5, weight: .medium))
                                    .foregroundStyle(.white.opacity(0.92))
                                    .lineLimit(1)
                                    .shadow(color: Color.black.opacity(0.55), radius: 3, y: 1)
                                Spacer(minLength: 0)
                            }
                            .padding(.horizontal, 10)
                            .padding(.vertical, 8)
                            .background(
                                LinearGradient(
                                    colors: [Color.clear, Color.black.opacity(0.65)],
                                    startPoint: .top,
                                    endPoint: .bottom
                                )
                            )
                        }
                    }
                    .frame(width: 256, height: 156)
                }
                .buttonStyle(.plain)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(palette.border, lineWidth: 1))
        .task(id: cacheKey) {
            if let cached = VideoThumbnailCache.shared.image(for: cacheKey) {
                thumbnail = cached
                return
            }
            guard let spec = await resolveAttachmentStreamRequest(att: att, agentId: agentId, http: http) else {
                return
            }
            if let generated = await generateVideoPosterThumbnail(url: spec.url, headers: spec.headers) {
                VideoThumbnailCache.shared.setImage(generated, for: cacheKey)
                thumbnail = generated
            }
        }
        .onDisappear { player?.pause() }
        .fullScreenCover(isPresented: $showFullscreen) {
            if let player {
                ZStack(alignment: .topTrailing) {
                    VideoPlayer(player: player)
                        .ignoresSafeArea()
                    Button {
                        showFullscreen = false
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 16, weight: .bold))
                            .foregroundStyle(.white)
                            .frame(width: 40, height: 40)
                            .background(Color.black.opacity(0.55))
                            .clipShape(Circle())
                    }
                    .padding(16)
                }
            }
        }
    }
}

private struct ClickableFileAttachmentBubbleView: View {
    let att: AttachmentRef
    let agentId: String
    let isUser: Bool
    let http: RokBotHTTPClient
    let palette: RokBotPalette

    @State private var loading = false
    @State private var previewURL: URL?

    private var fileSubtitle: String {
        let ext = (att.name as NSString).pathExtension.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        var parts: [String] = []
        if !ext.isEmpty {
            parts.append(ext)
        }
        if let sz = att.sizeBytes, sz > 0 {
            parts.append(ByteCountFormatter.string(fromByteCount: Int64(sz), countStyle: .file))
        }
        return parts.joined(separator: " · ")
    }

    var body: some View {
        Button {
            Task { await openPreview() }
        } label: {
            HStack(spacing: 10) {
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .fill(palette.blueAccent.opacity(0.12))
                    .frame(width: 34, height: 34)
                    .overlay(
                        Image(systemName: "doc.fill")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(palette.blueAccent)
                    )

                VStack(alignment: .leading, spacing: 2) {
                    Text(att.name)
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(palette.textPrimary)
                        .lineLimit(1)
                    if !fileSubtitle.isEmpty {
                        Text(fileSubtitle)
                            .font(.system(size: 11, design: .monospaced))
                            .foregroundStyle(palette.textSecondary)
                            .lineLimit(1)
                    }
                }

                if loading {
                    ProgressView()
                        .scaleEffect(0.75)
                } else {
                    Image(systemName: "arrow.up.forward.square")
                        .font(.system(size: 14))
                        .foregroundStyle(palette.textSecondary)
                }
            }
            .padding(9)
            .frame(maxWidth: 276, alignment: .leading)
            .background(palette.bgCard)
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(palette.border, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .sheet(isPresented: Binding(get: { previewURL != nil }, set: { if !$0 { previewURL = nil } })) {
            if let previewURL {
                QuickLookPreviewSheet(url: previewURL)
            }
        }
    }

    private func openPreview() async {
        guard !loading else { return }
        loading = true
        defer { loading = false }
        let safeName = att.name.replacingOccurrences(of: "/", with: "_")
        let dest = FileManager.default.temporaryDirectory.appendingPathComponent("ql_\(abs((att.path ?? safeName).hashValue))_\(safeName)")
        if FileManager.default.fileExists(atPath: dest.path) {
            previewURL = dest
            return
        }
        if let spec = await resolveAttachmentStreamRequest(att: att, agentId: agentId, http: http, download: true) {
            var req = URLRequest(url: spec.url)
            spec.headers.forEach { req.setValue($1, forHTTPHeaderField: $0) }
            if let (data, resp) = try? await URLSession.shared.data(for: req),
               let httpResp = resp as? HTTPURLResponse,
               (200...299).contains(httpResp.statusCode) {
                try? data.write(to: dest)
                previewURL = dest
            }
        }
    }
}

private struct QuickLookPreviewSheet: UIViewControllerRepresentable {
    let url: URL

    func makeCoordinator() -> Coordinator { Coordinator(url: url) }

    func makeUIViewController(context: Context) -> UINavigationController {
        let ql = QLPreviewController()
        ql.dataSource = context.coordinator
        return UINavigationController(rootViewController: ql)
    }

    func updateUIViewController(_ uiViewController: UINavigationController, context: Context) {}

    final class Coordinator: NSObject, QLPreviewControllerDataSource {
        let url: URL
        init(url: URL) { self.url = url }
        func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }
        func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> any QLPreviewItem {
            url as NSURL
        }
    }
}

private struct RemoteAttachmentImage: View {
    let att: AttachmentRef
    let agentId: String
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
                return
            }
            if let spec = await resolveAttachmentStreamRequest(att: att, agentId: agentId, http: http) {
                var req = URLRequest(url: spec.url)
                spec.headers.forEach { req.setValue($1, forHTTPHeaderField: $0) }
                if let (data, _) = try? await URLSession.shared.data(for: req),
                   let img = UIImage(data: data) {
                    image = img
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
