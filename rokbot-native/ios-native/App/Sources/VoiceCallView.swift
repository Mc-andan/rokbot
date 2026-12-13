import AVFoundation
import RokBotCore
import SwiftUI
import UIKit

/// Floating Voice Call Dock pinned at the top of `ChatView` above the live conversation,
/// keeping all chat messages and the Composer 100% visible, scrollable, and interactive during a call.
///
/// Round 7 parity (mirrors `r7-android-voice-call.png` & `r7-android-voice-replay.png`):
/// - Floating dock with live waveform, elapsed timer, subtitle strip, quick Voice Turn drawer,
///   and expandable inline Call settings (`0.5×–2.0×` step `0.1`, real Host voices, per-Bot saved preference).
/// - `#if targetEnvironment(simulator)` CoreAudio HAL safety preserved cleanly.
/// - `VoiceCallReceiptCard` & `VoiceCallTranscriptSheet` with `Play Full Call` sequential playback
///   and per-turn Play / Loading / Stop / Error buttons wired to `POST /local/voice/replay` (`AVAudioPlayer`).
struct VoiceCallView: View {
    let agent: AgentSummary?
    let agentId: String
    let session: AppSessionViewModel
    @Bindable var engine: VoiceCallEngine
    let onEndCall: () -> Void

    @Environment(\.colorScheme) private var scheme
    @Environment(\.botTint) private var botTint

    @State private var showInlineOptions = false
    @State private var showSubtitleDrawer = false
    @State private var didEndCall = false
    @State private var selectedVoiceId: String = ""
    @State private var selectedSpeed: Double = 1.0
    @State private var isLoadingVoices = false
    @State private var preferenceFeedback: String?

    private var accentColor: Color {
        let p = RokBotPalette.forScheme(scheme)
        return botTint.enabled ? botTint.strong : p.blueAccent
    }

    private var onAccentColor: Color {
        let p = RokBotPalette.forScheme(scheme)
        return botTint.enabled ? botTint.onSolid : p.accentText
    }

    private var activeButtonBg: Color {
        let p = RokBotPalette.forScheme(scheme)
        return botTint.enabled ? botTint.strong : p.accent
    }

    private var speedMin: Double {
        min(max(engine.voiceOptions.speed.min, 0.5), 1.0)
    }

    private var speedMax: Double {
        min(max(engine.voiceOptions.speed.max, 1.0), 2.5)
    }

    private var speedDefault: Double {
        min(max(engine.voiceOptions.speed.default, speedMin), speedMax)
    }

    private var isSimulator: Bool {
#if targetEnvironment(simulator)
        return true
#else
        return false
#endif
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)

