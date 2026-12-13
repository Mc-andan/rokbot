import RokBotCore
import SwiftUI

// MARK: - Living Logo States

enum RokBotLogoState: Equatable {
    case idle
    case connecting
    case thinking
    case success
    case error

    var cycleDuration: Double {
        switch self {
        case .idle: return RokBotLogoAnimation.idle.duration
        case .connecting: return RokBotLogoAnimation.connecting.duration
        case .thinking: return RokBotLogoAnimation.thinking.duration
        case .success: return RokBotLogoAnimation.success.duration
        case .error: return RokBotLogoAnimation.error.duration
        }
    }
}

// MARK: - Animated RokBot Living Logo (TimelineView + Canvas)

struct RokBotLivingLogo: View {
    var state: RokBotLogoState = .idle
    var size: CGFloat = 68

    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        TimelineView(.animation(minimumInterval: 1.0 / 60.0, paused: reduceMotion)) { timeline in
            let t = reduceMotion ? 0.0 : timeline.date.timeIntervalSinceReferenceDate
            Canvas { ctx, canvasSize in
                drawLogo(ctx: &ctx, size: canvasSize, time: t, palette: p)
            }
        }
        .frame(width: size, height: size)
        .accessibilityLabel("RokBot")
    }

    private func drawLogo(ctx: inout GraphicsContext, size: CGSize, time: Double, palette p: RokBotPalette) {
        let w = size.width
        let h = size.height
        let cx = w / 2
        let cy = h / 2
        let period = max(0.35, state.cycleDuration)
        let phase = (time / period) * 2.0 * .pi

        let accentColor: Color = switch state {
        case .idle: Color(rokHex: "#1084FE")
        case .connecting, .thinking: p.blueAccent
        case .success: p.success
        case .error: p.danger
        }

        let breathe = 1.0 + 0.04 * sin(phase)
        let shakeX: CGFloat = state == .error ? CGFloat(sin(phase * 3.0) * w * 0.03) : 0

        // 1. Soft radial aura
        let auraRadius = w * 0.48 * breathe
        let auraRect = CGRect(x: cx - auraRadius + shakeX, y: cy - auraRadius, width: auraRadius * 2, height: auraRadius * 2)
        ctx.fill(
            Path(ellipseIn: auraRect),
            with: .radialGradient(
                Gradient(colors: [accentColor.opacity(state == .idle ? 0.24 : 0.36), accentColor.opacity(0.0)]),
                center: CGPoint(x: cx + shakeX, y: cy),
                startRadius: w * 0.08,
                endRadius: auraRadius
            )
        )

        // 2. Orbital ring + satellite mote
        let orbitR = w * 0.42
        let orbitRect = CGRect(x: cx - orbitR + shakeX, y: cy - orbitR, width: orbitR * 2, height: orbitR * 2)
        ctx.stroke(
            Path(ellipseIn: orbitRect),
            with: .color(accentColor.opacity(state == .connecting || state == .thinking ? 0.48 : 0.24)),
            style: StrokeStyle(lineWidth: max(1.0, w * 0.02), dash: [w * 0.08, w * 0.06])
        )

        let orbitAngle = state == .connecting ? phase * 1.4 : (state == .thinking ? phase * 2.0 : phase * 0.6)
        let moteX = cx + shakeX + cos(orbitAngle) * orbitR
        let moteY = cy + sin(orbitAngle) * orbitR
        let moteR = max(2.2, w * 0.048)
        ctx.fill(
            Path(ellipseIn: CGRect(x: moteX - moteR, y: moteY - moteR, width: moteR * 2, height: moteR * 2)),
            with: .color(accentColor)
        )

        // 3. Organic Bot silhouette body
        let bodySize = w * 0.68 * (state == .success ? 1.04 : 1.0)
        let bodyRect = CGRect(x: cx - bodySize / 2 + shakeX, y: cy - bodySize / 2, width: bodySize, height: bodySize)
        let bodyPath = BotAvatarShapeKind.blob.path(in: bodyRect)

        let fillTop = p.isDark ? Color(rokHex: "#38BDF8") : Color(rokHex: "#2563EB")
        let fillBot = p.isDark ? Color(rokHex: "#1D4ED8") : Color(rokHex: "#0F172A")
        ctx.fill(
            bodyPath,
            with: .linearGradient(
                Gradient(colors: [fillTop, fillBot]),
                startPoint: CGPoint(x: bodyRect.midX, y: bodyRect.minY),
                endPoint: CGPoint(x: bodyRect.midX, y: bodyRect.maxY)
            )
        )
        ctx.stroke(bodyPath, with: .color(Color.white.opacity(0.28)), lineWidth: max(1, w * 0.018))

        // 4. Iconic -24° tilted white pill eyes
        let eyeW = max(3, bodySize * 0.105)
        let blink = (state == .idle && sin(phase * 0.5) > 0.96) ? 0.16 : 1.0
        let leftH = max(2, bodySize * 0.23 * blink)
        let rightH = max(2, bodySize * 0.19 * blink)
        let eyeColor: Color = state == .error ? Color(rokHex: "#FEE2E2") : .white

        if state == .thinking {
            let p1 = 0.72 + 0.28 * sin(phase * 2.0)
            let p2 = 0.72 + 0.28 * sin(phase * 2.0 + .pi)
            drawTiltedEye(ctx: &ctx, cx: bodyRect.minX + bodySize * 0.405 + shakeX, cy: bodyRect.minY + bodySize * 0.52, w: eyeW, h: leftH * p1, degrees: -24, color: eyeColor)
            drawTiltedEye(ctx: &ctx, cx: bodyRect.minX + bodySize * 0.595 + shakeX, cy: bodyRect.minY + bodySize * 0.48, w: eyeW, h: rightH * p2, degrees: -24, color: eyeColor)
        } else {
            drawTiltedEye(ctx: &ctx, cx: bodyRect.minX + bodySize * 0.405 + shakeX, cy: bodyRect.minY + bodySize * 0.52, w: eyeW, h: leftH, degrees: -24, color: eyeColor)
            drawTiltedEye(ctx: &ctx, cx: bodyRect.minX + bodySize * 0.595 + shakeX, cy: bodyRect.minY + bodySize * 0.48, w: eyeW, h: rightH, degrees: -24, color: eyeColor)
        }
    }

    private func drawTiltedEye(ctx: inout GraphicsContext, cx: CGFloat, cy: CGFloat, w: CGFloat, h: CGFloat, degrees: Double, color: Color) {
        var copy = ctx
        copy.translateBy(x: cx, y: cy)
        copy.rotate(by: .degrees(degrees))
        let r = CGRect(x: -w / 2, y: -h / 2, width: w, height: h)
        copy.fill(Path(roundedRect: r, cornerRadius: w / 2), with: .color(color))
    }
}

