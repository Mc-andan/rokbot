import RokBotCore
import SwiftUI

struct HomeView: View {
    @Bindable var session: AppSessionViewModel
    let onOpenAgent: (String) -> Void

    @Environment(\.colorScheme) private var scheme
    @State private var showNewSheet: Bool = false
    @State private var showNewBotForm: Bool = false
    @State private var showNewGroupForm: Bool = false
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

                    CircleIconButton(
                        systemName: "bell",
                        accessibilityLabel: L10n.t("通知", "Notifications"),
                        tint: session.hasUnreadNotification ? p.warning : p.textPrimary
                    ) {
                        Task { await session.openNotifications() }
                        showNotificationsSheet = true
                    }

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
                if home.groups.isEmpty {
                    emptyStateView(palette: p)
                } else {
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 0) {
                            ForEach(home.groups) { group in
                                let collapsed = home.collapseState.isCollapsed(group.key, rowCount: group.agents.count)
                                sectionHeader(group: group, collapsed: collapsed, palette: p)

                                if !collapsed {
                                    ForEach(group.agents) { agent in
                                        AgentListRow(
                                            agent: agent,
                                            groupKey: group.key,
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
                                }
                            }
                            Spacer().frame(height: 84)
                        }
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
                        Label(L10n.t("扫码或切换 Host", "Scan or switch Host"), systemImage: "qrcode.viewfinder")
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
                }
            )
            .presentationDetents([.height(250)])
            .presentationCornerRadius(RokBotRadius.sheet)
        }
        .sheet(isPresented: $showNewBotForm) {
            CreateBotSheet(home: home) { created in
                showNewBotForm = false
                onOpenAgent(created.id)
            }
        }
        .sheet(isPresented: $showNewGroupForm) {
            CreateGroupSheet(home: home) { created in
                showNewGroupForm = false
                onOpenAgent(created.id)
            }
        }
        .sheet(isPresented: $showSearchSheet) {
            HomeSearchSheet(session: session) { agentId in
                showSearchSheet = false
                onOpenAgent(agentId)
            }
        }
        .sheet(isPresented: $showNotificationsSheet) {
            NotificationHistorySheet(session: session) { agentId in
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
        Button {
            Task { try? await session.home.togglePin(agent.id) }
        } label: {
            Label(isPinned ? L10n.t("取消置顶", "Unpin") : L10n.t("置顶", "Pin"), systemImage: isPinned ? "pin.slash" : "pin")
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

private struct CreateBotSheet: View {
    let home: HomeViewModel
    let onCreated: (AgentSummary) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    @State private var name = ""
    @State private var title = ""
    @State private var description = ""
    @State private var error: String?
    @State private var isCreating = false

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        NavigationStack {
            Form {
                Section(L10n.t("基本信息", "Details")) {
                    TextField(L10n.t("名称（必填）", "Name (required)"), text: $name)
                    TextField(L10n.t("角色副标题（可选）", "Subtitle (optional)"), text: $title)
                }
                Section(L10n.t("指令 / 描述（可选）", "Instructions (optional)")) {
                    TextEditor(text: $description)
                        .frame(minHeight: 100)
                }
                if let error {
                    Text(error).foregroundStyle(p.danger)
                }
            }
            .navigationTitle(L10n.t("新建 Bot", "New Bot"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("取消", "Cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.t("创建", "Create")) {
                        Task { await create() }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || isCreating)
                }
            }
        }
    }

    private func create() async {
        isCreating = true
        defer { isCreating = false }
        do {
            let bot = try await home.createBot(
                name: name.trimmingCharacters(in: .whitespacesAndNewlines),
                title: title.isEmpty ? nil : title,
                description: description.isEmpty ? nil : description
            )
            onCreated(bot)
        } catch {
            self.error = error.localizedDescription
        }
    }
}

private struct CreateGroupSheet: View {
    let home: HomeViewModel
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
                            HStack {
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

private struct NotificationHistorySheet: View {
    let session: AppSessionViewModel
    let onOpenAgent: (String) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                if session.notifications.isEmpty {
                    ContentUnavailableView(
                        L10n.t("暂无通知", "No notifications"),
                        systemImage: "bell.slash"
                    )
                } else {
                    ForEach(session.notifications) { item in
                        Button {
                            if let aid = item.agentId {
                                onOpenAgent(aid)
                            }
                        } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(item.title).font(.headline)
                                if !item.body.isEmpty {
                                    Text(item.body).font(.subheadline).foregroundStyle(.secondary).lineLimit(3)
                                }
                            }
                        }
                    }
                }
            }
            .navigationTitle(L10n.t("通知历史", "Notifications"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("关闭", "Close")) { dismiss() }
                }
            }
        }
    }
}
