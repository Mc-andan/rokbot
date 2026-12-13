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
        let s = min(w, h)
        let cx = w / 2
        let cy = h / 2
        let period = max(0.35, state.cycleDuration)
        let phase = (time / period) * 2.0 * .pi

        let haloColor: Color = switch state {
        case .idle: Color(rokHex: "#38BDF8")
        case .connecting: Color(rokHex: "#2563EB")
        case .thinking: Color(rokHex: "#06B6D4")
        case .success: p.success
        case .error: p.danger
        }

        let beaconColor: Color = switch state {
        case .idle, .connecting: Color(rokHex: "#38BDF8")
        case .thinking: Color(rokHex: "#22D3EE")
        case .success: p.success
        case .error: p.danger
        }

        let breathe = switch state {
        case .idle: 1.0 + 0.022 * sin(phase)
        case .connecting: 1.0 + 0.036 * sin(phase)
        case .thinking: 1.0 + 0.045 * sin(phase)
        case .success: 1.04
        case .error: 1.0
        }
        let shakeX: CGFloat = state == .error ? CGFloat(sin(phase * 3.0) * s * 0.035) : 0

        // 1. Soft breathing aurora glow
        let auraRadius = s * 0.50 * breathe
        let auraRect = CGRect(x: cx - auraRadius + shakeX, y: cy - auraRadius, width: auraRadius * 2, height: auraRadius * 2)
        ctx.fill(
            Path(ellipseIn: auraRect),
            with: .radialGradient(
                Gradient(colors: [haloColor.opacity(p.isDark ? 0.34 : 0.24), haloColor.opacity(0.0)]),
                center: CGPoint(x: cx + shakeX, y: cy),
                startRadius: s * 0.06,
                endRadius: auraRadius
            )
        )

        // 2. Orbital progress arc for connecting / thinking / success
        if state == .connecting || state == .thinking {
            let orbitR = s * 0.465
            let orbitRect = CGRect(x: cx - orbitR, y: cy - orbitR, width: orbitR * 2, height: orbitR * 2)
            ctx.stroke(
                Path(ellipseIn: orbitRect),
                with: .color(haloColor.opacity(0.20)),
                lineWidth: max(1.5, s * 0.032)
            )
            let startDeg = (phase * (state == .connecting ? 1.4 : 1.0)) * 180.0 / .pi
            var arc = Path()
            arc.addArc(
                center: CGPoint(x: cx, y: cy),
                radius: orbitR,
                startAngle: .degrees(startDeg),
                endAngle: .degrees(startDeg + 105.0),
                clockwise: false
            )
            ctx.stroke(
                arc,
                with: .color(beaconColor),
                style: StrokeStyle(lineWidth: max(1.8, s * 0.042), lineCap: .round)
            )
        } else if state == .success {
            let ringR = s * 0.465
            ctx.stroke(
                Path(ellipseIn: CGRect(x: cx - ringR, y: cy - ringR, width: ringR * 2, height: ringR * 2)),
                with: .color(beaconColor.opacity(0.45)),
                lineWidth: max(1.4, s * 0.032)
            )
        }

        // 3. Ice-blue frosted squircle badge
        var badgeCtx = ctx
        badgeCtx.translateBy(x: cx + shakeX, y: cy)
        badgeCtx.scaleBy(x: breathe, y: breathe)
        badgeCtx.translateBy(x: -cx, y: -cy)

        let tileSize = s * 0.80
        let tileRect = CGRect(x: cx - tileSize / 2, y: cy - tileSize / 2, width: tileSize, height: tileSize)
        let tileRadius = tileSize * 0.29
        let tilePath = Path(roundedRect: tileRect, cornerRadius: tileRadius, style: .continuous)

        let tileStart = p.isDark ? Color(rokHex: "#E3F5FC") : Color(rokHex: "#F4FBFE")
        let tileEnd = p.isDark ? Color(rokHex: "#B5E5F5") : Color(rokHex: "#C9EEF7")
        badgeCtx.fill(
            tilePath,
            with: .linearGradient(
                Gradient(colors: [tileStart, tileEnd]),
                startPoint: CGPoint(x: tileRect.minX + tileSize * 0.28, y: tileRect.minY - tileSize * 0.10),
                endPoint: CGPoint(x: tileRect.minX + tileSize * 0.72, y: tileRect.minY + tileSize * 1.10)
            )
        )
        badgeCtx.stroke(
            tilePath,
            with: .color(p.isDark ? Color(rokHex: "#38BDF8").opacity(0.28) : Color(rokHex: "#0E4A5C").opacity(0.16)),
            lineWidth: max(1.0, tileSize * 0.010)
        )

        // 4. Exact organic asymmetric obsidian chassis scaled to 0.76 inside badge
        let sc = (tileSize / 1024.0) * 0.76
        let ox = cx - 512.0 * sc
        let oy = cy - 506.0 * sc
        func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(x: ox + x * sc, y: oy + y * sc)
        }

        var chassis = Path()
        chassis.move(to: pt(340, 148))
        chassis.addCurve(to: pt(540, 144), control1: pt(408, 148), control2: pt(476, 144))
        chassis.addCurve(to: pt(756, 56), control1: pt(618, 144), control2: pt(664, 60))
        chassis.addCurve(to: pt(884, 176), control1: pt(836, 52), control2: pt(892, 104))
        chassis.addCurve(to: pt(956, 368), control1: pt(878, 214), control2: pt(932, 272))
        chassis.addCurve(to: pt(948, 656), control1: pt(964, 464), control2: pt(960, 564))
        chassis.addCurve(to: pt(636, 944), control1: pt(928, 816), control2: pt(820, 924))
        chassis.addCurve(to: pt(324, 952), control1: pt(532, 956), control2: pt(424, 960))
        chassis.addCurve(to: pt(68, 668), control1: pt(156, 938), control2: pt(76, 836))
        chassis.addCurve(to: pt(72, 336), control1: pt(62, 548), control2: pt(64, 424))
        chassis.addCurve(to: pt(340, 148), control1: pt(84, 200), control2: pt(184, 148))
        chassis.closeSubpath()

        badgeCtx.fill(
            chassis,
            with: .linearGradient(
                Gradient(colors: [Color(rokHex: "#242936"), Color(rokHex: "#12141B")]),
                startPoint: pt(512, 56),
                endPoint: pt(512, 960)
            )
        )
        badgeCtx.stroke(
            chassis,
            with: .color(Color(rokHex: "#303747")),
            style: StrokeStyle(lineWidth: max(1.2, 20.0 * sc), lineJoin: .round)
        )

        // 5. Iconic -26° tilted off-white capsule eyes with blink / gaze / error squint
        let eyeW = max(2.2, 144.0 * sc)
        let blink: CGFloat = (state == .idle && sin(phase * 0.5) > 0.96) ? 0.14 : (state == .error ? 0.54 : 1.0)
        let leftH = max(2.0, 336.0 * sc * blink)
        let rightH = max(2.0, 268.0 * sc * blink)
        let eyeColor: Color = state == .error ? Color(rokHex: "#FEE2E2") : Color(rokHex: "#F5F5F4")

        let gazeX: CGFloat = (state == .connecting || state == .thinking) ? CGFloat(sin(phase) * 24.0 * sc) : 0
        let gazeY: CGFloat = state == .thinking ? -18.0 * sc : 0
        let leftCenter = pt(376, 564)
        let rightCenter = pt(648, 504)
        drawTiltedEye(ctx: &badgeCtx, cx: leftCenter.x + gazeX, cy: leftCenter.y + gazeY, w: eyeW, h: leftH, degrees: -26, color: eyeColor)
        drawTiltedEye(ctx: &badgeCtx, cx: rightCenter.x + gazeX, cy: rightCenter.y + gazeY, w: eyeW, h: rightH, degrees: -26, color: eyeColor)

        // 6. Signature #38BDF8 sky-blue beacon dot at (768, 144)
        let bCenter = pt(768, 144)
        let bPulse = 1.0 + 0.14 * sin(phase * 1.5)
        let bR = max(2.0, 42.0 * sc * bPulse)
        badgeCtx.fill(
            Path(ellipseIn: CGRect(x: bCenter.x - bR * 1.55, y: bCenter.y - bR * 1.55, width: bR * 3.1, height: bR * 3.1)),
            with: .color(beaconColor.opacity(0.32))
        )
        badgeCtx.fill(
            Path(ellipseIn: CGRect(x: bCenter.x - bR, y: bCenter.y - bR, width: bR * 2, height: bR * 2)),
            with: .color(beaconColor)
        )
    }

    private func drawTiltedEye(ctx: inout GraphicsContext, cx: CGFloat, cy: CGFloat, w: CGFloat, h: CGFloat, degrees: Double, color: Color) {
        var copy = ctx
        copy.translateBy(x: cx, y: cy)
        copy.rotate(by: .degrees(degrees))
        let r = CGRect(x: -w / 2, y: -h / 2, width: w, height: h)
        copy.fill(Path(roundedRect: r, cornerRadius: w / 2), with: .color(color))
    }
}

