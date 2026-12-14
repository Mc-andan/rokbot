import RokBotCore
import SwiftUI
import UIKit

struct HomeView: View {
    @Bindable var session: AppSessionViewModel
    let onOpenAgent: (String) -> Void

    @Environment(\.colorScheme) private var scheme
    @State private var showNewSheet: Bool = false
    @State private var showNewBotForm: Bool = false
    @State private var showNewGroupForm: Bool = false
    @State private var showNewSectionForm: Bool = false
    @State private var newSectionPreselectedIds: [String] = []
    @State private var editingBotsSection: SidebarSection?
    @State private var renamingSection: SidebarSection?
    @State private var renameSectionText: String = ""
    @State private var deletingSection: SidebarSection?
    @State private var renamingAgent: AgentSummary?
    @State private var renameAgentText: String = ""
    @State private var showNotificationsSheet: Bool = false
    @State private var showAccountSwitcherSheet: Bool = false
    @State private var showHiddenBotsSheet: Bool = false
    @State private var showFailuresSheet: Bool = false
    @State private var showRePairSheet: Bool = false
    @State private var deleteCandidate: AgentSummary?
    @State private var openSwipeAgentId: String? = nil
    @State private var avatarPressed: Bool = false
    @State private var pulseActive: Bool = false
    @State private var failedOutboxCount: Int = 0

    // Full-screen in-place crossfade Search state (1:1 r7-android-search.png)
    @State private var isSearchActive: Bool = false
    @State private var searchQuery: String = ""
    @State private var searchFilter: HomeSearchFilter = .all

    private var visibleAgents: [AgentSummary] {
        session.home.agents.filter { !$0.isHiddenFromSidebar }
    }

    private var hiddenAgents: [AgentSummary] {
        session.home.agents.filter { $0.isHiddenFromSidebar }
    }

    private var unreadBadgeCount: Int {
        visibleAgents.filter { HomeArrangement.matchesUnreadFilter($0, filter: .unread) }.count
    }

    private var attentionBadgeCount: Int {
        visibleAgents.filter { HomeArrangement.matchesUnreadFilter($0, filter: .attention) }.count
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let home = session.home

        ZStack(alignment: .bottom) {
            // MARK: Main Home Content
            VStack(spacing: 0) {
                topBar(home: home, palette: p)

                // Unread / Needs attention filter bar (shown only when filtered or urgent attention alerts exist)
                if !visibleAgents.isEmpty && (home.unreadFilter != .all || attentionBadgeCount > 0) {
                    UnreadFilterBar(
                        activeFilter: home.unreadFilter,
                        unreadCount: unreadBadgeCount,
                        attentionCount: attentionBadgeCount
                    ) { next in
                        RokBotHaptics.tick()
                        withAnimation(.easeInOut(duration: RokBotMotion.durFast)) {
                            home.setUnreadFilter(next)
                        }
                    }
                }

                // Status Banners (UX_SPEC §3.5)
                bannersView(palette: p)

                // Main Roster List
                if home.flatAgents.isEmpty {
                    emptyStateView(palette: p)
                } else {
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 0) {
                            if home.isGroupedArrangement {
                                ForEach(home.groups) { group in
                                    let collapsed = home.collapseState.isCollapsed(group.key, rowCount: group.agents.count)
                                    sectionHeader(group: group, collapsed: collapsed, palette: p)

                                    if !collapsed {
                                        ForEach(group.agents) { agent in
                                            agentRow(agent: agent, groupKey: group.key, home: home, palette: p)
                                        }
                                    }
                                }
                            } else {
                                let sections = home.officialSections
                                let hasNamedSections = sections.contains { sec in
                                    if case .other = sec.kind { return false }
                                    return true
                                }
                                ForEach(sections) { section in
                                    if !hasNamedSections, case .other = section.kind {
                                        // Clean flat list when user has no pins and no custom sections (1:1 r7-android-home-grouped.png)
                                        ForEach(section.agents) { agent in
                                            agentRow(agent: agent, groupKey: HomeArrangement.groupFor(agent), home: home, palette: p)
                                        }
                                    } else {
                                        let collapsed = home.isSectionCollapsed(section.id)
                                        officialSectionHeader(section: section, collapsed: collapsed, palette: p)

                                        if !collapsed {
                                            if section.agents.isEmpty {
                                                Text(L10n.t("暂无 Bot，长按 Bot 可移入此分组", "No Bots yet — long-press a Bot to move here"))
                                                    .font(.system(size: 13))
                                                    .foregroundStyle(p.textMuted)
                                                    .padding(.horizontal, 16)
                                                    .padding(.vertical, 10)
                                            } else {
                                                ForEach(section.agents) { agent in
                                                    agentRow(agent: agent, groupKey: HomeArrangement.groupFor(agent), home: home, palette: p)
                                                }
                                            }
                                        }
                                    }
                                }
                            }

                            // Hidden Bots Section at bottom of list
                            if !hiddenAgents.isEmpty {
                                HiddenBotsSection(count: hiddenAgents.count) {
                                    RokBotHaptics.tick()
                                    showHiddenBotsSheet = true
                                }
                            }

                            Spacer().frame(height: 88)
                        }
                        .animation(.easeInOut(duration: RokBotMotion.durBase), value: home.listArrangement)
                    }
                    .refreshable {
                        withAnimation(RokBotMotion.swipe) {
                            openSwipeAgentId = nil
                        }
                        await session.refreshAll()
                        await refreshFailedOutboxCount()
                        RokBotHaptics.confirm()
                    }
                }
            }
            .opacity(isSearchActive ? 0 : 1)
            .allowsHitTesting(!isSearchActive)

