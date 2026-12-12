import RokBotCore
import SwiftUI

@main
struct RokBotApp: App {
    @State private var session = AppSessionViewModel()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootContentView(session: session)
                .preferredColorScheme(session.appearance.colorScheme)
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
            if session.isPaired {
                NavigationStack(path: $path) {
                    HomeView(session: session) { agentId in
                        session.activeChatAgentId = agentId
                        path.append(.chat(agentId))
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
                        }
                    }
                }
                .onChange(of: session.activeChatAgentId) { _, target in
                    if let target, path.last != .chat(target) {
                        path = [.chat(target)]
                    } else if target == nil && !path.isEmpty {
                        path.removeAll()
                    }
                }
                .fullScreenCover(isPresented: $session.isSettingsPresented) {
                    SettingsView(session: session)
                }
            } else {
                PairingView(session: session)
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
        .animation(.easeInOut(duration: RokBotMotion.durBase), value: session.toastMessage)
    }
}