// MARK: - 6 Canonical Organic RokBot Bot Silhouettes

enum BotAvatarShapeKind: String, CaseIterable, Identifiable, Sendable {
    case blob
    case cloud
    case hex
    case heart
    case star
    case tile

    var id: String { rawValue }

    var label: String {
        switch self {
        case .blob: return L10n.t("流体团", "Blob")
        case .cloud: return L10n.t("云朵", "Cloud")
        case .hex: return L10n.t("六边形", "Hex")
        case .heart: return L10n.t("爱心", "Heart")
        case .star: return L10n.t("星芒", "Star")
        case .tile: return L10n.t("圆角方", "Tile")
        }
    }

    static func from(_ raw: String?) -> BotAvatarShapeKind {
        guard let raw else { return .blob }
        switch raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "blob", "circle", "pebble": return .blob
        case "cloud", "clover": return .cloud
        case "hex", "hexagon": return .hex
        case "heart": return .heart
        case "star", "sparkle", "flower": return .star
        case "tile", "squircle", "rounded", "square", "tablet": return .tile
        default: return .blob
        }
    }

    func path(in rect: CGRect) -> Path {
        let base = Self.cachedUnitPath(for: self)
        let sx = rect.width / 100.0
        let sy = rect.height / 100.0
        var transform = CGAffineTransform(translationX: rect.minX, y: rect.minY)
        transform = transform.scaledBy(x: sx, y: sy)
        return base.applying(transform)
    }

    private static let unitPaths: [BotAvatarShapeKind: Path] = [
        .blob: parseSvgPath("M95.81 49.91L95.59 54.41L94.93 58.86L93.84 63.24L92.32 67.48L90.39 71.55L88.08 75.41L85.39 79.03L82.37 82.37L79.03 85.39L75.41 88.08L71.55 90.39L67.48 92.32L63.24 93.84L58.86 94.93L54.41 95.59L49.91 95.81L45.41 95.59L40.96 94.93L36.59 93.84L32.34 92.32L28.27 90.39L24.41 88.08L20.79 85.39L17.45 82.37L14.43 79.03L11.75 75.41L9.43 71.55L7.5 67.48L5.98 63.24L4.89 58.86L4.23 54.41L4.01 49.91L4.23 45.41L4.89 40.96L5.98 36.59L7.5 32.34L9.43 28.27L11.75 24.41L14.43 20.79L17.45 17.45L20.79 14.43L24.41 11.75L28.27 9.43L32.34 7.5L36.59 5.98L40.96 4.89L45.41 4.23L49.91 4.01L54.41 4.23L58.86 4.89L63.24 5.98L67.48 7.5L71.55 9.43L75.41 11.75L79.03 14.43L82.37 17.45L85.39 20.79L88.08 24.41L90.39 28.27L92.32 32.34L93.84 36.59L94.93 40.96L95.59 45.41L95.81 49.91Z"),
        .cloud: parseSvgPath("M99.81 49.91L99.64 53.17L98.75 57.64L98 60.13L96.84 62.49L94.39 66.32L93.22 67.85L92.32 68.8L87.93 72.53L85.85 73.92L79.83 76.85L76.45 77.88L74.78 79.81L73.64 80.84L70.52 83.54L68.39 85.03L63.23 87.51L61.77 88.1L59.76 88.7L57.7 89.07L53.55 89.47L50.43 89.51L48.88 89.35L46.33 88.86L41.94 87.41L40.75 88.08L38.32 89.05L36.47 89.51L33.3 90.01L30.74 90.11L28.84 89.97L26.97 89.64L24.54 88.97L21.65 87.76L18.93 86.19L16.42 84.29L14.17 82.1L12.2 79.64L10.56 76.96L9.29 74.08L8.74 72.27L8.25 69.78L7.92 66.66L7.88 64.8L8.06 62.91L8.63 60.39L10.21 56.2L10.75 55.07L10.86 54.53L9.8 51.49L9.24 48.85L8.86 42.31L8.92 40.64L9.33 37.89L11.25 31.47L11.93 29.93L12.77 28.47L14.93 25.19L15.9 23.81L17.78 21.73L22.04 18.13L24.35 16.59L29.84 14.07L32.4 13.2L33.99 12.86L39.27 12.2L41.88 12.11L44.97 12.41L50.39 13.57L53.37 12.24L54.93 11.77L58.69 11.1L61.47 10.9L64.22 11.11L66.39 11.57L69.01 12.43L71.5 13.62L72.93 14.46L74.74 15.74L76.82 17.56L77.98 18.74L80.02 21.34L81.42 23.71L82.11 25.21L82.77 26.04L85.68 27.34L88.34 29.05L92.2 32.39L94.37 34.82L96.19 37.51L97.84 41.03L99.39 46.67L99.81 49.91Z"),
        .hex: parseSvgPath("M1.65 43.87L1.93 41.52L2.26 40.39L3.55 37.19L4.17 36.11L21.59 14.29L27.84 7.26L29.73 5.73L32.79 4.11L33.86 3.68L36.19 3.18L38.76 3.19L41.57 3.71L72.81 11.94L75.45 13.07L76.66 13.78L78.92 15.5L79.85 16.42L81.52 18.53L83.08 21.25L96.53 49.46L97.59 52.16L97.92 53.46L98.11 54.72L98.1 57.14L97.56 59.43L96.75 61.53L96.27 62.63L94.9 64.75L78.24 85.53L71.98 92.56L70.1 94.09L67.03 95.71L65.96 96.15L63.63 96.64L61.06 96.63L58.25 96.12L27.01 87.88L25.66 87.36L23.16 86.04L20.91 84.32L19.97 83.4L18.31 81.29L16.75 78.58L3.97 51.78L2.7 49L2.24 47.66L1.71 45.1L1.65 43.87Z"),
        .heart: parseSvgPath("M86.86 49.91L76.3 75.62L75.3 77.37L72.65 81.21L71.57 82.32L67.94 85.3L66.61 86.13L65.18 86.77L61.25 88.21L59.73 88.56L57.11 88.76L52.96 88.61L51.42 88.39L49.91 88L47.01 86.8L16.39 71.68L13.83 70.12L10.9 67.9L8.66 65.75L6.25 62.85L4.53 60.18L3.11 57.32L1.39 53.09L0.53 49.91L0.1 46.65L0.15 43.36L0.66 38.76L1.43 35.55L2.71 32.5L5.05 28.51L6.54 26.36L8.29 24.41L12.35 21.08L14.95 19.25L16.63 18.32L18.39 17.56L23.65 15.69L26.58 14.99L29.56 14.66L35.21 14.42L37.93 14.62L40.05 14.96L42.98 12.49L45.3 10.91L47.29 9.87L51 8.35L53.81 7.46L56.13 7.01L59.08 6.75L62.07 6.82L65.62 7.32L70.3 8.57L73.69 9.95L76.38 11.4L79.41 13.48L82.17 15.92L84.61 18.67L86.04 20.66L86.99 22.22L88.58 25.52L89.93 29.52L90.61 33.05L90.76 36.05L90.65 37.85L90.12 40.81L88.92 44.78L86.86 49.91Z"),
        .star: parseSvgPath("M20.98 20.87L20.98 16.41L21.15 15.17L22.58 11.79L23.16 10.82L28.96 4.35L29.86 3.7L32.67 2.3L33.77 2L34.95 1.88L36.17 1.95L37.41 2.2L40.59 3.28L41.76 3.91L42.88 4.74L43.94 5.78L51.92 14.78L52.98 15.81L54.15 16.66L55.39 17.31L56.68 17.75L57.98 17.98L59.53 17.87L60.73 17.39L69.95 12.56L71.16 12.08L72.4 11.84L73.67 11.83L74.93 12.03L76.17 12.42L77.36 12.98L78.48 13.71L79.51 14.56L80.43 15.54L81.21 16.62L81.83 17.77L82.28 18.99L82.52 20.26L82.54 21.55L82.31 22.85L79.5 33.02L79.34 33.98L79.36 34.73L79.63 36.01L80.11 37.26L80.8 38.46L81.67 39.57L82.72 40.56L83.92 41.42L94.17 47.59L95.38 48.44L96.41 49.39L97.24 50.43L97.9 51.53L99.26 54.46L99.57 55.67L99.69 56.86L99.62 58.02L99.36 59.12L98.66 60.97L98.21 62L97.58 62.91L92.54 68.57L91.73 69.35L88.58 71.31L87.42 71.72L82.99 72.49L78.01 72.81L78.84 78.95L78.84 83.41L78.68 84.65L77.24 88.03L76.66 89L70.86 95.47L69.97 96.12L67.15 97.52L66.05 97.82L64.88 97.94L63.66 97.88L62.41 97.62L59.23 96.54L58.06 95.92L56.94 95.08L55.88 94.04L47.91 85.04L46.85 84.01L45.68 83.17L44.43 82.52L43.14 82.07L41.84 81.84L40.29 81.95L39.09 82.43L29.87 87.26L28.66 87.75L27.42 87.99L26.15 88L24.9 87.8L23.66 87.4L22.47 86.84L21.34 86.12L20.31 85.26L19.39 84.28L18.61 83.2L17.99 82.05L17.54 80.83L17.3 79.56L17.28 78.27L17.51 76.98L20.32 66.81L20.48 65.84L20.46 65.09L20.19 63.81L19.71 62.56L19.02 61.37L18.15 60.25L17.1 59.26L15.9 58.41L5.66 52.23L4.44 51.39L3.42 50.43L2.58 49.39L1.06 46.55L0.56 45.36L0.25 44.15L0.14 42.96L0.2 41.8L0.46 40.7L1.61 37.83L2.24 36.92L7.28 31.25L8.1 30.48L11.24 28.52L12.4 28.1L16.83 27.34L21.81 27.01L20.98 20.87Z"),
        .tile: parseSvgPath("M0.1 32.08L0.32 30.38L0.89 28.47L1.58 26.99L2.1 26.34L7.22 20.72L8.83 19.72L11.88 18.27L62.24 4.54L64.36 4.32L65.37 4.36L67.27 4.75L68.17 5.1L69.84 6.09L70.62 6.74L72.07 8.34L73.37 10.35L98.27 62.47L99.19 64.76L99.48 65.81L99.72 67.75L99.49 69.44L98.64 72.12L97.72 73.48L92.61 79.1L90.98 80.1L87.95 81.55L37.58 95.29L35.46 95.5L34.45 95.46L32.55 95.07L31.66 94.72L29.98 93.73L28.46 92.33L27.08 90.53L25.86 88.32L1.55 37.36L1.03 36.18L0.34 34.01L0.1 32.08Z"),
    ]

    private static func cachedUnitPath(for kind: BotAvatarShapeKind) -> Path {
        unitPaths[kind] ?? unitPaths[.blob]!
    }

    private static func parseSvgPath(_ d: String) -> Path {
        var path = Path()
        let chars = Array(d)
        let n = chars.count
        var i = 0
        var cmd: Character = "M"

        func skipSep() {
            while i < n && (chars[i] == " " || chars[i] == "," || chars[i] == "\n") {
                i += 1
            }
        }
        func nextNum() -> CGFloat {
            skipSep()
            let start = i
            if i < n && (chars[i] == "-" || chars[i] == "+") { i += 1 }
            while i < n && (chars[i].isNumber || chars[i] == ".") { i += 1 }
            let str = String(chars[start..<i])
            return CGFloat(Double(str) ?? 0)
        }

        while i < n {
            skipSep()
            guard i < n else { break }
            let ch = chars[i]
            if ch.isLetter {
                cmd = ch
                i += 1
                if cmd == "Z" || cmd == "z" {
                    path.closeSubpath()
                }
                continue
            }
            switch cmd {
            case "M":
                let x = nextNum()
                let y = nextNum()
                path.move(to: CGPoint(x: x, y: y))
                cmd = "L"
            case "L":
                let x = nextNum()
                let y = nextNum()
                path.addLine(to: CGPoint(x: x, y: y))
            case "Q":
                let cx = nextNum()
                let cy = nextNum()
                let x = nextNum()
                let y = nextNum()
                path.addQuadCurve(to: CGPoint(x: x, y: y), control: CGPoint(x: cx, y: cy))
            case "C":
                let c1x = nextNum()
                let c1y = nextNum()
                let c2x = nextNum()
                let c2y = nextNum()
                let x = nextNum()
                let y = nextNum()
                path.addCurve(
                    to: CGPoint(x: x, y: y),
                    control1: CGPoint(x: c1x, y: c1y),
                    control2: CGPoint(x: c2x, y: c2y)
                )
            default:
                i += 1
            }
        }
        return path
    }
}

