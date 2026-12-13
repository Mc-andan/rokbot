import RokBotCore
import SwiftUI

struct ConnectorsView: View {
    @Bindable var session: AppSessionViewModel
    var embeddedInNavigation: Bool = false
    var initialAgentId: String? = nil

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    @State private var vm: ConnectorsViewModel
    @State private var showCustomMCPSheet = false
    @State private var showImportAppSheet = false
    @State private var configuringConnector: InstalledConnector?
    @State private var installingItem: ConnectorCatalogItem?
    @State private var offlineLoadError: String? = nil
    @State private var botPermissions: BotToolPermissions? = nil
    @State private var customPermissionConnectorIds: Set<String> = []

    init(session: AppSessionViewModel, embeddedInNavigation: Bool = false, initialAgentId: String? = nil) {
        self.session = session
        self.embeddedInNavigation = embeddedInNavigation
        self.initialAgentId = initialAgentId
        _vm = State(initialValue: ConnectorsViewModel(session: session))
    }

    private var sortedInstalled: [InstalledConnector] {
        guard initialAgentId != nil || !customPermissionConnectorIds.isEmpty else {
            return vm.installed
        }
        return vm.installed.sorted { lhs, rhs in
            let lCustom = hasCustomPermission(for: lhs)
            let rCustom = hasCustomPermission(for: rhs)
            if lCustom != rCustom { return lCustom && !rCustom }
            if lhs.enabled != rhs.enabled { return lhs.enabled && !rhs.enabled }
            return lhs.name.localizedCaseInsensitiveCompare(rhs.name) == .orderedAscending
        }
    }

    private func hasCustomPermission(for conn: InstalledConnector) -> Bool {
        let lowerId = conn.id.lowercased()
        if customPermissionConnectorIds.contains(lowerId) { return true }
        if !conn.disabledTools.isEmpty { return true }
        if conn.tools.contains(where: { !$0.enabled }) { return true }
        return false
    }

    private func customPermissionBadgeLabel(for conn: InstalledConnector) -> String? {
        if let perms = botPermissions, let level = perms.connectors[conn.id], level != perms.defaultLevel {
            return "\(L10n.t("自定义", "Custom")) · \(level.label)"
        }
        if !conn.disabledTools.isEmpty {
            return L10n.t("自定义 (\(conn.disabledTools.count) 禁用)", "Custom (\(conn.disabledTools.count) off)")
        }
        if hasCustomPermission(for: conn) {
            return L10n.t("自定义权限", "Custom")
        }
        return nil
    }