            // Bottom Floating Bar (Connectors + Search Pill) over subtle scroll fade
            if !isSearchActive {
                ZStack(alignment: .bottom) {
                    LinearGradient(
                        colors: [p.bgPaper.opacity(0), p.bgPaper.opacity(0.86), p.bgPaper],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                    .frame(height: 84)
                    .allowsHitTesting(false)

                    HStack(spacing: 12) {
                        Button {
                            RokBotHaptics.lightClick()
                            session.isConnectorsPresented = true
                        } label: {
                            ZStack(alignment: .topTrailing) {
                                Image(systemName: "square.grid.2x2")
                                    .font(.system(size: 18, weight: .semibold))
                                    .foregroundStyle(p.textPrimary)
                                Image(systemName: "plus.circle.fill")
                                    .font(.system(size: 10, weight: .bold))
                                    .foregroundStyle(p.blueAccent)
                                    .background(p.bgCard.clipShape(Circle()))
                                    .offset(x: 5, y: -4)
                            }
                            .frame(width: 48, height: 48)
                            .background(p.bgCard)
                            .clipShape(Circle())
                            .overlay(Circle().stroke(p.border, lineWidth: RokBotSize.border))
                            .shadow(color: p.shadowAmbient, radius: 6, y: 2)
                        }
                        .buttonStyle(RokBotTactileButtonStyle())
                        .contextMenu {
                            Button {
                                session.isConnectorsPresented = true
                            } label: {
                                Label(L10n.t("连接应用与 MCP", "Connectors & Apps"), systemImage: "square.grid.2x2")
                            }
                            Button {
                                session.isPluginsPresented = true
                            } label: {
                                Label(L10n.t("插件市场与扩展", "Plugins Marketplace"), systemImage: "puzzlepiece.extension")
                            }
                            Button {
                                showRePairSheet = true
                            } label: {
                                Label(L10n.t("添加或切换账号", "Add / Switch Account"), systemImage: "person.2")
                            }
                        }
                        .accessibilityLabel(L10n.t("连接应用与 MCP", "Connectors & Apps"))

                        Button {
                            RokBotHaptics.lightClick()
                            withAnimation(.spring(response: 0.28, dampingFraction: 0.86)) {
                                isSearchActive = true
                            }
                        } label: {
                            HStack(spacing: 8) {
                                Image(systemName: "magnifyingglass")
                                    .font(.system(size: 16, weight: .medium))
                                    .foregroundStyle(p.textSecondary)
                                Text(L10n.t("搜索", "Search"))
                                    .font(.system(size: RokBotType.inputSize))
                                    .foregroundStyle(p.textMuted)
                                Spacer()
                            }
                            .padding(.horizontal, 16)
                            .frame(height: 48)
                            .background(p.bgCard)
                            .clipShape(Capsule())
                            .overlay(Capsule().stroke(p.border, lineWidth: RokBotSize.border))
                            .shadow(color: p.shadowAmbient, radius: 6, y: 2)
                        }
                        .buttonStyle(RokBotTactileButtonStyle())
                        .accessibilityLabel(L10n.t("搜索", "Search"))
                    }
                    .padding(.horizontal, 16)
                    .padding(.bottom, 10)
                }
                .transition(.opacity)
            }

            // MARK: 1:1 Full-Screen Crossfade Search Overlay (`HomeSearchOverlay`)
            if isSearchActive {
                HomeSearchOverlay(
                    session: session,
                    query: $searchQuery,
                    filter: $searchFilter,
                    onClose: {
                        withAnimation(.spring(response: 0.26, dampingFraction: 0.88)) {
                            isSearchActive = false
                            searchQuery = ""
                            searchFilter = .all
                        }
                    },
                    onOpenAgent: { agentId in
                        isSearchActive = false
                        searchQuery = ""
                        searchFilter = .all
                        onOpenAgent(agentId)
                    },
                    onOpenMessageHit: { agentId, entryId in
                        isSearchActive = false
                        searchQuery = ""
                        searchFilter = .all
                        session.pendingJumpEntryId = entryId
                        session.home.pendingJumpEntryId = entryId
                        onOpenAgent(agentId)
                    }
                )
                .transition(.opacity)
                .zIndex(30)
            }
        }
        .background(p.bgPaper.ignoresSafeArea())
        .onAppear {
            withAnimation(.easeInOut(duration: 1.0).repeatForever(autoreverses: true)) {
                pulseActive = true
            }
            Task { await refreshFailedOutboxCount() }
        }
        .onChange(of: session.home.agents.count) { _, _ in
            Task { await refreshFailedOutboxCount() }
        }
        .sheet(isPresented: $showNewSheet) {
            NewActionSheet(
                onNewBot: {
                    showNewSheet = false
                    showNewBotForm = true
                },
                onNewGroup: {
                    showNewSheet = false
                    showNewGroupForm = true
                },
                onNewSection: {
                    showNewSheet = false
                    newSectionPreselectedIds = []
                    showNewSectionForm = true
                }
            )
            .presentationDetents([.height(330)])
            .presentationCornerRadius(RokBotRadius.sheet)
        }
        .sheet(isPresented: $showNewBotForm) {
            CreateBotSheet(home: home) { created in
                showNewBotForm = false
                onOpenAgent(created.id)
            }
        }
        .sheet(isPresented: $showNewGroupForm) {
            CreateGroupSheet(home: home, session: session) { created in
                showNewGroupForm = false
                onOpenAgent(created.id)
            }
        }
        .sheet(isPresented: $showNewSectionForm) {
            CreateSectionSheet(
                home: home,
                session: session,
                preselectedIds: newSectionPreselectedIds
            ) { sectionName in
                showNewSectionForm = false
                newSectionPreselectedIds = []
                session.showToast(L10n.t("已创建分组「\(sectionName)」", "Created section \"\(sectionName)\""))
            }
        }
        .sheet(item: $editingBotsSection) { sec in
            EditSectionBotsSheet(
                section: sec,
                home: home,
                session: session
            ) {
                editingBotsSection = nil
                session.showToast(L10n.t("分组 Bot 已更新", "Section updated"))
            }
        }
        .alert(
            L10n.t("重命名分组", "Rename Section"),
            isPresented: Binding(get: { renamingSection != nil }, set: { if !$0 { renamingSection = nil } })
        ) {
            TextField(L10n.t("分组名称（最多 32 字）", "Section name (max 32 chars)"), text: $renameSectionText)
            Button(L10n.t("保存", "Save")) {
                if let sec = renamingSection {
                    let nextName = SidebarSection.normalizeTitle(renameSectionText)
                    renamingSection = nil
                    if !nextName.isEmpty {
                        Task {
                            try? await home.renameSidebarSection(id: sec.id, name: nextName)
                            session.showToast(L10n.t("分组已重命名", "Section renamed"))
                        }
                    }
                }
            }
            Button(L10n.t("取消", "Cancel"), role: .cancel) { renamingSection = nil }
        }
        .alert(
            L10n.t("重命名 Bot", "Rename Bot"),
            isPresented: Binding(get: { renamingAgent != nil }, set: { if !$0 { renamingAgent = nil } })
        ) {
            TextField(L10n.t("名称", "Name"), text: $renameAgentText)
            Button(L10n.t("保存", "Save")) {
                if let target = renamingAgent {
                    let nextName = renameAgentText.trimmingCharacters(in: .whitespacesAndNewlines)
                    renamingAgent = nil
                    if !nextName.isEmpty {
                        Task {
                            do {
                                if let updated = try await session.http.updateAgent(
                                    id: target.id,
                                    name: nextName,
                                    title: nil,
                                    description: nil
                                ) {
                                    home.upsertAgent(updated)
                                } else {
                                    var copy = target
                                    copy.name = nextName
                                    home.upsertAgent(copy)
                                }
                                session.showToast(L10n.t("已重命名", "Renamed"))
                            } catch {
                                session.showToast(error.localizedDescription)
                            }
                        }
                    }
                }
            }
            Button(L10n.t("取消", "Cancel"), role: .cancel) { renamingAgent = nil }
        }
        .confirmationDialog(
            L10n.t("删除分组？", "Delete Section?"),
            isPresented: Binding(get: { deletingSection != nil }, set: { if !$0 { deletingSection = nil } }),
            titleVisibility: .visible
        ) {
            Button(L10n.t("删除分组", "Delete Section"), role: .destructive) {
                if let sec = deletingSection {
                    deletingSection = nil
                    Task {
                        try? await home.deleteSidebarSection(id: sec.id)
                        session.showToast(L10n.t("已删除分组，Bot 已移回其他 Bot", "Section deleted; Bots moved to Other Bots"))
                    }
                }
            }
            Button(L10n.t("取消", "Cancel"), role: .cancel) { deletingSection = nil }
        } message: {
            Text(L10n.t("仅删除分组，其中的 Bot 不会被删除。", "Only removes the section. Bots inside will stay in Other Bots."))
        }
        .sheet(isPresented: $showNotificationsSheet) {
            NotificationsCenterSheet(session: session) { agentId in
                showNotificationsSheet = false
                onOpenAgent(agentId)
            }
        }
        .sheet(isPresented: $showAccountSwitcherSheet) {
            AccountSwitcherSheet(
                session: session,
                onOpenSettings: {
                    showAccountSwitcherSheet = false
                    session.isSettingsPresented = true
                },
                onAddAccount: {
                    showAccountSwitcherSheet = false
                    showRePairSheet = true
                }
            )
            .presentationDetents([.medium, .large])
            .presentationCornerRadius(RokBotRadius.sheet)
        }
        .sheet(isPresented: $showHiddenBotsSheet) {
            HiddenBotsSheet(
                hiddenAgents: hiddenAgents,
                session: session,
                onOpenAgent: { agentId in
                    showHiddenBotsSheet = false
                    onOpenAgent(agentId)
                },
                onUnhide: { agent in
                    Task {
                        do {
                            try await session.http.setAgentHiddenFromSidebar(id: agent.id, hidden: false)
                            var updated = agent
                            updated.isHiddenFromSidebar = false
                            home.upsertAgent(updated)
                            session.showToast(L10n.t("已恢复显示 \(agent.name)", "Unhid \(agent.name)"))
                        } catch {
                            session.showToast(error.localizedDescription)
                        }
                    }
                }
            )
            .presentationDetents([.medium, .large])
            .presentationCornerRadius(RokBotRadius.sheet)
        }
        .sheet(isPresented: $showFailuresSheet, onDismiss: {
            Task { await refreshFailedOutboxCount() }
        }) {
            FailedSendsSheet(session: session) { agentId in
                showFailuresSheet = false
                onOpenAgent(agentId)
            }
            .presentationDetents([.medium, .large])
            .presentationCornerRadius(RokBotRadius.sheet)
        }
        .sheet(isPresented: $showRePairSheet) {
            PairingView(session: session, isModal: true, startInLoginForm: true) {
                showRePairSheet = false
            }
        }
        .confirmationDialog(
            L10n.t("删除 Bot？", "Delete Bot?"),
            isPresented: Binding(get: { deleteCandidate != nil }, set: { if !$0 { deleteCandidate = nil } }),
            titleVisibility: .visible
        ) {
            Button(L10n.t("删除", "Delete"), role: .destructive) {
                if let target = deleteCandidate {
                    deleteCandidate = nil
                    Task { try? await home.deleteAgent(target.id) }
                }
            }
            Button(L10n.t("取消", "Cancel"), role: .cancel) {
                deleteCandidate = nil
            }
        } message: {
            Text(L10n.t("删除后将清除该对话。", "This removes the Bot and its conversation."))
        }
    }

    // MARK: - Top Bar

    private func topBar(home: HomeViewModel, palette p: RokBotPalette) -> some View {
        HStack(spacing: 8) {
            // Crisp 40pt User Avatar: tap -> Account Switcher Sheet, long-press -> Settings
            UserProfileAvatarView(
                name: session.profileDisplayName ?? session.hostProfile?.user?.displayName ?? "R",
                dataUrl: session.profileAvatarDataUrl,
                size: RokBotSize.circleButton - 4
            )
            .padding(2)
            .background(p.bgCard)
            .clipShape(Circle())
            .overlay(Circle().stroke(p.border, lineWidth: RokBotSize.border))
            .shadow(color: p.shadowAmbient, radius: 4, y: 2)
            .scaleEffect(avatarPressed ? 0.95 : 1.0)
            .animation(RokBotMotion.tactile, value: avatarPressed)
            .frame(minWidth: RokBotSize.minTouchTarget, minHeight: RokBotSize.minTouchTarget)
            .contentShape(Circle())
            .onTapGesture {
                RokBotHaptics.lightClick()
                showAccountSwitcherSheet = true
            }
            .onLongPressGesture(minimumDuration: 0.45, perform: {
                RokBotHaptics.heavyClick()
                session.isSettingsPresented = true
            }, onPressingChanged: { pressing in
                avatarPressed = pressing
            })
            .accessibilityElement()
            .accessibilityLabel(L10n.t("切换账号与设置", "Switch account and settings"))
            .accessibilityHint(L10n.t("轻点切换账号，长按打开设置", "Tap to switch account, long press for Settings"))
            .accessibilityAddTraits(.isButton)

            Spacer(minLength: 4)

            if failedOutboxCount > 0 {
                FailuresButton(count: failedOutboxCount) {
                    RokBotHaptics.lightClick()
                    showFailuresSheet = true
                }
            }

            NotificationBellButton(
                isGrouped: home.isGroupedArrangement,
                hasUnreadNotifications: session.hasUnreadNotification,
                unreadCount: session.unreadNotificationCount,
                onTap: {
                    let next = home.toggleListArrangement()
                    session.showToast(
                        next == HomeListArrangement.lastMessage.rawValue
                            ? L10n.t("会话列表：待处理 → 进行中 → 未读 → 已读，按最后消息排序", "Chats: needs attention → in progress → unread → read, by last message")
                            : L10n.t("会话列表：默认 BOT 分组", "Chats: default BOT grouping")
                    )
                },
                onLongPress: {
                    Task { await session.openNotifications() }
                    showNotificationsSheet = true
                }
            )

            CircleIconButton(
                systemName: "plus",
                accessibilityLabel: L10n.t("新建", "New")
            ) {
                showNewSheet = true
            }
        }
        .padding(.horizontal, RokBotPad.headerHorizontal)
        .padding(.vertical, RokBotPad.headerVertical)
    }

    private func refreshFailedOutboxCount() async {
        guard let hostId = session.hostProfile?.hostId, !hostId.isEmpty else {
            failedOutboxCount = 0
            return
        }
        let items = await session.store.loadOutbox(hostId: hostId)
        failedOutboxCount = items.count
    }

    private var resolvedTimeZone: TimeZone {
        if session.home.settings.userTimeZoneOverride,
           let id = session.home.settings.userTimeZone,
           let tz = TimeZone(identifier: id) {
            return tz
        }
        return .current
    }

    @ViewBuilder
    private func bannersView(palette p: RokBotPalette) -> some View {
        VStack(spacing: 6) {
            if session.connectionState != .connected || session.isSnapshotStale {
                HStack {
                    Image(systemName: "wifi.slash")
                        .font(.system(size: 13))
                    Text(L10n.t("未连接到 Host", "Not connected"))
                        .font(.system(size: 13, weight: .medium))
                    Spacer()
                    Button(L10n.t("重试", "Retry")) {
                        session.reconnectNow()
                    }
                    .font(.system(size: 13, weight: .bold))
                }
                .foregroundStyle(p.warning)
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .background(p.warning.opacity(0.12))
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .padding(.horizontal, 16)
            }

            if session.needsModel {
                HStack {
                    Image(systemName: "cpu")
                    Text(L10n.t("尚未配置模型", "Model not configured"))
                        .font(.system(size: 13, weight: .medium))
                    Spacer()
                    Button(L10n.t("去配置", "Configure")) {
                        session.settingsDeepLinkAnchor = "model"
                        session.isSettingsPresented = true
                    }
                    .font(.system(size: 13, weight: .bold))
                }
                .foregroundStyle(p.blueAccent)
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .background(p.blueAccent.opacity(0.1))
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .padding(.horizontal, 16)
            }

            if let diskWarn = session.diskPressureWarning {
                HStack {
                    Image(systemName: "externaldrive.badge.exclamationmark")
                    Text(diskWarn)
                        .font(.system(size: 13, weight: .medium))
                    Spacer()
                }
                .foregroundStyle(p.danger)
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .background(p.danger.opacity(0.1))
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .padding(.horizontal, 16)
            }
        }
    }

    private func agentRow(agent: AgentSummary, groupKey: HomeGroupKey, home: HomeViewModel, palette p: RokBotPalette) -> some View {
        let pinned = home.isPinned(agent.id)
        return AgentSwipeRow(
            agent: agent,
            isPinned: pinned,
            openSwipeAgentId: $openSwipeAgentId,
            onOpen: { onOpenAgent(agent.id) },
            onTogglePin: {
                Task { try? await home.togglePin(agent.id) }
            },
            onToggleRead: {
                Task { try? await home.toggleReadState(agent) }
            },
            onDelete: {
                deleteCandidate = agent
            }
        ) {
            AgentListRow(
                agent: agent,
                groupKey: groupKey,
                members: home.memberAvatars(for: agent),
                draft: home.draftsByAgentId[agent.id],
                isPinned: pinned,
                isOffline: session.connectionState != .connected || session.isSnapshotStale,
                pulseActive: pulseActive,
                globalStyle: session.globalAvatarStyle,
                timeZone: resolvedTimeZone,
                http: session.http
            )
        } contextMenuContent: {
            rowMenu(agent: agent, isPinned: pinned)
        }
    }

    private func sectionHeader(group: HomeSectionGroup, collapsed: Bool, palette p: RokBotPalette) -> some View {
        Button {
            RokBotHaptics.tick()
            withAnimation(RokBotMotion.tactile) {
                session.home.toggleSection(group.key, rowCount: group.agents.count)
            }
        } label: {
            HStack(spacing: 6) {
                Text(collapsed ? "\(group.key.title) · \(group.agents.count)" : group.key.title)
                    .font(.system(size: 14.5, weight: .semibold))
                    .foregroundStyle(p.textSecondary)
                Image(systemName: "chevron.down")
                    .font(.system(size: 11.5, weight: .semibold))
                    .foregroundStyle(p.textMuted)
                    .rotationEffect(.degrees(collapsed ? -90 : 0))
                    .animation(RokBotMotion.tactile, value: collapsed)
                Spacer()
            }
            .padding(.horizontal, 16)
            .padding(.top, RokBotPad.sectionLabelTop)
            .padding(.bottom, RokBotPad.sectionLabelBottom)
            .contentShape(Rectangle())
        }
        .buttonStyle(RokBotRowPressStyle())
        .accessibilityValue(collapsed ? L10n.t("已折叠", "Collapsed") : L10n.t("已展开", "Expanded"))
    }

    /// Clean sentence-case custom section headers — ZERO folder icons anywhere!
    @ViewBuilder
    private func officialSectionHeader(section: HomeOfficialSection, collapsed: Bool, palette p: RokBotPalette) -> some View {
        let displayTitle = SidebarSection.normalizeTitle(section.title)
        let headerButton = Button {
            RokBotHaptics.tick()
            withAnimation(RokBotMotion.tactile) {
                session.home.toggleCollapsedSectionId(section.id)
            }
        } label: {
            HStack(spacing: 6) {
                if case .pinned = section.kind {
                    Image(systemName: "pin.fill")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(p.textMuted)
                }
                Text(displayTitle.isEmpty ? section.title : displayTitle)
                    .font(.system(size: 14.5, weight: .semibold))
                    .foregroundStyle(p.textSecondary)
                    .lineLimit(1)
                    .truncationMode(.tail)
                Text("\(section.agents.count)")
                    .font(.system(size: 11.5, weight: .medium, design: .rounded))
                    .foregroundStyle(p.textMuted)
                Image(systemName: "chevron.down")
                    .font(.system(size: 11.5, weight: .semibold))
                    .foregroundStyle(p.textMuted)
                    .rotationEffect(.degrees(collapsed ? -90 : 0))
                    .animation(RokBotMotion.tactile, value: collapsed)
                Spacer(minLength: 8)
            }
            .padding(.horizontal, 16)
            .padding(.top, RokBotPad.sectionLabelTop)
            .padding(.bottom, RokBotPad.sectionLabelBottom)
            .contentShape(Rectangle())
        }
        .buttonStyle(RokBotRowPressStyle())
        .accessibilityValue(collapsed ? L10n.t("已折叠", "Collapsed") : L10n.t("已展开", "Expanded"))

        if case .custom(let customSec) = section.kind {
            headerButton.contextMenu {
                if session.home.canMoveSectionUp(id: customSec.id) {
                    Button {
                        Task { try? await session.home.moveSidebarSectionUp(id: customSec.id) }
                    } label: {
                        Label(L10n.t("上移分组", "Move up"), systemImage: "arrow.up")
                    }
                }
                if session.home.canMoveSectionDown(id: customSec.id) {
                    Button {
                        Task { try? await session.home.moveSidebarSectionDown(id: customSec.id) }
                    } label: {
                        Label(L10n.t("下移分组", "Move down"), systemImage: "arrow.down")
                    }
                }
                Button {
                    renameSectionText = customSec.displayTitle
                    renamingSection = customSec
                } label: {
                    Label(L10n.t("重命名分组", "Rename"), systemImage: "pencil")
                }
                Button {
                    editingBotsSection = customSec
                } label: {
                    Label(L10n.t("管理分组 Bot", "Edit Bots"), systemImage: "checklist")
                }
                Divider()
                Button(role: .destructive) {
                    deletingSection = customSec
                } label: {
                    Label(L10n.t("删除分组", "Delete"), systemImage: "trash")
                }
            }
        } else {
            headerButton
        }
    }

    private func emptyStateView(palette p: RokBotPalette) -> some View {
        VStack(spacing: 14) {
            Spacer()
            if session.home.unreadFilter != .all && !visibleAgents.isEmpty {
                Image(systemName: session.home.unreadFilter == .attention ? "checkmark.circle" : "tray")
                    .font(.system(size: 44))
                    .foregroundStyle(p.textMuted)
                Text(
                    session.home.unreadFilter == .attention
                        ? L10n.t("没有待处理的对话", "Nothing needs attention")
                        : L10n.t("全部已读", "All caught up")
                )
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(p.textPrimary)
                Button {
                    RokBotHaptics.tick()
                    session.home.setUnreadFilter(.all)
                } label: {
                    Text(L10n.t("查看全部", "Show all"))
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(p.accentText)
                        .padding(.horizontal, 20)
                        .frame(height: 38)
                        .background(p.accent)
                        .clipShape(Capsule())
                }
                .buttonStyle(.plain)
            } else if visibleAgents.isEmpty && !hiddenAgents.isEmpty {
                Image(systemName: "eye.slash")
                    .font(.system(size: 44))
                    .foregroundStyle(p.textMuted)
                Text(L10n.t("所有 Bot 均已隐藏", "All Bots are hidden"))
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(p.textPrimary)
                Button {
                    RokBotHaptics.lightClick()
                    showHiddenBotsSheet = true
                } label: {
                    Text(L10n.t("查看已隐藏的 Bot (\(hiddenAgents.count))", "Show hidden Bots (\(hiddenAgents.count))"))
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(p.accentText)
                        .padding(.horizontal, 20)
                        .frame(height: 40)
                        .background(p.accent)
                        .clipShape(Capsule())
                }
                .buttonStyle(.plain)
            } else {
                Image(systemName: "bubble.left.and.bubble.right")
                    .font(.system(size: 48))
                    .foregroundStyle(p.textMuted)
                Text(L10n.t("还没有 Bot", "No Bots yet"))
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(p.textPrimary)
                Button {
                    showNewBotForm = true
                } label: {
                    Text(L10n.t("新建 Bot", "New Bot"))
                        .font(.system(size: 15, weight: .bold))
                        .foregroundStyle(p.accentText)
                        .padding(.horizontal, 24)
                        .frame(height: 44)
                        .background(p.accent)
                        .clipShape(Capsule())
                }
                .buttonStyle(.plain)
            }
            Spacer()
        }
        .frame(maxWidth: .infinity)
    }

    @ViewBuilder
    private func rowMenu(agent: AgentSummary, isPinned: Bool) -> some View {
        let currentSection = session.home.sectionForAgent(agent.id)
        let customSections = session.home.settings.sidebarSections

        Button {
            Task { try? await session.home.togglePin(agent.id) }
        } label: {
            Label(isPinned ? L10n.t("取消置顶", "Unpin") : L10n.t("置顶", "Pin"), systemImage: isPinned ? "pin.slash" : "pin")
        }

        Menu {
            ForEach(customSections) { sec in
                Button {
                    Task {
                        try? await session.home.moveAgent(agent.id, toSectionId: sec.id)
                        session.showToast(L10n.t("已移入「\(sec.displayTitle)」", "Moved to \"\(sec.displayTitle)\""))
                    }
                } label: {
                    if currentSection?.id == sec.id {
                        Label(sec.displayTitle, systemImage: "checkmark")
                    } else {
                        Text(sec.displayTitle)
                    }
                }
            }
            if currentSection != nil {
                Divider()
                Button {
                    Task {
                        try? await session.home.moveAgent(agent.id, toSectionId: nil)
                        session.showToast(L10n.t("已移至其他 Bot", "Moved to Other Bots"))
                    }
                } label: {
                    Label(L10n.t("移出分组（其他 Bot）", "Remove from Group"), systemImage: "minus.circle")
                }
            }
            Divider()
            Button {
                newSectionPreselectedIds = [agent.id]
                showNewSectionForm = true
            } label: {
                Label(L10n.t("新建分组…", "New Section…"), systemImage: "plus.circle")
            }
        } label: {
            Label(L10n.t("移入分组", "Move to Group"), systemImage: "rectangle.stack")
        }

        Button {
            renameAgentText = agent.name
            renamingAgent = agent
        } label: {
            Label(L10n.t("重命名", "Rename"), systemImage: "pencil")
        }

        Button {
            RokBotHaptics.lightClick()
            UIPasteboard.general.string = agent.id
            session.showToast(L10n.t("已复制 Bot ID", "Bot ID copied"))
        } label: {
            Label(L10n.t("复制 Bot ID", "Copy Bot ID"), systemImage: "doc.on.doc")
        }

        Button {
            Task { try? await session.home.toggleReadState(agent) }
        } label: {
            Label(
                agent.hasUnread ? L10n.t("标为已读", "Mark read") : L10n.t("标为未读", "Mark unread"),
                systemImage: agent.hasUnread ? "envelope.open" : "envelope.badge"
            )
        }
        Button {
            Task { try? await session.home.toggleNotifications(agent) }
        } label: {
            Label(
                agent.notifyOnUpdatesEnabled ? L10n.t("关闭通知", "Mute notifications") : L10n.t("开启通知", "Enable notifications"),
                systemImage: agent.notifyOnUpdatesEnabled ? "bell.slash" : "bell"
            )
        }
        Button {
            Task {
                try? await session.home.hideAgent(agent.id)
                session.showToast(L10n.t("已隐藏，可在列表底部恢复", "Hidden — restore from Hidden Bots"))
            }
        } label: {
            Label(L10n.t("隐藏", "Hide"), systemImage: "eye.slash")
        }
        Button(role: .destructive) {
            deleteCandidate = agent
        } label: {
            Label(L10n.t("删除", "Delete"), systemImage: "trash")
        }
    }
}