struct BotAvatarClipShape: Shape {
    let kind: BotAvatarShapeKind

    func path(in rect: CGRect) -> Path {
        kind.path(in: rect)
    }
}

// MARK: - 5 Living Bot Avatar Styles (`orb` #1 Official Default)

struct RokBotLivingAvatar: View {
    var style: BotAvatarStyle = .orb
    var seed: String = "rokbot"
    var name: String = "RokBot"
    var shape: String = "blob"
    var accentHex: String? = nil
    var size: CGFloat = RokBotSize.listAvatar
    var isActive: Bool = false

    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private static let vibrantPalette: [Color] = [
        Color(rokHex: "#1084FE"), // blue
        Color(rokHex: "#9159FE"), // violet
        Color(rokHex: "#00BCA6"), // teal
        Color(rokHex: "#FF6700"), // orange
        Color(rokHex: "#FF309B"), // magenta
        Color(rokHex: "#00C972"), // green
        Color(rokHex: "#06B6D4"), // cyan
    ]

    private var resolvedBaseColor: Color {
        if let accentHex, !accentHex.isEmpty {
            if accentHex.hasPrefix("#") {
                return Color(rokHex: accentHex)
            }
            switch accentHex.lowercased() {
            case "blue": return Color(rokHex: "#1084FE")
            case "violet", "purple": return Color(rokHex: "#9159FE")
            case "orange": return Color(rokHex: "#FF6700")
            case "magenta", "pink": return Color(rokHex: "#FF309B")
            case "cyan", "teal": return Color(rokHex: "#00BCA6")
            case "green", "emerald": return Color(rokHex: "#00C972")
            case "red": return Color(rokHex: "#FF263C")
            case "yellow": return Color(rokHex: "#FF9800")
            default: break
            }
        }
        var hash: UInt64 = 14695981039346656037
        for byte in seed.utf8 {
            hash ^= UInt64(byte)
            hash &*= 1099511628211
        }
        return Self.vibrantPalette[Int(hash % UInt64(Self.vibrantPalette.count))]
    }