        VStack(spacing: 8) {
            VStack(spacing: 0) {
                // Row 1: [40pt Living Avatar | Waveform + Timer + Status | ⚙️ | 💬 | 🎤 | 🔊 | 📞]
                HStack(spacing: 10) {
                    VoiceCallAvatarPulse(
                        agent: agent,
                        agentId: agentId,
                        session: session,
                        engine: engine
                    )

                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 6) {
                            VoiceCallCompactWaveform(
                                engine: engine,
                                accentColor: accentColor,
                                palette: p
                            )
                            Text(timerOrStateHeading)
                                .font(.system(size: 13, weight: .semibold, design: .monospaced))
                                .foregroundStyle(engine.state == .error ? p.danger : p.textPrimary)
                                .lineLimit(1)
                        }
                        Text(stateSubtitle)
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(engine.errorMessage != nil ? p.danger : stateColor(palette: p))
                            .lineLimit(1)
                    }

                    Spacer(minLength: 4)

                    HStack(spacing: 5) {
                        dockIconButton(
                            icon: "gearshape.fill",
                            label: L10n.t("通话设置", "Call settings"),
                            active: showInlineOptions,
                            palette: p
                        ) {
                            RokBotHaptics.tick()
                            let next = !showInlineOptions
                            showInlineOptions = next
                            if next { showSubtitleDrawer = false }
                            if next && engine.voiceOptions.voices.isEmpty && !isLoadingVoices {
                                Task { await loadVoiceOptions() }
                            }
                        }

                        dockIconButton(
                            icon: "captions.bubble.fill",
                            label: L10n.t("语音测试与字幕", "Voice turn & subtitles"),
                            active: showSubtitleDrawer,
                            palette: p
                        ) {
                            RokBotHaptics.tick()
                            let next = !showSubtitleDrawer
                            showSubtitleDrawer = next
                            if next { showInlineOptions = false }
                        }

                        dockIconButton(
                            icon: engine.isMuted ? "mic.slash.fill" : "mic.fill",
                            label: engine.isMuted ? L10n.t("取消静音", "Unmute") : L10n.t("静音", "Mute"),
                            active: engine.isMuted,
                            palette: p
                        ) {
                            RokBotHaptics.tick()
                            engine.toggleMute()
                        }

                        dockIconButton(
                            icon: engine.isSpeakerOn ? "speaker.wave.2.fill" : "ear",
                            label: engine.isSpeakerOn ? L10n.t("扬声器", "Speaker") : L10n.t("听筒", "Earpiece"),
                            active: engine.isSpeakerOn,
                            palette: p
                        ) {
                            RokBotHaptics.tick()
                            engine.toggleSpeaker()
                        }

                        Button {
                            guard !didEndCall else { return }
                            didEndCall = true
                            RokBotHaptics.heavyClick()
                            if engine.isCallActive {
                                // Host VoiceGateway persists the canonical voice-call receipt on WS close;
                                // do not emit a second synthetic client receipt here.
                                engine.stopCall(ending: "hung-up", recordReceipt: false)
                            }
                            onEndCall()
                        } label: {
                            Image(systemName: "phone.down.fill")
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(.white)
                                .frame(width: 33, height: 33)
                                .background(p.danger)
                                .clipShape(Circle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(L10n.t("挂断", "End call"))
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 10)

                // Live streaming subtitle card (matches r7-android-voice-call.png)
                if !engine.userTranscript.isEmpty || !engine.botTranscript.isEmpty || engine.errorMessage != nil {
                    VStack(alignment: .leading, spacing: 3) {
                        if !engine.userTranscript.isEmpty {
                            Text(L10n.t("你：\(engine.userTranscript)", "You: \(engine.userTranscript)"))
                                .font(.system(size: 11.5))
                                .foregroundStyle(p.textMuted)
                                .lineLimit(1)
                        }
                        if !engine.botTranscript.isEmpty {
                            Text(engine.botTranscript)
                                .font(.system(size: 13))
                                .foregroundStyle(p.textPrimary)
                                .lineLimit(2)
                        }
                        if let err = engine.errorMessage {
                            Text(err)
                                .font(.system(size: 11.5))
                                .foregroundStyle(p.danger)
                                .lineLimit(2)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .background(p.bgSurface2)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .padding(.horizontal, 12)
                    .padding(.bottom, 10)
                }

                // Expandable Voice Turn / Subtitle test strip (non-cyclic direct toggle)
                if showSubtitleDrawer {
                    HStack(spacing: 8) {
                        Text(L10n.t("通话中可在底部输入框直接发消息，或点按右侧模拟语音轮次", "Type below during call or send a simulated voice turn"))
                            .font(.system(size: 11.5))
                            .foregroundStyle(p.textSecondary)
                            .lineLimit(2)
                        Spacer(minLength: 4)
                        Button {
                            RokBotHaptics.tick()
                            let sample = L10n.t("你好，请简要汇报当前状态", "Hello, give me a quick status update")
                            if engine.isReadyForTurns {
                                engine.sendVoiceTextTurn(sample)
                                session.showToast(L10n.t("已发送模拟语音轮次", "Voice turn sent"))
                            } else {
                                session.showToast(L10n.t("语音连接尚未就绪", "Voice connection not ready"))
                            }
                        } label: {
                            HStack(spacing: 4) {
                                Image(systemName: "waveform.and.mic")
                                    .font(.system(size: 11, weight: .semibold))
                                Text(L10n.t("模拟说话", "Voice Turn"))
                                    .font(.system(size: 11.5, weight: .semibold))
                            }
                            .foregroundStyle(onAccentColor)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(activeButtonBg)
                            .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .background(p.bgSurface2)
                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .padding(.horizontal, 12)
                    .padding(.bottom, 10)
                }

                // Expandable inline Call settings section (1:1 r7-android-voice-call.png)
                if showInlineOptions {
                    inlineOptionsSection(palette: p)
                }
            }
            .background(p.bgCard.opacity(0.98))
            .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 22, style: .continuous)
                    .stroke(botTint.enabled ? accentColor.opacity(0.35) : p.border, lineWidth: RokBotSize.border)
            )
            .shadow(color: p.shadowAmbient.opacity(1.4), radius: 10, y: 4)
        }
        .padding(.horizontal, 12)
        .padding(.top, 2)
        .padding(.bottom, 6)
        .task(id: agentId) {
            didEndCall = false
            showInlineOptions = false
            showSubtitleDrawer = false
            if let saved = await engine.loadSavedVoicePreference(agentId: agentId) {
                selectedVoiceId = saved.resolvedId ?? ""
                if let sp = saved.speed {
                    selectedSpeed = snapSpeed(sp)
                }
            } else {
                selectedVoiceId = engine.selectedVoiceId ?? ""
                selectedSpeed = snapSpeed(engine.selectedSpeed)
            }
            if engine.state == .idle || engine.state == .ended {
                await engine.startCall(
                    agentId: agentId,
                    voiceId: selectedVoiceId.isEmpty ? nil : selectedVoiceId,
                    speed: selectedSpeed
                )
            }
        }
    }

    private func dockIconButton(
        icon: String,
        label: String,
        active: Bool,
        palette p: RokBotPalette,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(active ? onAccentColor : p.textPrimary)
                .frame(width: 33, height: 33)
                .background(active ? activeButtonBg : p.bgSurface2)
                .clipShape(Circle())
                .overlay(Circle().stroke(active ? activeButtonBg : p.borderSubtle, lineWidth: 1))
                .animation(.easeInOut(duration: 0.15), value: active)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private func inlineOptionsSection(palette p: RokBotPalette) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Rectangle().fill(p.border).frame(height: RokBotSize.divider)

            HStack {
                Text(L10n.t("通话设置", "Call settings"))
                    .font(.system(size: 14, weight: .bold))
                    .foregroundStyle(p.textPrimary)
                Spacer()
                if isLoadingVoices {
                    ProgressView().scaleEffect(0.7)
                }
            }

            VStack(alignment: .leading, spacing: 8) {
                Text(L10n.t("音色", "Voice"))
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(p.textSecondary)

                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        voicePill(
                            id: "",
                            name: L10n.t("自动（按 Bot 匹配）", "Auto (match Bot)"),
                            palette: p
                        )
                        ForEach(engine.voiceOptions.voices) { voice in
                            voicePill(id: voice.id, name: voice.name, palette: p)
                        }
                    }
                }

                if !isLoadingVoices && engine.voiceOptions.voices.isEmpty {
                    Text(L10n.t("当前 Host 未返回可选音色列表，将使用自动匹配音色。", "No voice catalog returned by Host — using automatic Bot voice."))
                        .font(.system(size: 11.5))
                        .foregroundStyle(p.textMuted)
                }
            }

            HStack(spacing: 10) {
                Text(L10n.t("语速", "Speed"))
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(p.textSecondary)

                Slider(value: $selectedSpeed, in: speedMin...speedMax, step: 0.1) { editing in
                    if !editing {
                        selectedSpeed = snapSpeed(selectedSpeed)
                        persistVoicePreference()
                    }
                }
                .tint(botTint.enabled ? accentColor : p.accent)

                Text(String(format: "%.1f×", selectedSpeed))
                    .font(.system(size: 12.5, weight: .semibold, design: .monospaced))
                    .foregroundStyle(p.textPrimary)
                    .frame(width: 38, alignment: .trailing)

                Button {
                    RokBotHaptics.tick()
                    selectedSpeed = speedDefault
                    persistVoicePreference()
                } label: {
                    Text(L10n.t("重置", "Reset"))
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(p.textSecondary)
                        .padding(.horizontal, 10)
                        .frame(height: 26)
                        .background(p.bgSurface2)
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(p.border, lineWidth: 1))
                }
                .buttonStyle(.plain)
            }