// MARK: - Unread / Attention Filter Bar & Failures / Hidden Controls

private struct UnreadFilterBar: View {
    let activeFilter: HomeUnreadFilter
    let unreadCount: Int
    let attentionCount: Int
    let onSelect: (HomeUnreadFilter) -> Void

    @Environment(\.colorScheme) private var scheme

    private var options: [(HomeUnreadFilter, String, Int)] {
        var list: [(HomeUnreadFilter, String, Int)] = [
            (.all, HomeUnreadFilter.all.label, 0),
            (.unread, HomeUnreadFilter.unread.label, unreadCount),
        ]
        if attentionCount > 0 || activeFilter == .attention {
            list.append((.attention, HomeUnreadFilter.attention.label, attentionCount))
        }
        return list
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(options, id: \.0.id) { filter, label, count in
                    let isSelected = activeFilter == filter
                    let title = count > 0 ? "\(label) · \(count)" : label
                    Button {
                        onSelect(filter)
                    } label: {
                        Text(title)
                            .font(.system(size: 13, weight: isSelected ? .semibold : .medium))
                            .foregroundStyle(isSelected ? p.accentText : p.textSecondary)
                            .padding(.horizontal, 12)
                            .frame(height: 30)
                            .background(isSelected ? p.accent : p.bgSurface2)
                            .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(isSelected ? [.isButton, .isSelected] : .isButton)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 4)
        }
    }
}

private struct FailuresButton: View {
    let count: Int
    let action: () -> Void
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        Button(action: action) {
            HStack(spacing: 4) {
                Image(systemName: "exclamationmark.triangle.fill")
                    .font(.system(size: 12, weight: .semibold))
                Text("\(count)")
                    .font(.system(size: 12, weight: .bold).monospacedDigit())
            }
            .foregroundStyle(p.danger)
            .padding(.horizontal, 10)
            .frame(height: 32)
            .background(p.danger.opacity(0.12))
            .clipShape(Capsule())
            .overlay(Capsule().stroke(p.danger.opacity(0.35), lineWidth: 1))
        }
        .buttonStyle(RokBotTactileButtonStyle())
        .accessibilityLabel(L10n.t("\(count) 条消息发送失败", "\(count) failed sends"))
    }
}

