import RokBotCore
import SwiftUI
import UIKit
import UserNotifications

final class RokBotAppDelegate: NSObject, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        UNUserNotificationCenter.current().delegate = LocalNotificationManager.shared
        return true
    }

    func application(
        _ application: UIApplication,
        didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data
    ) {
        Task { @MainActor in
            LocalNotificationManager.shared.handleDeviceToken(deviceToken)
        }
    }
}

@main
struct RokBotApp: App {
    @UIApplicationDelegateAdaptor(RokBotAppDelegate.self) private var appDelegate
    @State private var session = AppSessionViewModel()
    @Environment(\.scenePhase) private var scenePhase

    init() {
        // Prevent any initial white flash before SwiftUI renders first frame.
        let isSystemDark = UITraitCollection.current.userInterfaceStyle == .dark
        let bg = isSystemDark
            ? UIColor(red: 0x14 / 255.0, green: 0x14 / 255.0, blue: 0x14 / 255.0, alpha: 1)
            : UIColor(red: 0xFC / 255.0, green: 0xFC / 255.0, blue: 0xFC / 255.0, alpha: 1)
        UIWindow.appearance().backgroundColor = bg
    }

    var body: some Scene {
        WindowGroup {
            RootContentView(session: session)
                .preferredColorScheme(session.appearance.colorScheme)
                .tint(RokBotPalette.forScheme(session.appearance.colorScheme ?? .light).textPrimary)
                .toggleStyle(RokBotMonochromeToggleStyle())
                .environment(\.layoutDirection, session.language.isRTL || (session.language == .system && L10n.isRTL) ? .rightToLeft : .leftToRight)
                .onOpenURL { url in
                    session.handleDeepLink(url)
                }
                .onChange(of: scenePhase) { _, phase in
                    session.handleScenePhase(phase)
                }
        }
    }
}

private struct RootContentView: View {
    @Bindable var session: AppSessionViewModel
    @State private var path: [AppRoute] = []
    @Environment(\.colorScheme) private var scheme

    enum AppRoute: Hashable {
        case chat(String)
        case detail(String)
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        ZStack(alignment: .top) {
            p.bgPaper.ignoresSafeArea()

            if session.isPaired {
                NavigationStack(path: $path) {
                    HomeView(session: session) { agentId in
                        session.activeChatAgentId = agentId
                        if path.last != .chat(agentId) {
                            path.append(.chat(agentId))
                        }
                    }
                    .navigationDestination(for: AppRoute.self) { route in
                        switch route {
                        case .chat(let agentId):
                            ChatView(
                                agentId: agentId,
                                session: session,
                                onBack: {
                                    if !path.isEmpty { path.removeLast() }
                                    session.activeChatAgentId = nil
                                },
                                onOpenDetail: { id in
                                    path.append(.detail(id))
                                }
                            )
                            .id("chat-\(agentId)")
                        case .detail(let agentId):
                            BotDetailView(
                                agentId: agentId,
                                session: session,
                                onBack: {
                                    if !path.isEmpty { path.removeLast() }
                                },
                                onDeleted: {
                                    path.removeAll()
                                    session.activeChatAgentId = nil
                                },
                                onOpenAgent: { id in
                                    path = [.chat(id)]
                                    session.activeChatAgentId = id
                                }
                            )
                            .id("detail-\(agentId)")
                        }
                    }
                }
                .background(p.bgPaper.ignoresSafeArea())
                .onChange(of: session.activeChatAgentId) { _, target in
                    if let target, path.last != .chat(target) {
                        path = [.chat(target)]
                    } else if target == nil && !path.isEmpty {
                        path.removeAll()
                    }
                }
                .onChange(of: path) { _, nextPath in
                    if nextPath.isEmpty && session.activeChatAgentId != nil {
                        session.activeChatAgentId = nil
                    }
                }
                .fullScreenCover(isPresented: $session.isSettingsPresented) {
                    SettingsView(session: session)
                }
                .sheet(isPresented: $session.isConnectorsPresented) {
                    UnifiedMarketplaceView(session: session)
                        .presentationDetents([.fraction(0.95)])
                        .presentationCornerRadius(RokBotRadius.sheet)
                }
                .sheet(isPresented: $session.isPluginsPresented) {
                    UnifiedMarketplaceView(session: session)
                        .presentationDetents([.fraction(0.95)])
                        .presentationCornerRadius(RokBotRadius.sheet)
                }
                .fullScreenCover(isPresented: $session.isAvatarStylePresented) {
                    AvatarStyleView(session: session, targetAgentId: session.avatarStyleTargetAgentId)
                }
            } else {
                PairingView(session: session)
            }

            if session.isPaired && session.showOnboarding {
                OnboardingOverlay(session: session)
                    .zIndex(50)
            }

            VoiceCallOverlayHost(session: session)
                .zIndex(40)

            if session.isAutoPairing {
                ZStack {
                    p.bgPaper.opacity(0.88).ignoresSafeArea()
                    VStack(spacing: 14) {
                        RokBotLivingLogo(state: .connecting, size: 72)
                        Text(L10n.t("正在自动登录…", "Signing in…"))
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(p.textPrimary)
                    }
                    .padding(28)
                    .background(p.bgCard)
                    .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 24, style: .continuous).stroke(p.border, lineWidth: 1))
                    .shadow(color: p.shadowAmbient, radius: 18, y: 8)
                }
                .transition(.opacity)
            }