            Text(preferenceFeedback ?? L10n.t("设置按 Bot 保存，通话中更改从下一句回复开始生效。", "Saved per Bot. Changes apply starting from the next reply."))
                .font(.system(size: 11.5))
                .foregroundStyle(preferenceFeedback != nil ? accentColor : p.textMuted)
        }
        .padding(.horizontal, 12)
        .padding(.bottom, 12)
    }

    private func voicePill(id: String, name: String, palette p: RokBotPalette) -> some View {
        let selected = selectedVoiceId == id
        return Button {
            RokBotHaptics.tick()
            selectedVoiceId = id
            persistVoicePreference()
        } label: {
            Text(name)
                .font(.system(size: 13, weight: selected ? .semibold : .regular))
                .foregroundStyle(selected ? accentColor : p.textPrimary)
                .padding(.horizontal, 12)
                .frame(height: 32)
                .background(selected ? accentColor.opacity(0.10) : p.bgCard)
                .clipShape(Capsule())
                .overlay(
                    Capsule().stroke(
                        selected ? accentColor : p.border,
                        lineWidth: selected ? 1.5 : 1
                    )
                )
        }
        .buttonStyle(.plain)
    }

    private func snapSpeed(_ raw: Double) -> Double {
        let clamped = min(max(raw, speedMin), speedMax)
        return (clamped * 10.0).rounded() / 10.0
    }

    private func persistVoicePreference() {
        let vid = selectedVoiceId.isEmpty ? nil : selectedVoiceId
        let spd = snapSpeed(selectedSpeed)
        Task {
            let res = await engine.saveVoicePreference(agentId: agentId, voiceId: vid, speed: spd)
            if res?.applied == true {
                preferenceFeedback = L10n.t("已应用，将从下一句回复开始生效。", "Applied. Takes effect on the next reply.")
            } else {
                preferenceFeedback = L10n.t("已保存，下次通话生效。", "Saved. Takes effect on the next call.")
            }
        }
    }

    private func loadVoiceOptions() async {
        isLoadingVoices = true
        defer { isLoadingVoices = false }
        await engine.loadVoiceOptions()
    }

    private var timerOrStateHeading: String {
        switch engine.state {
        case .idle, .connecting:
            return L10n.t("连接中…", "Connecting…")
        case .error:
            return L10n.t("失败", "Error")
        case .ended:
            return L10n.t("已结束", "Ended")
        case .listening, .userSpeaking, .botSpeaking:
            let m = engine.durationSeconds / 60
            let s = engine.durationSeconds % 60
            return String(format: "%02d:%02d", m, s)
        }
    }

    private var stateSubtitle: String {
        if let err = engine.errorMessage, !err.isEmpty { return err }
        switch engine.state {
        case .idle, .connecting:
            return agent?.name ?? agentId
        case .botSpeaking:
            return L10n.t("正在回复…", "Speaking…")
        case .listening, .userSpeaking:
            if engine.isMuted {
                return L10n.t("已静音 · 聊天可见", "Muted · chat live")
            }
            if isSimulator {
                return L10n.t("文本语音模式", "Text voice mode")
            }
            return engine.state == .userSpeaking
                ? L10n.t("正在说话", "You're speaking")
                : L10n.t("实时语音通话中", "Voice call active")
        case .ended:
            return L10n.t("通话结束", "Call ended")
        case .error:
            return L10n.t("连接异常", "Connection error")
        }
    }

    private func stateColor(palette p: RokBotPalette) -> Color {
        switch engine.state {
        case .error: return p.danger
        case .botSpeaking: return accentColor
        case .userSpeaking: return p.success
        default: return p.textSecondary
        }
    }
}