    private func reloadAll() async {
        offlineLoadError = nil
        do {
            _ = try await session.http.getConnectors()
        } catch {
            offlineLoadError = error.localizedDescription
        }
        await vm.loadAll()

        var customIds: Set<String> = []
        if let aid = initialAgentId, !aid.isEmpty,
           let perms = try? await session.http.getBotToolPermissions(agentId: aid) {
            botPermissions = perms
            for (cid, level) in perms.connectors where level != perms.defaultLevel {
                customIds.insert(cid.lowercased())
            }
        }
        for conn in vm.installed where !conn.disabledTools.isEmpty || conn.tools.contains(where: { !$0.enabled }) {
            customIds.insert(conn.id.lowercased())
        }
        customPermissionConnectorIds = customIds
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        VStack(spacing: 0) {
            if !embeddedInNavigation {
                HStack(spacing: 10) {
                    CircleIconButton(systemName: "xmark", accessibilityLabel: L10n.t("关闭", "Close")) {
                        dismiss()
                    }
                    Spacer()
                    VStack(spacing: 1) {
                        Text(L10n.t("连接应用 (MCP / OAuth)", "Connectors (MCP / OAuth)"))
                            .font(.system(size: RokBotType.headerTitleSize, weight: RokBotType.headerTitleWeight))
                            .foregroundStyle(p.textPrimary)
                        Text(L10n.t("CUA 桌面操控与外部应用授权", "CUA Desktop & external app auth"))
                            .font(.system(size: 11))
                            .foregroundStyle(p.textSecondary)
                    }
                    Spacer()
                    Menu {
                        Button {
                            showCustomMCPSheet = true
                        } label: {
                            Label(L10n.t("添加自定义 MCP", "Add Custom MCP"), systemImage: "plus.circle")
                        }
                        Button {
                            showImportAppSheet = true
                        } label: {
                            Label(L10n.t("导入 rokbot-app", "Import rokbot-app"), systemImage: "square.and.arrow.down")
                        }
                    } label: {
                        Image(systemName: "plus")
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
            }

            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    // Search Bar
                    HStack(spacing: 8) {
                        Image(systemName: "magnifyingglass")
                            .font(.system(size: 14))
                            .foregroundStyle(p.textMuted)
                        TextField(L10n.t("搜索 MCP、OAuth 应用或工具…", "Search MCP, OAuth apps or tools…"), text: $vm.searchQuery)
                            .font(.system(size: 15))
                            .foregroundStyle(p.textPrimary)
                        if !vm.searchQuery.isEmpty {
                            Button {
                                vm.searchQuery = ""
                            } label: {
                                Image(systemName: "xmark.circle.fill")
                                    .foregroundStyle(p.textMuted)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, 12)
                    .frame(height: 44)
                    .background(p.bgSurface2)
                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))

                    if let offlineErr = offlineLoadError {
                        HStack(spacing: 10) {
                            Image(systemName: "icloud.slash")
                                .font(.system(size: 18))
                                .foregroundStyle(p.danger)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(L10n.t("无法连接 Host", "Host unreachable"))
                                    .font(.system(size: 13.5, weight: .semibold))
                                    .foregroundStyle(p.textPrimary)
                                Text(offlineErr)
                                    .font(.system(size: 12))
                                    .foregroundStyle(p.textSecondary)
                                    .lineLimit(2)
                            }
                            Spacer()
                            Button {
                                RokBotHaptics.lightClick()
                                Task { await reloadAll() }
                            } label: {
                                Text(L10n.t("重试", "Retry"))
                                    .font(.system(size: 12.5, weight: .semibold))
                                    .foregroundStyle(p.accentText)
                                    .padding(.horizontal, 14)
                                    .padding(.vertical, 7)
                                    .background(p.accent)
                                    .clipShape(Capsule())
                            }
                            .buttonStyle(.plain)
                            .disabled(vm.isLoading)
                        }
                        .padding(14)
                        .background(p.danger.opacity(scheme == .dark ? 0.16 : 0.08))
                        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous)
                                .stroke(p.danger.opacity(0.35), lineWidth: 1)
                        )
                    }

                    if let err = vm.errorMessage {
                        Text(err)
                            .font(.system(size: 13))
                            .foregroundStyle(p.danger)
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(p.danger.opacity(0.1))
                            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }

                    // 1. Featured Desktop CUA Driver Card
                    cuaFeaturedCard(palette: p)

                    // 2. Installed Connectors
                    if !sortedInstalled.isEmpty {
                        sectionHeader(L10n.t("已安装连接器", "Installed Connectors"), count: sortedInstalled.count, palette: p)
                        RokBotCardGroup {
                            ForEach(Array(sortedInstalled.enumerated()), id: \.element.id) { idx, conn in
                                if idx > 0 { RokBotDivider() }
                                installedRow(conn, palette: p)
                            }
                        }
                    }

                    // 3. 4 Local MCP Presets
                    sectionHeader(L10n.t("本地 MCP 预设", "Local MCP Presets"), count: vm.localPresets.count, palette: p)
                    LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                        ForEach(vm.localPresets) { item in
                            localPresetCard(item, palette: p)
                        }
                    }

