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
        case .idle: Color(rokHex: "#06B6D4")
        case .connecting, .thinking: p.blueAccent
        case .success: p.success
        case .error: p.danger
        }

        let breathe = 1.0 + 0.045 * sin(phase)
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
        let orbitR = w * 0.41
        let orbitRect = CGRect(x: cx - orbitR + shakeX, y: cy - orbitR, width: orbitR * 2, height: orbitR * 2)
        ctx.stroke(
            Path(ellipseIn: orbitRect),
            with: .color(accentColor.opacity(state == .connecting || state == .thinking ? 0.45 : 0.22)),
            style: StrokeStyle(lineWidth: max(1.0, w * 0.02), dash: [w * 0.08, w * 0.06])
        )

        let orbitAngle = state == .connecting ? phase * 1.4 : (state == .thinking ? phase * 2.0 : phase * 0.6)
        let moteX = cx + shakeX + cos(orbitAngle) * orbitR
        let moteY = cy + sin(orbitAngle) * orbitR
        let moteR = max(2.2, w * 0.045)
        ctx.fill(
            Path(ellipseIn: CGRect(x: moteX - moteR, y: moteY - moteR, width: moteR * 2, height: moteR * 2)),
            with: .color(accentColor)
        )

        // 3. Core monolith squircle body
        let bodySize = w * 0.64 * (state == .success ? 1.04 : 1.0)
        let bodyRect = CGRect(x: cx - bodySize / 2 + shakeX, y: cy - bodySize / 2, width: bodySize, height: bodySize)
        let corner = bodySize * 0.32
        let bodyPath = Path(roundedRect: bodyRect, cornerRadius: corner, style: .continuous)

        let fillTop = p.isDark ? Color(rokHex: "#F5F5F7") : Color(rokHex: "#141414")
        let fillBot = p.isDark ? Color(rokHex: "#D4D4D8") : Color(rokHex: "#27272A")
        ctx.fill(
            bodyPath,
            with: .linearGradient(
                Gradient(colors: [fillTop, fillBot]),
                startPoint: CGPoint(x: bodyRect.minX, y: bodyRect.minY),
                endPoint: CGPoint(x: bodyRect.maxX, y: bodyRect.maxY)
            )
        )
        ctx.stroke(bodyPath, with: .color(accentColor.opacity(0.45)), lineWidth: max(1, w * 0.018))

        // 4. Expressive visor eyes
        let eyeColor = p.isDark ? Color(rokHex: "#141414") : Color(rokHex: "#FFFFFF")
        let eyeSpacing = bodySize * 0.21
        let eyeW = max(3, bodySize * 0.13)
        let blink = (state == .idle && sin(phase * 0.5) > 0.96) ? 0.22 : 1.0
        let eyeH = max(2, bodySize * 0.20 * blink)

        if state == .thinking {
            let leftPulse = 0.5 + 0.5 * sin(phase * 2.0)
            let rightPulse = 0.5 + 0.5 * sin(phase * 2.0 + .pi)
            drawPillEye(ctx: &ctx, cx: cx - eyeSpacing + shakeX, cy: cy, w: eyeW, h: eyeH * (0.7 + 0.3 * leftPulse), color: accentColor)
            drawPillEye(ctx: &ctx, cx: cx + eyeSpacing + shakeX, cy: cy, w: eyeW, h: eyeH * (0.7 + 0.3 * rightPulse), color: accentColor)
        } else if state == .success {
            // Crisp happy arc / visor glow
            drawPillEye(ctx: &ctx, cx: cx - eyeSpacing + shakeX, cy: cy - bodySize * 0.03, w: eyeW * 1.15, h: eyeW * 0.85, color: p.success)
            drawPillEye(ctx: &ctx, cx: cx + eyeSpacing + shakeX, cy: cy - bodySize * 0.03, w: eyeW * 1.15, h: eyeW * 0.85, color: p.success)
        } else {
            drawPillEye(ctx: &ctx, cx: cx - eyeSpacing + shakeX, cy: cy, w: eyeW, h: eyeH, color: eyeColor)
            drawPillEye(ctx: &ctx, cx: cx + eyeSpacing + shakeX, cy: cy, w: eyeW, h: eyeH, color: eyeColor)
        }
    }

    private func drawPillEye(ctx: inout GraphicsContext, cx: CGFloat, cy: CGFloat, w: CGFloat, h: CGFloat, color: Color) {
        let r = CGRect(x: cx - w / 2, y: cy - h / 2, width: w, height: h)
        ctx.fill(Path(roundedRect: r, cornerRadius: w / 2), with: .color(color))
    }
}