    private var seedPhase: Double {
        var sum = 0
        for b in seed.utf8 { sum = (sum &* 31) &+ Int(b) }
        return Double(abs(sum) % 360) * .pi / 180.0
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let shapeKind = BotAvatarShapeKind.from(shape)
        let shouldAnimate = !reduceMotion && size >= 18

        TimelineView(.animation(minimumInterval: isActive ? (1.0 / 30.0) : (1.0 / 20.0), paused: !shouldAnimate)) { timeline in
            let t = shouldAnimate ? timeline.date.timeIntervalSinceReferenceDate : 0.0
            Canvas { ctx, canvasSize in
                drawAvatar(ctx: &ctx, size: canvasSize, shapeKind: shapeKind, time: t + seedPhase, palette: p)
            }
        }
        .frame(width: size, height: size)
        .accessibilityLabel(name)
    }

    private func drawAvatar(ctx: inout GraphicsContext, size: CGSize, shapeKind: BotAvatarShapeKind, time: Double, palette p: RokBotPalette) {
        let s = min(size.width, size.height)
        let sc = s / 100.0
        let base = resolvedBaseColor
        let topColor = mixColor(base, with: .white, amount: 0.24)
        let botColor = mixColor(base, with: Color(rokHex: "#0A0F1C"), amount: 0.34)
        let highlight = mixColor(base, with: .white, amount: 0.56)

        // Periodic natural blink (~every 4.2s)
        let blinkCycle = time.truncatingRemainder(dividingBy: 4.2)
        let blink: CGFloat = (blinkCycle > 4.02) ? CGFloat(sin((blinkCycle - 4.02) / 0.18 * .pi)) : 0.0
        let eyeScaleY = max(0.10, 1.0 - blink)

        func drawShapeBody(in drawCtx: inout GraphicsContext, rect: CGRect) {
            let bodyPath = shapeKind.path(in: rect)
            drawCtx.fill(
                bodyPath,
                with: .linearGradient(
                    Gradient(colors: [topColor, base, botColor]),
                    startPoint: CGPoint(x: rect.midX, y: rect.minY + rect.height * 0.08),
                    endPoint: CGPoint(x: rect.midX, y: rect.minY + rect.height * 0.92)
                )
            )
            var rimCtx = drawCtx
            rimCtx.clip(to: bodyPath)
            rimCtx.stroke(bodyPath, with: .color(p.isDark ? Color.white.opacity(0.22) : Color(rokHex: "#0F172A").opacity(0.18)), lineWidth: max(1.0, 2.2 * sc))
        }

        switch style {
        case .orb:
            // #1 Official Default: Vibrant organic silhouette + breathing wave + luminous radial sphere sheen + -24° tilted pill eyes + satellite mote
            let speed = isActive ? 3.2 : 1.9
            let wave = isActive ? 0.055 : 0.036
            let sx = 1.0 + wave * sin(time * speed)
            let sy = 1.0 + wave * cos(time * speed * 1.15)
            let tiltDeg = sin(time * speed * 0.7) * 2.0

            var bodyCtx = ctx
            bodyCtx.translateBy(x: s / 2, y: s / 2)
            bodyCtx.rotate(by: .degrees(tiltDeg))
            bodyCtx.scaleBy(x: sx, y: sy)
            bodyCtx.translateBy(x: -s / 2, y: -s / 2)

            let bodyRect = CGRect(x: 0, y: 0, width: s, height: s)
            drawShapeBody(in: &bodyCtx, rect: bodyRect)

            // Luminous translucent sphere highlight clipped inside silhouette
            let bodyPath = shapeKind.path(in: bodyRect)
            var glossCtx = bodyCtx
            glossCtx.clip(to: bodyPath)
            let glowR = s * 0.42
            glossCtx.fill(
                Path(ellipseIn: CGRect(x: s * 0.36 - glowR, y: s * 0.32 - glowR, width: glowR * 2, height: glowR * 2)),
                with: .radialGradient(
                    Gradient(colors: [Color.white.opacity(0.32), highlight.opacity(0.14), Color.clear]),
                    center: CGPoint(x: s * 0.36, y: s * 0.32),
                    startRadius: 0,
                    endRadius: glowR
                )
            )

            // Iconic -24° tilted white pill eyes
            let gx: CGFloat = isActive ? CGFloat(sin(time * 4.0) * 3.0 * sc) : 0
            let gy: CGFloat = isActive ? CGFloat(-2.2 * sc) : 0
            drawTiltedPill(ctx: &bodyCtx, cx: 40.5 * sc + gx, cy: 52.0 * sc + gy, w: 9.2 * sc, h: 22.0 * sc, degrees: -24, scaleY: eyeScaleY, color: .white)
            drawTiltedPill(ctx: &bodyCtx, cx: 59.5 * sc + gx, cy: 48.0 * sc + gy, w: 9.2 * sc, h: 18.0 * sc, degrees: -24, scaleY: eyeScaleY, color: .white)

            // Subtle orbital ring + glowing satellite mote
            let satA = time * (isActive ? 2.8 : 1.1) - 0.8
            let satDist = 44.0 * sc
            let satX = 50.0 * sc + cos(satA) * satDist
            let satY = 50.0 * sc + sin(satA) * satDist * 0.88
            let satR = max(1.8, 4.6 * sc)
            bodyCtx.fill(
                Path(ellipseIn: CGRect(x: satX - satR * 1.4, y: satY - satR * 1.4, width: satR * 2.8, height: satR * 2.8)),
                with: .color(highlight.opacity(0.32))
            )
            bodyCtx.fill(
                Path(ellipseIn: CGRect(x: satX - satR, y: satY - satR, width: satR * 2, height: satR * 2)),
                with: .color(highlight)
            )

        case .chassis:
            // #2 Mecha Chassis: organic silhouette + pulsing crown beacon + -26° tilted white pill eyes
            let breath = 1.0 + sin(time * 2.8) * 0.024
            let bob = (isActive ? sin(time * 3.4) * 0.016 : sin(time * 2.2) * 0.010) * s
            let tiltDeg = isActive ? sin(time * 2.4) * 3.2 : 0.0

            var bodyCtx = ctx
            bodyCtx.translateBy(x: s / 2, y: s / 2 + bob)
            bodyCtx.rotate(by: .degrees(tiltDeg))
            bodyCtx.scaleBy(x: breath, y: breath)
            bodyCtx.translateBy(x: -s / 2, y: -s / 2)

            drawShapeBody(in: &bodyCtx, rect: CGRect(x: 0, y: 0, width: s, height: s))

            let bx = 74.0 * sc
            let by = 22.0 * sc
            let beaconScale = isActive ? (0.85 + abs(sin(time * 7.0)) * 0.45) : (1.0 + sin(time * 3.0) * 0.12)
            if isActive {
                let halo = (time * 1.4).truncatingRemainder(dividingBy: 1.0)
                let hr = (4.2 + halo * 7.2) * sc
                bodyCtx.stroke(
                    Path(ellipseIn: CGRect(x: bx - hr, y: by - hr, width: hr * 2, height: hr * 2)),
                    with: .color(highlight.opacity(max(0, (1.0 - halo) * 0.65))),
                    lineWidth: max(1, 1.8 * sc)
                )
            }
            let br = 4.2 * sc * beaconScale
            bodyCtx.fill(Path(ellipseIn: CGRect(x: bx - br, y: by - br, width: br * 2, height: br * 2)), with: .color(highlight))

            let gx: CGFloat = isActive ? CGFloat(sin(time * 4.0) * 2.8 * sc) : 0
            let gy: CGFloat = isActive ? CGFloat(-2.0 * sc) : 0
            drawTiltedPill(ctx: &bodyCtx, cx: 40.0 * sc + gx, cy: 54.0 * sc + gy, w: 10.2 * sc, h: 23.5 * sc, degrees: -26, scaleY: eyeScaleY, color: .white)
            drawTiltedPill(ctx: &bodyCtx, cx: 60.0 * sc + gx, cy: 49.0 * sc + gy, w: 10.2 * sc, h: 19.0 * sc, degrees: -26, scaleY: eyeScaleY, color: .white)

        case .antenna:
            // #3 Twin Antenna: swaying antennae + scaled organic body + dark glass visor with white eyes
            let bob = (isActive ? sin(time * 7.0) * 0.022 : sin(time * 2.4) * 0.010) * s
            let sway = sin(time * (isActive ? 7.5 : 2.6)) * 0.14
            var bodyCtx = ctx
            bodyCtx.translateBy(x: 0, y: bob)

            for side in [-1.0, 1.0] {
                let rootX = (50.0 + side * 14.0) * sc
                let rootY = 27.0 * sc
                let tipX = (50.0 + side * 20.0 + sin(time * 3.0 + side) * 2.2 + sway * 7.0) * sc
                let tipY = (8.0 + abs(sway) * 2.0) * sc
                var stem = Path()
                stem.move(to: CGPoint(x: rootX, y: rootY))
                stem.addQuadCurve(
                    to: CGPoint(x: tipX, y: tipY),
                    control: CGPoint(x: rootX + side * 2.0 * sc, y: (rootY + tipY) / 2.0)
                )
                bodyCtx.stroke(stem, with: .color(base), style: StrokeStyle(lineWidth: max(1.5, 4.0 * sc), lineCap: .round))
                let tipR = 4.4 * sc
                bodyCtx.fill(Path(ellipseIn: CGRect(x: tipX - tipR, y: tipY - tipR, width: tipR * 2, height: tipR * 2)), with: .color(highlight))
            }

            let innerSize = s * 0.84
            let innerRect = CGRect(x: (s - innerSize) / 2.0, y: 57.0 * sc - innerSize / 2.0, width: innerSize, height: innerSize)
            drawShapeBody(in: &bodyCtx, rect: innerRect)

            let vw = 44.0 * sc, vh = 24.0 * sc
            let vx = 50.0 * sc - vw / 2.0, vy = 56.0 * sc - vh / 2.0
            bodyCtx.fill(Path(roundedRect: CGRect(x: vx, y: vy, width: vw, height: vh), cornerRadius: vh * 0.45), with: .color(Color(rokHex: "#0F172A")))

            let gx: CGFloat = isActive ? CGFloat(sin(time * 4.5) * vw * 0.07) : 0
            let gy: CGFloat = isActive ? -vh * 0.06 : 0
            let eh = vh * 0.48 * eyeScaleY
            let ew = vw * 0.18
            for side in [-1.0, 1.0] {
                let ex = vx + vw / 2.0 + side * vw * 0.21 + gx
                let ey = vy + vh / 2.0 + gy
                bodyCtx.fill(Path(ellipseIn: CGRect(x: ex - ew / 2, y: ey - eh / 2, width: ew, height: eh)), with: .color(.white))
                if eh > 4 * sc {
                    let dotR = ew * 0.16
                    bodyCtx.fill(Path(ellipseIn: CGRect(x: ex - ew * 0.12 - dotR, y: ey - eh * 0.16 - dotR, width: dotR * 2, height: dotR * 2)), with: .color(highlight))
                }
            }

        case .visor:
            // #4 Cyber Visor: organic silhouette + chamfered dark visor + scanning beam / glowing pill eyes
            let bob = (isActive ? sin(time * 7.2) * 0.02 : sin(time * 2.0) * 0.01) * s
            var bodyCtx = ctx
            bodyCtx.translateBy(x: 0, y: bob)

            drawShapeBody(in: &bodyCtx, rect: CGRect(x: 0, y: 0, width: s, height: s))

            let vw = 50.0 * sc, vh = 22.0 * sc
            let vx = 50.0 * sc - vw / 2.0, vy = 52.0 * sc - vh / 2.0
            let vRect = CGRect(x: vx, y: vy, width: vw, height: vh)
            bodyCtx.fill(Path(roundedRect: vRect, cornerRadius: 6.5 * sc), with: .color(Color(rokHex: "#090D16")))
            bodyCtx.stroke(Path(roundedRect: vRect, cornerRadius: 6.5 * sc), with: .color(Color.white.opacity(0.22)), lineWidth: max(1, 1.5 * sc))

            if isActive {
                let pos = (sin(time * 2.4) + 1.0) / 2.0
                let beamX = vx + vw * 0.18 + pos * vw * 0.64
                let beamW = vw * 0.24
                let strip = CGRect(x: vx + vw * 0.08, y: vy + vh * 0.32, width: vw * 0.84, height: vh * 0.36)
                bodyCtx.fill(
                    Path(roundedRect: strip, cornerRadius: vh * 0.18),
                    with: .linearGradient(
                        Gradient(colors: [Color.clear, highlight, Color.clear]),
                        startPoint: CGPoint(x: beamX - beamW, y: strip.midY),
                        endPoint: CGPoint(x: beamX + beamW, y: strip.midY)
                    )
                )
            } else {
                let eh = vh * 0.46 * eyeScaleY
                let ew = vw * 0.14
                for side in [-1.0, 1.0] {
                    let ex = vx + vw / 2.0 + side * vw * 0.21
                    let ey = vy + vh / 2.0
                    bodyCtx.fill(Path(roundedRect: CGRect(x: ex - ew / 2, y: ey - eh / 2, width: ew, height: eh), cornerRadius: 2.6 * sc), with: .color(highlight))
                }
            }

        case .pixel:
            // #5 Pixel Sprite: organic silhouette + dark LED display (9x7 dot matrix + rhythm bars)
            let bob = isActive ? round(sin(time * 7.0) * s * 0.018) : 0
            var bodyCtx = ctx
            bodyCtx.translateBy(x: 0, y: bob)

            drawShapeBody(in: &bodyCtx, rect: CGRect(x: 0, y: 0, width: s, height: s))

            let cell = max(2.0, round(4.55 * sc))
            let dot = max(1.0, round(cell * 0.72))
            let inset = (cell - dot) / 2.0
            let gw = cell * 9.0, gh = cell * 7.0
            let gx = round(50.0 * sc - gw / 2.0)
            let gy = round(55.0 * sc - gh / 2.0)
            bodyCtx.fill(Path(roundedRect: CGRect(x: gx, y: gy, width: gw, height: gh), cornerRadius: max(1.5, 6.0 * sc)), with: .color(Color(rokHex: "#0B101B")))

            if isActive {
                let activeIdx = Int(floor(time * 4.0)) % 3
                for i in 0..<3 {
                    let col = 2 + i * 2
                    let px = gx + CGFloat(col) * cell + inset
                    let py = gy + 3.0 * cell + inset
                    bodyCtx.fill(Path(CGRect(x: px, y: py, width: dot, height: dot)), with: .color(i == activeIdx ? highlight : Color.white.opacity(0.28)))
                }
            } else {
                let closed = blink > 0.55
                for baseC in [2, 5] {
                    let rows = closed ? [3] : [2, 3]
                    for r in rows {
                        let px = gx + CGFloat(baseC) * cell + inset
                        let py = gy + CGFloat(r) * cell + inset
                        bodyCtx.fill(Path(CGRect(x: px, y: py, width: dot, height: dot)), with: .color(Color(rokHex: "#F8FAFC")))
                    }
                }
            }

            let barPhase = Int(floor(time * 3.0)) % 3
            let barW = max(2.0, round(5.6 * sc))
            let barH = max(1.0, round(2.8 * sc))
            let barStep = max(barW + 1.0, round(8.2 * sc))
            let barX = round(50.0 * sc) - (barStep * 2.0 + barW) / 2.0
            let barY = gy - max(barH + 1.0, round(6.2 * sc))
            for i in 0..<3 {
                let x = barX + CGFloat(i) * barStep
                bodyCtx.fill(Path(CGRect(x: x, y: barY, width: barW, height: barH)), with: .color(isActive && i == barPhase ? .white : highlight))
            }
        }
    }

