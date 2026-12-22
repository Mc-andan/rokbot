import Foundation
import RokBotCore
import UIKit
import UserNotifications

extension Notification.Name {
    static let rokBotOpenAgentFromNotification = Notification.Name("RokBotOpenAgentFromNotification")
}

@MainActor
@Observable
final class LocalNotificationManager: NSObject, UNUserNotificationCenterDelegate {
    static let shared = LocalNotificationManager()

    private(set) var authorizationStatus: UNAuthorizationStatus = .notDetermined
    private(set) var apnsDeviceTokenHex: String?
    private var deliveredIds = Set<String>()
    private var deliveredOrder: [String] = []
    private var weakSession: AppSessionViewModel?

    private override init() {
        super.init()
    }

    func bindSession(_ session: AppSessionViewModel) {
        weakSession = session
        if let hex = apnsDeviceTokenHex {
            Task { await syncApnsTokenToHost(hex, session: session) }
        }
    }

    func refreshStatus() async {
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        authorizationStatus = settings.authorizationStatus
    }

    func requestAuthorizationIfNeeded() async {
        let center = UNUserNotificationCenter.current()
        let settings = await center.notificationSettings()
        authorizationStatus = settings.authorizationStatus
        if settings.authorizationStatus == .notDetermined {
            let granted = (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
            await refreshStatus()
            if granted {
                UIApplication.shared.registerForRemoteNotifications()
            }
        } else if settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional {
            UIApplication.shared.registerForRemoteNotifications()
        }
    }

    func openSystemNotificationSettings() {
        guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
        UIApplication.shared.open(url)
    }

    func handleDeviceToken(_ tokenData: Data) {
        let hex = tokenData.map { String(format: "%02x", $0) }.joined()
        apnsDeviceTokenHex = hex
        if let session = weakSession {
            Task { await syncApnsTokenToHost(hex, session: session) }
        }
    }

    private func syncApnsTokenToHost(_ hex: String, session: AppSessionViewModel) async {
        guard session.isPaired else { return }
        let topic = Bundle.main.bundleIdentifier ?? "dev.rokbot.app"
        #if DEBUG
        let sandbox = true
        #else
        let sandbox = false
        #endif
        _ = try? await session.http.registerPushDevice(
            deviceToken: hex,
            topic: topic,
            sandbox: sandbox
        )
    }

    func deliverLocal(id: String, title: String, body: String, agentId: String, type: String = "reply") {
        let dedupId = id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? "local-\(UUID().uuidString)"
            : id
        if deliveredIds.contains(dedupId) { return }
        deliveredIds.insert(dedupId)
        deliveredOrder.append(dedupId)
        if deliveredOrder.count > 200 {
            let removed = deliveredOrder.removeFirst()
            deliveredIds.remove(removed)
        }

        let content = UNMutableNotificationContent()
        content.title = title.isEmpty ? "RokBot" : title
        content.body = body.isEmpty ? L10n.t("你有一条新消息", "You have a new message") : body
        content.sound = .default
        content.userInfo = [
            "agentId": agentId,
            "type": type,
            "deepLink": "rokbot-local://agent/\(agentId)"
        ]
        if #available(iOS 15.0, *) {
            content.interruptionLevel = type == "attention" ? .timeSensitive : .active
        }

        let request = UNNotificationRequest(
            identifier: "rokbot-\(dedupId)",
            content: content,
            trigger: UNTimeIntervalNotificationTrigger(timeInterval: 0.1, repeats: false)
        )
        UNUserNotificationCenter.current().add(request)
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .list, .sound, .badge])
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let info = response.notification.request.content.userInfo
        let agentId = info["agentId"] as? String
        if let agentId, !agentId.isEmpty {
            Task { @MainActor in
                NotificationCenter.default.post(
                    name: .rokBotOpenAgentFromNotification,
                    object: nil,
                    userInfo: ["agentId": agentId]
                )
            }
        }
        completionHandler()
    }
}
