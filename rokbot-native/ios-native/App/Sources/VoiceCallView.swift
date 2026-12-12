import RokBotCore
import SwiftUI

struct VoiceCallView: View {
    let agent: AgentSummary?
    let agentId: String
    let session: AppSessionViewModel
    @Bindable var engine: VoiceCallEngine

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @State private var showOptionsSheet = false
    @State private var voices: [(id: String, name: String)] = []
    @State private var selectedVoiceId: String = ""
    @State private var selectedSpeed: Double = 1.0

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        VStack(spacing: 24) {
            HStack {
                CircleIconButton(systemName: "chevron.down", accessibilityLabel: L10n.t("收起", "Minimize")) {
                    dismiss()
                }
                Spacer()
                Text(formattedDuration)
                    .font(.system(size: 14, weight: .semibold, design: .monospaced))
                    .foregroundStyle(p.textSecondary)
                Spacer()
                CircleIconButton(systemName: "gearshape", accessibilityLabel: L10n.t("音色设置", "Voice options")) {
                    Task { await loadVoiceOptions() }
                    showOptionsSheet = true
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 12)

            Spacer()

            VStack(spacing: 12) {
                if let agent {
                    AgentAvatarView(agent: agent, size: 96, http: session.http)
                }
                Text(agent?.name ?? agentId)
                    .font(.system(size: 24, weight: .bold))
                    .foregroundStyle(p.textPrimary)
                Text(stateLabel)
                    .font(.system(size: 15, weight: .medium))
                    .foregroundStyle(stateColor(palette: p))
            }

            // Live PCM16 24kHz waveform visualizer
            HStack(spacing: 6) {
                let level = max(engine.inputLevel, engine.outputLevel)
                ForEach(0..<12, id: \.self) { idx in
                    let factor = 0.4 + 0.6 * sin(Double(idx) * 0.7)
                    let h = max(10, min(68, 12 + CGFloat(level) * 56 * CGFloat(abs(factor))))
                    Capsule()
                        .fill(engine.state == .botSpeaking ? p.blueAccent : p.success)
                        .frame(width: 6, height: h)
                        .animation(.easeOut(duration: 0.1), value: level)
                }
            }
            .frame(height: 76)

            if !engine.userTranscript.isEmpty || !engine.botTranscript.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    if !engine.userTranscript.isEmpty {
                        Text(engine.userTranscript)
                            .font(.system(size: 14))
                            .foregroundStyle(p.textSecondary)
                    }
                    if !engine.botTranscript.isEmpty {
                        Text(engine.botTranscript)
                            .font(.system(size: 15))
                            .foregroundStyle(p.textPrimary)
                    }
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(p.bgCard)
                .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous).stroke(p.border, lineWidth: 1))
                .padding(.horizontal, 20)
            }

            if let err = engine.errorMessage {
                Text(err)
                    .font(.system(size: 13))
                    .foregroundStyle(p.danger)
                    .padding(.horizontal, 24)
            }

            Spacer()

            // Bottom call controls
            HStack(spacing: 28) {
                callControl(
                    icon: engine.isMuted ? "mic.slash.fill" : "mic.fill",
                    label: L10n.t("静音", "Mute"),
                    active: engine.isMuted,
                    palette: p
                ) {
                    engine.toggleMute()
                }

                Button {
                    engine.stopCall()
                    dismiss()
                } label: {
                    Image(systemName: "phone.down.fill")
                        .font(.system(size: 24))
                        .foregroundStyle(.white)
                        .frame(width: 68, height: 68)
                        .background(p.danger)
                        .clipShape(Circle())
                }
                .accessibilityLabel(L10n.t("挂断", "End call"))

                callControl(
                    icon: engine.isSpeakerOn ? "speaker.wave.3.fill" : "speaker.fill",
                    label: L10n.t("扬声器", "Speaker"),
                    active: engine.isSpeakerOn,
                    palette: p
                ) {
                    engine.toggleSpeaker()
                }
            }
            .padding(.bottom, 32)
        }
        .background(p.bgPaper.ignoresSafeArea())
        .task {
            if engine.state == .idle || engine.state == .ended {
                await engine.startCall(agentId: agentId)
            }
        }
        .sheet(isPresented: $showOptionsSheet) {
            NavigationStack {
                Form {
                    Picker(L10n.t("音色", "Voice"), selection: $selectedVoiceId) {
                        ForEach(voices, id: \.id) { v in
                            Text(v.name).tag(v.id)
                        }
                    }
                    HStack {
                        Text(L10n.t("语速", "Speed"))
                        Slider(value: $selectedSpeed, in: 0.75...1.5, step: 0.05)
                        Text(String(format: "%.2fx", selectedSpeed))
                            .monospacedDigit()
                    }
                }
                .navigationTitle(L10n.t("语音选项", "Voice options"))
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button(L10n.t("保存", "Save")) {
                            Task {
                                try? await session.http.putVoicePreference(
                                    agentId: agentId,
                                    voiceId: selectedVoiceId.isEmpty ? nil : selectedVoiceId,
                                    speed: selectedSpeed
                                )
                            }
                            showOptionsSheet = false
                        }
                    }
                }
            }
            .presentationDetents([.medium])
        }
    }

    private func callControl(icon: String, label: String, active: Bool, palette p: RokBotPalette, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 6) {
                Image(systemName: icon)
                    .font(.system(size: 22))
                    .foregroundStyle(active ? p.accentText : p.textPrimary)
                    .frame(width: 56, height: 56)
                    .background(active ? p.accent : p.bgCard)
                    .clipShape(Circle())
                    .overlay(Circle().stroke(p.border, lineWidth: 1))
                Text(label)
                    .font(.system(size: 12))
                    .foregroundStyle(p.textSecondary)
            }
        }
        .buttonStyle(.plain)
    }

    private var formattedDuration: String {
        let m = engine.durationSeconds / 60
        let s = engine.durationSeconds % 60
        return String(format: "%02d:%02d", m, s)
    }

    private var stateLabel: String {
        switch engine.state {
        case .idle, .connecting: return L10n.t("正在连接 (24 kHz PCM16)…", "Connecting (24 kHz PCM16)…")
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
        guard let json = try? await session.http.getVoiceOptions() else { return }
        voices = (json["voices"]?.array ?? []).compactMap { v in
            guard let id = v["id"]?.text else { return nil }
            return (id, v["name"]?.text ?? id)
        }
        if selectedVoiceId.isEmpty, let first = voices.first {
            selectedVoiceId = first.id
        }
    }
}