/// Isolated leaf view for audio-level avatar pulse so high-frequency `inputLevel`/`outputLevel`
/// updates never re-evaluate the parent `VoiceCallView` dock layout or its drawers.
private struct VoiceCallAvatarPulse: View {
    let agent: AgentSummary?
    let agentId: String
    let session: AppSessionViewModel
    let engine: VoiceCallEngine

    var body: some View {
        let pulseScale: CGFloat = 1.0 + CGFloat(max(engine.inputLevel, engine.outputLevel)) * 0.08 + (engine.state == .botSpeaking ? 0.04 : 0)
        ZStack {
            if let agent {
                AgentAvatarView(
                    agent: agent,
                    members: session.home.memberAvatars(for: agent),
                    size: 40,
                    showRunningDot: engine.isReadyForTurns,
                    globalStyle: session.globalAvatarStyle,
                    http: session.http
                )
            } else {
                RokBotLivingAvatar(
                    style: session.globalAvatarStyle,
                    seed: agentId,
                    name: agentId,
                    size: 40,
                    isActive: engine.state == .botSpeaking
                )
            }
        }
        .scaleEffect(pulseScale)
        .animation(.easeOut(duration: 0.12), value: pulseScale)
    }
}

/// Isolated leaf view for live voice waveform bars using fixed-height `scaleEffect(y:)` transforms
/// so audio-level ticks never trigger structural SwiftUI layout passes.
private struct VoiceCallCompactWaveform: View {
    let engine: VoiceCallEngine
    let accentColor: Color
    let palette: RokBotPalette