    private func drawTiltedPill(ctx: inout GraphicsContext, cx: CGFloat, cy: CGFloat, w: CGFloat, h: CGFloat, degrees: Double, scaleY: CGFloat, color: Color) {
        var copy = ctx
        copy.translateBy(x: cx, y: cy)
        copy.rotate(by: .degrees(degrees))
        copy.scaleBy(x: 1.0, y: scaleY)
        copy.fill(Path(roundedRect: CGRect(x: -w / 2, y: -h / 2, width: w, height: h), cornerRadius: w / 2), with: .color(color))
    }

    private func mixColor(_ base: Color, with target: Color, amount: Double) -> Color {
        let b = UIColor(base)
        let t = UIColor(target)
        var br: CGFloat = 0, bg: CGFloat = 0, bb: CGFloat = 0, ba: CGFloat = 0
        var tr: CGFloat = 0, tg: CGFloat = 0, tb: CGFloat = 0, ta: CGFloat = 0
        b.getRed(&br, green: &bg, blue: &bb, alpha: &ba)
        t.getRed(&tr, green: &tg, blue: &tb, alpha: &ta)
        let f = CGFloat(max(0, min(1, amount)))
        return Color(
            .sRGB,
            red: Double(br + (tr - br) * f),
            green: Double(bg + (tg - bg) * f),
            blue: Double(bb + (tb - bb) * f),
            opacity: 1.0
        )
    }
}