// MARK: - 4 Avatar Shapes

enum BotAvatarShapeKind: String, CaseIterable, Identifiable, Sendable {
    case circle
    case squircle
    case rounded
    case hexagon

    var id: String { rawValue }

    var label: String {
        switch self {
        case .circle: return L10n.t("正圆", "Circle")
        case .squircle: return L10n.t("超椭圆", "Squircle")
        case .rounded: return L10n.t("圆角方", "Rounded")
        case .hexagon: return L10n.t("六边形", "Hexagon")
        }
    }

    static func from(_ raw: String?) -> BotAvatarShapeKind {
        guard let raw else { return .circle }
        return BotAvatarShapeKind(rawValue: raw.lowercased()) ?? .circle
    }
}

struct BotAvatarClipShape: Shape {
    let kind: BotAvatarShapeKind

    func path(in rect: CGRect) -> Path {
        switch kind {
        case .circle:
            return Circle().path(in: rect)
        case .squircle:
            return RoundedRectangle(cornerRadius: rect.width * 0.34, style: .continuous).path(in: rect)
        case .rounded:
            return RoundedRectangle(cornerRadius: rect.width * 0.22, style: .continuous).path(in: rect)
        case .hexagon:
            var path = Path()
            let cx = rect.midX
            let cy = rect.midY
            let r = min(rect.width, rect.height) * 0.49
            for i in 0..<6 {
                let angle = (CGFloat(i) * .pi / 3.0) - (.pi / 2.0)
                let pt = CGPoint(x: cx + cos(angle) * r, y: cy + sin(angle) * r)
                if i == 0 { path.move(to: pt) } else { path.addLine(to: pt) }
            }
            path.closeSubpath()
            return path
        }
    }
}

// MARK: - 5 Living Bot Avatar Styles (`orb` #1 Official Default)

struct RokBotLivingAvatar: View {
    var style: BotAvatarStyle = .orb
    var seed: String = "rokbot"
    var name: String = "RokBot"
    var shape: String = "circle"
    var accentHex: String? = nil
    var size: CGFloat = RokBotSize.listAvatar
    var isActive: Bool = false

    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var resolvedAccent: Color {
        if let accentHex, !accentHex.isEmpty {
            if accentHex.hasPrefix("#") {
                return Color(rokHex: accentHex)
            }
            switch accentHex.lowercased() {
            case "blue": return Color(rokHex: "#2563EB")
            case "purple": return Color(rokHex: "#7C3AED")
            case "green", "emerald": return Color(rokHex: "#10B981")
            case "orange", "amber": return Color(rokHex: "#F97316")
            case "cyan", "teal": return Color(rokHex: "#06B6D4")
            case "pink": return Color(rokHex: "#DB2777")
            default: break
            }
        }
        return style == .orb ? style.accent : Hashing.avatarColor(for: seed)
    }