    var body: some View {
        let level = max(engine.inputLevel, engine.outputLevel)
        let activeColor = engine.state == .botSpeaking ? accentColor : palette.success
        let fillColor = (engine.isMuted && engine.state != .botSpeaking) ? palette.textMuted.opacity(0.4) : activeColor
        HStack(spacing: 2.5) {
            ForEach(0..<5, id: \.self) { idx in
                let factor = 0.45 + 0.55 * abs(sin(Double(idx) * 0.95 + 0.4))
                let heightRatio = max(0.25, min(1.0, 0.25 + CGFloat(level) * 0.875 * CGFloat(factor)))
                Capsule()
                    .fill(fillColor)
                    .frame(width: 3, height: 16)
                    .scaleEffect(y: heightRatio, anchor: .center)
            }
        }
        .frame(height: 16)
        .animation(.easeOut(duration: 0.1), value: level)
    }
}

// MARK: - In-Transcript Voice Call Receipt Card (mirrors r7-android-voice-replay.png)

struct VoiceCallReceiptCard: View {
    let receipt: VoiceCallReceipt
    let onOpenSheet: () -> Void

    @Environment(\.colorScheme) private var scheme
    @Environment(\.botTint) private var botTint

    private var previewLine: String {
        if let s = receipt.summary?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty {
            return s
        }
        return receipt.turns.first(where: { !$0.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty })?.text ?? ""
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let accent = botTint.enabled ? botTint.strong : p.blueAccent

        Button {
            RokBotHaptics.lightClick()
            onOpenSheet()
        } label: {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 10) {
                    ZStack {
                        Circle()
                            .fill(accent.opacity(0.14))
                            .frame(width: 30, height: 30)
                        Image(systemName: "waveform")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(accent)
                    }

                    VStack(alignment: .leading, spacing: 2) {
                        Text(L10n.t("语音通话", "Voice call"))
                            .font(.system(size: 14.5, weight: .semibold))
                            .foregroundStyle(p.textPrimary)
                            .lineLimit(1)
                        Text(formatVoiceCallDuration(receipt.durationMs))
                            .font(.system(size: 12))
                            .foregroundStyle(p.textSecondary)
                            .lineLimit(1)
                    }

                    Spacer(minLength: 4)

                    if !receipt.turns.isEmpty {
                        Text(L10n.t("\(receipt.turns.count) 条对话", "\(receipt.turns.count) turns"))
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(p.textSecondary)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background(p.bgSurface2)
                            .clipShape(Capsule())
                    }

                    Image(systemName: "chevron.right")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(p.textMuted)
                }

                if !previewLine.isEmpty {
                    Text(previewLine)
                        .font(.system(size: 13))
                        .foregroundStyle(p.textSecondary)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 11)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(p.bgCard)
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .stroke(p.border, lineWidth: RokBotSize.border)
            )
            .shadow(color: p.isDark ? .clear : p.shadowAmbient, radius: 3, y: 1)
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Voice Call Transcript & Per-Turn Audio Replay Sheet (1:1 r7-android-voice-replay.png)

private enum VoiceTurnReplayState {
    case idle
    case loading
    case playing
    case error
}

@MainActor
private final class VoiceReplayController: NSObject, ObservableObject, AVAudioPlayerDelegate {
    @Published var activeTurnIdx: Int = -1
    @Published var activeState: VoiceTurnReplayState = .idle
    @Published var errorTurnIdx: Int = -1
    @Published var playingFullCall: Bool = false

    private var requestSeq: Int = 0
    private var player: AVAudioPlayer?
    private var playTask: Task<Void, Never>?
    private var currentTurns: [VoiceCallTurn] = []
    private var currentAgentId: String = ""
    private var currentCallId: String?
    private var currentSession: AppSessionViewModel?
    private var currentVoiceId: String?
    private var currentSpeed: Double?

    func stop(resetFullCall: Bool = true) {
        requestSeq += 1
        playTask?.cancel()
        playTask = nil
        player?.delegate = nil
        player?.stop()
        player = nil
        activeTurnIdx = -1
        activeState = .idle
        if resetFullCall {
            playingFullCall = false
        }
    }

