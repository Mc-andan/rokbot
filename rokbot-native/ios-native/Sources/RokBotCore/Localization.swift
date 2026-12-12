import Foundation
import SwiftUI

public enum AppLanguage: String, Sendable, Codable, CaseIterable, Identifiable {
    case system
    case zh
    case en

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .system: return L10n.t("跟随系统", "System")
        case .zh: return "简体中文"
        case .en: return "English"
        }
    }
}

public enum AppAppearance: String, Sendable, Codable, CaseIterable, Identifiable {
    case system
    case light
    case dark

    public var id: String { rawValue }

    public var colorScheme: ColorScheme? {
        switch self {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }

    public var displayName: String {
        switch self {
        case .system: return L10n.t("系统", "System")
        case .light: return L10n.t("浅色", "Light")
        case .dark: return L10n.t("深色", "Dark")
        }
    }
}

/// Thread-safe bilingual copy helper (`UX_SPEC` §0: zh-CN primary, en secondary).
public enum L10n {
    private final class State: @unchecked Sendable {
        let lock = NSLock()
        var overrideLanguage: AppLanguage = .system
    }

    private static let state = State()

    public static var language: AppLanguage {
        get {
            state.lock.lock()
            defer { state.lock.unlock() }
            return state.overrideLanguage
        }
        set {
            state.lock.lock()
            state.overrideLanguage = newValue
            state.lock.unlock()
        }
    }

    public static var isChinese: Bool {
        switch language {
        case .zh: return true
        case .en: return false
        case .system:
            let preferred = Locale.preferredLanguages.first ?? "en"
            return preferred.lowercased().hasPrefix("zh")
        }
    }

    public static func t(_ zh: String, _ en: String) -> String {
        isChinese ? zh : en
    }
}