private struct HiddenBotsSection: View {
    let count: Int
    let onTap: () -> Void
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        Button(action: onTap) {
            HStack(spacing: 10) {
                Image(systemName: "eye.slash")
                    .font(.system(size: 14, weight: .medium))
                    .foregroundStyle(p.textMuted)
                Text(L10n.t("已隐藏的 Bot · \(count)", "Hidden Bots · \(count)"))
                    .font(.system(size: 14, weight: .medium))
                    .foregroundStyle(p.textSecondary)
                Spacer()
                ChevronGlyph()
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Home Row (1:1 Spring-Damped AgentSwipeRow + Markdown-stripped previews)

private struct AgentSwipeRow<Content: View, MenuContent: View>: View {
    let agent: AgentSummary
    let isPinned: Bool
    @Binding var openSwipeAgentId: String?
    let onOpen: () -> Void
    let onTogglePin: () -> Void
    let onToggleRead: () -> Void
    let onDelete: () -> Void
    @ViewBuilder let content: () -> Content
    @ViewBuilder let contextMenuContent: () -> MenuContent

    @Environment(\.colorScheme) private var scheme
    @State private var offsetX: CGFloat = 0
    @State private var dragStartOffset: CGFloat? = nil
    @State private var axisLock: AxisLock? = nil
    @State private var leftDetentFired = false
    @State private var rightDetentFired = false

    private enum AxisLock {
        case horizontal
        case vertical
    }

    private let leftOpenWidth: CGFloat = 144
    private let leftDetent: CGFloat = -72
    private let rightDetent: CGFloat = 68

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let revealProgress = min(1.0, max(0.0, -offsetX / leftOpenWidth))
        let pinProgress = min(1.0, max(0.0, offsetX / rightDetent))
        let pinReached = offsetX >= rightDetent

        ZStack {
            // Leading (swipe-right) Pin / Unpin pill
            if offsetX > 2 {
                HStack {
                    VStack(spacing: 3) {
                        Image(systemName: isPinned ? "pin.slash.fill" : "pin.fill")
                            .font(.system(size: 15, weight: .semibold))
                        Text(isPinned ? L10n.t("取消置顶", "Unpin") : L10n.t("置顶", "Pin"))
                            .font(.system(size: 11, weight: .semibold))
                            .lineLimit(1)
                    }
                    .foregroundStyle(.white)
                    .frame(width: 64, height: 56)
                    .background(pinReached ? p.blueAccent : p.blueAccent.opacity(0.78))
                    .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .scaleEffect(0.72 + 0.28 * pinProgress)
                    .opacity(pinProgress)
                    .animation(RokBotMotion.tactile, value: pinReached)
                    .padding(.leading, 12)
                    Spacer()
                }
            }

            // Trailing (swipe-left) Read/Unread + Delete pills
            if offsetX < -2 {
                HStack(spacing: 6) {
                    Spacer()
                    Button {
                        RokBotHaptics.lightClick()
                        withAnimation(RokBotMotion.swipe) {
                            offsetX = 0
                            if openSwipeAgentId == agent.id { openSwipeAgentId = nil }
                        }
                        onToggleRead()
                    } label: {
                        VStack(spacing: 3) {
                            Image(systemName: agent.hasUnread ? "envelope.open.fill" : "envelope.badge.fill")
                                .font(.system(size: 15, weight: .semibold))
                            Text(agent.hasUnread ? L10n.t("已读", "Read") : L10n.t("未读", "Unread"))
                                .font(.system(size: 11, weight: .semibold))
                                .lineLimit(1)
                        }
                        .foregroundStyle(.white)
                        .frame(width: 64, height: 56)
                        .background(p.blueAccent)
                        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                    }
                    .buttonStyle(RokBotTactileButtonStyle())
                    .scaleEffect(0.72 + 0.28 * revealProgress)
                    .opacity(revealProgress)

                    Button {
                        RokBotHaptics.heavyClick()
                        withAnimation(RokBotMotion.swipe) {
                            offsetX = 0
                            if openSwipeAgentId == agent.id { openSwipeAgentId = nil }
                        }
                        onDelete()
                    } label: {
                        VStack(spacing: 3) {
                            Image(systemName: "trash.fill")
                                .font(.system(size: 15, weight: .semibold))
                            Text(L10n.t("删除", "Delete"))
                                .font(.system(size: 11, weight: .semibold))
                                .lineLimit(1)
                        }
                        .foregroundStyle(.white)
                        .frame(width: 64, height: 56)
                        .background(p.danger)
                        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                    }
                    .buttonStyle(RokBotTactileButtonStyle())
                    .scaleEffect(0.72 + 0.28 * min(1.0, revealProgress * 1.06))
                    .opacity(revealProgress)
                }
                .padding(.trailing, 10)
            }

            // Foreground row
            Button {
                if let openId = openSwipeAgentId {
                    withAnimation(RokBotMotion.swipe) {
                        openSwipeAgentId = nil
                        if openId == agent.id { offsetX = 0 }
                    }
                } else {
                    onOpen()
                }
            } label: {
                content()
                    .background(p.bgPaper)
                    .contentShape(Rectangle())
            }
            .buttonStyle(RokBotRowPressStyle())
            .contextMenu { contextMenuContent() }
            .offset(x: offsetX)
        }
        .clipped()
        .simultaneousGesture(
            DragGesture(minimumDistance: 12, coordinateSpace: .local)
                .onChanged { val in
                    if axisLock == nil {
                        let dx = abs(val.translation.width)
                        let dy = abs(val.translation.height)
                        if dx > dy * 1.25 {
                            axisLock = .horizontal
                            dragStartOffset = offsetX
                            if openSwipeAgentId != nil && openSwipeAgentId != agent.id {
                                withAnimation(RokBotMotion.swipe) {
                                    openSwipeAgentId = nil
                                }
                            }
                        } else {
                            axisLock = .vertical
                            if openSwipeAgentId != nil {
                                withAnimation(RokBotMotion.swipe) {
                                    openSwipeAgentId = nil
                                }
                            }
                            return
                        }
                    }
                    guard axisLock == .horizontal else { return }
                    let base = dragStartOffset ?? 0
                    let raw = base + val.translation.width
                    let next: CGFloat
                    if raw < 0 {
                        next = rokBotRubberBand(raw, limit: leftOpenWidth)
                        if next <= leftDetent && !leftDetentFired {
                            leftDetentFired = true
                            RokBotHaptics.selection()
                        } else if next > leftDetent {
                            leftDetentFired = false
                        }
                        rightDetentFired = false
                    } else {
                        next = rokBotRubberBand(raw, limit: rightDetent)
                        if next >= rightDetent && !rightDetentFired {
                            rightDetentFired = true
                            RokBotHaptics.selection()
                        } else if next < rightDetent {
                            rightDetentFired = false
                        }
                        leftDetentFired = false
                    }
                    offsetX = next
                }
                .onEnded { val in
                    let wasHorizontal = axisLock == .horizontal
                    let base = dragStartOffset ?? 0
                    axisLock = nil
                    dragStartOffset = nil
                    leftDetentFired = false
                    rightDetentFired = false
                    guard wasHorizontal else { return }

                    let predicted = base + val.predictedEndTranslation.width
                    if offsetX >= rightDetent || (offsetX > 28 && predicted >= rightDetent + 24) {
                        RokBotHaptics.confirm()
                        onTogglePin()
                        withAnimation(RokBotMotion.swipe) {
                            offsetX = 0
                            if openSwipeAgentId == agent.id { openSwipeAgentId = nil }
                        }
                    } else if offsetX <= leftDetent || (offsetX < -24 && predicted <= -leftOpenWidth * 0.65) {
                        withAnimation(RokBotMotion.swipe) {
                            offsetX = -leftOpenWidth
                            openSwipeAgentId = agent.id
                        }
                    } else {
                        withAnimation(RokBotMotion.swipe) {
                            offsetX = 0
                            if openSwipeAgentId == agent.id { openSwipeAgentId = nil }
                        }
                    }
                }
        )
        .onChange(of: openSwipeAgentId) { _, newId in
            if newId != agent.id && offsetX != 0 {
                withAnimation(RokBotMotion.swipe) {
                    offsetX = 0
                }
            }
        }
    }
}

private struct AgentListRow: View {
    let agent: AgentSummary
    let groupKey: HomeGroupKey
    let members: [AgentSummary]
    let draft: AgentDraft?
    let isPinned: Bool
    let isOffline: Bool
    let pulseActive: Bool
    let globalStyle: BotAvatarStyle
    let timeZone: TimeZone
    let http: RokBotHTTPClient

    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        HStack(spacing: 14) {
            AgentAvatarView(
                agent: agent,
                members: members,
                size: RokBotSize.listAvatar,
                showRunningDot: groupKey == .running,
                dimmed: isOffline,
                globalStyle: globalStyle,
                http: http
            )
            .opacity(groupKey == .running && pulseActive ? 0.85 : 1.0)

            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text(agent.name)
                        .font(.system(size: RokBotType.listTitleSize, weight: RokBotType.listTitleWeight))
                        .foregroundStyle(p.textPrimary)
                        .lineLimit(1)
                    if isPinned {
                        Image(systemName: "pin.fill")
                            .font(.system(size: 11))
                            .foregroundStyle(p.textMuted)
                    }
                    Spacer()
                    Text(RokBotDateFormatter.listTime(agent.sortTimestamp, timeZone: timeZone))
                        .font(.system(size: RokBotType.timestampSize))
                        .foregroundStyle(p.textMuted)
                }

                HStack(spacing: 8) {
                    if let draft, !draft.isEmpty {
                        HStack(spacing: 4) {
                            Text(L10n.t("[草稿]", "[Draft]"))
                                .foregroundStyle(p.danger)
                            Text(TranscriptNormaliser.stripMarkdownForPreview(draft.text.singleLine))
                                .foregroundStyle(p.textSecondary)
                        }
                        .font(.system(size: RokBotType.listPreviewSize))
                        .lineLimit(1)
                    } else {
                        Text(rowPreview)
                            .font(.system(size: RokBotType.listPreviewSize, weight: groupKey == .pending ? .medium : .regular))
                            .foregroundStyle(groupKey == .pending ? p.warning : p.textSecondary)
                            .lineLimit(1)
                    }

                    Spacer()

                    if groupKey == .unread {
                        Circle()
                            .fill(p.blueAccent)
                            .frame(width: 8, height: 8)
                    }
                }
            }
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 11)
        .frame(minHeight: 78)
    }

    private var rowPreview: String {
        let baseRaw: String
        switch groupKey {
        case .pending:
            baseRaw = agent.awaitingSummary ?? (agent.pendingAction?.kind == .approval
                ? L10n.t("等待你的确认", "Waiting for your approval")
                : L10n.t("等待你的回复", "Waiting for your reply"))
        case .running:
            if let prog = agent.progressText, !prog.isEmpty {
                baseRaw = prog
            } else {
                let raw = TranscriptNormaliser.stripMarkdownForPreview(agent.previewText)
                baseRaw = raw.isEmpty ? L10n.t("正在处理…", "Working…") : "\(raw)…"
            }
        case .unread, .read:
            let cleaned = TranscriptNormaliser.stripMarkdownForPreview(agent.previewText)
            baseRaw = cleaned.isEmpty && agent.isGroup ? L10n.t("群聊", "Group Chat") : cleaned
        }

        let base = TranscriptNormaliser.stripMarkdownForPreview(baseRaw)
        if agent.isGroup, let authorId = agent.lastMessageAuthorId,
           let author = members.first(where: { $0.id == authorId }),
           !base.isEmpty {
            return "\(author.name): \(base)"
        }
        return base
    }
}

// MARK: - 1:1 Full-Screen Crossfade Search (`HomeSearchOverlay`, mirrors `r7-android-search.png`)

private struct RoutineSearchHit: Identifiable {
    let agent: AgentSummary
    let automationId: String
    let name: String
    let cron: String
    let prompt: String
    let enabled: Bool
    var id: String { "\(agent.id):\(automationId)" }
}

private struct HomeSearchOverlay: View {
    let session: AppSessionViewModel
    @Binding var query: String
    @Binding var filter: HomeSearchFilter
    let onClose: () -> Void
    let onOpenAgent: (String) -> Void
    let onOpenMessageHit: (String, String?) -> Void

    @Environment(\.colorScheme) private var scheme
    @FocusState private var fieldFocused: Bool

    @State private var messageHits: [SearchAgentHit] = []
    @State private var messageCoverage: SearchCoverage?
    @State private var messageContinuation: String?
    @State private var answeredMessageQuery: String = ""
    @State private var isLoadingMessages: Bool = false
    @State private var isLoadingOlderMessages: Bool = false
    @State private var messageError: String?

    @State private var fileHits: [SearchMediaHit] = []
    @State private var fileCoverage: SearchCoverage?
    @State private var fileContinuation: String?
    @State private var answeredFileQuery: String = ""
    @State private var isLoadingFiles: Bool = false
    @State private var isLoadingOlderFiles: Bool = false
    @State private var fileError: String?

    @State private var routines: [RoutineSearchHit] = []
    @State private var routinesLoaded: Bool = false
    @State private var isLoadingRoutines: Bool = false
    @State private var retryNonce: Int = 0

    private var normalizedQuery: String { SearchScoring.normalize(query) }
    private var hasActiveQuery: Bool { !normalizedQuery.isEmpty }

    private var localAgents: [AgentSummary] {
        SearchScoring.rankAgents(
            session.home.agents,
            pinnedIds: session.home.settings.pinnedAgentIds,
            query: query,
            filter: filter
        )
    }

    private var localRoutines: [RoutineSearchHit] {
        guard filter == .routines || (filter == .all && hasActiveQuery) else { return [] }
        let terms = SearchScoring.tokenize(query)
        if terms.isEmpty {
            return routines.sorted { a, b in
                if a.enabled != b.enabled { return a.enabled }
                return a.name.localizedCaseInsensitiveCompare(b.name) == .orderedAscending
            }
        }
        return routines.compactMap { rec -> (RoutineSearchHit, Int)? in
            let s = SearchScoring.scoreFields([
                (rec.name, 4),
                (rec.agent.name, 2),
                (rec.cron, 2),
                (rec.prompt, 1),
            ], terms: terms)
            return s > 0 ? (rec, s) : nil
        }
        .sorted { $0.1 > $1.1 }
        .map(\.0)
    }

    private var displayedMessages: [SearchAgentHit] {
        guard hasActiveQuery, filter == .all || filter == .messages else { return [] }
        return messageHits
    }

    private var displayedFiles: [SearchMediaHit] {
        guard filter == .files || (hasActiveQuery && filter == .all) else { return [] }
        return fileHits
    }

    private var totalResultCount: Int {
        localAgents.count + displayedMessages.count + displayedFiles.count + localRoutines.count
    }

    private var isAwaitingFreshServer: Bool {
        switch filter {
        case .messages: return hasActiveQuery && (isLoadingMessages || answeredMessageQuery != normalizedQuery)
        case .files: return isLoadingFiles || answeredFileQuery != normalizedQuery
        case .all: return hasActiveQuery && (isLoadingMessages || isLoadingFiles || answeredMessageQuery != normalizedQuery || answeredFileQuery != normalizedQuery)
        case .routines: return isLoadingRoutines && !routinesLoaded
        default: return false
        }
    }

    private var resolvedTimeZone: TimeZone {
        if session.home.settings.userTimeZoneOverride,
           let id = session.home.settings.userTimeZone,
           let tz = TimeZone(identifier: id) {
            return tz
        }
        return .current
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)