    func playTurn(
        idx: Int,
        sequential: Bool,
        agentId: String,
        receipt: VoiceCallReceipt,
        session: AppSessionViewModel,
        voiceId: String?,
        speed: Double?
    ) {
        currentTurns = receipt.turns
        currentAgentId = agentId
        currentCallId = receipt.callId.isEmpty ? nil : receipt.callId
        currentSession = session
        currentVoiceId = voiceId
        currentSpeed = speed

        guard receipt.turns.indices.contains(idx) else {
            stop(resetFullCall: true)
            return
        }
        let turn = receipt.turns[idx]
        let trimmed = turn.text.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            if sequential && idx + 1 < receipt.turns.count {
                playTurn(idx: idx + 1, sequential: true, agentId: agentId, receipt: receipt, session: session, voiceId: voiceId, speed: speed)
            } else {
                stop(resetFullCall: true)
            }
            return
        }

        // Tapping active turn stops playback
        if !sequential && activeTurnIdx == idx && (activeState == .playing || activeState == .loading) {
            stop(resetFullCall: true)
            return
        }

        stop(resetFullCall: !sequential)
        playingFullCall = sequential
        let seq = requestSeq
        activeTurnIdx = idx
        activeState = .loading
        if errorTurnIdx == idx { errorTurnIdx = -1 }

        playTask = Task { [weak self] in
            guard let self else { return }
            do {
                let speaker = turn.speaker.lowercased() == "user" ? "user" : "assistant"
                let resp = try await session.http.replayVoiceTurn(
                    agentId: agentId,
                    speaker: speaker,
                    text: trimmed,
                    voiceId: voiceId,
                    speed: speed,
                    callId: receipt.callId.isEmpty ? nil : receipt.callId
                )
                guard !Task.isCancelled, self.requestSeq == seq else { return }
                guard let b64 = resp.resolvedAudioBase64, let data = Data(base64Encoded: b64) else {
                    throw RokBotError.invalidResponse(L10n.t("音频内容为空", "Empty replay audio"))
                }

#if os(iOS) && !targetEnvironment(simulator)
                let avSession = AVAudioSession.sharedInstance()
                try? avSession.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
                try? avSession.setActive(true)
#endif
                let audioPlayer = try AVAudioPlayer(data: data)
                guard self.requestSeq == seq else { return }
                audioPlayer.delegate = self
                audioPlayer.prepareToPlay()
                self.player = audioPlayer
                self.activeState = .playing
                if !audioPlayer.play() {
                    throw RokBotError.invalidResponse(L10n.t("语音回放失败", "Replay playback failed"))
                }
            } catch is CancellationError {
                return
            } catch {
                guard self.requestSeq == seq else { return }
                let is404 = (error as? RokBotError)?.statusCode == 404
                self.errorTurnIdx = idx
                self.activeTurnIdx = -1
                self.activeState = .idle
                RokBotHaptics.reject()
                let msg: String
                if is404 && turn.speaker.lowercased() == "user" {
                    msg = L10n.t("该条用户原声缓存已过期", "User audio cache expired")
                } else if is404 {
                    msg = L10n.t("语音缓存已过期", "Audio cache expired")
                } else {
                    msg = error.localizedDescription
                }
                session.showToast(msg)

                if self.playingFullCall && idx + 1 < receipt.turns.count {
                    try? await Task.sleep(nanoseconds: 350_000_000)
                    if self.requestSeq == seq && self.playingFullCall {
                        self.playTurn(idx: idx + 1, sequential: true, agentId: agentId, receipt: receipt, session: session, voiceId: voiceId, speed: speed)
                    }
                } else {
                    self.playingFullCall = false
                }

                Task { @MainActor [weak self] in
                    try? await Task.sleep(nanoseconds: 3_000_000_000)
                    if self?.errorTurnIdx == idx {
                        self?.errorTurnIdx = -1
                    }
                }
            }
        }
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor [weak self] in
            guard let self, self.player === player else { return }
            let finishedIdx = self.activeTurnIdx
            self.player = nil
            if self.playingFullCall,
               let session = self.currentSession,
               finishedIdx >= 0,
               finishedIdx + 1 < self.currentTurns.count {
                let nextReceipt = VoiceCallReceipt(
                    entryId: self.currentCallId ?? "",
                    callId: self.currentCallId ?? "",
                    durationMs: 0,
                    startedAtMs: 0,
                    endedAtMs: 0,
                    turns: self.currentTurns
                )
                self.playTurn(
                    idx: finishedIdx + 1,
                    sequential: true,
                    agentId: self.currentAgentId,
                    receipt: nextReceipt,
                    session: session,
                    voiceId: self.currentVoiceId,
                    speed: self.currentSpeed
                )
            } else {
                self.activeTurnIdx = -1
                self.activeState = .idle
                self.playingFullCall = false
            }
        }
    }

    nonisolated func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: (any Error)?) {
        Task { @MainActor [weak self] in
            guard let self, self.player === player else { return }
            self.errorTurnIdx = self.activeTurnIdx
            self.stop(resetFullCall: true)
            RokBotHaptics.reject()
        }
    }
}