    private var seedPhase: Double {
        var sum = 0
        for b in seed.utf8 { sum = (sum &* 31) &+ Int(b) }
        return Double(abs(sum) % 360) * .pi / 180.0
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let shapeKind = BotAvatarShapeKind.from(shape)
        let clip = BotAvatarClipShape(kind: shapeKind)
        let shouldAnimate = !reduceMotion && size >= 18

        TimelineView(.animation(minimumInterval: isActive ? (1.0 / 30.0) : (1.0 / 20.0), paused: !shouldAnimate)) { timeline in
            let t = shouldAnimate ? timeline.date.timeIntervalSinceReferenceDate : 0.0
            Canvas { ctx, canvasSize in
                drawAvatar(ctx: &ctx, size: canvasSize, time: t + seedPhase, palette: p)
            }
        }
        .frame(width: size, height: size)
        .clipShape(clip)
        .overlay(
            clip.stroke(
                isActive ? resolvedAccent.opacity(0.65) : p.borderSubtle,
                lineWidth: isActive ? 1.5 : 0.8
            )
        )
    }

    private func drawAvatar(ctx: inout GraphicsContext, size: CGSize, time: Double, palette p: RokBotPalette) {
        let w = size.width
        let h = size.height
        let cx = w / 2
        let cy = h / 2
        let accent = resolvedAccent
        let speed = isActive ? 2.6 : 1.1
        let t = time * speed

        switch style {
        case .orb:
            // #1 Official Default: Fluid Orb — breathing aurora sphere + specular highlight + orbiting motes
            let bgTop = Color(rokHex: "#083344")
            let bgBot = Color(rokHex: "#0F172A")
            ctx.fill(
                Path(CGRect(origin: .zero, size: size)),
                with: .linearGradient(Gradient(colors: [bgTop, bgBot]), startPoint: .zero, endPoint: CGPoint(x: w, y: h))
            )

            // Fluid inner plasma blobs
            let b1x = cx + cos(t * 0.9) * w * 0.14
            let b1y = cy + sin(t * 1.1) * h * 0.14
            let b1r = w * (0.42 + 0.05 * sin(t * 1.3))
            ctx.fill(
                Path(ellipseIn: CGRect(x: b1x - b1r, y: b1y - b1r, width: b1r * 2, height: b1r * 2)),
                with: .radialGradient(
                    Gradient(colors: [accent.opacity(0.95), Color(rokHex: "#2563EB").opacity(0.55), Color.clear]),
                    center: CGPoint(x: b1x, y: b1y),
                    startRadius: 0,
                    endRadius: b1r
                )
            )

            let b2x = cx - cos(t * 0.7) * w * 0.16
            let b2y = cy - sin(t * 0.85) * h * 0.12
            let b2r = w * 0.34
            ctx.fill(
                Path(ellipseIn: CGRect(x: b2x - b2r, y: b2y - b2r, width: b2r * 2, height: b2r * 2)),
                with: .radialGradient(
                    Gradient(colors: [Color(rokHex: "#67E8F9").opacity(0.85), Color.clear]),
                    center: CGPoint(x: b2x, y: b2y),
                    startRadius: 0,
                    endRadius: b2r
                )
            )

            // Glassy rim & specular shine
            let coreR = w * 0.36
            ctx.stroke(
                Path(ellipseIn: CGRect(x: cx - coreR, y: cy - coreR, width: coreR * 2, height: coreR * 2)),
                with: .color(Color.white.opacity(0.32)),
                lineWidth: max(0.8, w * 0.025)
            )

            // Orbiting light motes
            for idx in 0..<2 {
                let ang = t * (idx == 0 ? 1.15 : -0.85) + Double(idx) * .pi
                let rOrbit = w * (idx == 0 ? 0.37 : 0.28)
                let mx = cx + cos(ang) * rOrbit
                let my = cy + sin(ang) * rOrbit
                let mr = max(1.4, w * (idx == 0 ? 0.055 : 0.04))
                ctx.fill(
                    Path(ellipseIn: CGRect(x: mx - mr, y: my - mr, width: mr * 2, height: mr * 2)),
                    with: .color(Color.white.opacity(idx == 0 ? 0.92 : 0.7))
                )
            }

        case .chassis:
            // #2 Mecha Chassis — organic contour + dual optical visor + crown beacon
            ctx.fill(
                Path(CGRect(origin: .zero, size: size)),
                with: .linearGradient(
                    Gradient(colors: [accent.opacity(0.95), accent.opacity(0.68)]),
                    startPoint: .zero,
                    endPoint: CGPoint(x: w, y: h)
                )
            )
            // Crown beacon
            let beaconAlpha = 0.55 + 0.45 * sin(t * 2.2)
            let bR = max(2, w * 0.075)
            ctx.fill(
                Path(ellipseIn: CGRect(x: cx - bR, y: h * 0.13 - bR, width: bR * 2, height: bR * 2)),
                with: .color(Color.white.opacity(beaconAlpha))
            )
            // Visor plate
            let vRect = CGRect(x: w * 0.18, y: h * 0.33, width: w * 0.64, height: h * 0.38)
            ctx.fill(
                Path(roundedRect: vRect, cornerRadius: h * 0.16),
                with: .color(Color(rokHex: "#141414").opacity(0.88))
            )
            // Dual eyes
            let eW = max(2, w * 0.11)
            let eH = max(2, h * 0.17)
            ctx.fill(Path(roundedRect: CGRect(x: cx - w * 0.15 - eW / 2, y: cy - eH / 2 + h * 0.02, width: eW, height: eH), cornerRadius: eW / 2), with: .color(.white))
            ctx.fill(Path(roundedRect: CGRect(x: cx + w * 0.15 - eW / 2, y: cy - eH / 2 + h * 0.02, width: eW, height: eH), cornerRadius: eW / 2), with: .color(.white))

        case .antenna:
            // #3 Twin Antenna — springy antennae + glass dome face
            let violet = accentHex != nil ? accent : Color(rokHex: "#7C3AED")
            ctx.fill(
                Path(CGRect(origin: .zero, size: size)),
                with: .linearGradient(
                    Gradient(colors: [violet, Color(rokHex: "#4F46E5")]),
                    startPoint: .zero,
                    endPoint: CGPoint(x: w, y: h)
                )
            )
            let sway = sin(t * 1.8) * w * 0.045
            // Left & right antennae
            var antL = Path()
            antL.move(to: CGPoint(x: cx - w * 0.14, y: h * 0.34))
            antL.addLine(to: CGPoint(x: cx - w * 0.24 + sway, y: h * 0.15))
            ctx.stroke(antL, with: .color(.white.opacity(0.85)), lineWidth: max(1.2, w * 0.04))

            var antR = Path()
            antR.move(to: CGPoint(x: cx + w * 0.14, y: h * 0.34))
            antR.addLine(to: CGPoint(x: cx + w * 0.24 + sway, y: h * 0.15))
            ctx.stroke(antR, with: .color(.white.opacity(0.85)), lineWidth: max(1.2, w * 0.04))

            let tipR = max(1.8, w * 0.055)
            ctx.fill(Path(ellipseIn: CGRect(x: cx - w * 0.24 + sway - tipR, y: h * 0.15 - tipR, width: tipR * 2, height: tipR * 2)), with: .color(Color(rokHex: "#A5F3FC")))
            ctx.fill(Path(ellipseIn: CGRect(x: cx + w * 0.24 + sway - tipR, y: h * 0.15 - tipR, width: tipR * 2, height: tipR * 2)), with: .color(Color(rokHex: "#A5F3FC")))

            // Glass face pod
            let face = CGRect(x: w * 0.19, y: h * 0.33, width: w * 0.62, height: h * 0.48)
            ctx.fill(Path(roundedRect: face, cornerRadius: w * 0.24), with: .color(.white.opacity(0.92)))
            let eyeR = max(2, w * 0.065)
            ctx.fill(Path(ellipseIn: CGRect(x: cx - w * 0.13 - eyeR, y: h * 0.56 - eyeR, width: eyeR * 2, height: eyeR * 2)), with: .color(Color(rokHex: "#1E1B4B")))
            ctx.fill(Path(ellipseIn: CGRect(x: cx + w * 0.13 - eyeR, y: h * 0.56 - eyeR, width: eyeR * 2, height: eyeR * 2)), with: .color(Color(rokHex: "#1E1B4B")))

        case .visor:
            // #4 Cyber Visor — chamfered dark slate + scanning neon bar
            let neon = accentHex != nil ? accent : Color(rokHex: "#F97316")
            ctx.fill(
                Path(CGRect(origin: .zero, size: size)),
                with: .linearGradient(
                    Gradient(colors: [Color(rokHex: "#18181B"), Color(rokHex: "#27272A")]),
                    startPoint: .zero,
                    endPoint: CGPoint(x: w, y: h)
                )
            )
            // Visor slit
            let slit = CGRect(x: w * 0.12, y: h * 0.36, width: w * 0.76, height: h * 0.28)
            ctx.fill(Path(roundedRect: slit, cornerRadius: h * 0.10), with: .color(Color(rokHex: "#09090B")))
            ctx.stroke(Path(roundedRect: slit, cornerRadius: h * 0.10), with: .color(neon.opacity(0.5)), lineWidth: max(1, w * 0.025))

            // Scanning beam
            let scanNorm = 0.5 + 0.5 * sin(t * 2.0)
            let beamW = slit.width * 0.42
            let beamX = slit.minX + (slit.width - beamW) * scanNorm
            let beamRect = CGRect(x: beamX, y: slit.minY + slit.height * 0.25, width: beamW, height: slit.height * 0.5)
            ctx.fill(
                Path(roundedRect: beamRect, cornerRadius: beamRect.height / 2),
                with: .linearGradient(
                    Gradient(colors: [neon.opacity(0.3), neon, neon.opacity(0.3)]),
                    startPoint: CGPoint(x: beamRect.minX, y: beamRect.midY),
                    endPoint: CGPoint(x: beamRect.maxX, y: beamRect.midY)
                )
            )

        case .pixel:
            // #5 Pixel Sprite — 5x5 dot-matrix LED grid + rhythm bar
            let led = accentHex != nil ? accent : Color(rokHex: "#10B981")
            ctx.fill(Path(CGRect(origin: .zero, size: size)), with: .color(Color(rokHex: "#06221B")))
            let mask: [[Int]] = [
                [0, 1, 1, 1, 0],
                [1, 0, 1, 0, 1],
                [1, 1, 1, 1, 1],
                [1, 0, 0, 0, 1],
                [0, 1, 1, 1, 0],
            ]
            let gridPad = w * 0.18
            let cell = (w - gridPad * 2) / 5.0
            let dotR = cell * 0.36
            let pulse = 0.75 + 0.25 * sin(t * 2.4)
            for row in 0..<5 {
                for col in 0..<5 {
                    let isEye = row == 1 && (col == 1 || col == 3)
                    let px = gridPad + (CGFloat(col) + 0.5) * cell
                    let py = gridPad + (CGFloat(row) + 0.5) * cell
                    let color: Color
                    if isEye {
                        color = Color.white.opacity(pulse)
                    } else if mask[row][col] == 1 {
                        color = led.opacity(0.9)
                    } else {
                        color = led.opacity(0.14)
                    }
                    ctx.fill(
                        Path(roundedRect: CGRect(x: px - dotR, y: py - dotR, width: dotR * 2, height: dotR * 2), cornerRadius: dotR * 0.35),
                        with: .color(color)
                    )
                }
            }
        }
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
        let cellSize = (size - 4) / 2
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
        .padding(1)
        .frame(width: size, height: size)
        .background(p.bgSurface2)
        .clipShape(Circle())
        .overlay(Circle().stroke(p.borderSubtle, lineWidth: 0.8))
    }

    private func miniAvatar(_ member: AgentSummary, size: CGFloat) -> some View {
        RokBotLivingAvatar(
            style: member.explicitAvatarStyle ?? globalStyle,
            seed: member.id,
            name: member.name,
            shape: member.avatarShape ?? "circle",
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
            shape: "circle",
            size: size,
            isActive: true
        )
    }
}