// MARK: - 2x2 Group Mosaic Living Avatar

struct GroupLivingMosaicView: View {
    let members: [AgentSummary]
    var globalStyle: BotAvatarStyle = .orb
    var size: CGFloat = RokBotSize.listAvatar

    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let slice = Array(members.prefix(4))
        let cellSize = (size - 6) / 2
        VStack(spacing: 2) {
            HStack(spacing: 2) {
                if slice.indices.contains(0) { miniAvatar(slice[0], size: cellSize) }
                if slice.indices.contains(1) { miniAvatar(slice[1], size: cellSize) }
            }
            if slice.count > 2 {
                HStack(spacing: 2) {
                    if slice.indices.contains(2) { miniAvatar(slice[2], size: cellSize) }
                    if slice.indices.contains(3) { miniAvatar(slice[3], size: cellSize) }
                }
            }
        }
        .frame(width: size, height: size, alignment: .center)
        .background(p.bgSurface2)
        .clipShape(Circle())
        .overlay(Circle().stroke(p.borderSubtle, lineWidth: 0.8))
    }

    private func miniAvatar(_ member: AgentSummary, size: CGFloat) -> some View {
        RokBotLivingAvatar(
            style: member.explicitAvatarStyle ?? globalStyle,
            seed: member.id,
            name: member.name,
            shape: member.avatarShape ?? "blob",
            accentHex: member.avatarColor,
            size: size,
            isActive: member.isRunning
        )
    }
}

// MARK: - Compact Mini Orb Indicator (for "正在一点点推进..." progress capsule)

struct MiniProgressOrb: View {
    var size: CGFloat = 16

    var body: some View {
        RokBotLivingAvatar(
            style: .orb,
            seed: "progress-orb",
            name: "RokBot",
            shape: "blob",
            accentHex: "cyan",
            size: size,
            isActive: true
        )
    }
}