                    // 4. 7 Category Chips + 18+ OAuth / App Catalog
                    sectionHeader(L10n.t("应用与 OAuth 连接", "Apps & OAuth Catalog"), count: vm.filteredCatalogApps.count, palette: p)

                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            categoryChip(title: L10n.t("全部", "All"), icon: "square.grid.2x2", selected: vm.selectedCategory == nil, palette: p) {
                                vm.selectedCategory = nil
                            }
                            ForEach(ConnectorCategory.filterTabs) { cat in
                                categoryChip(title: cat.title, icon: cat.systemImage, selected: vm.selectedCategory == cat, palette: p) {
                                    vm.selectedCategory = (vm.selectedCategory == cat) ? nil : cat
                                }
                            }
                        }
                    }

                    RokBotCardGroup {
                        if vm.filteredCatalogApps.isEmpty {
                            Text(L10n.t("没有匹配的应用", "No matching apps"))
                                .font(.system(size: 14))
                                .foregroundStyle(p.textSecondary)
                                .padding(20)
                                .frame(maxWidth: .infinity)
                        } else {
                            ForEach(Array(vm.filteredCatalogApps.enumerated()), id: \.element.id) { idx, item in
                                if idx > 0 { RokBotDivider() }
                                catalogRow(item, palette: p)
                            }
                        }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 32)
            }
            .refreshable {
                await reloadAll()
            }
        }
        .background(p.bgPaper.ignoresSafeArea())
        .navigationTitle(embeddedInNavigation ? L10n.t("连接应用 (MCP / OAuth)", "Connectors (MCP / OAuth)") : "")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if embeddedInNavigation {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Button { showCustomMCPSheet = true } label: {
                            Label(L10n.t("添加自定义 MCP", "Add Custom MCP"), systemImage: "plus.circle")
                        }
                        Button { showImportAppSheet = true } label: {
                            Label(L10n.t("导入 rokbot-app", "Import rokbot-app"), systemImage: "square.and.arrow.down")
                        }
                    } label: {
                        Image(systemName: "plus")
                    }
                }
            }
        }
        .task { await reloadAll() }
        .sheet(isPresented: $showCustomMCPSheet) {
            CustomMCPSheet(vm: vm)
        }
        .sheet(isPresented: $showImportAppSheet) {
            ImportRokBotAppSheet(vm: vm)
        }
        .sheet(item: $configuringConnector) { conn in
            ConnectorConfigSheet(conn: conn, vm: vm)
        }
        .sheet(item: $installingItem) { item in
            CatalogInstallSheet(item: item, vm: vm)
        }
    }

    // MARK: - Featured CUA Card

    private func cuaFeaturedCard(palette p: RokBotPalette) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                ZStack {
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .fill(Color(rokHex: "#06B6D4").opacity(scheme == .dark ? 0.22 : 0.14))
                        .frame(width: 46, height: 46)
                    Image(systemName: "desktopcomputer.and.arrow.down")
                        .font(.system(size: 20, weight: .semibold))
                        .foregroundStyle(Color(rokHex: "#06B6D4"))
                }

                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(L10n.t("CUA 图形驱动", "CUA GUI Driver"))
                            .font(.system(size: 16, weight: .bold))
                            .foregroundStyle(p.textPrimary)
                        Text(L10n.t("默认开启", "Built-in"))
                            .font(.system(size: 10, weight: .bold))
                            .foregroundStyle(p.success)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 2)
                            .background(p.success.opacity(0.14))
                            .clipShape(Capsule())
                    }
                    Text("cua-driver · \(vm.desktopComputers.filter(\.connected).count) " + L10n.t("台桌面在线", "desktops online"))
                        .font(.system(size: 12))
                        .foregroundStyle(p.textSecondary)
                }

                Spacer()

                Toggle("", isOn: Binding(
                    get: { vm.cuaStatus.running },
                    set: { val in Task { await vm.toggleCuaDriver(enabled: val) } }
                ))
                .labelsHidden()
                .toggleStyle(RokBotToggleStyle())
            }

            Text(L10n.t(
                "允许 Bot 安全观察桌面屏幕、读取 UI 树并执行键鼠交互操作，支持全局紧急停止快捷键。",
                "Enables Bots to inspect screens, UI trees, and execute safe GUI actions on paired desktops."
            ))
            .font(.system(size: 13))
            .foregroundStyle(p.textSecondary)

            VStack(alignment: .leading, spacing: 10) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(["screen", "input", "accessibility"], id: \.self) { cap in
                            Text(cap)
                                .font(.system(size: 11, weight: .medium, design: .monospaced))
                                .foregroundStyle(p.textSecondary)
                                .lineLimit(1)
                                .fixedSize(horizontal: true, vertical: false)
                                .padding(.horizontal, 9)
                                .padding(.vertical, 4)
                                .background(p.bgSurface2)
                                .clipShape(Capsule())
                        }
                    }
                }
                HStack {
                    Spacer()
                    Button {
                        Task { await vm.testCuaScreenshot() }
                    } label: {
                        HStack(spacing: 5) {
                            Image(systemName: "camera.viewfinder")
                                .font(.system(size: 12))
                            Text(L10n.t("测试截屏", "Test CUA"))
                                .font(.system(size: 12.5, weight: .bold))
                                .lineLimit(1)
                                .fixedSize(horizontal: true, vertical: false)
                        }
                        .foregroundStyle(p.accentText)
                        .padding(.horizontal, 14)
                        .frame(height: 32)
                        .background(p.accent)
                        .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .padding(16)
        .background(p.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous)
                .stroke(Color(rokHex: "#06B6D4").opacity(0.35), lineWidth: 1.2)
        )
        .shadow(color: p.shadowAmbient, radius: 8, y: 3)
    }

    // MARK: - Installed Row

    private func installedRow(_ conn: InstalledConnector, palette p: RokBotPalette) -> some View {
        let health = vm.healthResults[conn.id]
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                Image(systemName: resolvedConnectorSymbol(iconName: nil, id: conn.catalogId ?? conn.id, category: conn.category))
                    .font(.system(size: 16))
                    .foregroundStyle(p.textPrimary)
                    .frame(width: 36, height: 36)
                    .background(p.bgSurface2)
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))

                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 6) {
                        Text(conn.name)
                            .font(.system(size: 15.5, weight: .semibold))
                            .foregroundStyle(p.textPrimary)
                        Circle()
                            .fill(conn.enabled ? (health?.ok == false ? p.danger : p.success) : p.textMuted)
                            .frame(width: 7, height: 7)
                    }
                    Text(conn.url ?? conn.command ?? conn.kind)
                        .font(.system(size: 12, design: .monospaced))
                        .foregroundStyle(p.textSecondary)
                        .lineLimit(1)
                }

                Spacer()

                Toggle("", isOn: Binding(
                    get: { conn.enabled },
                    set: { val in Task { await vm.toggleConnector(conn, enabled: val) } }
                ))
                .labelsHidden()
                .toggleStyle(RokBotToggleStyle())
            }

            HStack(spacing: 8) {
                if let customBadge = customPermissionBadgeLabel(for: conn) {
                    Text(customBadge)
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(p.warning)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(p.warning.opacity(0.14))
                        .clipShape(Capsule())
                }
                if !conn.accounts.isEmpty {
                    Text("\(conn.accounts.count) " + L10n.t("个账号", "acct"))
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(p.blueAccent)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(p.blueAccent.opacity(0.1))
                        .clipShape(Capsule())
                }
                if !conn.tools.isEmpty {
                    Text("\(conn.tools.count) " + L10n.t("工具", "tools"))
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(p.textSecondary)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(p.bgSurface2)
                        .clipShape(Capsule())
                }
                if let health {
                    Text(health.ok ? "\(Int(health.latencyMs ?? 0))ms" : L10n.t("异常", "Error"))
                        .font(.system(size: 11, weight: .semibold, design: .monospaced))
                        .foregroundStyle(health.ok ? p.success : p.danger)
                }
                Spacer()

                Button(L10n.t("测试连接", "Test")) {
                    Task { await vm.testConnection(connectorId: conn.id) }
                }
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(p.textPrimary)
                .padding(.horizontal, 10)
                .frame(height: 28)
                .background(p.bgSurface2)
                .clipShape(Capsule())
                .buttonStyle(.plain)

                Button(L10n.t("配置", "Configure")) {
                    configuringConnector = conn
                }
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(p.accentText)
                .padding(.horizontal, 10)
                .frame(height: 28)
                .background(p.accent)
                .clipShape(Capsule())
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
    }

    // MARK: - Local Preset Card & Catalog Row

    private func localPresetCard(_ item: ConnectorCatalogItem, palette p: RokBotPalette) -> some View {
        let installed = vm.isInstalled(item)
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Image(systemName: resolvedConnectorSymbol(iconName: item.iconName, id: item.id, category: item.category))
                    .font(.system(size: 16))
                    .foregroundStyle(p.textPrimary)
                    .frame(width: 32, height: 32)
                    .background(p.bgSurface2)
                    .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
                Spacer()
                if let installed {
                    Button {
                        configuringConnector = installed
                    } label: {
                        Text(L10n.t("已安装", "Installed"))
                            .font(.system(size: 11, weight: .bold))
                            .foregroundStyle(p.success)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(p.success.opacity(0.14))
                            .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                } else {
                    Button {
                        Task { await vm.installFromCatalog(item) }
                    } label: {
                        Text(L10n.t("安装", "Install"))
                            .font(.system(size: 11, weight: .bold))
                            .foregroundStyle(p.accentText)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 4)
                            .background(p.accent)
                            .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }
            Text(item.name)
                .font(.system(size: 14, weight: .bold))
                .foregroundStyle(p.textPrimary)
                .lineLimit(1)
            Text(item.description)
                .font(.system(size: 12))
                .foregroundStyle(p.textSecondary)
                .lineLimit(2)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(p.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(p.border, lineWidth: 1))
    }

    private func catalogRow(_ item: ConnectorCatalogItem, palette p: RokBotPalette) -> some View {
        let installed = vm.isInstalled(item)
        return HStack(spacing: 12) {
            Image(systemName: resolvedConnectorSymbol(iconName: item.iconName, id: item.id, category: item.category))
                .font(.system(size: 16))
                .foregroundStyle(p.textPrimary)
                .frame(width: 38, height: 38)
                .background(p.bgSurface2)
                .clipShape(RoundedRectangle(cornerRadius: 11, style: .continuous))

            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(item.name)
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(p.textPrimary)
                    Text(item.category.title)
                        .font(.system(size: 10, weight: .medium))
                        .foregroundStyle(p.textSecondary)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(p.bgSurface2)
                        .clipShape(Capsule())
                }
                Text(item.description)
                    .font(.system(size: 12.5))
                    .foregroundStyle(p.textSecondary)
                    .lineLimit(2)
            }

            Spacer()

            if let installed {
                Button(L10n.t("管理", "Manage")) {
                    configuringConnector = installed
                }
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(p.textPrimary)
                .padding(.horizontal, 12)
                .frame(height: 30)
                .background(p.bgSurface2)
                .clipShape(Capsule())
                .buttonStyle(.plain)
            } else {
                Button(item.authType == "oauth" ? L10n.t("连接", "Connect") : L10n.t("安装", "Install")) {
                    installingItem = item
                }
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(p.accentText)
                .padding(.horizontal, 12)
                .frame(height: 30)
                .background(p.accent)
                .clipShape(Capsule())
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 11)
    }

    private func categoryChip(title: String, icon: String, selected: Bool, palette p: RokBotPalette, action: @escaping () -> Void) -> some View {
        Button {
            RokBotHaptics.tick()
            action()
        } label: {
            HStack(spacing: 5) {
                Image(systemName: icon)
                    .font(.system(size: 11, weight: .semibold))
                Text(title)
                    .font(.system(size: 12.5, weight: selected ? .bold : .medium))
            }
            .foregroundStyle(selected ? p.accentText : p.textPrimary)
            .padding(.horizontal, 12)
            .frame(height: 32)
            .background(selected ? p.accent : p.bgCard)
            .clipShape(Capsule())
            .overlay(Capsule().stroke(selected ? Color.clear : p.border, lineWidth: 1))
        }
        .buttonStyle(.plain)
    }

    private func sectionHeader(_ title: String, count: Int, palette p: RokBotPalette) -> some View {
        HStack {
            Text(title)
                .font(.system(size: RokBotType.sectionLabelSize, weight: RokBotType.sectionLabelWeight))
                .foregroundStyle(p.textSecondary)
            Text("(\(count))")
                .font(.system(size: 12, weight: .medium))
                .foregroundStyle(p.textMuted)
            Spacer()
        }
        .padding(.leading, 4)
    }

    private func resolvedConnectorSymbol(iconName: String?, id: String, category: ConnectorCategory) -> String {
        let lowerId = id.lowercased()
        let lowerIcon = (iconName ?? "").lowercased()
        if lowerId.contains("cua") || lowerIcon.contains("cua") {
            return "desktopcomputer"
        }
        if lowerId.contains("git") && !lowerId.contains("github") {
            return "arrow.triangle.branch"
        }
        if lowerId.contains("github") {
            return "chevron.left.forwardslash.chevron.right"
        }
        if lowerId.contains("sqlite") || lowerId.contains("postgres") || lowerId.contains("duckdb") || lowerIcon.contains("database") || lowerIcon.contains("cylinder") {
            return "cylinder.split.1x2"
        }
        if lowerId.contains("filesystem") || lowerId.contains("drive") || lowerIcon.contains("folder") {
            return "folder"
        }
        if lowerId.contains("fetch") || lowerIcon.contains("globe") {
            return "globe"
        }
        if lowerId.contains("mail") || lowerId.contains("gmail") {
            return "envelope"
        }
        if lowerId.contains("calendar") {
            return "calendar"
        }
        if lowerId.contains("docs") || lowerId.contains("notion") {
            return "doc.text"
        }
        if lowerId.contains("sheets") {
            return "tablecells"
        }
        if lowerId.contains("slack") || lowerId.contains("discord") || lowerId.contains("feishu") || lowerId.contains("telegram") {
            return "bubble.left.and.bubble.right"
        }
        if lowerId.contains("linear") || lowerId.contains("jira") {
            return "checklist"
        }
        if lowerId.contains("sentry") {
            return "ant"
        }
        if lowerId.contains("hubspot") || lowerId.contains("salesforce") {
            return "briefcase"
        }
        if lowerId.contains("stripe") {
            return "creditcard"
        }
        if lowerId.contains("figma") {
            return "paintbrush"
        }
        if let iconName, !iconName.isEmpty, UIImage(systemName: iconName) != nil {
            return iconName
        }
        return category.systemImage
    }
}

