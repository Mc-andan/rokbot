import PhotosUI
import RokBotCore
import SwiftUI
import UniformTypeIdentifiers

struct BotDetailView: View {
    let agentId: String
    @Bindable var session: AppSessionViewModel
    let onBack: () -> Void
    let onDeleted: () -> Void
    let onOpenAgent: (String) -> Void

    @State private var vm: BotDetailViewModel
    @Environment(\.colorScheme) private var scheme

    @State private var showEditSheet = false
    @State private var showInstructionsSheet = false
    @State private var showRoutinesSheet = false
    @State private var showLibrarySheet = false
    @State private var showContextSheet = false
    @State private var showModelSheet = false
    @State private var showMembersSheet = false
    @State private var showAvatarStyleSheet = false
    @State private var showToolPermissionsSheet = false
    @State private var showSkillsSheet = false
    @State private var showGenerateAvatar = false
    @State private var showDeleteConfirm = false
    @State private var showVNC = false
    @State private var vncURL: URL?
    @State private var vncToken: String?
    @State private var selectedPhoto: PhotosPickerItem?
    @State private var showPhotoPicker = false
    @State private var avatarPrompt = ""
    @State private var showAvatarOptions = false

    init(agentId: String, session: AppSessionViewModel, onBack: @escaping () -> Void, onDeleted: @escaping () -> Void, onOpenAgent: @escaping (String) -> Void) {
        self.agentId = agentId
        self.session = session
        self.onBack = onBack
        self.onDeleted = onDeleted
        self.onOpenAgent = onOpenAgent
        _vm = State(initialValue: BotDetailViewModel(agentId: agentId, session: session))
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let agent = vm.agent ?? AgentSummary(id: agentId, name: agentId)

        VStack(spacing: 0) {
            HStack {
                CircleIconButton(systemName: "chevron.left", accessibilityLabel: L10n.t("返回", "Back"), action: onBack)
                Spacer()
                Menu {
                    if !agent.isGroup {
                        Button {
                            Task {
                                if let dup = try? await vm.duplicate() {
                                    onOpenAgent(dup.id)
                                }
                            }
                        } label: {
                            Label(L10n.t("复制 Bot", "Duplicate"), systemImage: "doc.on.doc")
                        }
                        Button {
                            showAvatarStyleSheet = true
                        } label: {
                            Label(L10n.t("外观样式与轮廓配色", "Appearance style & shape"), systemImage: "paintbrush")
                        }
                        Button {
                            showGenerateAvatar = true
                        } label: {
                            Label(L10n.t("AI 生成头像", "AI Generate Avatar"), systemImage: "sparkles")
                        }
                        Button {
                            showPhotoPicker = true
                        } label: {
                            Label(L10n.t("从相册选择头像", "Choose Photo"), systemImage: "photo")
                        }
                        if agent.avatarUrl != nil || agent.avatarDataUrl != nil {
                            Button(role: .destructive) {
                                Task {
                                    await AvatarImageCache.shared.clear(for: agentId)
                                    try? await vm.clearAvatar()
                                }
                            } label: {
                                Label(L10n.t("清除自定义头像", "Clear Custom Avatar"), systemImage: "arrow.uturn.backward")
                            }
                        }
                    }
                    Divider()
                    Button(role: .destructive) {
                        showDeleteConfirm = true
                    } label: {
                        Label(L10n.t("删除 Bot", "Delete Bot"), systemImage: "trash")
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
            }
            .padding(.horizontal, RokBotPad.headerHorizontal)
            .padding(.vertical, RokBotPad.headerVertical)

            ScrollView {
                VStack(spacing: 18) {
                    // Hero (UX_SPEC §5)
                    VStack(spacing: 10) {
                        Button {
                            UIImpactFeedbackGenerator(style: .light).impactOccurred()
                            if agent.isGroup {
                                showEditSheet = true
                            } else {
                                showAvatarOptions = true
                            }
                        } label: {
                            AgentAvatarView(
                                agent: agent,
                                members: session.home.memberAvatars(for: agent),
                                size: RokBotSize.detailAvatar,
                                globalStyle: session.globalAvatarStyle,
                                http: session.http
                            )
                            .overlay(alignment: .bottomTrailing) {
                                Image(systemName: "paintbrush.pointed.fill")
                                    .font(.system(size: 11, weight: .bold))
                                    .foregroundStyle(p.accentText)
                                    .frame(width: 26, height: 26)
                                    .background(Circle().fill(p.accent))
                                    .overlay(Circle().stroke(p.bgPaper, lineWidth: 2))
                                    .offset(x: 2, y: 2)
                            }
                        }
                        .buttonStyle(AvatarHeroPressStyle())
                        .accessibilityLabel(L10n.t("自定义头像与外观", "Customize avatar & style"))

                        Text(agent.name)
                            .font(.system(size: 24, weight: .bold))
                            .foregroundStyle(p.textPrimary)

                        if !agent.title.isEmpty {
                            Text(agent.title)
                                .font(.system(size: 14))
                                .foregroundStyle(p.textSecondary)
                        }

                        Button {
                            showEditSheet = true
                        } label: {
                            Text(L10n.t("编辑", "Edit"))
                                .font(.system(size: 14, weight: .semibold))
                                .foregroundStyle(p.textPrimary)
                                .padding(.horizontal, 18)
                                .frame(height: 34)
                                .background(p.bgSurface2)
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.top, 8)

                    // Card 1: Routines, Library, Computer (or Members for Groups)
                    RokBotCardGroup {
                        if agent.isGroup {
                            detailRow(icon: "person.2", title: L10n.t("群聊成员", "Members"), trailing: "\(agent.memberIds.count)/6", palette: p) {
                                showMembersSheet = true
                            }
                            RokBotDivider()
                            detailRow(icon: "folder", title: L10n.t("资料库", "Library"), palette: p) {
                                showLibrarySheet = true
                            }
                        } else {
                            detailRow(icon: "clock", title: L10n.t("例行任务", "Routines"), trailing: vm.automations.isEmpty ? nil : "\(vm.automations.count)", palette: p) {
                                showRoutinesSheet = true
                            }
                            RokBotDivider()
                            detailRow(icon: "folder", title: L10n.t("资料库", "Library"), trailing: vm.libraryFiles.isEmpty ? nil : "\(vm.libraryFiles.count)", palette: p) {
                                showLibrarySheet = true
                            }
                            RokBotDivider()
                            detailRow(
                                icon: "desktopcomputer",
                                title: L10n.t("电脑", "Computer"),
                                trailing: vm.isEnsuringComputer ? L10n.t("启动中…", "Starting…") : computerStateLabel(vm.computerStatus.state),
                                palette: p
                            ) {
                                Task { await openComputer() }
                            }
                        }
                    }

                    // Card 2: Appearance Style, Instructions, Skills & Tool Permissions
                    RokBotCardGroup {
                        if !agent.isGroup {
                            let resolvedStyle = session.resolvedAvatarStyle(for: agent)
                            detailRow(
                                icon: "sparkles",
                                title: L10n.t("外观样式", "Appearance style"),
                                trailing: L10n.isChinese ? resolvedStyle.nameZh : resolvedStyle.nameEn,
                                palette: p
                            ) {
                                showAvatarStyleSheet = true
                            }
                            RokBotDivider()
                        }
                        detailRow(icon: "doc.text", title: L10n.t("指令", "Instructions"), palette: p) {
                            showInstructionsSheet = true
                        }
                        if !agent.isGroup {
                            RokBotDivider()
                            detailRow(
                                icon: "wand.and.stars",
                                title: L10n.t("技能", "Skills"),
                                trailing: vm.skills.isEmpty ? nil : "\(vm.skills.count)",
                                palette: p
                            ) {
                                showSkillsSheet = true
                            }
                            RokBotDivider()
                            detailRow(
                                icon: "lock.shield",
                                title: L10n.t("工具与权限", "Tools & Permissions"),
                                trailing: vm.toolPermissions.defaultLevel.label,
                                palette: p
                            ) {
                                showToolPermissionsSheet = true
                            }
                        }
                    }

                    // Card 3: Model (non-group only)
                    if !agent.isGroup {
                        RokBotCardGroup {
                            detailRow(icon: "cpu", title: L10n.t("模型", "Model"), trailing: vm.modelProfileName ?? L10n.t("默认", "Default"), palette: p) {
                                showModelSheet = true
                            }
                        }
                    }

                    // Card 4: Context
                    RokBotCardGroup {
                        let used = vm.contextInfo?["usedTokens"]?.int ?? 0
                        let win = max(1, vm.contextInfo?["contextWindowTokens"]?.int ?? 1)
                        VStack(spacing: 8) {
                            detailRow(icon: "square.stack.3d.up", title: L10n.t("上下文", "Context"), trailing: vm.contextInfo != nil ? "\(used)/\(win)" : nil, palette: p) {
                                showContextSheet = true
                            }
                            if vm.contextInfo != nil {
                                ProgressView(value: Double(used), total: Double(win))
                                    .tint(p.blueAccent)
                                    .padding(.horizontal, 16)
                                    .padding(.bottom, 12)
                            }
                        }
                    }

                    // Card 5: Notifications
                    VStack(alignment: .leading, spacing: 6) {
                        RokBotCardGroup {
                            HStack {
                                Text(L10n.t("通知", "Notifications"))
                                    .font(.system(size: RokBotType.navRowSize))
                                    .foregroundStyle(p.textPrimary)
                                Spacer()
                                Toggle("", isOn: Binding(
                                    get: { agent.notifyOnUpdatesEnabled },
                                    set: { _ in Task { try? await vm.toggleNotifications() } }
                                ))
                                .labelsHidden()
                                .toggleStyle(RokBotToggleStyle())
                            }
                            .padding(.horizontal, 16)
                            .frame(minHeight: RokBotSize.rowMin)
                        }
                        Text(L10n.t("当 Bot 完成或等待你时通知", "Get notified when this Bot finishes or is waiting for you"))
                            .font(.system(size: 13))
                            .foregroundStyle(p.textMuted)
                            .padding(.horizontal, 6)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 32)
            }
        }
        .background(p.bgPaper.ignoresSafeArea())
        .navigationBarBackButtonHidden(true)
        .task { await vm.load() }
        .photosPicker(isPresented: $showPhotoPicker, selection: $selectedPhoto, matching: .images)
        .onChange(of: selectedPhoto) { _, item in
            Task {
                if let item, let data = try? await item.loadTransferable(type: Data.self) {
                    let pngBase64 = Self.normalizedAvatarPNGBase64(from: data) ?? data.base64EncodedString()
                    await AvatarImageCache.shared.clear(for: agentId)
                    try? await vm.uploadAvatar(pngBase64: pngBase64)
                }
                selectedPhoto = nil
            }
        }
        .sheet(isPresented: $showAvatarOptions) {
            BotAvatarStudioSheet(
                agent: agent,
                session: session,
                onStyleAndShape: {
                    showAvatarOptions = false
                    showAvatarStyleSheet = true
                },
                onPickPhoto: {
                    showAvatarOptions = false
                    showPhotoPicker = true
                },
                onGenerateAI: {
                    showAvatarOptions = false
                    showGenerateAvatar = true
                },
                onClearAvatar: {
                    showAvatarOptions = false
                    Task {
                        await AvatarImageCache.shared.clear(for: agentId)
                        try? await vm.clearAvatar()
                    }
                }
            )
            .presentationDetents([.height(470)])
            .presentationCornerRadius(RokBotRadius.sheet)
        }
        .sheet(isPresented: $showGenerateAvatar) {
            GenerateAvatarSheet(
                agent: agent,
                session: session,
                vm: vm,
                initialPrompt: avatarPrompt
            ) {
                showGenerateAvatar = false
            }
        }
        .confirmationDialog(L10n.t("删除 Bot？", "Delete Bot?"), isPresented: $showDeleteConfirm, titleVisibility: .visible) {
            Button(L10n.t("删除", "Delete"), role: .destructive) {
                Task {
                    do {
                        try await vm.deleteBot()
                        onDeleted()
                    } catch {
                        // `vm` already surfaced the failure toast; stay on the page.
                    }
                }
            }
            Button(L10n.t("取消", "Cancel"), role: .cancel) {}
        }
        .sheet(isPresented: $showEditSheet) {
            EditBotProfileSheet(agent: agent) { n, t, d in
                try? await vm.updateProfile(name: n, title: t, description: d)
            }
        }
        .sheet(isPresented: $showInstructionsSheet) {
            EditInstructionsSheet(agent: agent) { desc in
                try? await vm.updateProfile(name: agent.name, title: agent.title, description: desc)
            }
        }
        .sheet(isPresented: $showRoutinesSheet) {
            RoutinesSheet(vm: vm)
        }
        .sheet(isPresented: $showLibrarySheet) {
            LibraryFilesSheet(vm: vm)
        }
        .sheet(isPresented: $showContextSheet) {
            ContextInspectorSheet(agentId: agentId, session: session)
        }
        .sheet(isPresented: $showModelSheet) {
            BotModelPickerSheet(vm: vm)
        }
        .sheet(isPresented: $showMembersSheet) {
            GroupMembersSheet(
                vm: vm,
                session: session,
                allBots: session.home.agents.filter { !$0.isGroup && !$0.isHiddenFromSidebar }
            )
        }
        .fullScreenCover(isPresented: $showAvatarStyleSheet) {
            AvatarStyleView(session: session, targetAgentId: agentId)
        }
        .sheet(isPresented: $showToolPermissionsSheet) {
            BotToolPermissionsSheet(vm: vm)
        }
        .sheet(isPresented: $showSkillsSheet) {
            BotSkillsSheet(vm: vm)
        }
        .sheet(isPresented: $showVNC) {
            if let vncURL {
                VNCWebViewSheet(title: agent.name, vncURL: vncURL, token: vncToken) {
                    Task { await vm.handBackComputer() }
                }
            }
        }
    }

    private func detailRow(icon: String, title: String, trailing: String? = nil, palette p: RokBotPalette, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .font(.system(size: 17))
                    .foregroundStyle(p.textSecondary)
                    .frame(width: 24)
                Text(title)
                    .font(.system(size: RokBotType.navRowSize))
                    .foregroundStyle(p.textPrimary)
                Spacer()
                if let trailing, !trailing.isEmpty {
                    Text(trailing)
                        .font(.system(size: 14))
                        .foregroundStyle(p.textMuted)
                }
                ChevronGlyph()
            }
            .padding(.horizontal, 16)
            .frame(minHeight: RokBotSize.rowMin)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func computerStateLabel(_ state: String) -> String {
        switch state {
        case "running": return L10n.t("运行中", "Running")
        case "starting": return L10n.t("启动中", "Starting")
        case "error": return L10n.t("异常", "Error")
        default: return L10n.t("空闲", "Idle")
        }
    }

    private func openComputer() async {
        guard let status = await vm.ensureComputer(),
              let path = status.vncUrl,
              let url = await session.http.resolveAbsoluteURL(pathOrUrl: path) else {
            session.showToast(L10n.t("电脑尚未就绪", "Computer not ready"))
            return
        }
        vncToken = await session.http.currentToken()
        vncURL = url
        showVNC = true
    }

    private static func normalizedAvatarPNGBase64(from data: Data) -> String? {
        guard let image = UIImage(data: data) else { return nil }
        let targetSize = CGSize(width: 256, height: 256)
        let renderer = UIGraphicsImageRenderer(size: targetSize)
        let cropped = renderer.image { _ in
            let scale = max(targetSize.width / image.size.width, targetSize.height / image.size.height)
            let drawW = image.size.width * scale
            let drawH = image.size.height * scale
            let rect = CGRect(
                x: (targetSize.width - drawW) / 2,
                y: (targetSize.height - drawH) / 2,
                width: drawW,
                height: drawH
            )
            image.draw(in: rect)
        }
        return cropped.pngData()?.base64EncodedString()
    }
}

private struct EditBotProfileSheet: View {
    let agent: AgentSummary
    let onSave: (String, String, String) async -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var title: String
    @State private var description: String

    init(agent: AgentSummary, onSave: @escaping (String, String, String) async -> Void) {
        self.agent = agent
        self.onSave = onSave
        _name = State(initialValue: agent.name)
        _title = State(initialValue: agent.title)
        _description = State(initialValue: agent.description)
    }

    var body: some View {
        NavigationStack {
            Form {
                TextField(L10n.t("名称", "Name"), text: $name)
                TextField(L10n.t("副标题", "Title"), text: $title)
                TextEditor(text: $description).frame(minHeight: 120)
            }
            .navigationTitle(L10n.t("编辑资料", "Edit Bot"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(L10n.t("取消", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.t("保存", "Save")) {
                        Task { await onSave(name, title, description); dismiss() }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
    }
}

private struct EditInstructionsSheet: View {
    let agent: AgentSummary
    let onSave: (String) async -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var text: String

    init(agent: AgentSummary, onSave: @escaping (String) async -> Void) {
        self.agent = agent
        self.onSave = onSave
        _text = State(initialValue: agent.description)
    }

    var body: some View {
        NavigationStack {
            TextEditor(text: $text)
                .padding(12)
                .navigationTitle(L10n.t("指令", "Instructions"))
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button(L10n.t("取消", "Cancel")) { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button(L10n.t("保存", "Save")) {
                            Task { await onSave(text); dismiss() }
                        }
                    }
                }
        }
    }
}

private struct RoutinesSheet: View {
    @Bindable var vm: BotDetailViewModel
    @Environment(\.dismiss) private var dismiss
    @State private var showEditor = false
    @State private var editingItem: JSONValue?

    var body: some View {
        NavigationStack {
            List {
                if vm.automations.isEmpty {
                    ContentUnavailableView(L10n.t("暂无例行任务", "No routines"), systemImage: "clock")
                } else {
                    ForEach(Array(vm.automations.enumerated()), id: \.offset) { _, item in
                        let id = item["id"]?.text ?? ""
                        let name = item["name"]?.text ?? "Routine"
                        let cron = item["cron"]?.text ?? ""
                        let enabled = item["enabled"]?.bool ?? true
                        HStack {
                            Button {
                                editingItem = item
                                showEditor = true
                            } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(name).font(.headline)
                                    if !cron.isEmpty { Text(cron).font(.caption.monospaced()).foregroundStyle(.secondary) }
                                }
                            }
                            .buttonStyle(.plain)
                            Spacer()
                            Button(L10n.t("运行", "Run")) {
                                Task { await vm.runAutomationNow(id: id) }
                            }
                            .buttonStyle(.bordered)
                            Toggle("", isOn: Binding(get: { enabled }, set: { val in
                                Task { await vm.toggleAutomation(id: id, enabled: val) }
                            }))
                            .labelsHidden()
                            .toggleStyle(RokBotToggleStyle())
                        }
                        .swipeActions {
                            Button(L10n.t("删除", "Delete"), role: .destructive) {
                                Task { await vm.deleteAutomation(id: id) }
                            }
                        }
                    }
                }
            }
            .navigationTitle(L10n.t("例行任务", "Routines"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(L10n.t("关闭", "Close")) { dismiss() } }
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        editingItem = nil
                        showEditor = true
                    } label: {
                        Image(systemName: "plus")
                    }
                }
            }
            .sheet(isPresented: $showEditor) {
                RoutineEditorSheet(vm: vm, existing: editingItem)
            }
        }
    }
}

private struct RoutineEditorSheet: View {
    @Bindable var vm: BotDetailViewModel
    let existing: JSONValue?
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var cron = "0 9 * * *"
    @State private var prompt = ""
    @State private var enabled = true

    var body: some View {
        NavigationStack {
            Form {
                TextField(L10n.t("任务名称", "Routine name"), text: $name)
                TextField("Cron (0 9 * * *)", text: $cron)
                    .font(.system(size: 14, design: .monospaced))
                    .textInputAutocapitalization(.never)
                Toggle(L10n.t("启用", "Enabled"), isOn: $enabled)
                    .toggleStyle(RokBotToggleStyle())
                Section(L10n.t("执行提示词", "Prompt")) {
                    TextEditor(text: $prompt).frame(minHeight: 110)
                }
            }
            .navigationTitle(existing == nil ? L10n.t("新建例行任务", "New Routine") : L10n.t("编辑例行任务", "Edit Routine"))
            .navigationBarTitleDisplayMode(.inline)
            .onAppear {
                if let existing {
                    name = existing["name"]?.text ?? ""
                    cron = existing["cron"]?.text ?? "0 9 * * *"
                    prompt = existing["prompt"]?.text ?? ""
                    enabled = existing["enabled"]?.bool ?? true
                }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(L10n.t("取消", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.t("保存", "Save")) {
                        Task {
                            if let id = existing?["id"]?.text {
                                await vm.updateAutomation(id: id, name: name, prompt: prompt, cron: cron, enabled: enabled)
                            } else {
                                await vm.createAutomation(name: name, prompt: prompt, cron: cron)
                            }
                            dismiss()
                        }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }
}

private struct BotSkillsSheet: View {
    @Bindable var vm: BotDetailViewModel
    @Environment(\.dismiss) private var dismiss
    @State private var showEditor = false
    @State private var editingSkill: JSONValue?
    @State private var deleteCandidate: JSONValue?

    var body: some View {
        NavigationStack {
            List {
                if vm.skills.isEmpty {
                    VStack(spacing: 14) {
                        ContentUnavailableView(L10n.t("暂无技能", "No skills"), systemImage: "wand.and.stars")
                        Button {
                            editingSkill = nil
                            showEditor = true
                        } label: {
                            Label(L10n.t("新建技能", "New Skill"), systemImage: "plus")
                                .font(.system(size: 15, weight: .semibold))
                        }
                        .buttonStyle(.borderedProminent)
                    }
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
                } else {
                    ForEach(Array(vm.skills.enumerated()), id: \.offset) { _, skill in
                        let name = skill["name"]?.text ?? skill["id"]?.text ?? "Skill"
                        let summary = skill["summary"]?.text ?? skill["content"]?.text ?? ""
                        Button {
                            editingSkill = skill
                            showEditor = true
                        } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(name).font(.headline)
                                if !summary.isEmpty {
                                    Text(summary).font(.caption).foregroundStyle(.secondary).lineLimit(2)
                                }
                            }
                        }
                        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                            if skill["id"]?.text != nil {
                                Button(role: .destructive) {
                                    deleteCandidate = skill
                                } label: {
                                    Label(L10n.t("删除", "Delete"), systemImage: "trash")
                                }
                            }
                        }
                    }
                }
            }
            .navigationTitle(L10n.t("技能", "Skills"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(L10n.t("关闭", "Close")) { dismiss() } }
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        editingSkill = nil
                        showEditor = true
                    } label: {
                        Image(systemName: "plus")
                    }
                    .accessibilityLabel(L10n.t("新建技能", "New Skill"))
                }
            }
            .sheet(isPresented: $showEditor) {
                SkillEditorSheet(vm: vm, existing: editingSkill)
            }
            .confirmationDialog(
                L10n.t("删除技能？", "Delete skill?"),
                isPresented: Binding(get: { deleteCandidate != nil }, set: { if !$0 { deleteCandidate = nil } }),
                titleVisibility: .visible
            ) {
                Button(L10n.t("删除", "Delete"), role: .destructive) {
                    if let sid = deleteCandidate?["id"]?.text {
                        Task { await vm.deleteSkill(skillId: sid) }
                    }
                    deleteCandidate = nil
                }
                Button(L10n.t("取消", "Cancel"), role: .cancel) { deleteCandidate = nil }
            }
        }
    }
}

private struct SkillEditorSheet: View {
    @Bindable var vm: BotDetailViewModel
    let existing: JSONValue?
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var content = ""
    @State private var revisions: [JSONValue] = []
    @State private var showDeleteConfirm = false

    var body: some View {
        NavigationStack {
            Form {
                TextField(L10n.t("技能名称", "Skill name"), text: $name)
                Section(L10n.t("技能指令", "Skill content")) {
                    TextEditor(text: $content).frame(minHeight: 160)
                }
                if let sid = existing?["id"]?.text {
                    Section {
                        Button(role: .destructive) {
                            showDeleteConfirm = true
                        } label: {
                            Label(L10n.t("删除技能", "Delete Skill"), systemImage: "trash")
                        }
                        .confirmationDialog(L10n.t("删除技能？", "Delete skill?"), isPresented: $showDeleteConfirm, titleVisibility: .visible) {
                            Button(L10n.t("删除", "Delete"), role: .destructive) {
                                Task {
                                    await vm.deleteSkill(skillId: sid)
                                    dismiss()
                                }
                            }
                            Button(L10n.t("取消", "Cancel"), role: .cancel) {}
                        }
                    }
                }
                if !revisions.isEmpty {
                    Section(L10n.t("历史版本", "Revisions")) {
                        ForEach(Array(revisions.enumerated()), id: \.offset) { _, rev in
                            let rid = rev["id"]?.text ?? ""
                            let ver = rev["version"]?.int ?? 1
                            HStack {
                                Text("v\(ver)")
                                Spacer()
                                Button(L10n.t("恢复", "Restore")) {
                                    if let sid = existing?["id"]?.text {
                                        Task {
                                            await vm.restoreSkillRevision(skillId: sid, revisionId: rid)
                                            dismiss()
                                        }
                                    }
                                }
                                .buttonStyle(.bordered)
                            }
                        }
                    }
                }
            }
            .navigationTitle(existing == nil ? L10n.t("新建技能", "New Skill") : L10n.t("编辑技能", "Edit Skill"))
            .navigationBarTitleDisplayMode(.inline)
            .task {
                if let existing {
                    name = existing["name"]?.text ?? ""
                    content = existing["content"]?.text ?? ""
                    if let sid = existing["id"]?.text {
                        revisions = await vm.loadSkillRevisions(skillId: sid)
                    }
                }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(L10n.t("取消", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.t("保存", "Save")) {
                        Task {
                            await vm.saveSkill(skillId: existing?["id"]?.text, name: name, content: content)
                            dismiss()
                        }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }
}

private struct LibraryFilesSheet: View {
    @Bindable var vm: BotDetailViewModel
    @Environment(\.dismiss) private var dismiss
    @State private var showImporter = false

    var body: some View {
        NavigationStack {
            List {
                if vm.libraryFiles.isEmpty {
                    ContentUnavailableView(L10n.t("资料库为空", "Library empty"), systemImage: "folder")
                } else {
                    ForEach(Array(vm.libraryFiles.enumerated()), id: \.offset) { _, file in
                        let name = file["name"]?.text ?? "file"
                        let bytes = file["sizeBytes"]?.int ?? 0
                        HStack {
                            VStack(alignment: .leading) {
                                Text(name).font(.body)
                                Text(ByteCountFormatter.string(fromByteCount: Int64(bytes), countStyle: .file))
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                        }
                        .swipeActions {
                            Button(L10n.t("删除", "Delete"), role: .destructive) {
                                Task { try? await vm.deleteFile(name: name) }
                            }
                        }
                    }
                }
            }
            .navigationTitle(L10n.t("资料库", "Library"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(L10n.t("关闭", "Close")) { dismiss() } }
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showImporter = true } label: { Image(systemName: "plus") }
                }
            }
            .fileImporter(isPresented: $showImporter, allowedContentTypes: [.item]) { res in
                if case .success(let url) = res {
                    let ok = url.startAccessingSecurityScopedResource()
                    defer { if ok { url.stopAccessingSecurityScopedResource() } }
                    if let data = try? Data(contentsOf: url) {
                        Task { try? await vm.uploadFile(name: url.lastPathComponent, data: data) }
                    }
                }
            }
        }
    }
}

private struct BotModelPickerSheet: View {
    @Bindable var vm: BotDetailViewModel
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Button {
                    Task {
                        try? await vm.setBotModelRoute(profileId: nil)
                        dismiss()
                    }
                } label: {
                    HStack {
                        Text(L10n.t("跟随 Host 默认路由", "Follow Host Default"))
                        Spacer()
                        if vm.modelProfileId == nil {
                            Image(systemName: "checkmark")
                        }
                    }
                }

                ForEach(vm.availableProfiles, id: \.id) { prof in
                    Button {
                        Task {
                            try? await vm.setBotModelRoute(profileId: prof.id)
                            dismiss()
                        }
                    } label: {
                        HStack {
                            Text(prof.name)
                            Spacer()
                            if vm.modelProfileId == prof.id {
                                Image(systemName: "checkmark")
                            }
                        }
                    }
                }
            }
            .navigationTitle(L10n.t("选择模型", "Bot model"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(L10n.t("关闭", "Close")) { dismiss() } }
            }
        }
    }
}

private struct GroupMembersSheet: View {
    @Bindable var vm: BotDetailViewModel
    let session: AppSessionViewModel
    let allBots: [AgentSummary]
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @State private var selected: [String] = []

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        NavigationStack {
            List(allBots) { bot in
                let active = selected.contains(bot.id)
                Button {
                    if active {
                        if selected.count > 1 { selected.removeAll { $0 == bot.id } }
                    } else if selected.count < 6 {
                        selected.append(bot.id)
                    }
                } label: {
                    HStack(spacing: 10) {
                        AgentAvatarView(
                            agent: bot,
                            size: 28,
                            globalStyle: session.globalAvatarStyle,
                            http: session.http
                        )
                        Text(bot.name)
                            .foregroundStyle(p.textPrimary)
                        Spacer()
                        if active {
                            Image(systemName: "checkmark.circle.fill")
                                .foregroundStyle(p.blueAccent)
                        }
                    }
                }
            }
            .navigationTitle(L10n.t("群聊成员 (最多 6 个)", "Members (max 6)"))
            .navigationBarTitleDisplayMode(.inline)
            .onAppear { selected = vm.agent?.memberIds ?? [] }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(L10n.t("取消", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.t("保存", "Save")) {
                        Task {
                            try? await vm.updateGroupMembers(selected)
                            dismiss()
                        }
                    }
                }
            }
        }
    }
}

// MARK: - Full Avatar Studio & AI Generate Preview Sheets

private struct BotAvatarStudioSheet: View {
    let agent: AgentSummary
    let session: AppSessionViewModel
    let onStyleAndShape: () -> Void
    let onPickPhoto: () -> Void
    let onGenerateAI: () -> Void
    let onClearAvatar: () -> Void