struct VoiceCallTranscriptSheet: View {
    let agentId: String
    let agentName: String
    let receipt: VoiceCallReceipt
    let session: AppSessionViewModel
    let voiceId: String?
    let speed: Double?

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @Environment(\.botTint) private var botTint
    @StateObject private var controller = VoiceReplayController()

    private var metaLine: String {
        var parts: [String] = [formatVoiceCallDuration(receipt.durationMs)]
        if receipt.startedAtMs > 0 {
            parts.append(RokBotDateFormatter.chatSeparator(receipt.startedAtMs))
        }
        if !receipt.turns.isEmpty {
            parts.append(L10n.t("\(receipt.turns.count) 条对话", "\(receipt.turns.count) turns"))
        }
        return parts.joined(separator: " · ")
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let accent = botTint.enabled ? botTint.strong : p.blueAccent
        let onAccent = botTint.enabled ? botTint.onSolid : Color.white

        VStack(alignment: .leading, spacing: 0) {
            // Drag handle
            Capsule()
                .fill(p.border)
                .frame(width: 38, height: 4)
                .frame(maxWidth: .infinity)
                .padding(.top, 10)
                .padding(.bottom, 12)

            // Header with Play Full Call CTA (matches r7-android-voice-replay.png)
            HStack(alignment: .center, spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(L10n.t("语音通话记录", "Voice call transcript"))
                        .font(.system(size: 18, weight: .bold))
                        .foregroundStyle(p.textPrimary)
                    Text(metaLine)
                        .font(.system(size: 12.5))
                        .foregroundStyle(p.textSecondary)
                }

                Spacer(minLength: 4)

                if !receipt.turns.isEmpty {
                    Button {
                        RokBotHaptics.tick()
                        if controller.playingFullCall {
                            controller.stop(resetFullCall: true)
                        } else {
                            controller.playTurn(
                                idx: 0,
                                sequential: true,
                                agentId: agentId,
                                receipt: receipt,
                                session: session,
                                voiceId: voiceId,
                                speed: speed
                            )
                        }
                    } label: {
                        HStack(spacing: 5) {
                            Image(systemName: controller.playingFullCall ? "stop.fill" : "play.fill")
                                .font(.system(size: 11, weight: .bold))
                            Text(controller.playingFullCall ? L10n.t("停止播放", "Stop") : L10n.t("播放全程", "Play Full Call"))
                                .font(.system(size: 13, weight: .semibold))
                        }
                        .foregroundStyle(controller.playingFullCall ? p.danger : onAccent)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(controller.playingFullCall ? p.danger.opacity(0.14) : accent)
                        .clipShape(Capsule())
                        .overlay(
                            Capsule().stroke(controller.playingFullCall ? p.danger.opacity(0.5) : Color.clear, lineWidth: 1)
                        )
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 12)

            if let summary = receipt.summary?.trimmingCharacters(in: .whitespacesAndNewlines), !summary.isEmpty {
                Text(summary)
                    .font(.system(size: 13))
                    .foregroundStyle(p.textSecondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 9)
                    .background(p.bgCard)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(p.border, lineWidth: RokBotSize.border))
                    .padding(.horizontal, 16)
                    .padding(.bottom, 12)
            }

            Rectangle().fill(p.border).frame(height: RokBotSize.divider)

            if receipt.turns.isEmpty {
                VStack {
                    Spacer(minLength: 24)
                    Text(L10n.t("本次通话未记录对话文本", "No transcript turns recorded for this call"))
                        .font(.system(size: 14))
                        .foregroundStyle(p.textMuted)
                    Spacer(minLength: 24)
                }
                .frame(maxWidth: .infinity)
            } else {
                ScrollView {
                    LazyVStack(spacing: 12) {
                        ForEach(Array(receipt.turns.enumerated()), id: \.offset) { idx, turn in
                            let replayState: VoiceTurnReplayState = {
                                if controller.activeTurnIdx == idx { return controller.activeState }
                                if controller.errorTurnIdx == idx { return .error }
                                return .idle
                            }()
                            turnRow(turn: turn, idx: idx, state: replayState, palette: p)
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 14)
                }
            }
        }
        .background(p.bgPaper.ignoresSafeArea())
        .onDisappear {
            controller.stop(resetFullCall: true)
        }
    }

    private func turnRow(turn: VoiceCallTurn, idx: Int, state: VoiceTurnReplayState, palette p: RokBotPalette) -> some View {
        let isUser = turn.speaker.lowercased() == "user"
        let bubbleBg: Color = {
            if isUser && botTint.enabled { return botTint.strong }
            if isUser { return p.userBubble }
            return p.bgCard
        }()
        let bubbleInk: Color = {
            if isUser && botTint.enabled { return botTint.onSolid }
            if isUser { return p.userBubbleText }
            return p.textPrimary
        }()

        return HStack(alignment: .center, spacing: 8) {
            if isUser {
                Spacer(minLength: 12)
                turnReplayButton(state: state, palette: p) {
                    RokBotHaptics.tick()
                    controller.playTurn(
                        idx: idx,
                        sequential: false,
                        agentId: agentId,
                        receipt: receipt,
                        session: session,
                        voiceId: voiceId,
                        speed: speed
                    )
                }
            }

            VStack(alignment: isUser ? .trailing : .leading, spacing: 3) {
                Text(isUser ? L10n.t("你", "You") : (agentName.isEmpty ? "Bot" : agentName))
                    .font(.system(size: 11, weight: .medium))
                    .foregroundStyle(p.textMuted)
                    .padding(.horizontal, 4)

                Text(turn.text)
                    .font(.system(size: 14.5))
                    .foregroundStyle(bubbleInk)
                    .textSelection(.enabled)
                    .padding(.horizontal, 13)
                    .padding(.vertical, 9)
                    .background(bubbleBg)
                    .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                            .stroke(isUser ? Color.clear : p.border, lineWidth: RokBotSize.border)
                    )
                    .frame(maxWidth: 268, alignment: isUser ? .trailing : .leading)
            }

            if !isUser {
                turnReplayButton(state: state, palette: p) {
                    RokBotHaptics.tick()
                    controller.playTurn(
                        idx: idx,
                        sequential: false,
                        agentId: agentId,
                        receipt: receipt,
                        session: session,
                        voiceId: voiceId,
                        speed: speed
                    )
                }
                Spacer(minLength: 12)
            }
        }
    }