// MARK: - Install / Configure / Custom MCP / Import Sheets

private struct CatalogInstallSheet: View {
    let item: ConnectorCatalogItem
    @Bindable var vm: ConnectorsViewModel
    @Environment(\.dismiss) private var dismiss
    @State private var accountLabel = ""
    @State private var endpointURL = ""
    @State private var token = ""
    @State private var instructions = ""

    var body: some View {
        NavigationStack {
            Form {
                Section(item.name) {
                    Text(item.description).font(.subheadline).foregroundStyle(.secondary)
                    if item.authType == "oauth" || item.authType == "bearer" || item.authType == "api-key" {
                        TextField(L10n.t("账号标签（如：工作邮箱）", "Account label (optional)"), text: $accountLabel)
                        SecureField(L10n.t("Token / API Key（可选，留空用沙盒授权）", "Token / API Key (optional)"), text: $token)
                    }
                    if item.transport == "http" || item.transport == "sse" {
                        TextField(L10n.t("服务端点 URL（可选）", "Endpoint URL (optional)"), text: $endpointURL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                    }
                }
                Section(L10n.t("自定义指令（可选）", "Custom instructions (optional)")) {
                    TextEditor(text: $instructions).frame(minHeight: 80)
                }
            }
            .navigationTitle(L10n.t("配置 \(item.name)", "Setup \(item.name)"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(L10n.t("取消", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.t("安装并连接", "Install")) {
                        Task {
                            await vm.installFromCatalog(
                                item,
                                customURL: endpointURL.isEmpty ? nil : endpointURL,
                                instructions: instructions.isEmpty ? nil : instructions
                            )
                            if item.authType != "none" {
                                await vm.connectOAuthAccount(
                                    connectorId: item.id,
                                    label: accountLabel.isEmpty ? nil : accountLabel,
                                    token: token.isEmpty ? nil : token
                                )
                            }
                            dismiss()
                        }
                    }
                }
            }
        }
    }
}

private struct ConnectorConfigSheet: View {
    let conn: InstalledConnector
    @Bindable var vm: ConnectorsViewModel
    @Environment(\.dismiss) private var dismiss

    @State private var instructions: String = ""
    @State private var newAccountLabel: String = ""
    @State private var newAccountToken: String = ""

    private var liveConnector: InstalledConnector {
        vm.installed.first(where: { $0.id == conn.id }) ?? conn
    }

    var body: some View {
        NavigationStack {
            Form {
                Section(L10n.t("连接测试", "Health")) {
                    HStack {
                        Text(liveConnector.status)
                        Spacer()
                        Button(L10n.t("测试连接", "Test Connection")) {
                            Task { await vm.testConnection(connectorId: conn.id) }
                        }
                    }
                    if let res = vm.healthResults[conn.id] {
                        Text(res.ok
                             ? L10n.t("延迟 \(Int(res.latencyMs ?? 0)) ms · \(res.toolCount ?? 0) 个工具", "Latency \(Int(res.latencyMs ?? 0)) ms · \(res.toolCount ?? 0) tools")
                             : (res.error ?? res.status))
                        .font(.caption)
                        .foregroundStyle(res.ok ? .green : .red)
                    }
                }

                Section(L10n.t("OAuth 账号", "Accounts")) {
                    ForEach(liveConnector.accounts) { acc in
                        HStack {
                            VStack(alignment: .leading) {
                                Text(acc.displayLabel)
                                Text(acc.status).font(.caption).foregroundStyle(.secondary)
                            }
                            Spacer()
                            Button(role: .destructive) {
                                Task { await vm.removeAccount(connectorId: conn.id, accountId: acc.id) }
                            } label: {
                                Image(systemName: "trash")
                            }
                        }
                    }
                    TextField(L10n.t("新账号名称", "Account label"), text: $newAccountLabel)
                    SecureField(L10n.t("Token / 凭据（可选）", "Token / credential (optional)"), text: $newAccountToken)
                    Button(L10n.t("绑定新账号", "Connect Account")) {
                        Task {
                            await vm.connectOAuthAccount(
                                connectorId: conn.id,
                                label: newAccountLabel.isEmpty ? nil : newAccountLabel,
                                token: newAccountToken.isEmpty ? nil : newAccountToken
                            )
                            newAccountLabel = ""
                            newAccountToken = ""
                        }
                    }
                }

                if !liveConnector.tools.isEmpty {
                    Section(L10n.t("可用工具", "Tools")) {
                        ForEach(liveConnector.tools) { tool in
                            let isDisabled = liveConnector.disabledTools.contains(tool.name)
                            Toggle(isOn: Binding(
                                get: { !isDisabled && tool.enabled },
                                set: { enabled in
                                    Task { await vm.toggleTool(connectorId: conn.id, toolName: tool.name, disabled: !enabled) }
                                }
                            )) {
                                VStack(alignment: .leading) {
                                    Text(tool.name).font(.system(size: 14, design: .monospaced))
                                    if !tool.description.isEmpty {
                                        Text(tool.description).font(.caption).foregroundStyle(.secondary)
                                    }
                                }
                            }
                            .toggleStyle(RokBotToggleStyle())
                        }
                    }
                }

                Section(L10n.t("自定义指令", "Custom Instructions")) {
                    TextEditor(text: $instructions).frame(minHeight: 80)
                    Button(L10n.t("保存指令", "Save Instructions")) {
                        Task { await vm.updateInstructions(connectorId: conn.id, instructions: instructions) }
                    }
                }

                Section {
                    Button(L10n.t("移除连接器", "Remove Connector"), role: .destructive) {
                        Task {
                            await vm.removeConnector(id: conn.id)
                            dismiss()
                        }
                    }
                }
            }
            .navigationTitle(liveConnector.name)
            .navigationBarTitleDisplayMode(.inline)
            .onAppear { instructions = liveConnector.customInstructions ?? "" }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(L10n.t("完成", "Done")) { dismiss() } }
            }
        }
    }
}