        ZStack(alignment: .bottom) {
            VStack(spacing: 0) {
                // Top horizontal scrollable 6-chip FilterChipBar (1:1 r7-android-search.png)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(HomeSearchFilter.allCases) { item in
                            let selected = filter == item
                            Button {
                                RokBotHaptics.tick()
                                filter = item
                            } label: {
                                Text(item.label)
                                    .font(.system(size: 14, weight: selected ? .semibold : .medium))
                                    .foregroundStyle(selected ? p.accentText : p.textPrimary)
                                    .padding(.horizontal, 15)
                                    .frame(height: 36)
                                    .background(selected ? p.accent : p.bgSurface2)
                                    .clipShape(Capsule())
                            }
                            .buttonStyle(.plain)
                            .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                }

                // Results / Empty / Loading
                if totalResultCount == 0 && isAwaitingFreshServer {
                    VStack {
                        Spacer()
                        ProgressView()
                            .tint(p.textSecondary)
                        Spacer()
                    }
                    .padding(.bottom, 76)
                } else if totalResultCount == 0 {
                    searchEmptyView(palette: p)
                } else {
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 0) {
                            // 1. Bots & Group chats (instant 0ms local matches)
                            ForEach(localAgents) { agent in
                                searchAgentRow(agent: agent, palette: p)
                            }

                            // 2. Server Message hits (direction-aware titles + bold highlights + tap-to-jump)
                            ForEach(displayedMessages) { hit in
                                searchMessageRow(hit: hit, palette: p)
                            }

                            // 3. Server File / Media hits
                            ForEach(displayedFiles) { hit in
                                searchFileRow(hit: hit, palette: p)
                            }

                            // 4. Local Routines
                            ForEach(localRoutines) { rec in
                                searchRoutineRow(record: rec, palette: p)
                            }

                            // 5. Coverage / "Search older" continuation footer
                            if hasActiveQuery && (filter == .all || filter == .messages),
                               let cov = messageCoverage,
                               cov.kind == "resumable" || cov.kind == "recent" {
                                searchCoverageFooter(
                                    coverage: cov,
                                    hasContinuation: !(messageContinuation?.isEmpty ?? true),
                                    isLoading: isLoadingOlderMessages,
                                    palette: p
                                ) {
                                    Task { await loadOlderMessages() }
                                }
                            }

                            if filter == .files,
                               let cov = fileCoverage,
                               cov.kind == "resumable" || cov.kind == "recent" {
                                searchCoverageFooter(
                                    coverage: cov,
                                    hasContinuation: !(fileContinuation?.isEmpty ?? true),
                                    isLoading: isLoadingOlderFiles,
                                    palette: p
                                ) {
                                    Task { await loadOlderFiles() }
                                }
                            }

                            if filter == .all && hasActiveQuery && (messageError != nil || fileError != nil) {
                                Button {
                                    retryNonce += 1
                                } label: {
                                    HStack(spacing: 6) {
                                        Image(systemName: "icloud.slash")
                                            .font(.system(size: 13))
                                        Text(L10n.t("消息搜索暂不可用 · 点按重试", "Message search unavailable · Tap to retry"))
                                            .font(.system(size: 13))
                                    }
                                    .foregroundStyle(p.textMuted)
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 14)
                                }
                                .buttonStyle(.plain)
                            }

                            Spacer().frame(height: 92)
                        }
                    }
                    .scrollDismissesKeyboard(.interactively)
                }
            }

            // Subtle bottom edge fade behind active search bar
            LinearGradient(
                colors: [p.bgPaper.opacity(0), p.bgPaper.opacity(0.92), p.bgPaper],
                startPoint: .top,
                endPoint: .bottom
            )
            .frame(height: 84)
            .allowsHitTesting(false)

            // Bottom-anchored active Search pill (shifted left) + circular X Close button on bottom-right
            HStack(spacing: 10) {
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 16, weight: .medium))
                        .foregroundStyle(p.textPrimary)

                    TextField(L10n.t("搜索", "Search"), text: $query)
                        .font(.system(size: 16))
                        .foregroundStyle(p.textPrimary)
                        .focused($fieldFocused)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .submitLabel(.search)

                    if isAwaitingFreshServer && totalResultCount > 0 {
                        ProgressView()
                            .scaleEffect(0.75)
                            .tint(p.textMuted)
                    }

                    if !query.isEmpty {
                        Button {
                            RokBotHaptics.tick()
                            query = ""
                        } label: {
                            Image(systemName: "xmark")
                                .font(.system(size: 10, weight: .bold))
                                .foregroundStyle(p.bgCard)
                                .frame(width: 20, height: 20)
                                .background(p.textMuted.opacity(0.6))
                                .clipShape(Circle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(L10n.t("清除搜索", "Clear search"))
                    }
                }
                .padding(.leading, 16)
                .padding(.trailing, 12)
                .frame(height: 48)
                .background(p.bgCard)
                .clipShape(Capsule())
                .overlay(Capsule().stroke(p.border, lineWidth: RokBotSize.border))
                .shadow(color: p.shadowAmbient, radius: 6, y: 2)

                Button {
                    RokBotHaptics.tick()
                    fieldFocused = false
                    onClose()
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 17, weight: .semibold))
                        .foregroundStyle(p.textPrimary)
                        .frame(width: 48, height: 48)
                        .background(p.bgCard)
                        .clipShape(Circle())
                        .overlay(Circle().stroke(p.border, lineWidth: RokBotSize.border))
                        .shadow(color: p.shadowAmbient, radius: 6, y: 2)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(L10n.t("关闭搜索", "Close search"))
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 10)
        }
        .background(p.bgPaper.ignoresSafeArea())
        .onAppear {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) {
                fieldFocused = true
            }
        }
        .task(id: "\(query)|\(filter.rawValue)|\(retryNonce)") {
            await runDebouncedServerSearch()
        }
        .task(id: "routines|\(filter.rawValue)|\(hasActiveQuery)") {
            await loadRoutinesIfNeeded()
        }
    }

    private func loadRoutinesIfNeeded() async {
        guard !routinesLoaded else { return }
        guard filter == .routines || (filter == .all && hasActiveQuery) else { return }
        isLoadingRoutines = true
        defer { isLoadingRoutines = false }
        let directBots = session.home.agents.filter { !$0.isGroup }.prefix(12)
        var collected: [RoutineSearchHit] = []
        for bot in directBots {
            if let list = try? await session.http.getAgentAutomations(id: bot.id) {
                for item in list {
                    let aid = item["id"]?.text ?? UUID().uuidString
                    let name = item["name"]?.text ?? item["prompt"]?.text ?? L10n.t("定时任务", "Routine")
                    let cron = item["cron"]?.text ?? ""
                    let prompt = item["prompt"]?.text ?? ""
                    let enabled = item["enabled"]?.bool ?? true
                    collected.append(RoutineSearchHit(
                        agent: bot,
                        automationId: aid,
                        name: name,
                        cron: cron,
                        prompt: prompt,
                        enabled: enabled
                    ))
                }
            }
        }
        routines = collected
        routinesLoaded = true
    }

    private func runDebouncedServerSearch() async {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let needsMessages = !trimmed.isEmpty && (filter == .all || filter == .messages)
        let needsFiles = (!trimmed.isEmpty && (filter == .all || filter == .files)) || (trimmed.isEmpty && filter == .files)

        if trimmed.isEmpty {
            messageHits = []
            messageCoverage = nil
            messageContinuation = nil
            messageError = nil
            answeredMessageQuery = ""
            isLoadingMessages = false
            if filter != .files {
                fileHits = []
                fileCoverage = nil
                fileContinuation = nil
                fileError = nil
                answeredFileQuery = ""
                isLoadingFiles = false
            }
        }

        guard needsMessages || needsFiles else { return }
        if !trimmed.isEmpty {
            try? await Task.sleep(nanoseconds: 250_000_000)
            guard !Task.isCancelled else { return }
        }

        let queryNorm = SearchScoring.normalize(trimmed)
        if needsMessages {
            isLoadingMessages = true
            messageError = nil
            do {
                let resp = try await session.http.searchMessages(query: trimmed, limit: 30)
                if !Task.isCancelled && SearchScoring.isSameQuery(queryNorm, query) {
                    messageHits = SearchScoring.dedupMessageHits(existing: [], incoming: resp.resolvedMatches)
                    messageCoverage = resp.coverage
                    messageContinuation = resp.effectiveContinuation
                    answeredMessageQuery = queryNorm
                }
            } catch is CancellationError {
                isLoadingMessages = false
                return
            } catch {
                if SearchScoring.isSameQuery(queryNorm, query) {
                    messageError = error.localizedDescription
                    answeredMessageQuery = queryNorm
                }
            }
            isLoadingMessages = false
        }

        if needsFiles {
            isLoadingFiles = true
            fileError = nil
            do {
                let resp = try await session.http.searchMedia(query: trimmed.isEmpty ? nil : trimmed, limit: 40)
                if !Task.isCancelled && SearchScoring.isSameQuery(queryNorm, query) {
                    fileHits = SearchScoring.dedupFileHits(existing: [], incoming: resp.resolvedMatches)
                    fileCoverage = resp.coverage
                    fileContinuation = resp.effectiveContinuation
                    answeredFileQuery = queryNorm
                }
            } catch is CancellationError {
                isLoadingFiles = false
                return
            } catch {
                if SearchScoring.isSameQuery(queryNorm, query) {
                    fileError = error.localizedDescription
                    answeredFileQuery = queryNorm
                }
            }
            isLoadingFiles = false
        }
    }

    private func loadOlderMessages() async {
        guard let cursor = messageContinuation, !cursor.isEmpty, !isLoadingOlderMessages else { return }
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let queryNorm = SearchScoring.normalize(trimmed)
        isLoadingOlderMessages = true
        defer { isLoadingOlderMessages = false }
        if let resp = try? await session.http.searchMessages(query: trimmed, limit: 30, continuation: cursor),
           SearchScoring.isSameQuery(queryNorm, query) {
            messageHits = SearchScoring.dedupMessageHits(existing: messageHits, incoming: resp.resolvedMatches)
            messageCoverage = resp.coverage
            messageContinuation = resp.effectiveContinuation
        }
    }

    private func loadOlderFiles() async {
        guard let cursor = fileContinuation, !cursor.isEmpty, !isLoadingOlderFiles else { return }
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let queryNorm = SearchScoring.normalize(trimmed)
        isLoadingOlderFiles = true
        defer { isLoadingOlderFiles = false }
        if let resp = try? await session.http.searchMedia(query: trimmed.isEmpty ? nil : trimmed, limit: 40, continuation: cursor),
           SearchScoring.isSameQuery(queryNorm, query) {
            fileHits = SearchScoring.dedupFileHits(existing: fileHits, incoming: resp.resolvedMatches)
            fileCoverage = resp.coverage
            fileContinuation = resp.effectiveContinuation
        }
    }

    // MARK: Search Result Rows

    private func searchAgentRow(agent: AgentSummary, palette p: RokBotPalette) -> some View {
        let subtitle: String = {
            if agent.isGroup { return L10n.t("群聊", "Group chat") }
            let raw = agent.description.isEmpty ? agent.title : agent.description
            let clean = TranscriptNormaliser.stripMarkdownForPreview(raw)
            return clean.isEmpty ? L10n.t("AI 助手", "AI assistant") : clean
        }()
        let trailing: String = {
            if filter == .all { return agent.isGroup ? L10n.t("群聊", "Group chat") : "Bot" }
            if agent.sortTimestamp > 0 { return RokBotDateFormatter.listTime(agent.sortTimestamp, timeZone: resolvedTimeZone) }
            return ""
        }()

        return Button {
            RokBotHaptics.lightClick()
            fieldFocused = false
            onOpenAgent(agent.id)
        } label: {
            HStack(spacing: 12) {
                AgentAvatarView(
                    agent: agent,
                    members: session.home.memberAvatars(for: agent),
                    size: RokBotSize.listAvatar,
                    globalStyle: session.globalAvatarStyle,
                    http: session.http
                )
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(highlightedAttributed(agent.name, query: query, normalColor: p.textPrimary, highlightColor: p.textPrimary))
                            .font(.system(size: RokBotType.listTitleSize, weight: RokBotType.listTitleWeight))
                            .lineLimit(1)
                        if agent.isHiddenFromSidebar {
                            Text(L10n.t("已隐藏", "Hidden"))
                                .font(.system(size: 11, weight: .medium))
                                .foregroundStyle(p.textMuted)
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(p.bgSurface2)
                                .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
                        }
                        Spacer(minLength: 8)
                        if !trailing.isEmpty {
                            Text(trailing)
                                .font(.system(size: RokBotType.timestampSize))
                                .foregroundStyle(p.textMuted)
                        }
                    }
                    Text(highlightedAttributed(subtitle, query: query, normalColor: p.textSecondary, highlightColor: p.textPrimary))
                        .font(.system(size: RokBotType.listPreviewSize))
                        .lineLimit(1)
                }
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 10)
            .frame(minHeight: 74)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func searchMessageRow(hit: SearchAgentHit, palette p: RokBotPalette) -> some View {
        let agent = session.home.agent(for: hit.agentId)
        let title = SearchScoring.formatMessageHitTitle(hit: hit, agent: agent)
        let snippet = TranscriptNormaliser.stripMarkdownForPreview(hit.snippet)
        let trailing: String = {
            if filter == .all { return L10n.t("消息", "Message") }
            if hit.effectiveTimestampMs > 0 {
                return RokBotDateFormatter.listTime(hit.effectiveTimestampMs, timeZone: resolvedTimeZone)
            }
            return ""
        }()

        return Button {
            RokBotHaptics.lightClick()
            fieldFocused = false
            onOpenMessageHit(hit.agentId, hit.entryId)
        } label: {
            HStack(spacing: 12) {
                if let agent {
                    AgentAvatarView(
                        agent: agent,
                        members: session.home.memberAvatars(for: agent),
                        size: RokBotSize.listAvatar,
                        globalStyle: session.globalAvatarStyle,
                        http: session.http
                    )
                } else {
                    RokBotLivingAvatar(
                        style: session.globalAvatarStyle,
                        seed: hit.agentId.isEmpty ? "bot" : hit.agentId,
                        name: hit.agentName ?? "Bot",
                        size: RokBotSize.listAvatar
                    )
                }
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(title)
                            .font(.system(size: RokBotType.listTitleSize, weight: RokBotType.listTitleWeight))
                            .foregroundStyle(p.textPrimary)
                            .lineLimit(1)
                        Spacer(minLength: 8)
                        if !trailing.isEmpty {
                            Text(trailing)
                                .font(.system(size: RokBotType.timestampSize))
                                .foregroundStyle(p.textMuted)
                        }
                    }
                    Text(highlightedAttributed(snippet, query: query, normalColor: p.textSecondary, highlightColor: p.textPrimary))
                        .font(.system(size: RokBotType.listPreviewSize))
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                }
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 10)
            .frame(minHeight: 74)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func searchFileRow(hit: SearchMediaHit, palette p: RokBotPalette) -> some View {
        let agent = session.home.agent(for: hit.agentId)
        let botName = agent?.name ?? hit.agentName ?? hit.agentId
        let displayName = hit.fileName.isEmpty ? URL(fileURLWithPath: hit.path).lastPathComponent : hit.fileName
        let isImage = hit.kind == "image" || hit.mimeType.hasPrefix("image/")
        let trailing: String = {
            if filter == .all { return L10n.t("文件", "File") }
            if hit.effectiveTimestampMs > 0 {
                return RokBotDateFormatter.listTime(hit.effectiveTimestampMs, timeZone: resolvedTimeZone)
            }
            return ""
        }()

        return Button {
            RokBotHaptics.lightClick()
            fieldFocused = false
            onOpenMessageHit(hit.agentId, hit.entryId.isEmpty ? nil : hit.entryId)
        } label: {
            HStack(spacing: 12) {
                Image(systemName: isImage ? "photo" : "doc.fill")
                    .font(.system(size: 18))
                    .foregroundStyle(p.textSecondary)
                    .frame(width: RokBotSize.listAvatar, height: RokBotSize.listAvatar)
                    .background(p.bgSurface2)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))

                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(highlightedAttributed(displayName, query: query, normalColor: p.textPrimary, highlightColor: p.textPrimary))
                            .font(.system(size: 15, weight: .semibold))
                            .lineLimit(1)
                        Spacer(minLength: 8)
                        if !trailing.isEmpty {
                            Text(trailing)
                                .font(.system(size: RokBotType.timestampSize))
                                .foregroundStyle(p.textMuted)
                        }
                    }
                    Text(botName)
                        .font(.system(size: 13))
                        .foregroundStyle(p.textSecondary)
                        .lineLimit(1)
                }
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 10)
            .frame(minHeight: 70)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func searchRoutineRow(record: RoutineSearchHit, palette p: RokBotPalette) -> some View {
        Button {
            RokBotHaptics.lightClick()
            fieldFocused = false
            onOpenAgent(record.agent.id)
        } label: {
            HStack(spacing: 12) {
                Image(systemName: "clock.arrow.2.circlepath")
                    .font(.system(size: 18))
                    .foregroundStyle(record.enabled ? p.blueAccent : p.textMuted)
                    .frame(width: RokBotSize.listAvatar, height: RokBotSize.listAvatar)
                    .background(p.bgSurface2)
                    .clipShape(Circle())

                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(highlightedAttributed(record.name, query: query, normalColor: p.textPrimary, highlightColor: p.textPrimary))
                            .font(.system(size: 15, weight: .semibold))
                            .lineLimit(1)
                        Spacer(minLength: 8)
                        Text(L10n.t("定时任务", "Routine"))
                            .font(.system(size: RokBotType.timestampSize))
                            .foregroundStyle(p.textMuted)
                    }
                    Text("\(record.agent.name)\(record.cron.isEmpty ? "" : " · \(record.cron)")")
                        .font(.system(size: 13))
                        .foregroundStyle(p.textSecondary)
                        .lineLimit(1)
                }
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 10)
            .frame(minHeight: 70)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func searchCoverageFooter(
        coverage: SearchCoverage,
        hasContinuation: Bool,
        isLoading: Bool,
        palette p: RokBotPalette,
        onLoadOlder: @escaping () -> Void
    ) -> some View {
        HStack(spacing: 10) {
            Text(
                coverage.kind == "recent"
                    ? L10n.t("仅搜索了近期消息", "Searched recent messages")
                    : L10n.t("还有更早的历史记录", "More older history available")
            )
            .font(.system(size: 12.5))
            .foregroundStyle(p.textMuted)

            if hasContinuation {
                Button(action: onLoadOlder) {
                    if isLoading {
                        ProgressView().scaleEffect(0.75)
                    } else {
                        Text(L10n.t("搜索更早", "Search older"))
                            .font(.system(size: 12.5, weight: .semibold))
                            .foregroundStyle(p.blueAccent)
                    }
                }
                .buttonStyle(.plain)
                .disabled(isLoading)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 14)
    }

    private func searchEmptyView(palette p: RokBotPalette) -> some View {
        VStack(spacing: 12) {
            Spacer()
            Image(systemName: hasActiveQuery ? "magnifyingglass" : "sparkle.magnifyingglass")
                .font(.system(size: 38))
                .foregroundStyle(p.textMuted)
            Text(
                hasActiveQuery
                    ? L10n.t("未找到匹配结果", "No results found")
                    : L10n.t("输入关键词搜索消息、Bot 或文件", "Type to search messages, Bots, or files")
            )
            .font(.system(size: 15, weight: .medium))
            .foregroundStyle(p.textSecondary)

            if hasActiveQuery && (filter == .all || filter == .messages),
               let cont = messageContinuation, !cont.isEmpty {
                Button {
                    Task { await loadOlderMessages() }
                } label: {
                    Text(L10n.t("搜索更早消息", "Search older"))
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(p.blueAccent)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 8)
                        .background(p.bgSurface2)
                        .clipShape(Capsule())
                }
                .buttonStyle(.plain)
            }
            Spacer()
        }
        .frame(maxWidth: .infinity)
        .padding(.bottom, 80)
    }

    private func highlightedAttributed(
        _ text: String,
        query: String,
        normalColor: Color,
        highlightColor: Color
    ) -> AttributedString {
        var attr = AttributedString(text)
        attr.foregroundColor = normalColor
        let ranges = SearchScoring.findHighlightRanges(in: text, query: query)
        for range in ranges {
            if let lower = AttributedString.Index(range.lowerBound, within: attr),
               let upper = AttributedString.Index(range.upperBound, within: attr),
               lower < upper {
                attr[lower..<upper].foregroundColor = highlightColor
                attr[lower..<upper].inlinePresentationIntent = .stronglyEmphasized
            }
        }
        return attr
    }
}