    private func turnReplayButton(state: VoiceTurnReplayState, palette p: RokBotPalette, action: @escaping () -> Void) -> some View {
        let playingColor = Color(rokHex: "#10A37F")
        let bg: Color = switch state {
        case .playing: playingColor.opacity(0.16)
        case .error: p.danger.opacity(0.14)
        default: p.bgCard
        }
        let border: Color = switch state {
        case .playing: playingColor
        case .error: p.danger
        default: p.border
        }

        return Button(action: action) {
            ZStack {
                Circle()
                    .fill(bg)
                    .frame(width: 36, height: 36)
                    .overlay(Circle().stroke(border, lineWidth: state == .playing || state == .error ? 1.3 : RokBotSize.border))

                switch state {
                case .loading:
                    ProgressView()
                        .scaleEffect(0.7)
                        .tint(p.textSecondary)
                case .playing:
                    Image(systemName: "stop.fill")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(playingColor)
                case .error:
                    Image(systemName: "exclamationmark.circle")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(p.danger)
                case .idle:
                    Image(systemName: "play.fill")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(p.textPrimary)
                        .offset(x: 1)
                }
            }
        }
        .buttonStyle(.plain)
        .disabled(state == .loading)
        .accessibilityLabel(
            state == .playing
                ? L10n.t("停止", "Stop")
                : (state == .error ? L10n.t("回放失败", "Replay error") : L10n.t("播放语音", "Play audio"))
        )
    }
}

func formatVoiceCallDuration(_ durationMs: Double) -> String {
    guard durationMs > 0 else { return L10n.t("未接通", "Not connected") }
    let totalSec = max(1, Int((durationMs / 1000.0).rounded()))
    let min = totalSec / 60
    let sec = totalSec % 60
    if min > 0 {
        return L10n.t("\(min)分\(sec)秒", "\(min)m \(sec)s")
    }
    return L10n.t("\(sec)秒", "\(sec)s")
}