// MARK: - Lightweight Static RokBot App-Icon Tile (Welcome Floating Mascots)

struct RokBotMascotTile: View {
    var size: CGFloat = 112

    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let isDark = scheme == .dark
        Canvas { ctx, canvasSize in
            let s = min(canvasSize.width, canvasSize.height)
            let cx = canvasSize.width / 2
            let cy = canvasSize.height / 2
            let tileRect = CGRect(x: cx - s / 2, y: cy - s / 2, width: s, height: s)
            let tileRadius = s * 0.29
            let tilePath = Path(roundedRect: tileRect, cornerRadius: tileRadius, style: .continuous)

            let tileStart = isDark ? Color(rokHex: "#E3F5FC") : Color(rokHex: "#F4FBFE")
            let tileEnd = isDark ? Color(rokHex: "#B5E5F5") : Color(rokHex: "#D2F1FA")
            ctx.fill(
                tilePath,
                with: .linearGradient(
                    Gradient(colors: [tileStart, tileEnd]),
                    startPoint: CGPoint(x: tileRect.minX + s * 0.28, y: tileRect.minY - s * 0.10),
                    endPoint: CGPoint(x: tileRect.minX + s * 0.72, y: tileRect.minY + s * 1.10)
                )
            )
            ctx.stroke(
                tilePath,
                with: .color(isDark ? Color(rokHex: "#38BDF8").opacity(0.28) : Color(rokHex: "#CBE8F0")),
                lineWidth: max(1.0, s * 0.012)
            )

            let sc = (s / 1024.0) * 0.74
            let ox = cx - 512.0 * sc
            let oy = cy - 506.0 * sc
            func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
                CGPoint(x: ox + x * sc, y: oy + y * sc)
            }