// MARK: - New Sheet / Create Bot / Create Group / Section Sheets (ZERO folder icons!)

private struct NewActionSheet: View {
    let onNewBot: () -> Void
    let onNewGroup: () -> Void
    let onNewSection: () -> Void
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        VStack(alignment: .leading, spacing: 14) {
            Text(L10n.t("新建", "New"))
                .font(.system(size: 20, weight: .bold))
                .foregroundStyle(p.textPrimary)
                .padding(.top, 8)

            RokBotCardGroup {
                newRow(
                    icon: "sparkles",
                    title: L10n.t("新建 Bot", "New Bot"),
                    subtitle: L10n.t("创建一个新的专属 AI 助手", "Create a new personal AI assistant"),
                    palette: p,
                    action: onNewBot
                )
                RokBotDivider()
                newRow(
                    icon: "person.2",
                    title: L10n.t("新建群组", "New Group"),
                    subtitle: L10n.t("拉多个 Bot 在同一群聊中协作", "Bring several Bots into one group chat"),
                    palette: p,
                    action: onNewGroup
                )
                RokBotDivider()
                newRow(
                    icon: "rectangle.stack.badge.plus",
                    title: L10n.t("新建分组", "New Section"),
                    subtitle: L10n.t("自定义 Bot 分组，按场景整理列表", "Organize Bots into custom groups"),
                    palette: p,
                    action: onNewSection
                )
            }
            Spacer()
        }
        .padding(.horizontal, 16)
        .padding(.top, 12)
        .background(p.bgPaper.ignoresSafeArea())
    }

    private func newRow(icon: String, title: String, subtitle: String, palette p: RokBotPalette, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 14) {
                Image(systemName: icon)
                    .font(.system(size: 18))
                    .foregroundStyle(p.textPrimary)
                    .frame(width: 48, height: 48)
                    .overlay(Circle().stroke(p.border, lineWidth: RokBotSize.border))
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.system(size: 16, weight: .bold))
                        .foregroundStyle(p.textPrimary)
                    Text(subtitle)
                        .font(.system(size: 13))
                        .foregroundStyle(p.textSecondary)
                }
                Spacer()
                ChevronGlyph()
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// Home top-bar bell: toggles session list grouping (`"lastMessage"` warm amber `p.warning` vs `"official"` monochrome `p.textPrimary`).
/// Long-press opens `NotificationsCenterSheet` (`通知中心`).
private struct NotificationBellButton: View {
    let isGrouped: Bool
    let hasUnreadNotifications: Bool
    let unreadCount: Int
    let onTap: () -> Void
    let onLongPress: () -> Void

    @Environment(\.colorScheme) private var scheme
    @State private var pressed = false

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let tint: Color = isGrouped ? p.warning : p.textPrimary
        ZStack(alignment: .topTrailing) {
            Image(systemName: "bell")
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(tint)
                .frame(width: RokBotSize.circleButton, height: RokBotSize.circleButton)
                .background(p.bgCard)
                .clipShape(Circle())
                .overlay(Circle().stroke(isGrouped ? p.warning.opacity(0.35) : p.border, lineWidth: RokBotSize.border))
                .shadow(color: p.shadowAmbient, radius: 4, y: 2)

            if unreadCount > 0 {
                Text(unreadCount > 99 ? "99+" : "\(unreadCount)")
                    .font(.system(size: 10, weight: .bold).monospacedDigit())
                    .foregroundStyle(.white)
                    .padding(.horizontal, unreadCount > 9 ? 5 : 0)
                    .frame(minWidth: 18, minHeight: 18)
                    .background(p.warning)
                    .clipShape(Capsule())
                    .overlay(Capsule().stroke(p.bgPaper, lineWidth: 1.5))
                    .offset(x: 4, y: -4)
            } else if hasUnreadNotifications {
                Circle()
                    .fill(p.warning)
                    .frame(width: 8, height: 8)
                    .overlay(Circle().stroke(p.bgCard, lineWidth: 1.5))
                    .offset(x: -4, y: 4)
            }
        }
        .scaleEffect(pressed ? 0.95 : 1)
        .frame(minWidth: RokBotSize.minTouchTarget, minHeight: RokBotSize.minTouchTarget)
        .contentShape(Rectangle())
        .animation(.spring(response: 0.28, dampingFraction: 0.7), value: isGrouped)
        .onTapGesture {
            RokBotHaptics.bellToggle()
            onTap()
        }
        .onLongPressGesture(minimumDuration: 0.45, perform: {
            RokBotHaptics.heavyClick()
            onLongPress()
        }, onPressingChanged: { isPressing in
            withAnimation(RokBotMotion.tactile) { pressed = isPressing }
        })
        .accessibilityElement()
        .accessibilityLabel(isGrouped
                            ? L10n.t("会话列表：状态分组已开启", "Session list: Grouped by status")
                            : L10n.t("会话列表：默认 BOT 分组", "Session list: Default BOT grouping"))
        .accessibilityHint(L10n.t("轻点切换会话分组，长按打开通知中心", "Tap to toggle session grouping, long press for Notification Center"))
        .accessibilityAddTraits(.isButton)
    }
}

private struct BotPersonaPreset: Identifiable {
    let id: String
    let icon: String
    let name: String
    let title: String
    let instructions: String

    static let all: [BotPersonaPreset] = [
        BotPersonaPreset(
            id: "general", icon: "sparkles",
            name: L10n.t("全能助手", "All-round Assistant"),
            title: L10n.t("日常事务的得力帮手", "Your everyday right hand"),
            instructions: L10n.t(
                "你是一位可靠的全能助手。先弄清用户真正想要什么，再给出简洁、可执行的答案；信息不足时主动追问一个关键问题。",
                "You are a dependable all-round assistant. Work out what the user really wants, then answer concisely with actionable steps; ask one key question when information is missing."
            )
        ),
        BotPersonaPreset(
            id: "code-review", icon: "chevron.left.forwardslash.chevron.right",
            name: L10n.t("代码审查", "Code Reviewer"),
            title: L10n.t("严谨细致的代码评审", "Careful, rigorous code review"),
            instructions: L10n.t(
                "你是资深代码审查员。按严重程度列出缺陷、安全隐患与可维护性问题，并给出最小改动的修复建议和示例代码。",
                "You are a senior code reviewer. List defects, security risks and maintainability issues by severity, each with a minimal fix and a short example."
            )
        ),
        BotPersonaPreset(
            id: "writing", icon: "pencil.and.outline",
            name: L10n.t("写作润色", "Writing Polisher"),
            title: L10n.t("让文字更清晰有力", "Make your words clear and strong"),
            instructions: L10n.t(
                "你是写作编辑。保持作者原意与语气，修正语病、精简冗余、提升节奏，并简要说明每处主要改动的理由。",
                "You are a writing editor. Preserve the author's meaning and voice, fix grammar, trim filler, improve rhythm, and briefly explain each major change."
            )
        ),
        BotPersonaPreset(
            id: "research", icon: "magnifyingglass.circle",
            name: L10n.t("研究分析", "Research Analyst"),
            title: L10n.t("检索、对比、给出结论", "Search, compare, conclude"),
            instructions: L10n.t(
                "你是研究分析师。拆解问题、检索并交叉验证来源，用要点和对比表呈现结论，同时标明不确定之处与信息来源。",
                "You are a research analyst. Break the question down, gather and cross-check sources, present findings as bullets and comparison tables, and flag uncertainty and sources."
            )
        ),
    ]
}

