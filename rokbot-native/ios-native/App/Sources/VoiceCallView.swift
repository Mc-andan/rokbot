import RokBotCore
import SwiftUI

/// Floating Voice Call Dock pinned at the top of `ChatView` above the live conversation,
/// keeping all chat messages and the Composer 100% visible, scrollable, and interactive during a call.
struct VoiceCallView: View {
    let agent: AgentSummary?
    let agentId: String
    let session: AppSessionViewModel
    @Bindable var engine: VoiceCallEngine
    let onEndCall: () -> Void

    @Environment(\.colorScheme) private var scheme
    @State private var showInlineOptions = false
    @State private var voices: [(id: String, name: String)] = []
    @State private var selectedVoiceId: String = ""
    @State private var selectedSpeed: Double = 1.0
    @State private var isLoadingVoices = false

    private var voicePills: [(id: String, name: String)] {
        let autoItem = (id: "", name: L10n.t("自动（按 Bot 匹配）", "Auto (match Bot)"))
        if voices.isEmpty {
            return [
                autoItem,
                (id: "gentle-female", name: L10n.t("温柔女声", "Warm Female")),
                (id: "calm-narrator", name: L10n.t("沉稳解说", "Calm Narrator")),
                (id: "crisp-studio", name: "Crisp Studio"),
            ]
        }
        return [autoItem] + voices
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        VStack(spacing: 8) {
            // Compact Floating Voice Call Card
            VStack(spacing: 0) {
                HStack(spacing: 10) {
                    // 36pt Bot Avatar
                    if let agent {
                        AgentAvatarView(
                            agent: agent,
                            members: session.home.memberAvatars(for: agent),
                            size: 36,
                            showRunningDot: engine.state == .botSpeaking,
                            globalStyle: session.globalAvatarStyle,
                            http: session.http
                        )
                    } else {
                        RokBotLivingAvatar(
                            style: session.globalAvatarStyle,
                            seed: agentId,
                            name: agentId,
                            size: 36,
                            isActive: engine.state == .botSpeaking
                        )
                    }

                    // Live waveform meter + elapsed timer + status
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 7) {
                            compactWaveform(palette: p)
                            Text(formattedDuration)
                                .font(.system(size: 12.5, weight: .semibold, design: .monospaced))
                                .foregroundStyle(p.textPrimary)
                        }
                        Text(stateLabel)
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(stateColor(palette: p))
                            .lineLimit(1)
                    }

                    Spacer(minLength: 4)

                    // Compact Call Controls: ⚙️ 通话设置 | 🎤 静音 | 🔊 扬声器 | 📞 挂断
                    HStack(spacing: 6) {
                        dockIconButton(
                            icon: "gearshape",
                            label: L10n.t("通话设置", "Call settings"),
                            active: showInlineOptions,
                            palette: p
                        ) {
                            withAnimation(.spring(response: 0.28, dampingFraction: 0.82)) {
                                showInlineOptions.toggle()
                            }
                            if showInlineOptions && voices.isEmpty {
                                Task { await loadVoiceOptions() }
                            }
                        }

                        dockIconButton(
                            icon: engine.isMuted ? "mic.slash.fill" : "mic.fill",
                            label: L10n.t("静音", "Mute"),
                            active: engine.isMuted,
                            palette: p
                        ) {
                            engine.toggleMute()
                        }

                        dockIconButton(
                            icon: engine.isSpeakerOn ? "speaker.wave.3.fill" : "speaker.fill",
                            label: L10n.t("扬声器", "Speaker"),
                            active: engine.isSpeakerOn,
                            palette: p
                        ) {
                            engine.toggleSpeaker()
                        }

                        Button {
                            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                            engine.stopCall()
                            onEndCall()
                        } label: {
                            Image(systemName: "phone.down.fill")
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(.white)
                                .frame(width: 32, height: 32)
                                .background(p.danger)
                                .clipShape(Circle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(L10n.t("挂断", "End call"))
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 10)

                // Live speaking subtitle strip
                if !engine.userTranscript.isEmpty || !engine.botTranscript.isEmpty || engine.errorMessage != nil {
                    Divider()
                        .overlay(p.borderSubtle)
                        .padding(.horizontal, 12)

                    VStack(alignment: .leading, spacing: 3) {
                        if !engine.userTranscript.isEmpty {
                            HStack(alignment: .top, spacing: 5) {
                                Text(L10n.t("你:", "You:"))
                                    .font(.system(size: 11.5, weight: .semibold))
                                    .foregroundStyle(p.textMuted)
                                Text(engine.userTranscript)
                                    .font(.system(size: 12))
                                    .foregroundStyle(p.textSecondary)
                                    .lineLimit(2)
                            }
                        }
                        if !engine.botTranscript.isEmpty {
                            HStack(alignment: .top, spacing: 5) {
                                Text("\(agent?.name ?? "Bot"):")
                                    .font(.system(size: 11.5, weight: .semibold))
                                    .foregroundStyle(p.blueAccent)
                                Text(engine.botTranscript)
                                    .font(.system(size: 12.5))
                                    .foregroundStyle(p.textPrimary)
                                    .lineLimit(2)
                            }
                        }
                        if let err = engine.errorMessage {
                            Text(err)
                                .font(.system(size: 11.5))
                                .foregroundStyle(p.danger)
                                .lineLimit(2)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                }
            }
            .background(p.bgCard)
            .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 22, style: .continuous)
                    .stroke(p.border, lineWidth: RokBotSize.border)
            )
            .shadow(color: p.shadowAmbient.opacity(1.4), radius: 10, y: 4)

            // Expandable inline 通话设置 card (matches web-voice-call-settings.webp)
            if showInlineOptions {
                inlineOptionsCard(palette: p)
                    .transition(.move(edge: .top).combined(with: .opacity))
            }
        }
        .padding(.horizontal, 12)
        .padding(.top, 2)
        .padding(.bottom, 6)
        .task(id: agentId) {
            if engine.state == .idle || engine.state == .ended {
                await engine.startCall(agentId: agentId)
            }
        }
    }

    private func compactWaveform(palette p: RokBotPalette) -> some View {
        let level = max(engine.inputLevel, engine.outputLevel)
        let activeColor = engine.state == .botSpeaking ? p.blueAccent : p.success
        return HStack(spacing: 2.5) {
            ForEach(0..<6, id: \.self) { idx in
                let factor = 0.45 + 0.55 * abs(sin(Double(idx) * 0.95 + 0.4))
                let h = max(4, min(16, 4 + CGFloat(level) * 14 * CGFloat(factor)))
                Capsule()
                    .fill(engine.isMuted && engine.state != .botSpeaking ? p.textMuted.opacity(0.4) : activeColor)
                    .frame(width: 3, height: h)
                    .animation(.easeOut(duration: 0.1), value: level)
            }
        }
        .frame(height: 16)
    }

    private func dockIconButton(
        icon: String,
        label: String,
        active: Bool,
        palette p: RokBotPalette,
        action: @escaping () -> Void
    ) -> some View {
        Button {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            action()
        } label: {
            Image(systemName: icon)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(active ? p.accentText : p.textPrimary)
                .frame(width: 32, height: 32)
                .background(active ? p.accent : p.bgSurface2)
                .clipShape(Circle())
                .overlay(Circle().stroke(active ? p.accent : p.borderSubtle, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private func inlineOptionsCard(palette p: RokBotPalette) -> some View {
        VStack(alignment: .leading, spacing: 12) {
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
                        ForEach(voicePills, id: \.id) { voice in
                            let selected = selectedVoiceId == voice.id
                            Button {
                                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                                selectedVoiceId = voice.id
                                persistVoicePreference()
                            } label: {
                                Text(voice.name)
                                    .font(.system(size: 13, weight: selected ? .semibold : .regular))
                                    .foregroundStyle(p.textPrimary)
                                    .padding(.horizontal, 12)
                                    .frame(height: 32)
                                    .background(selected ? p.bgSurface2 : p.bgCard)
                                    .clipShape(Capsule())
                                    .overlay(
                                        Capsule().stroke(
                                            selected ? p.accent : p.border,
                                            lineWidth: selected ? 1.5 : 1
                                        )
                                    )
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }

            HStack(spacing: 10) {
                Text(L10n.t("语速", "Speed"))
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(p.textSecondary)

                Slider(value: $selectedSpeed, in: 0.75...1.5, step: 0.05) { editing in
                    if !editing {
                        persistVoicePreference()
                    }
                }
                .tint(p.accent)

                Text(String(format: "%.2f×", selectedSpeed).replacingOccurrences(of: "0×", with: "×"))
                    .font(.system(size: 12.5, weight: .semibold, design: .monospaced))
                    .foregroundStyle(p.textPrimary)
                    .frame(width: 44, alignment: .trailing)

                Button {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                    selectedSpeed = 1.0
                    persistVoicePreference()
                } label: {
                    Text(L10n.t("默认", "Reset"))
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(p.textSecondary)
                        .padding(.horizontal, 9)
                        .frame(height: 26)
                        .background(p.bgSurface2)
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(p.border, lineWidth: 1))
                }
                .buttonStyle(.plain)
            }

            Text(L10n.t("设置按 Bot 保存，通话中更改从下一句回复开始生效。", "Saved per Bot. Changes apply starting from the next reply."))
                .font(.system(size: 11.5))
                .foregroundStyle(p.textMuted)
        }
        .padding(14)
        .background(p.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(p.border, lineWidth: 1))
        .shadow(color: p.shadowAmbient, radius: 10, y: 4)
    }

    private func persistVoicePreference() {
        Task {
            try? await session.http.putVoicePreference(
                agentId: agentId,
                voiceId: selectedVoiceId.isEmpty ? nil : selectedVoiceId,
                speed: selectedSpeed
            )
        }
    }

    private var formattedDuration: String {
        let m = engine.durationSeconds / 60
        let s = engine.durationSeconds % 60
        return String(format: "%02d:%02d", m, s)
    }

    private var stateLabel: String {
        switch engine.state {
        case .idle, .connecting: return L10n.t("正在连接…", "Connecting…")
        case .listening: return L10n.t("正在聆听…", "Listening…")
        case .userSpeaking: return L10n.t("正在说话", "You're speaking")
        case .botSpeaking: return L10n.t("Bot 正在回复", "Bot speaking")
        case .ended: return L10n.t("通话结束", "Call ended")
        case .error: return L10n.t("连接异常", "Connection error")
        }
    }

    private func stateColor(palette p: RokBotPalette) -> Color {
        switch engine.state {
        case .error: return p.danger
        case .botSpeaking: return p.blueAccent
        case .userSpeaking, .listening: return p.success
        default: return p.textSecondary
        }
    }

    private func loadVoiceOptions() async {
        isLoadingVoices = true
        defer { isLoadingVoices = false }
        guard let json = try? await session.http.getVoiceOptions() else { return }
        voices = (json["voices"]?.array ?? []).compactMap { v in
            guard let id = v["id"]?.text else { return nil }
            return (id, v["name"]?.text ?? id)
        }
    }
}
