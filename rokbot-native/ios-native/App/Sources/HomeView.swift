import RokBotCore
import SwiftUI

struct HomeView: View {
    @Bindable var session: AppSessionViewModel
    let onOpenAgent: (String) -> Void

    @Environment(\.colorScheme) private var scheme
    @State private var showNewSheet: Bool = false
    @State private var showNewBotForm: Bool = false
    @State private var showNewGroupForm: Bool = false
    @State private var showNewSectionForm: Bool = false
    @State private var newSectionPreselectedIds: [String] = []
    @State private var renamingSection: SidebarSection?
    @State private var renameSectionText: String = ""
    @State private var deletingSection: SidebarSection?
    @State private var showSearchSheet: Bool = false
    @State private var showNotificationsSheet: Bool = false
    @State private var showRePairSheet: Bool = false
    @State private var deleteCandidate: AgentSummary?
    @State private var pulseActive: Bool = false

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let home = session.home

        ZStack(alignment: .bottom) {
            VStack(spacing: 0) {
                // Top Bar (UX_SPEC §3.1)
                HStack(spacing: 12) {
                    Button {
                        session.isSettingsPresented = true
                    } label: {
                        UserProfileAvatarView(
                            name: session.profileDisplayName ?? "R",
                            dataUrl: session.profileAvatarDataUrl,
                            size: RokBotSize.circleButton
                        )
                        .overlay(Circle().stroke(p.border, lineWidth: RokBotSize.border))
                    }
                    .buttonStyle(.plain)
                    .frame(minWidth: RokBotSize.minTouchTarget, minHeight: RokBotSize.minTouchTarget)
                    .accessibilityLabel(L10n.t("设置", "Settings"))

                    Spacer()

                    NotificationBellButton(
                        isGrouped: home.isGroupedArrangement,
                        hasUnreadNotifications: session.hasUnreadNotification,
                        onTap: {
                            let next = home.toggleListArrangement()
                            session.showToast(
                                next == HomeListArrangement.lastMessage.rawValue
                                    ? L10n.t("会话列表：待处理 → 进行中 → 未读 → 已读，按最后消息排序", "Session list: Needs attention → In progress → Unread → Read, sorted by last message")
                                    : L10n.t("会话列表：默认 BOT 分组", "Session list: Default BOT grouping")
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
                                ForEach(home.officialSections) { section in
                                    let collapsed = home.collapseState.isCustomCollapsed(section.id)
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
                            Spacer().frame(height: 84)
                        }
                        .animation(.easeInOut(duration: RokBotMotion.durBase), value: home.listArrangement)
                    }
                    .refreshable {
                        await session.refreshAll()
                    }
                }
            }

            // Bottom Floating Bar (UX_SPEC §3.1 + Connectors Parity)
            HStack(spacing: 12) {
                Button {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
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
                .buttonStyle(.plain)
                .contextMenu {
                    Button {
                        session.isConnectorsPresented = true
                    } label: {
                        Label(L10n.t("连接应用与 MCP", "Connectors & Apps"), systemImage: "square.grid.2x2")
                    }
                    Button {
                        showRePairSheet = true
                    } label: {
                        Label(L10n.t("切换 Host / 重新登录", "Switch Host / Sign In"), systemImage: "server.rack")
                    }
                }
                .accessibilityLabel(L10n.t("连接应用与 MCP", "Connectors & Apps"))

                Button {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                    showSearchSheet = true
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
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 10)
        }
        .background(p.bgPaper.ignoresSafeArea())
        .onAppear {
            withAnimation(.easeInOut(duration: 1.0).repeatForever(autoreverses: true)) {
                pulseActive = true
            }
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
        .alert(
            L10n.t("重命名分组", "Rename Section"),
            isPresented: Binding(get: { renamingSection != nil }, set: { if !$0 { renamingSection = nil } })
        ) {
            TextField(L10n.t("分组名称", "Section name"), text: $renameSectionText)
            Button(L10n.t("保存", "Save")) {
                if let sec = renamingSection {
                    let nextName = renameSectionText.trimmingCharacters(in: .whitespacesAndNewlines)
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
        .sheet(isPresented: $showSearchSheet) {
            HomeSearchSheet(session: session) { agentId in
                showSearchSheet = false
                onOpenAgent(agentId)
            }
        }
        .sheet(isPresented: $showNotificationsSheet) {
            NotificationsCenterSheet(session: session) { agentId in
                showNotificationsSheet = false
                onOpenAgent(agentId)
            }
        }
        .sheet(isPresented: $showRePairSheet) {
            PairingView(session: session)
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
        AgentListRow(
            agent: agent,
            groupKey: groupKey,
            members: home.memberAvatars(for: agent),
            draft: home.draftsByAgentId[agent.id],
            isPinned: home.isPinned(agent.id),
            isOffline: session.connectionState != .connected || session.isSnapshotStale,
            pulseActive: pulseActive,
            globalStyle: session.globalAvatarStyle,
            timeZone: resolvedTimeZone,
            http: session.http
        )
        .contentShape(Rectangle())
        .onTapGesture {
            onOpenAgent(agent.id)
        }
        .contextMenu {
            rowMenu(agent: agent, isPinned: home.isPinned(agent.id))
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            Button(role: .destructive) {
                deleteCandidate = agent
            } label: {
                Label(L10n.t("删除", "Delete"), systemImage: "trash")
            }
            Button {
                Task { try? await home.toggleReadState(agent) }
            } label: {
                Label(
                    agent.hasUnread ? L10n.t("标为已读", "Mark read") : L10n.t("标为未读", "Mark unread"),
                    systemImage: agent.hasUnread ? "envelope.open" : "envelope.badge"
                )
            }
            .tint(p.blueAccent)
        }
    }

    private func sectionHeader(group: HomeSectionGroup, collapsed: Bool, palette p: RokBotPalette) -> some View {
        Button {
            withAnimation(.easeInOut(duration: RokBotMotion.durBase)) {
                session.home.toggleSection(group.key, rowCount: group.agents.count)
            }
        } label: {
            HStack(spacing: 6) {
                Text(collapsed ? "\(group.key.title) · \(group.agents.count)" : group.key.title)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(p.textSecondary)
                Image(systemName: "chevron.down")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(p.textMuted)
                    .rotationEffect(.degrees(collapsed ? -90 : 0))
                Spacer()
            }
            .padding(.horizontal, 16)
            .padding(.top, RokBotPad.sectionLabelTop)
            .padding(.bottom, RokBotPad.sectionLabelBottom)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityValue(collapsed ? L10n.t("已折叠", "Collapsed") : L10n.t("已展开", "Expanded"))
    }

    @ViewBuilder
    private func officialSectionHeader(section: HomeOfficialSection, collapsed: Bool, palette p: RokBotPalette) -> some View {
        let headerButton = Button {
            withAnimation(.easeInOut(duration: RokBotMotion.durBase)) {
                session.home.toggleOfficialSection(section.id)
            }
        } label: {
            HStack(spacing: 6) {
                if case .pinned = section.kind {
                    Image(systemName: "pin.fill")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(p.textMuted)
                } else if case .custom = section.kind {
                    Image(systemName: "folder")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(p.textMuted)
                }
                Text(section.title)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(p.textSecondary)
                Text("\(section.agents.count)")
                    .font(.system(size: 12, weight: .medium, design: .rounded))
                    .foregroundStyle(p.textMuted)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 1)
                    .background(p.bgSurface2)
                    .clipShape(Capsule())
                Image(systemName: "chevron.down")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(p.textMuted)
                    .rotationEffect(.degrees(collapsed ? -90 : 0))
                Spacer()
            }
            .padding(.horizontal, 16)
            .padding(.top, RokBotPad.sectionLabelTop)
            .padding(.bottom, RokBotPad.sectionLabelBottom)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityValue(collapsed ? L10n.t("已折叠", "Collapsed") : L10n.t("已展开", "Expanded"))

        if case .custom(let customSec) = section.kind {
            headerButton.contextMenu {
                Button {
                    renameSectionText = customSec.name
                    renamingSection = customSec
                } label: {
                    Label(L10n.t("重命名分组", "Rename Section"), systemImage: "pencil")
                }
                Button(role: .destructive) {
                    deletingSection = customSec
                } label: {
                    Label(L10n.t("删除分组", "Delete Section"), systemImage: "trash")
                }
            }
        } else {
            headerButton
        }
    }

    private func emptyStateView(palette p: RokBotPalette) -> some View {
        VStack(spacing: 16) {
            Spacer()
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
                        session.showToast(L10n.t("已移入「\(sec.name)」", "Moved to \"\(sec.name)\""))
                    }
                } label: {
                    if currentSection?.id == sec.id {
                        Label(sec.name, systemImage: "checkmark")
                    } else {
                        Text(sec.name)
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
                    Label(L10n.t("移出分组（其他 Bot）", "Remove from Group"), systemImage: "folder.badge.minus")
                }
            }
            Divider()
            Button {
                newSectionPreselectedIds = [agent.id]
                showNewSectionForm = true
            } label: {
                Label(L10n.t("新建分组…", "New Section…"), systemImage: "folder.badge.plus")
            }
        } label: {
            Label(L10n.t("移入分组", "Move to Group"), systemImage: "folder")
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
            Task { try? await session.home.hideAgent(agent.id) }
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

// MARK: - Home Row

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
        HStack(spacing: 12) {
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
                            Text(draft.text.singleLine)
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
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .frame(minHeight: 72)
    }

    private var rowPreview: String {
        let base: String
        switch groupKey {
        case .pending:
            base = agent.awaitingSummary ?? (agent.pendingAction?.kind == .approval
                ? L10n.t("等待你的确认", "Waiting for your approval")
                : L10n.t("等待你的回复", "Waiting for your reply"))
        case .running:
            if let prog = agent.progressText, !prog.isEmpty {
                base = prog
            } else {
                let raw = agent.previewText
                base = raw.isEmpty ? L10n.t("正在处理…", "Working…") : "\(raw)…"
            }
        case .unread, .read:
            base = agent.previewText
        }

        if agent.isGroup, let authorId = agent.lastMessageAuthorId,
           let author = members.first(where: { $0.id == authorId }) {
            return "\(author.name): \(base)"
        }
        return base
    }
}

// MARK: - New Sheet / Create Bot / Create Group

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
                    icon: "folder.badge.plus",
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

            if hasUnreadNotifications {
                Circle()
                    .fill(p.warning)
                    .frame(width: 7, height: 7)
                    .overlay(Circle().stroke(p.bgCard, lineWidth: 1.5))
                    .offset(x: -5, y: 5)
            }
        }
        .scaleEffect(pressed ? 0.92 : 1)
        .frame(minWidth: RokBotSize.minTouchTarget, minHeight: RokBotSize.minTouchTarget)
        .contentShape(Rectangle())
        .animation(.spring(response: 0.28, dampingFraction: 0.7), value: isGrouped)
        .onTapGesture {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            onTap()
        }
        .onLongPressGesture(minimumDuration: 0.45, perform: {
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            onLongPress()
        }, onPressingChanged: { isPressing in
            withAnimation(.spring(response: 0.25, dampingFraction: 0.65)) { pressed = isPressing }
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

    private struct Swatch: Identifiable {
        let id: String // wire value for `avatarColor`
        let hex: String
    }

    private static let swatches: [Swatch] = [
        Swatch(id: "blue", hex: "#1084FE"),
        Swatch(id: "violet", hex: "#9159FE"),
        Swatch(id: "teal", hex: "#00BCA6"),
        Swatch(id: "orange", hex: "#FF6700"),
        Swatch(id: "magenta", hex: "#FF309B"),
        Swatch(id: "green", hex: "#00C972"),
        Swatch(id: "red", hex: "#FF263C"),
    ]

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

    // MARK: Pieces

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
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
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
                        .frame(width: 62, height: 70)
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
        Color(rokHex: Self.swatches.first(where: { $0.id == colorId })?.hex ?? "#1084FE")
    }

    private func colorSwatches(palette p: RokBotPalette) -> some View {
        HStack(spacing: 0) {
            ForEach(Self.swatches) { sw in
                let selected = sw.id == colorId
                Button {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                    withAnimation(.easeInOut(duration: 0.2)) { colorId = sw.id }
                } label: {
                    Circle()
                        .fill(Color(rokHex: sw.hex))
                        .frame(width: 30, height: 30)
                        .overlay(Circle().stroke(Color.white.opacity(0.9), lineWidth: selected ? 2.5 : 0))
                        .padding(3)
                        .overlay(Circle().stroke(selected ? Color(rokHex: sw.hex) : Color.clear, lineWidth: 2))
                        .scaleEffect(selected ? 1.1 : 1.0)
                }
                .buttonStyle(.plain)
                .frame(maxWidth: .infinity)
                .accessibilityLabel(sw.id)
                .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
            }
        }
    }

    private func stylePills(palette p: RokBotPalette) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(BotAvatarStyle.allCases) { s in
                    let selected = s == style
                    Button {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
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
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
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
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            onCreated(bot)
        } catch {
            UINotificationFeedbackGenerator().notificationOccurred(.error)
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

    private var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let visibleBots = home.agents.filter { !$0.isHiddenFromSidebar }
        NavigationStack {
            List {
                Section(L10n.t("分组名称", "Section name")) {
                    TextField(L10n.t("例如：工作、研发、日常助手", "e.g. Work, Dev, Daily"), text: $name)
                }
                Section(L10n.t("选择要加入此分组的 Bot（可选）", "Select Bots for this section (optional)")) {
                    ForEach(visibleBots) { bot in
                        let selected = selectedIds.contains(bot.id)
                        Button {
                            UIImpactFeedbackGenerator(style: .light).impactOccurred()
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
                                        Text(L10n.t("当前在「\(existing.name)」", "Currently in \"\(existing.name)\""))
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
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            onCreated(trimmedName)
        } catch {
            self.error = error.localizedDescription
        }
    }
}

// MARK: - Search & Notification History Sheets

private struct HomeSearchSheet: View {
    let session: AppSessionViewModel
    let onSelectAgent: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""

    var body: some View {
        NavigationStack {
            List {
                let matchingAgents = session.home.agents.filter {
                    !$0.isHiddenFromSidebar && (query.isEmpty || $0.name.localizedCaseInsensitiveContains(query))
                }
                if !matchingAgents.isEmpty {
                    Section("Bots") {
                        ForEach(matchingAgents) { agent in
                            Button {
                                onSelectAgent(agent.id)
                            } label: {
                                HStack {
                                    AgentAvatarView(agent: agent, size: 32, globalStyle: session.globalAvatarStyle, http: session.http)
                                    Text(agent.name)
                                }
                            }
                        }
                    }
                }

                if !session.home.searchResults.isEmpty {
                    Section(L10n.t("消息结果", "Messages")) {
                        ForEach(session.home.searchResults) { hit in
                            Button {
                                onSelectAgent(hit.agentId)
                            } label: {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(session.home.agent(for: hit.agentId)?.name ?? hit.agentId)
                                        .font(.caption.bold())
                                    Text(hit.snippet)
                                        .font(.subheadline)
                                        .lineLimit(2)
                                }
                            }
                        }
                    }
                }
            }
            .searchable(text: $query, prompt: L10n.t("搜索 Bot 或消息", "Search Bots or messages"))
            .onChange(of: query) { _, next in
                Task { await session.home.search(query: next) }
            }
            .navigationTitle(L10n.t("搜索", "Search"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("关闭", "Close")) { dismiss() }
                }
            }
        }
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
                                UIImpactFeedbackGenerator(style: .light).impactOccurred()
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
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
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