private struct CustomMCPSheet: View {
    @Bindable var vm: ConnectorsViewModel
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var url = ""
    @State private var transport = "http"
    @State private var instructions = ""

    var body: some View {
        NavigationStack {
            Form {
                TextField(L10n.t("名称（如 My MCP）", "Name"), text: $name)
                TextField("https://mcp.example.com/sse", text: $url)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                Picker(L10n.t("传输协议", "Transport"), selection: $transport) {
                    Text("Streamable HTTP").tag("http")
                    Text("SSE").tag("sse")
                }
                Section(L10n.t("自定义指令（可选）", "Instructions (optional)")) {
                    TextEditor(text: $instructions).frame(minHeight: 80)
                }
            }
            .navigationTitle(L10n.t("添加自定义 MCP", "Custom HTTP/SSE MCP"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(L10n.t("取消", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.t("添加", "Add")) {
                        Task {
                            await vm.addCustomMCP(name: name, url: url, transport: transport, instructions: instructions.isEmpty ? nil : instructions)
                            dismiss()
                        }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty || url.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }
}

private struct ImportRokBotAppSheet: View {
    @Bindable var vm: ConnectorsViewModel
    @Environment(\.dismiss) private var dismiss
    @State private var rawJson = ""
    @State private var parseError: String?

    var body: some View {
        NavigationStack {
            Form {
                Section(L10n.t("粘贴 rokbot-app manifest JSON", "Paste rokbot-app manifest JSON")) {
                    TextEditor(text: $rawJson)
                        .font(.system(size: 13, design: .monospaced))
                        .frame(minHeight: 180)
                }
                if let parseError {
                    Text(parseError).foregroundStyle(.red).font(.caption)
                }
            }
            .navigationTitle(L10n.t("导入 rokbot-app", "Import rokbot-app"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(L10n.t("取消", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.t("导入", "Import")) {
                        guard let data = rawJson.data(using: .utf8),
                              let json = try? JSONValue.decode(data) else {
                            parseError = L10n.t("JSON 格式无效", "Invalid JSON")
                            return
                        }
                        Task {
                            await vm.installFromCatalog(ConnectorCatalogItem(
                                id: json["id"]?.text ?? "imported-\(UUID().uuidString.prefix(6))",
                                name: json["name"]?.text ?? "Imported App",
                                description: json["description"]?.text ?? "",
                                category: .custom
                            ))
                            dismiss()
                        }
                    }
                }
            }
        }
    }
}

// MARK: - Per-Bot Tool & Connector Permissions Sheet (allow / ask / deny)

struct BotToolPermissionsSheet: View {
    @Bindable var vm: BotDetailViewModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @State private var perms: BotToolPermissions

    init(vm: BotDetailViewModel) {
        self.vm = vm
        _perms = State(initialValue: vm.toolPermissions)
    }

    private let cuaTools = [
        "cua_screenshot", "cua_ui_tree", "cua_click", "cua_type_text", "cua_hotkey", "cua_scroll", "cua_launch_app"
    ]

    private var customOverrideCount: Int {
        let toolOverrides = perms.tools.values.filter { $0 != perms.defaultLevel }.count
        let connOverrides = perms.connectors.values.filter { $0 != perms.defaultLevel }.count
        return toolOverrides + connOverrides
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        NavigationStack {
            Form {
                Section(L10n.t("默认工具策略", "Default Tool Policy")) {
                    Picker(L10n.t("默认权限", "Default"), selection: $perms.defaultLevel) {
                        ForEach(ToolPermissionLevel.allCases) { level in
                            Text(level.label).tag(level)
                        }
                    }
                    .pickerStyle(.segmented)

                    if customOverrideCount > 0 {
                        HStack {
                            Text(L10n.t("已配置 \(customOverrideCount) 项自定义权限", "\(customOverrideCount) custom override(s)"))
                                .font(.caption)
                                .foregroundStyle(p.warning)
                            Spacer()
                            Button(L10n.t("重置", "Reset")) {
                                RokBotHaptics.tick()
                                perms.tools = [:]
                                perms.connectors = [:]
                            }
                            .font(.caption.weight(.semibold))
                        }
                    }
                }

                Section(L10n.t("CUA 桌面控制权限", "Desktop CUA Tools")) {
                    ForEach(cuaTools, id: \.self) { tool in
                        let effective = perms.tools[tool] ?? perms.defaultLevel
                        let isCustom = perms.tools[tool] != nil && perms.tools[tool] != perms.defaultLevel
                        Picker(selection: Binding(
                            get: { effective },
                            set: { next in
                                RokBotHaptics.tick()
                                if next == perms.defaultLevel {
                                    perms.tools.removeValue(forKey: tool)
                                } else {
                                    perms.tools[tool] = next
                                }
                            }
                        )) {
                            ForEach(ToolPermissionLevel.allCases) { lvl in
                                Text(lvl.label).tag(lvl)
                            }
                        } label: {
                            HStack(spacing: 6) {
                                Text(tool)
                                    .font(.system(size: 14, design: .monospaced))
                                if isCustom {
                                    Text(L10n.t("自定义", "Custom"))
                                        .font(.system(size: 10, weight: .bold))
                                        .foregroundStyle(p.warning)
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background(p.warning.opacity(0.14))
                                        .clipShape(Capsule())
                                }
                            }
                        }
                    }
                }

                if !vm.installedConnectors.isEmpty {
                    Section(L10n.t("连接器权限", "Connector Permissions")) {
                        ForEach(vm.installedConnectors) { conn in
                            let effective = perms.connectors[conn.id] ?? perms.defaultLevel
                            let isCustom = perms.connectors[conn.id] != nil && perms.connectors[conn.id] != perms.defaultLevel
                            Picker(selection: Binding(
                                get: { effective },
                                set: { next in
                                    RokBotHaptics.tick()
                                    if next == perms.defaultLevel {
                                        perms.connectors.removeValue(forKey: conn.id)
                                    } else {
                                        perms.connectors[conn.id] = next
                                    }
                                }
                            )) {
                                ForEach(ToolPermissionLevel.allCases) { lvl in
                                    Text(lvl.label).tag(lvl)
                                }
                            } label: {
                                HStack(spacing: 6) {
                                    Text(conn.name)
                                    if isCustom {
                                        Text(L10n.t("自定义", "Custom"))
                                            .font(.system(size: 10, weight: .bold))
                                            .foregroundStyle(p.warning)
                                            .padding(.horizontal, 6)
                                            .padding(.vertical, 2)
                                            .background(p.warning.opacity(0.14))
                                            .clipShape(Capsule())
                                    }
                                }
                            }
                        }
                    }
                }
            }
            .navigationTitle(L10n.t("工具与权限", "Tools & Permissions"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(L10n.t("取消", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.t("保存", "Save")) {
                        Task {
                            await vm.updateToolPermissions(perms)
                            RokBotHaptics.confirm()
                            dismiss()
                        }
                    }
                }
            }
        }
    }
}