            var chassis = Path()
            chassis.move(to: pt(340, 148))
            chassis.addCurve(to: pt(540, 144), control1: pt(408, 148), control2: pt(476, 144))
            chassis.addCurve(to: pt(756, 56), control1: pt(618, 144), control2: pt(664, 60))
            chassis.addCurve(to: pt(884, 176), control1: pt(836, 52), control2: pt(892, 104))
            chassis.addCurve(to: pt(956, 368), control1: pt(878, 214), control2: pt(932, 272))
            chassis.addCurve(to: pt(948, 656), control1: pt(964, 464), control2: pt(960, 564))
            chassis.addCurve(to: pt(636, 944), control1: pt(928, 816), control2: pt(820, 924))
            chassis.addCurve(to: pt(324, 952), control1: pt(532, 956), control2: pt(424, 960))
            chassis.addCurve(to: pt(68, 668), control1: pt(156, 938), control2: pt(76, 836))
            chassis.addCurve(to: pt(72, 336), control1: pt(62, 548), control2: pt(64, 424))
            chassis.addCurve(to: pt(340, 148), control1: pt(84, 200), control2: pt(184, 148))
            chassis.closeSubpath()

            ctx.fill(
                chassis,
                with: .linearGradient(
                    Gradient(colors: [Color(rokHex: "#242936"), Color(rokHex: "#12141B")]),
                    startPoint: pt(512, 56),
                    endPoint: pt(512, 960)
                )
            )
            ctx.stroke(
                chassis,
                with: .color(Color(rokHex: "#303747")),
                style: StrokeStyle(lineWidth: max(1.0, 20.0 * sc), lineJoin: .round)
            )