            if let toast = session.toastMessage {
                Text(toast)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(p.accentText)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(p.accent)
                    .clipShape(Capsule())
                    .shadow(radius: 6)
                    .padding(.top, 12)
                    .transition(.move(edge: .top).combined(with: .opacity))
            }
        }
        .onAppear {
            syncWindowAppearance(scheme: scheme, appearance: session.appearance)
            LocalNotificationManager.shared.bindSession(session)
            session.onIncomingNotification = { notif in
                LocalNotificationManager.shared.deliverLocal(
                    id: notif.id,
                    title: notif.title,
                    body: notif.body,
                    agentId: notif.agentId ?? "main",
                    type: notif.type
                )
            }
            if session.isPaired {
                Task { await LocalNotificationManager.shared.requestAuthorizationIfNeeded() }
            }
#if DEBUG
            if let rawUri = ProcessInfo.processInfo.environment["ROKBOT_DEEP_LINK_URI"],
               !rawUri.isEmpty,
               let url = URL(string: rawUri) {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                    session.handleDeepLink(url)
                }
            }
#endif
        }
        .onChange(of: scheme) { _, next in
            syncWindowAppearance(scheme: next, appearance: session.appearance)
        }
        .onChange(of: session.appearance) { _, next in
            syncWindowAppearance(scheme: scheme, appearance: next)
        }
        .onChange(of: session.isPaired) { _, paired in
            if paired {
                LocalNotificationManager.shared.bindSession(session)
                Task { await LocalNotificationManager.shared.requestAuthorizationIfNeeded() }
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: .rokBotOpenAgentFromNotification)) { note in
            if let agentId = note.userInfo?["agentId"] as? String, !agentId.isEmpty {
                session.activeChatAgentId = agentId
            }
        }
        .animation(.easeInOut(duration: RokBotMotion.durBase), value: session.toastMessage)
        .animation(.easeInOut(duration: RokBotMotion.durFast), value: session.isAutoPairing)
        .animation(.easeInOut(duration: RokBotMotion.durBase), value: session.showOnboarding)
        .sheet(item: $session.voiceCallFeedbackReceipt, onDismiss: {
            session.dismissVoiceCallFeedback()
        }) { receipt in
            let fbAgentId = session.voiceCallFeedbackAgentId ?? session.voiceCall.activeAgentId ?? ""
            VoiceCallFeedbackSheet(
                agentId: fbAgentId,
                receipt: receipt,
                session: session,
                onDismissed: {
                    session.dismissVoiceCallFeedback()
                }
            )
            .presentationDetents([.height(310)])
            .presentationCornerRadius(RokBotRadius.sheet)
        }
        .tint(PluginVisualHelper.accentColor(session: session, fallback: p.blueAccent))
    }

    private func syncWindowAppearance(scheme: ColorScheme, appearance: AppAppearance) {
        let isDark: Bool
        switch appearance {
        case .dark: isDark = true
        case .light: isDark = false
        case .system: isDark = (scheme == .dark)
        }
        let bg = isDark
            ? UIColor(red: 0x14 / 255.0, green: 0x14 / 255.0, blue: 0x14 / 255.0, alpha: 1)
            : UIColor(red: 0xFC / 255.0, green: 0xFC / 255.0, blue: 0xFC / 255.0, alpha: 1)
        UIWindow.appearance().backgroundColor = bg
        for scene in UIApplication.shared.connectedScenes {
            if let windowScene = scene as? UIWindowScene {
                for window in windowScene.windows {
                    window.backgroundColor = bg
                    window.overrideUserInterfaceStyle = switch appearance {
                    case .dark: .dark
                    case .light: .light
                    case .system: .unspecified
                    }
                }
            }
        }
    }
}

private struct VoiceCallOverlayHost: View {
    @Bindable var session: AppSessionViewModel

    var body: some View {
        if session.isPaired,
           session.isVoiceCallPresented,
           let callAgentId = session.voiceCallAgentId {
            let callAgent = session.home.agent(for: callAgentId)
            VoiceCallView(
                agent: callAgent,
                agentId: callAgentId,
                session: session,
                engine: session.voiceCall,
                isExpandedPage: $session.isVoiceCallExpanded,
                onEndCall: {
                    session.endVoiceCall(ending: "hung-up", showFeedbackIfTurns: true)
                }
            )
            .botTintScope(agent: callAgent, enabled: session.botColorInChat)
        }
    }
}