private struct CreateBotSheet: View {
    let home: HomeViewModel
    let onCreated: (AgentSummary) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    @State private var name = ""
    @State private var title = ""
    @State private var description = ""
    @State private var shape: BotAvatarShapeKind = .blob
    @State private var colorId = "blue"
    @State private var style: BotAvatarStyle = .orb
    @State private var presetId: String?
    @State private var error: String?
    @State private var isCreating = false

    private var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        NavigationStack {
            ScrollView {
                VStack(spacing: 18) {
                    preview(palette: p)
                    card(title: L10n.t("轮廓", "Shape"), palette: p) { shapeChips(palette: p) }
                    card(title: L10n.t("颜色", "Color"), palette: p) { colorSwatches(palette: p) }
                    card(title: L10n.t("风格", "Style"), palette: p) { stylePills(palette: p) }
                    card(title: L10n.t("快速人设", "Quick persona"), palette: p) { presetChips(palette: p) }
                    card(title: L10n.t("基本信息", "Details"), palette: p) { fields(palette: p) }
                    if let error {
                        Text(error)
                            .font(.system(size: 13))
                            .foregroundStyle(p.danger)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 4)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(p.bgPaper.ignoresSafeArea())
            .navigationTitle(L10n.t("新建 Bot", "New Bot"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("取消", "Cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button {
                        Task { await create() }
                    } label: {
                        if isCreating { ProgressView() } else { Text(L10n.t("创建", "Create")).fontWeight(.semibold) }
                    }
                    .disabled(trimmedName.isEmpty || isCreating)
                }
            }
        }
    }

    private func card<Content: View>(title: String, palette p: RokBotPalette, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(p.textSecondary)
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(p.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous).stroke(p.border, lineWidth: 1))
    }

    private func preview(palette p: RokBotPalette) -> some View {
        VStack(spacing: 10) {
            RokBotLivingAvatar(
                style: style,
                seed: trimmedName.isEmpty ? "new-bot" : trimmedName,
                name: trimmedName.isEmpty ? "Bot" : trimmedName,
                shape: shape.rawValue,
                accentHex: colorId,
                size: 104,
                isActive: true
            )
            .animation(.spring(response: 0.4, dampingFraction: 0.72), value: shape)
            .animation(.easeInOut(duration: 0.25), value: colorId)
            Text(trimmedName.isEmpty ? L10n.t("你的新 Bot", "Your new Bot") : trimmedName)
                .font(.system(size: 17, weight: .bold))
                .foregroundStyle(p.textPrimary)
            Text(title.isEmpty ? style.nameZhOrEn : title)
                .font(.system(size: 13))
                .foregroundStyle(p.textSecondary)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 18)
        .background(p.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous).stroke(p.border, lineWidth: 1))
    }

    private func shapeChips(palette p: RokBotPalette) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 10) {
                ForEach(BotAvatarShapeKind.allCases) { kind in
                    let selected = kind == shape
                    Button {
                        RokBotHaptics.tick()
                        withAnimation(.spring(response: 0.3, dampingFraction: 0.7)) { shape = kind }
                    } label: {
                        VStack(spacing: 6) {
                            BotAvatarClipShape(kind: kind)
                                .fill(selected ? accentColor : p.textMuted.opacity(0.45))
                                .frame(width: 34, height: 34)
                            Text(kind.label)
                                .font(.system(size: 11, weight: selected ? .semibold : .regular))
                                .foregroundStyle(selected ? p.textPrimary : p.textSecondary)
                        }
                        .frame(width: 64, height: 70)
                        .background(
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .fill(selected ? accentColor.opacity(0.12) : p.bgSurface2)
                        )
                        .overlay(
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .stroke(selected ? accentColor : Color.clear, lineWidth: 1.5)
                        )
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(kind.label)
                    .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
                }
            }
        }
    }

    private var accentColor: Color {
        AvatarHelpers.parseColor(colorId) ?? Color(rokHex: "#1084FE")
    }

    private func colorSwatches(palette p: RokBotPalette) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 10) {
                ForEach(AvatarHelpers.allPalette) { sw in
                    let selected = sw.id == colorId
                    Button {
                        RokBotHaptics.tick()
                        withAnimation(.easeInOut(duration: 0.2)) { colorId = sw.id }
                    } label: {
                        Circle()
                            .fill(Color(rokHex: sw.hex))
                            .frame(width: 30, height: 30)
                            .overlay(Circle().stroke(Color.white.opacity(0.9), lineWidth: selected ? 2.5 : 0))
                            .padding(3)
                            .overlay(Circle().stroke(selected ? Color(rokHex: sw.hex) : Color.clear, lineWidth: 2))
                            .scaleEffect(selected ? 1.08 : 1.0)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(sw.id)
                    .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
                }
            }
            .padding(.vertical, 2)
        }
    }

    private func stylePills(palette p: RokBotPalette) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(BotAvatarStyle.allCases) { s in
                    let selected = s == style
                    Button {
                        RokBotHaptics.tick()
                        withAnimation(.spring(response: 0.3, dampingFraction: 0.75)) { style = s }
                    } label: {
                        Text(s.nameZhOrEn)
                            .font(.system(size: 13, weight: selected ? .semibold : .regular))
                            .foregroundStyle(selected ? p.accentText : p.textPrimary)
                            .padding(.horizontal, 14)
                            .frame(height: 34)
                            .background(Capsule().fill(selected ? p.accent : p.bgSurface2))
                            .overlay(Capsule().stroke(selected ? Color.clear : p.border, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
                }
            }
        }
    }

    private func presetChips(palette p: RokBotPalette) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(BotPersonaPreset.all) { preset in
                    let selected = presetId == preset.id
                    Button {
                        RokBotHaptics.tick()
                        withAnimation(.spring(response: 0.3, dampingFraction: 0.75)) {
                            presetId = preset.id
                            name = preset.name
                            title = preset.title
                            description = preset.instructions
                        }
                    } label: {
                        HStack(spacing: 6) {
                            Image(systemName: preset.icon).font(.system(size: 12, weight: .semibold))
                            Text(preset.name).font(.system(size: 13, weight: .medium))
                        }
                        .foregroundStyle(selected ? p.blueAccent : p.textPrimary)
                        .padding(.horizontal, 12)
                        .frame(height: 34)
                        .background(Capsule().fill(selected ? p.blueAccent.opacity(0.12) : p.bgSurface2))
                        .overlay(Capsule().stroke(selected ? p.blueAccent : p.border, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private func fields(palette p: RokBotPalette) -> some View {
        VStack(spacing: 10) {
            field(L10n.t("名称（必填）", "Name (required)"), text: $name, palette: p)
            field(L10n.t("角色副标题（可选）", "Subtitle (optional)"), text: $title, palette: p)
            ZStack(alignment: .topLeading) {
                if description.isEmpty {
                    Text(L10n.t("指令 / 描述（可选）", "Instructions (optional)"))
                        .font(.system(size: 15))
                        .foregroundStyle(p.textMuted)
                        .padding(.horizontal, 14)
                        .padding(.top, 12)
                }
                TextEditor(text: $description)
                    .scrollContentBackground(.hidden)
                    .font(.system(size: 15))
                    .foregroundStyle(p.textPrimary)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
                    .frame(minHeight: 110)
            }
            .background(p.bgSurface2)
            .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))
        }
    }

    private func field(_ placeholder: String, text: Binding<String>, palette p: RokBotPalette) -> some View {
        TextField(placeholder, text: text)
            .font(.system(size: 15))
            .foregroundStyle(p.textPrimary)
            .padding(.horizontal, 14)
            .frame(height: 44)
            .background(p.bgSurface2)
            .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))
    }

    private func create() async {
        guard !trimmedName.isEmpty else { return }
        isCreating = true
        error = nil
        defer { isCreating = false }
        do {
            let trimmedTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
            let trimmedDesc = description.trimmingCharacters(in: .whitespacesAndNewlines)
            let bot = try await home.createBot(
                name: trimmedName,
                title: trimmedTitle.isEmpty ? nil : trimmedTitle,
                description: trimmedDesc.isEmpty ? nil : trimmedDesc,
                avatarShape: shape.rawValue,
                avatarColor: colorId,
                avatarStyle: style.rawValue
            )
            RokBotHaptics.confirm()
            onCreated(bot)
        } catch {
            RokBotHaptics.reject()
            self.error = error.localizedDescription
        }
    }
}

private extension BotAvatarStyle {
    var nameZhOrEn: String { L10n.t(nameZh, nameEn) }
}

private struct CreateGroupSheet: View {
    let home: HomeViewModel
    let session: AppSessionViewModel
    let onCreated: (AgentSummary) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    @State private var name = ""
    @State private var selectedIds: [String] = []
    @State private var error: String?
    @State private var isCreating = false

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let bots = home.agents.filter { !$0.isGroup && !$0.isHiddenFromSidebar }
        NavigationStack {
            List {
                Section(L10n.t("群聊名称（可选）", "Group name (optional)")) {
                    TextField(L10n.t("默认使用成员名称", "Defaults to member names"), text: $name)
                }
                Section(L10n.t("选择成员（最多 6 个）", "Members (max 6)")) {
                    ForEach(bots) { bot in
                        let selected = selectedIds.contains(bot.id)
                        Button {
                            if selected {
                                selectedIds.removeAll { $0 == bot.id }
                            } else if selectedIds.count < 6 {
                                selectedIds.append(bot.id)
                            }
                        } label: {
                            HStack(spacing: 10) {
                                AgentAvatarView(
                                    agent: bot,
                                    size: 28,
                                    globalStyle: session.globalAvatarStyle,
                                    http: session.http
                                )
                                Text(bot.name).foregroundStyle(p.textPrimary)
                                Spacer()
                                if selected {
                                    Image(systemName: "checkmark.circle.fill")
                                        .foregroundStyle(p.blueAccent)
                                }
                            }
                        }
                    }
                }
                if let error {
                    Text(error).foregroundStyle(p.danger)
                }
            }
            .navigationTitle(L10n.t("新建群组", "New Group"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("取消", "Cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.t("创建", "Create")) {
                        Task { await create() }
                    }
                    .disabled(selectedIds.isEmpty || isCreating)
                }
            }
        }
    }

    private func create() async {
        isCreating = true
        defer { isCreating = false }
        do {
            let group = try await home.createGroup(name: name.isEmpty ? nil : name, memberIds: selectedIds)
            onCreated(group)
        } catch {
            self.error = error.localizedDescription
        }
    }
}

private struct CreateSectionSheet: View {
    let home: HomeViewModel
    let session: AppSessionViewModel
    let preselectedIds: [String]
    let onCreated: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    @State private var name = ""
    @State private var selectedIds: [String] = []
    @State private var error: String?
    @State private var isSaving = false

    private var trimmedName: String { SidebarSection.normalizeTitle(name) }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let visibleBots = home.agents.filter { !$0.isHiddenFromSidebar }
        NavigationStack {
            List {
                Section(L10n.t("分组名称（最多 32 字）", "Section name (max 32 chars)")) {
                    TextField(L10n.t("例如：工作、研发、日常助手", "e.g. Work, Dev, Daily"), text: $name)
                }
                Section(L10n.t("选择要加入此分组的 Bot（可选）", "Select Bots for this section (optional)")) {
                    ForEach(visibleBots) { bot in
                        let selected = selectedIds.contains(bot.id)
                        Button {
                            RokBotHaptics.tick()
                            if selected {
                                selectedIds.removeAll { $0 == bot.id }
                            } else {
                                selectedIds.append(bot.id)
                            }
                        } label: {
                            HStack(spacing: 10) {
                                AgentAvatarView(
                                    agent: bot,
                                    members: home.memberAvatars(for: bot),
                                    size: 28,
                                    globalStyle: session.globalAvatarStyle,
                                    http: session.http
                                )
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(bot.name)
                                        .font(.system(size: 15, weight: .medium))
                                        .foregroundStyle(p.textPrimary)
                                    if let existing = home.sectionForAgent(bot.id) {
                                        Text(L10n.t("当前在「\(existing.displayTitle)」", "Currently in \"\(existing.displayTitle)\""))
                                            .font(.system(size: 11))
                                            .foregroundStyle(p.textMuted)
                                    }
                                }
                                Spacer()
                                Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                                    .foregroundStyle(selected ? p.blueAccent : p.textMuted.opacity(0.45))
                            }
                        }
                    }
                }
                if let error {
                    Text(error).foregroundStyle(p.danger)
                }
            }
            .navigationTitle(L10n.t("新建分组", "New Section"))
            .navigationBarTitleDisplayMode(.inline)
            .onAppear {
                if selectedIds.isEmpty && !preselectedIds.isEmpty {
                    selectedIds = preselectedIds
                }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("取消", "Cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.t("创建", "Create")) {
                        Task { await create() }
                    }
                    .disabled(trimmedName.isEmpty || isSaving)
                }
            }
        }
    }

    private func create() async {
        isSaving = true
        error = nil
        defer { isSaving = false }
        do {
            try await home.createSidebarSection(name: trimmedName, agentIds: selectedIds)
            RokBotHaptics.confirm()
            onCreated(trimmedName)
        } catch {
            self.error = error.localizedDescription
        }
    }
}