            let eyeW = max(1.8, 144.0 * sc)
            let leftH = max(1.8, 336.0 * sc)
            let rightH = max(1.8, 268.0 * sc)
            let eyeColor = Color(rokHex: "#F5F5F4")

            func eye(_ c: CGPoint, _ h: CGFloat) {
                var copy = ctx
                copy.translateBy(x: c.x, y: c.y)
                copy.rotate(by: .degrees(-26))
                copy.fill(Path(roundedRect: CGRect(x: -eyeW / 2, y: -h / 2, width: eyeW, height: h), cornerRadius: eyeW / 2), with: .color(eyeColor))
            }
            eye(pt(376, 564), leftH)
            eye(pt(648, 504), rightH)

            let bCenter = pt(768, 144)
            let bR = max(1.5, 42.0 * sc)
            ctx.fill(
                Path(ellipseIn: CGRect(x: bCenter.x - bR, y: bCenter.y - bR, width: bR * 2, height: bR * 2)),
                with: .color(Color(rokHex: "#38BDF8"))
            )
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

// MARK: - 14 Canonical Organic RokBot Bot Silhouettes

enum BotAvatarShapeKind: String, CaseIterable, Identifiable, Sendable {
    case blob
    case cloud
    case square
    case sparkle
    case clover
    case heart
    case flower
    case teardrop
    case tablet
    case wedge
    case house
    case star
    case hex
    case tile

    var id: String { rawValue }

    var label: String {
        switch self {
        case .blob: return L10n.t("流体团", "Blob")
        case .cloud: return L10n.t("云朵", "Cloud")
        case .square: return L10n.t("菱方", "Square")
        case .sparkle: return L10n.t("星闪", "Sparkle")
        case .clover: return L10n.t("四叶草", "Clover")
        case .heart: return L10n.t("爱心", "Heart")
        case .flower: return L10n.t("花朵", "Flower")
        case .teardrop: return L10n.t("水滴", "Teardrop")
        case .tablet: return L10n.t("药片", "Tablet")
        case .wedge: return L10n.t("楔形", "Wedge")
        case .house: return L10n.t("小屋", "House")
        case .star: return L10n.t("星芒", "Star")
        case .hex: return L10n.t("六边形", "Hex")
        case .tile: return L10n.t("圆角方", "Tile")
        }
    }

    static func from(_ raw: String?) -> BotAvatarShapeKind {
        let key = RokBotAvatarShapeCatalog.normalizeShapeKey(raw)
        return BotAvatarShapeKind(rawValue: key) ?? .blob
    }

    func path(in rect: CGRect) -> Path {
        let base = Self.cachedUnitPath(for: self)
        let sx = rect.width / 100.0
        let sy = rect.height / 100.0
        var transform = CGAffineTransform(translationX: rect.minX, y: rect.minY)
        transform = transform.scaledBy(x: sx, y: sy)
        return base.applying(transform)
    }

    private static let unitPaths: [BotAvatarShapeKind: Path] = {
        var map: [BotAvatarShapeKind: Path] = [:]
        for kind in BotAvatarShapeKind.allCases {
            if let d = RokBotAvatarShapeCatalog.svgPaths[kind.rawValue] {
                map[kind] = parseSvgPath(d)
            }
        }
        return map
    }()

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

    private var resolvedBaseColor: Color {
        if let parsed = AvatarHelpers.parseColor(accentHex) {
            return parsed
        }
        return AvatarHelpers.colorFor(agentId: seed)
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