    @Environment(\.colorScheme) private var scheme

    private var hasCustomImage: Bool {
        (agent.avatarUrl?.isEmpty == false) || (agent.avatarDataUrl?.isEmpty == false)
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        VStack(spacing: 16) {
            VStack(spacing: 8) {
                AgentAvatarView(
                    agent: agent,
                    size: 76,
                    globalStyle: session.globalAvatarStyle,
                    http: session.http
                )
                Text(L10n.t("自定义头像与外观", "Avatar Studio"))
                    .font(.system(size: 18, weight: .bold))
                    .foregroundStyle(p.textPrimary)
            }
            .padding(.top, 10)

            RokBotCardGroup {
                studioRow(
                    icon: "paintbrush.pointed",
                    title: L10n.t("外观样式与轮廓配色", "Style, Shape & Color"),
                    subtitle: L10n.t("6 种有机轮廓 · 7 种活力配色 · 5 款灵动样式", "6 organic shapes · 7 colors · 5 living styles"),
                    palette: p,
                    action: onStyleAndShape
                )
                RokBotDivider()
                studioRow(
                    icon: "photo.on.rectangle",
                    title: L10n.t("从相册选择头像", "Choose Photo"),
                    subtitle: L10n.t("上传本地图片作为 Bot 头像", "Upload a local photo as Bot avatar"),
                    palette: p,
                    action: onPickPhoto
                )
                RokBotDivider()
                studioRow(
                    icon: "sparkles",
                    title: L10n.t("AI 生成头像", "AI Generate Avatar"),
                    subtitle: L10n.t("输入提示词或选择风格，预览后设为头像", "Generate a 256×256 preview and apply"),
                    palette: p,
                    action: onGenerateAI
                )
                RokBotDivider()
                studioRow(
                    icon: "arrow.uturn.backward",
                    title: L10n.t("清除自定义头像", "Clear Custom Avatar"),
                    subtitle: hasCustomImage
                        ? L10n.t("恢复默认灵动有机 Bot 头像", "Restore default living organic Bot avatar")
                        : L10n.t("当前已使用灵动有机头像", "Currently using living organic avatar"),
                    destructive: hasCustomImage,
                    palette: p,
                    action: onClearAvatar
                )
            }

            Spacer()
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .background(p.bgPaper.ignoresSafeArea())
    }

    private func studioRow(
        icon: String,
        title: String,
        subtitle: String,
        destructive: Bool = false,
        palette p: RokBotPalette,
        action: @escaping () -> Void
    ) -> some View {
        Button {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            action()
        } label: {
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(destructive ? p.danger : p.textPrimary)
                    .frame(width: 40, height: 40)
                    .background(p.bgSurface2)
                    .clipShape(Circle())
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.system(size: 15.5, weight: .semibold))
                        .foregroundStyle(destructive ? p.danger : p.textPrimary)
                    Text(subtitle)
                        .font(.system(size: 12))
                        .foregroundStyle(p.textSecondary)
                        .lineLimit(1)
                }
                Spacer()
                ChevronGlyph()
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

private struct GenerateAvatarSheet: View {
    let agent: AgentSummary
    let session: AppSessionViewModel
    @Bindable var vm: BotDetailViewModel
    let initialPrompt: String
    let onApplied: () -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    @State private var prompt: String = ""
    @State private var generatedBase64: String?
    @State private var generatedImage: UIImage?
    @State private var isGenerating = false
    @State private var isApplying = false
    @State private var errorMessage: String?

    private static let styleChips: [(label: String, prompt: String)] = [
        (L10n.t("赛博工程师", "Cyber Engineer"), L10n.t("赛博工程师，霓虹蓝紫光影，极简精致头像", "Cyberpunk engineer portrait, neon blue violet lighting, crisp avatar")),
        (L10n.t("星空猫咪", "Starry Cat"), L10n.t("星空猫咪，深邃银河与暖金星光，柔和插画头像", "Starry galaxy cat portrait, warm golden stars, soft illustration avatar")),
        (L10n.t("温暖柴犬", "Warm Shiba"), L10n.t("温暖柴犬，阳光奶油色调，治愈系扁平插画头像", "Warm Shiba Inu portrait, sunny cream palette, cozy flat illustration avatar")),
        (L10n.t("极简几何", "Minimal Geo"), L10n.t("极简几何艺术头像，高级感渐变与柔和留白", "Minimalist geometric abstract avatar, refined gradient and clean negative space")),
    ]

    private var trimmedPrompt: String {
        prompt.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        NavigationStack {
            ScrollView {
                VStack(spacing: 18) {
                    // Live 256x256 Preview Stage
                    VStack(spacing: 10) {
                        ZStack {
                            RoundedRectangle(cornerRadius: 24, style: .continuous)
                                .fill(p.bgSurface2)
                                .frame(width: 256, height: 256)
                                .overlay(
                                    RoundedRectangle(cornerRadius: 24, style: .continuous)
                                        .stroke(p.border, lineWidth: 1)
                                )

                            if let img = generatedImage {
                                Image(uiImage: img)
                                    .resizable()
                                    .scaledToFill()
                                    .frame(width: 256, height: 256)
                                    .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
                                    .transition(.opacity.combined(with: .scale(scale: 0.96)))
                            } else if isGenerating {
                                VStack(spacing: 12) {
                                    ProgressView()
                                        .scaleEffect(1.2)
                                    Text(L10n.t("正在生成 256×256 头像…", "Generating 256×256 avatar…"))
                                        .font(.system(size: 13, weight: .medium))
                                        .foregroundStyle(p.textSecondary)
                                }
                            } else {
                                VStack(spacing: 10) {
                                    AgentAvatarView(
                                        agent: agent,
                                        size: 108,
                                        globalStyle: session.globalAvatarStyle,
                                        http: session.http
                                    )
                                    Text(L10n.t("输入描述或选择风格生成预览", "Describe a style or pick a chip below"))
                                        .font(.system(size: 12.5))
                                        .foregroundStyle(p.textMuted)
                                }
                            }
                        }
                        .animation(.easeInOut(duration: 0.25), value: generatedImage != nil)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 14)
                    .background(p.bgCard)
                    .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous).stroke(p.border, lineWidth: 1))

                    // 4 Quick Style Chips
                    VStack(alignment: .leading, spacing: 8) {
                        Text(L10n.t("快速风格", "Quick Styles"))
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(p.textSecondary)

                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) {
                                ForEach(Self.styleChips, id: \.label) { chip in
                                    let active = prompt == chip.prompt
                                    Button {
                                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                                        prompt = chip.prompt
                                    } label: {
                                        Text(chip.label)
                                            .font(.system(size: 13, weight: active ? .semibold : .medium))
                                            .foregroundStyle(active ? p.accentText : p.textPrimary)
                                            .padding(.horizontal, 13)
                                            .frame(height: 34)
                                            .background(Capsule().fill(active ? p.accent : p.bgCard))
                                            .overlay(Capsule().stroke(active ? Color.clear : p.border, lineWidth: 1))
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                    }

                    // Prompt Field + Generate Button
                    VStack(alignment: .leading, spacing: 10) {
                        Text(L10n.t("头像描述", "Prompt"))
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(p.textSecondary)

                        TextField(
                            L10n.t("例如：极简科技感的蓝色机器人头像…", "e.g. Minimalist blue bot avatar…"),
                            text: $prompt,
                            axis: .vertical
                        )
                        .lineLimit(2...4)
                        .font(.system(size: 15))
                        .foregroundStyle(p.textPrimary)
                        .padding(12)
                        .background(p.bgCard)
                        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous).stroke(p.border, lineWidth: 1))

                        if let errorMessage {
                            Text(errorMessage)
                                .font(.system(size: 13))
                                .foregroundStyle(p.danger)
                        }

                        HStack(spacing: 10) {
                            Button {
                                Task { await runGenerate() }
                            } label: {
                                HStack(spacing: 6) {
                                    if isGenerating {
                                        ProgressView().scaleEffect(0.8).tint(p.textPrimary)
                                    } else {
                                        Image(systemName: "sparkles")
                                    }
                                    Text(generatedImage == nil ? L10n.t("生成头像", "Generate") : L10n.t("重新生成", "Regenerate"))
                                        .font(.system(size: 15, weight: .semibold))
                                }
                                .foregroundStyle(p.textPrimary)
                                .frame(maxWidth: .infinity)
                                .frame(height: 46)
                                .background(p.bgCard)
                                .clipShape(Capsule())
                                .overlay(Capsule().stroke(p.border, lineWidth: 1))
                            }
                            .buttonStyle(.plain)
                            .disabled(trimmedPrompt.isEmpty || isGenerating || isApplying)

                            Button {
                                Task { await applyGenerated() }
                            } label: {
                                HStack(spacing: 6) {
                                    if isApplying {
                                        ProgressView().scaleEffect(0.8).tint(p.accentText)
                                    } else {
                                        Image(systemName: "checkmark")
                                    }
                                    Text(L10n.t("设为头像", "Set as Avatar"))
                                        .font(.system(size: 15, weight: .bold))
                                }
                                .foregroundStyle(p.accentText)
                                .frame(maxWidth: .infinity)
                                .frame(height: 46)
                                .background(generatedBase64 != nil ? p.accent : p.textMuted.opacity(0.35))
                                .clipShape(Capsule())
                            }
                            .buttonStyle(.plain)
                            .disabled(generatedBase64 == nil || isGenerating || isApplying)
                        }
                    }
                }
                .padding(16)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(p.bgPaper.ignoresSafeArea())
            .navigationTitle(L10n.t("AI 生成头像", "AI Generate Avatar"))
            .navigationBarTitleDisplayMode(.inline)
            .onAppear {
                if prompt.isEmpty && !initialPrompt.isEmpty {
                    prompt = initialPrompt
                }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("关闭", "Close")) { dismiss() }
                }
            }
        }
    }

    private func runGenerate() async {
        guard !trimmedPrompt.isEmpty else { return }
        isGenerating = true
        errorMessage = nil
        defer { isGenerating = false }
        do {
            let b64 = try await vm.generateAvatarPreview(prompt: trimmedPrompt)
            guard let data = Data(base64Encoded: b64), let img = UIImage(data: data) else {
                errorMessage = L10n.t("生成的图像数据无法解析", "Generated image could not be decoded")
                return
            }
            generatedBase64 = b64
            generatedImage = img
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        } catch {
            errorMessage = error.localizedDescription
            UINotificationFeedbackGenerator().notificationOccurred(.error)
        }
    }

    private func applyGenerated() async {
        guard let b64 = generatedBase64 else { return }
        isApplying = true
        errorMessage = nil
        defer { isApplying = false }
        do {
            await AvatarImageCache.shared.clear(for: agent.id)
            try await vm.uploadAvatar(pngBase64: b64)
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            onApplied()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}


private struct AvatarHeroPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.94 : 1.0)
            .animation(.spring(response: 0.26, dampingFraction: 0.6), value: configuration.isPressed)
    }
}