private struct EditSectionBotsSheet: View {
    let section: SidebarSection
    let home: HomeViewModel
    let session: AppSessionViewModel
    let onSaved: () -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @State private var selectedIds: Set<String> = []
    @State private var isSaving = false

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let visibleBots = home.agents.filter { !$0.isHiddenFromSidebar }
        NavigationStack {
            List {
                Section(L10n.t("勾选属于「\(section.displayTitle)」的 Bot", "Select Bots for \"\(section.displayTitle)\"")) {
                    ForEach(visibleBots) { bot in
                        let selected = selectedIds.contains(bot.id)
                        Button {
                            RokBotHaptics.tick()
                            if selected {
                                selectedIds.remove(bot.id)
                            } else {
                                selectedIds.insert(bot.id)
                            }
                        } label: {
                            HStack(spacing: 10) {
                                AgentAvatarView(
                                    agent: bot,
                                    members: home.memberAvatars(for: bot),
                                    size: 28,
                                    globalStyle: session.globalAvatarStyle,
                                    http: session.http
                                )
                                Text(bot.name)
                                    .font(.system(size: 15, weight: .medium))
                                    .foregroundStyle(p.textPrimary)
                                Spacer()
                                Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                                    .foregroundStyle(selected ? p.blueAccent : p.textMuted.opacity(0.45))
                            }
                        }
                    }
                }
            }
            .navigationTitle(L10n.t("管理分组 Bot", "Edit Bots"))
            .navigationBarTitleDisplayMode(.inline)
            .onAppear {
                selectedIds = Set(section.agentIds)
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("取消", "Cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.t("保存", "Save")) {
                        Task { await save() }
                    }
                    .disabled(isSaving)
                }
            }
        }
    }

    private func save() async {
        isSaving = true
        defer { isSaving = false }
        let orderedSelection = home.agents.map(\.id).filter { selectedIds.contains($0) }
        let sections = home.settings.sidebarSections.map { sec -> SidebarSection in
            if sec.id == section.id {
                return SidebarSection(id: sec.id, name: sec.displayTitle, agentIds: orderedSelection, title: sec.displayTitle, collapsed: sec.collapsed)
            }
            return SidebarSection(
                id: sec.id,
                name: sec.displayTitle,
                agentIds: sec.agentIds.filter { !selectedIds.contains($0) },
                title: sec.displayTitle,
                collapsed: sec.collapsed
            )
        }
        let encoded: [JSONValue] = sections.map { sec in
            .object([
                "id": .string(sec.id),
                "name": .string(sec.displayTitle),
                "title": .string(sec.displayTitle),
                "agentIds": .array(sec.agentIds.map(JSONValue.string)),
            ])
        }
        if let updated = try? await session.http.setHostSettings(["sidebarSections": .array(encoded)]) {
            home.updateSettings(updated)
            RokBotHaptics.confirm()
            onSaved()
        }
    }
}

// MARK: - Hidden Bots, Failed Sends & Notification History Sheets

private struct HiddenBotsSheet: View {
    let hiddenAgents: [AgentSummary]
    let session: AppSessionViewModel
    let onOpenAgent: (String) -> Void
    let onUnhide: (AgentSummary) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        NavigationStack {
            Group {
                if hiddenAgents.isEmpty {
                    ContentUnavailableView(
                        L10n.t("没有已隐藏的 Bot", "No hidden Bots"),
                        systemImage: "eye"
                    )
                } else {
                    List {
                        ForEach(hiddenAgents) { agent in
                            HStack(spacing: 12) {
                                Button {
                                    onOpenAgent(agent.id)
                                } label: {
                                    HStack(spacing: 12) {
                                        AgentAvatarView(
                                            agent: agent,
                                            members: session.home.memberAvatars(for: agent),
                                            size: 38,
                                            globalStyle: session.globalAvatarStyle,
                                            http: session.http
                                        )
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(agent.name)
                                                .font(.system(size: 15, weight: .semibold))
                                                .foregroundStyle(p.textPrimary)
                                                .lineLimit(1)
                                            if !agent.title.isEmpty {
                                                Text(agent.title)
                                                    .font(.system(size: 12))
                                                    .foregroundStyle(p.textSecondary)
                                                    .lineLimit(1)
                                            }
                                        }
                                    }
                                }
                                .buttonStyle(.plain)

                                Spacer()

                                Button(L10n.t("恢复显示", "Unhide")) {
                                    RokBotHaptics.tick()
                                    onUnhide(agent)
                                }
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(p.blueAccent)
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }
            }
            .navigationTitle(L10n.t("已隐藏的 Bot", "Hidden Bots"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("关闭", "Close")) { dismiss() }
                }
            }
        }
    }
}

private struct FailedSendsSheet: View {
    let session: AppSessionViewModel
    let onOpenAgent: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    @State private var items: [OutboxItem] = []
    @State private var isLoading = true

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        NavigationStack {
            Group {
                if isLoading {
                    ProgressView()
                } else if items.isEmpty {
                    ContentUnavailableView(
                        L10n.t("暂无发送失败的消息", "No failed messages"),
                        systemImage: "checkmark.circle"
                    )
                } else {
                    List {
                        ForEach(items) { outbox in
                            let agent = session.home.agent(for: outbox.agentId)
                            HStack(spacing: 10) {
                                Button {
                                    onOpenAgent(outbox.agentId)
                                } label: {
                                    HStack(spacing: 10) {
                                        if let agent {
                                            AgentAvatarView(
                                                agent: agent,
                                                members: session.home.memberAvatars(for: agent),
                                                size: 36,
                                                globalStyle: session.globalAvatarStyle,
                                                http: session.http
                                            )
                                        }
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(agent?.name ?? outbox.agentId)
                                                .font(.system(size: 14.5, weight: .semibold))
                                                .foregroundStyle(p.textPrimary)
                                            Text(outbox.prompt.isEmpty ? L10n.t("[附件消息]", "[Attachment]") : outbox.prompt)
                                                .font(.system(size: 13))
                                                .foregroundStyle(p.textSecondary)
                                                .lineLimit(1)
                                            if let err = outbox.lastError, !err.isEmpty {
                                                Text(err)
                                                    .font(.system(size: 11.5))
                                                    .foregroundStyle(p.danger)
                                                    .lineLimit(1)
                                            }
                                        }
                                    }
                                }
                                .buttonStyle(.plain)

                                Spacer()

                                Button {
                                    RokBotHaptics.tick()
                                    Task {
                                        await session.retryOutboxItem(id: outbox.id)
                                        await reload()
                                    }
                                } label: {
                                    Image(systemName: "arrow.clockwise")
                                        .foregroundStyle(p.blueAccent)
                                }
                                .buttonStyle(.plain)

                                Button {
                                    RokBotHaptics.tick()
                                    Task {
                                        await session.discardOutboxItem(id: outbox.id)
                                        await reload()
                                    }
                                } label: {
                                    Image(systemName: "trash")
                                        .foregroundStyle(p.danger)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }
            }
            .navigationTitle(L10n.t("未发送成功的消息", "Failed Sends"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("关闭", "Close")) { dismiss() }
                }
            }
            .task {
                await reload()
            }
        }
    }

    private func reload() async {
        isLoading = true
        defer { isLoading = false }
        guard let hostId = session.hostProfile?.hostId, !hostId.isEmpty else {
            items = []
            return
        }
        items = await session.store.loadOutbox(hostId: hostId)
    }
}

private struct NotificationsCenterSheet: View {
    let session: AppSessionViewModel
    let onOpenAgent: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @State private var showClearConfirm = false
    @State private var isSendingTest = false

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        NavigationStack {
            List {
                Section {
                    HStack(spacing: 12) {
                        Image(systemName: session.notificationsEnabled ? "bell.fill" : "bell.slash")
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(session.notificationsEnabled ? p.blueAccent : p.textMuted)
                            .frame(width: 28)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(L10n.t("通知", "Notifications"))
                                .font(.system(size: 16, weight: .semibold))
                                .foregroundStyle(p.textPrimary)
                            Text(session.notificationsEnabled
                                 ? L10n.t("Bot 的回复与任务进展会提醒你", "You'll be alerted to replies and task updates")
                                 : L10n.t("已静音，不再推送新通知", "Muted — no new alerts"))
                                .font(.system(size: 12))
                                .foregroundStyle(p.textSecondary)
                        }
                        Spacer()
                        Toggle("", isOn: Binding(
                            get: { session.notificationsEnabled },
                            set: { val in Task { await session.setNotificationsEnabled(val) } }
                        ))
                        .labelsHidden()
                        .toggleStyle(RokBotToggleStyle())
                    }
                    .padding(.vertical, 4)

                    HStack(spacing: 10) {
                        actionPill(
                            icon: "paperplane",
                            title: L10n.t("发送测试通知", "Send test"),
                            busy: isSendingTest,
                            palette: p
                        ) {
                            isSendingTest = true
                            Task {
                                await session.sendTestNotification()
                                isSendingTest = false
                            }
                        }
                        actionPill(
                            icon: "checkmark.circle",
                            title: L10n.t("全部已读", "Mark all read"),
                            disabled: session.unreadNotificationCount == 0,
                            palette: p
                        ) {
                            session.markAllNotificationsRead()
                        }
                        actionPill(
                            icon: "trash",
                            title: L10n.t("清空", "Clear"),
                            destructive: true,
                            disabled: session.notifications.isEmpty,
                            palette: p
                        ) {
                            showClearConfirm = true
                        }
                    }
                    .listRowSeparator(.hidden)
                }

                Section {
                    if session.notifications.isEmpty {
                        ContentUnavailableView(
                            L10n.t("暂无通知", "No notifications"),
                            systemImage: "bell.slash"
                        )
                        .listRowBackground(Color.clear)
                    } else {
                        ForEach(session.notifications) { item in
                            let unread = session.isNotificationUnread(item.id)
                            Button {
                                RokBotHaptics.lightClick()
                                session.markNotificationRead(item.id)
                                if let aid = item.agentId, !aid.isEmpty {
                                    onOpenAgent(aid)
                                }
                            } label: {
                                HStack(alignment: .top, spacing: 10) {
                                    Circle()
                                        .fill(unread ? p.blueAccent : Color.clear)
                                        .frame(width: 8, height: 8)
                                        .padding(.top, 6)
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(item.title)
                                            .font(.system(size: 15, weight: unread ? .bold : .semibold))
                                            .foregroundStyle(p.textPrimary)
                                        if !item.body.isEmpty {
                                            Text(item.body)
                                                .font(.system(size: 13))
                                                .foregroundStyle(p.textSecondary)
                                                .lineLimit(3)
                                                .multilineTextAlignment(.leading)
                                        }
                                    }
                                    Spacer(minLength: 0)
                                    if item.agentId != nil {
                                        ChevronGlyph()
                                    }
                                }
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            .navigationTitle(L10n.t("通知中心", "Notifications"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("关闭", "Close")) { dismiss() }
                }
            }
            .confirmationDialog(
                L10n.t("清空所有通知？", "Clear all notifications?"),
                isPresented: $showClearConfirm,
                titleVisibility: .visible
            ) {
                Button(L10n.t("清空", "Clear"), role: .destructive) {
                    Task { await session.clearAllNotifications() }
                }
                Button(L10n.t("取消", "Cancel"), role: .cancel) {}
            }
        }
    }

    private func actionPill(icon: String, title: String, busy: Bool = false, destructive: Bool = false,
                            disabled: Bool = false, palette p: RokBotPalette,
                            action: @escaping () -> Void) -> some View {
        Button {
            RokBotHaptics.lightClick()
            action()
        } label: {
            HStack(spacing: 5) {
                if busy {
                    ProgressView().scaleEffect(0.7)
                } else {
                    Image(systemName: icon).font(.system(size: 12, weight: .semibold))
                }
                Text(title).font(.system(size: 12, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.8)
            }
            .foregroundStyle(destructive ? p.danger : p.textPrimary)
            .frame(maxWidth: .infinity)
            .frame(height: 34)
            .background(Capsule().fill(p.bgSurface2))
            .overlay(Capsule().stroke(p.border, lineWidth: 1))
            .opacity(disabled ? 0.45 : 1)
        }
        .buttonStyle(.plain)
        .disabled(disabled || busy)
    }
}
