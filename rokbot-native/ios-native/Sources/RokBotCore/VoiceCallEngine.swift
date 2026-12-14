import AVFoundation
import Foundation

// MARK: - Voice Call & Audio Engine (API_CONTRACT §8)

public enum VoiceCallState: String, Sendable, Equatable {
    case idle
    case connecting
    case listening
    case userSpeaking
    case botSpeaking
    case ended
    case error
}

private final class AudioPipelineBox: @unchecked Sendable {
    let engine: AVAudioEngine
    let player: AVAudioPlayerNode?

    init(engine: AVAudioEngine, player: AVAudioPlayerNode?) {
        self.engine = engine
        self.player = player
    }

    func stop() {
        engine.inputNode.removeTap(onBus: 0)
        player?.stop()
        engine.stop()
    }
}

@MainActor
@Observable
public final class VoiceCallEngine {
    public private(set) var state: VoiceCallState = .idle
    public private(set) var isMuted: Bool = false
    public private(set) var isSpeakerOn: Bool = true
    public private(set) var userTranscript: String = ""
    public private(set) var botTranscript: String = ""
    public private(set) var inputLevel: Float = 0
    public private(set) var outputLevel: Float = 0
    public private(set) var errorMessage: String?
    public private(set) var durationSeconds: Int = 0
    public private(set) var voiceOptions: VoiceOptionsResponse = VoiceOptionsResponse()
    public private(set) var selectedVoiceId: String?
    public private(set) var selectedSpeed: Double = 1.0
    public private(set) var activeCallId: String?
    public private(set) var callStartedAtMs: Double?
    public private(set) var recordedTurns: [VoiceCallTurn] = []

    public var isCallActive: Bool {
        state != .idle && state != .ended
    }

    public var isReadyForTurns: Bool {
        state == .listening || state == .userSpeaking || state == .botSpeaking
    }

    private let http: RokBotHTTPClient
    private let store: PersistenceStore?
    private let userDefaults: UserDefaults
    private var hostId: String = ""
    private var activeAgentId: String?
    private var webSocket: URLSessionWebSocketTask?
    private var receiveTask: Task<Void, Never>?
    private var timerTask: Task<Void, Never>?
    private var simulatorLevelTask: Task<Void, Never>?
    private var callGeneration: Int = 0
    private var audioEngine: AVAudioEngine?
    private var playerNode: AVAudioPlayerNode?
    private let playbackFloatFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24_000, channels: 1, interleaved: false)!

    public init(http: RokBotHTTPClient, store: PersistenceStore? = nil, userDefaults: UserDefaults = .standard) {
        self.http = http
        self.store = store
        self.userDefaults = userDefaults
    }

    public func configure(hostId: String) {
        self.hostId = hostId
    }

    private func localPrefKey(agentId: String) -> String {
        let prefix = hostId.isEmpty ? "default" : hostId
        return "rokbot.voicePref.\(prefix).\(agentId)"
    }

    public func loadVoiceOptions() async {
        if let opts = try? await http.fetchVoiceOptions() {
            voiceOptions = opts
        }
    }

    public func loadSavedVoicePreference(agentId: String) async -> VoicePreference? {
        if let store, !hostId.isEmpty,
           let saved = await store.loadVoicePreference(hostId: hostId, agentId: agentId) {
            selectedVoiceId = saved.resolvedId
            if let s = saved.speed, (0.5...2.0).contains(s) {
                selectedSpeed = s
            }
            return saved
        }
        if let data = userDefaults.data(forKey: localPrefKey(agentId: agentId)),
           let decoded = try? JSONDecoder().decode(VoicePreference.self, from: data) {
            selectedVoiceId = decoded.resolvedId
            if let s = decoded.speed, (0.5...2.0).contains(s) {
                selectedSpeed = s
            }
            return decoded
        }
        return nil
    }

    @discardableResult
    public func saveVoicePreference(agentId: String, voiceId: String?, speed: Double?) async -> VoicePreferenceResponse? {
        let cleanId = voiceId?.trimmingCharacters(in: .whitespacesAndNewlines)
        let effectiveId = (cleanId?.isEmpty == false) ? cleanId : nil
        let clampedSpeed = speed.map { min(max($0, voiceOptions.speed.min), voiceOptions.speed.max) }
        selectedVoiceId = effectiveId
        if let clampedSpeed { selectedSpeed = clampedSpeed }

        let pref = VoicePreference(id: effectiveId, voiceId: effectiveId, speed: clampedSpeed ?? selectedSpeed)
        if let data = try? JSONEncoder().encode(pref) {
            userDefaults.set(data, forKey: localPrefKey(agentId: agentId))
        }
        if let store, !hostId.isEmpty {
            try? await store.saveVoicePreference(pref, hostId: hostId, agentId: agentId)
        }
        return try? await http.setVoicePreference(agentId: agentId, voiceId: effectiveId, speed: clampedSpeed ?? selectedSpeed)
    }

    public func startCall(agentId: String, voiceId: String? = nil, speed: Double? = nil) async {
        stopCall()
        callGeneration += 1
        let generation = callGeneration
        state = .connecting
        errorMessage = nil
        userTranscript = ""
        botTranscript = ""
        durationSeconds = 0
        activeAgentId = agentId
        activeCallId = "call-\(UUID().uuidString.prefix(12).lowercased())"
        callStartedAtMs = Date().timeIntervalSince1970 * 1000
        recordedTurns = []

        var effectiveVoiceId = voiceId
        var effectiveSpeed = speed
        if effectiveVoiceId == nil && effectiveSpeed == nil {
            if let saved = await loadSavedVoicePreference(agentId: agentId) {
                effectiveVoiceId = saved.resolvedId
                effectiveSpeed = saved.speed
            }
        }

        do {
            let sessionInfo = try await http.createVoiceSession(
                agentId: agentId,
                voiceId: effectiveVoiceId,
                speed: effectiveSpeed
            )
            guard generation == callGeneration else { return }
            guard let secret = sessionInfo["clientSecret"]?.text,
                  let wsString = sessionInfo["websocketUrl"]?.text,
                  let wsURL = resolveWebSocketURL(wsString) else {
                throw RokBotError.invalidResponse("Invalid voice session response")
            }

            var req = URLRequest(url: wsURL)
            req.setValue("xai-client-secret.\(secret)", forHTTPHeaderField: "Sec-WebSocket-Protocol")
            let ws = URLSession.shared.webSocketTask(with: req)
            self.webSocket = ws
            ws.resume()

            await startAudioPipeline(generation: generation)
            guard generation == callGeneration else { return }
            state = .listening

            timerTask = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(nanoseconds: 1_000_000_000)
                    guard !Task.isCancelled else { break }
                    self?.durationSeconds += 1
                }
            }

            receiveTask = Task { [weak self] in
                await self?.receiveLoop()
            }
        } catch {
            errorMessage = error.localizedDescription
            state = .error
        }
    }

    public func stopCall(ending: String = "hung-up", recordReceipt: Bool = false) {
        let endedAgentId = activeAgentId
        let endedCallId = activeCallId
        let startedAt = callStartedAtMs
        let capturedTurns = recordedTurns
        let capturedDurationMs = Double(durationSeconds) * 1000

        callGeneration += 1
        timerTask?.cancel()
        timerTask = nil
        simulatorLevelTask?.cancel()
        simulatorLevelTask = nil
        receiveTask?.cancel()
        receiveTask = nil

        if let ws = webSocket {
            Task {
                try? await ws.send(.string(#"{"type":"session.close"}"#))
                ws.cancel(with: .normalClosure, reason: nil)
            }
        }
        webSocket = nil

        if let engine = audioEngine {
            let box = AudioPipelineBox(engine: engine, player: playerNode)
            audioEngine = nil
            playerNode = nil
            Task.detached(priority: .utility) {
                box.stop()
            }
        } else {
            playerNode?.stop()
            playerNode = nil
        }
        inputLevel = 0
        outputLevel = 0
        if state != .idle {
            state = .ended
        }

        if recordReceipt, let endedAgentId, let startedAt, (capturedDurationMs > 0 || !capturedTurns.isEmpty) {
            let endedAt = Date().timeIntervalSince1970 * 1000
            let effectiveDuration = max(capturedDurationMs, max(0, endedAt - startedAt))
            let client = http
            Task {
                _ = try? await client.recordVoiceCall(
                    agentId: endedAgentId,
                    callId: endedCallId,
                    startedAtMs: startedAt,
                    endedAtMs: endedAt,
                    durationMs: effectiveDuration,
                    turns: capturedTurns,
                    summary: nil,
                    ending: ending
                )
            }
        }
    }

    public func recordCallReceipt(agentId: String, ending: String? = "hung-up", summary: String? = nil) async -> RecordVoiceCallResponse? {
        let endedAt = Date().timeIntervalSince1970 * 1000
        let startedAt = callStartedAtMs ?? (endedAt - Double(durationSeconds) * 1000)
        let durationMs = max(Double(durationSeconds) * 1000, max(0, endedAt - startedAt))
        return try? await http.recordVoiceCall(
            agentId: agentId,
            callId: activeCallId,
            startedAtMs: startedAt,
            endedAtMs: endedAt,
            durationMs: durationMs,
            turns: recordedTurns,
            summary: summary,
            ending: ending
        )
    }

    public func toggleMute() {
        isMuted.toggle()
        if isMuted {
            inputLevel = 0
        }
    }

    public func toggleSpeaker() {
        isSpeakerOn.toggle()
#if !targetEnvironment(simulator)
        let speaker = isSpeakerOn
        Task.detached(priority: .userInitiated) {
            try? Self.configureAudioSessionOffMain(speaker: speaker)
        }
#endif
    }

    public func interruptAssistant() {
        sendEvent(["type": "response.cancel"])
        playerNode?.stop()
        playerNode?.play()
        state = .listening
    }

    /// Sends a live text turn over the active Realtime Voice WebSocket (`conversation.item.create` + `response.create`)
    /// so messages typed/spoken during the call stream directly into the visible chat conversation.
    public func sendVoiceTextTurn(_ text: String) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        userTranscript = trimmed
        botTranscript = ""
        let nowMs = Date().timeIntervalSince1970 * 1000
        recordedTurns.append(VoiceCallTurn(id: "u-\(recordedTurns.count)", speaker: "user", text: trimmed, atMs: nowMs))
        let itemPayload: [String: Any] = [
            "type": "conversation.item.create",
            "item": [
                "type": "message",
                "role": "user",
                "content": [
                    [
                        "type": "input_text",
                        "text": trimmed,
                    ]
                ],
            ],
        ]
        sendJSONPayload(itemPayload)
        sendJSONPayload(["type": "response.create"])
    }

    // MARK: - Private Audio + WebSocket

    private func resolveWebSocketURL(_ raw: String) -> URL? {
        if let url = URL(string: raw), url.scheme == "ws" || url.scheme == "wss" {
            return url
        }
        return nil
    }

    private nonisolated static func configureAudioSessionOffMain(speaker: Bool) throws {
#if os(iOS) && !targetEnvironment(simulator)
        let session = AVAudioSession.sharedInstance()
        var options: AVAudioSession.CategoryOptions = [.allowBluetoothHFP]
        if speaker { options.insert(.defaultToSpeaker) }
        try session.setCategory(.playAndRecord, mode: .voiceChat, options: options)
        try session.setPreferredSampleRate(24_000)
        try session.setActive(true)
#endif
    }

    private func startAudioPipeline(generation: Int) async {
#if targetEnvironment(simulator)
        // iOS Simulator CoreAudio HAL hangs/SIGABRTs on AURemoteIO/AVAudioEngine initialization.
        // Keep the realtime WebSocket active and gently animate mic input levels when unmuted.
        simulatorLevelTask?.cancel()
        simulatorLevelTask = Task { [weak self] in
            var phase: Double = 0
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 120_000_000)
                guard !Task.isCancelled, let self, self.callGeneration == generation else { break }
                if self.isMuted || self.state == .botSpeaking || self.state == .ended || self.state == .idle {
                    self.inputLevel = 0
                } else {
                    phase += 0.45
                    let pulse = 0.14 + 0.16 * abs(sin(phase)) + 0.06 * abs(sin(phase * 2.3))
                    self.inputLevel = Float(pulse)
                }
            }
        }
#else
        let speaker = isSpeakerOn
        let onInputBuffer: @Sendable (Float, Data?) -> Void = { [weak self] rms, pcmData in
            guard let engine = self else { return }
            Task { @MainActor in
                guard engine.callGeneration == generation else { return }
                engine.inputLevel = engine.isMuted ? 0 : rms
                if !engine.isMuted, let pcmData, !pcmData.isEmpty {
                    let b64 = pcmData.base64EncodedString()
                    engine.sendEvent(["type": "input_audio_buffer.append", "audio": b64])
                }
            }
        }
        let pipeline = await Task.detached(priority: .userInitiated) { () -> AudioPipelineBox? in
            do {
                try Self.configureAudioSessionOffMain(speaker: speaker)
                return try Self.buildAndStartAudioPipeline(onInputBuffer: onInputBuffer)
            } catch {
                // Hardware audio init failed; fall back gracefully without blocking or crashing.
                return nil
            }
        }.value

        guard let pipeline else { return }
        guard generation == callGeneration else {
            Task.detached(priority: .utility) {
                pipeline.stop()
            }
            return
        }
        self.audioEngine = pipeline.engine
        self.playerNode = pipeline.player
#endif
    }

    private nonisolated static func buildAndStartAudioPipeline(
        onInputBuffer: @escaping @Sendable (Float, Data?) -> Void
    ) throws -> AudioPipelineBox {
        let pcmFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 24_000, channels: 1, interleaved: true)!
        let playbackFloatFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24_000, channels: 1, interleaved: false)!

        let engine = AVAudioEngine()
        let player = AVAudioPlayerNode()
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: playbackFloatFormat)

        let inputNode = engine.inputNode
        let hwFormat = inputNode.outputFormat(forBus: 0)
        if hwFormat.sampleRate > 0 && hwFormat.channelCount > 0 {
            let converter = AVAudioConverter(from: hwFormat, to: pcmFormat)
            inputNode.installTap(onBus: 0, bufferSize: 2400, format: hwFormat) { buffer, _ in
                let rms = Self.rmsLevel(buffer: buffer)
                let pcmData = Self.convertToPCM16(buffer: buffer, converter: converter, targetFormat: pcmFormat)
                onInputBuffer(rms, pcmData)
            }
        }

        engine.prepare()
        try engine.start()
        player.play()
        return AudioPipelineBox(engine: engine, player: player)
    }

    private func receiveLoop() async {
        guard let ws = webSocket else { return }
        while !Task.isCancelled {
            do {
                let message = try await ws.receive()
                switch message {
                case .string(let text):
                    handleServerJSON(text)
                case .data:
                    errorMessage = L10n.t("收到非法的二进制音频帧", "Received invalid binary frame")
                    state = .error
                    return
                @unknown default:
                    break
                }
            } catch {
                if !Task.isCancelled && state != .ended {
                    errorMessage = error.localizedDescription
                    state = .error
                }
                return
            }
        }
    }

    private func handleServerJSON(_ text: String) {
        guard let data = text.data(using: .utf8), let json = try? JSONValue.decode(data) else { return }
        let type = json["type"]?.string ?? ""
        switch type {
        case "input_audio_buffer.speech_started":
            state = .userSpeaking
        case "input_audio_buffer.speech_stopped":
            state = .listening
        case "conversation.item.input_audio_transcription.completed":
            if let t = json["transcript"]?.text {
                userTranscript = t
                let nowMs = Date().timeIntervalSince1970 * 1000
                recordedTurns.append(VoiceCallTurn(id: "u-\(recordedTurns.count)", speaker: "user", text: t, atMs: nowMs))
            }
        case "response.created":
            botTranscript = ""
        case "response.audio_transcript.delta", "response.text.delta":
            if let delta = json["delta"]?.string {
                botTranscript += delta
            }
        case "response.audio_transcript.done":
            if let t = json["transcript"]?.text, !t.isEmpty {
                botTranscript = t
                let nowMs = Date().timeIntervalSince1970 * 1000
                recordedTurns.append(VoiceCallTurn(id: "a-\(recordedTurns.count)", speaker: "assistant", text: t, atMs: nowMs))
            }
        case "response.audio.delta":
            if let b64 = json["delta"]?.string, let pcm = Data(base64Encoded: b64) {
                state = .botSpeaking
                enqueuePCM16Playback(pcm)
            }
        case "response.done":
            outputLevel = 0
            state = .listening
        case "error":
            errorMessage = json["error"]?["message"]?.text ?? L10n.t("语音通话发生错误", "Voice call error")
            state = .error
        default:
            break
        }
    }

    private func enqueuePCM16Playback(_ pcm16Data: Data) {
        let sampleCount = pcm16Data.count / MemoryLayout<Int16>.size
        guard sampleCount > 0 else { return }

        guard let player = playerNode,
              let buffer = AVAudioPCMBuffer(pcmFormat: playbackFloatFormat, frameCapacity: AVAudioFrameCount(sampleCount)),
              let floatData = buffer.floatChannelData?[0] else {
            var sumSquares: Float = 0
            pcm16Data.withUnsafeBytes { raw in
                let samples = raw.bindMemory(to: Int16.self)
                for i in 0..<sampleCount {
                    let sample = Float(Int16(littleEndian: samples[i])) / 32768.0
                    sumSquares += sample * sample
                }
            }
            outputLevel = min(1.0, sqrt(sumSquares / Float(sampleCount)) * 3.5)
            return
        }
        buffer.frameLength = AVAudioFrameCount(sampleCount)

        var sumSquares: Float = 0
        pcm16Data.withUnsafeBytes { raw in
            let samples = raw.bindMemory(to: Int16.self)
            for i in 0..<sampleCount {
                let sample = Float(Int16(littleEndian: samples[i])) / 32768.0
                floatData[i] = sample
                sumSquares += sample * sample
            }
        }
        outputLevel = min(1.0, sqrt(sumSquares / Float(sampleCount)) * 3.5)
        player.scheduleBuffer(buffer)
    }

    private func sendEvent(_ dict: [String: String]) {
        sendJSONPayload(dict)
    }

    private func sendJSONPayload(_ dict: [String: Any]) {
        guard let ws = webSocket,
              let data = try? JSONSerialization.data(withJSONObject: dict),
              let text = String(data: data, encoding: .utf8) else { return }
        Task {
            try? await ws.send(.string(text))
        }
    }

    private nonisolated static func convertToPCM16(buffer: AVAudioPCMBuffer, converter: AVAudioConverter?, targetFormat: AVAudioFormat) -> Data? {
        guard let converter else { return nil }
        let ratio = targetFormat.sampleRate / buffer.format.sampleRate
        let outFrames = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 32
        guard let outBuffer = AVAudioPCMBuffer(pcmFormat: targetFormat, frameCapacity: outFrames) else { return nil }
        nonisolated(unsafe) var consumed = false
        let inputCopy = buffer
        var err: NSError?
        converter.convert(to: outBuffer, error: &err) { _, outStatus in
            if consumed {
                outStatus.pointee = .noDataNow
                return nil
            }
            consumed = true
            outStatus.pointee = .haveData
            return inputCopy
        }
        guard err == nil, outBuffer.frameLength > 0, let ptr = outBuffer.int16ChannelData?[0] else { return nil }
        return Data(bytes: ptr, count: Int(outBuffer.frameLength) * MemoryLayout<Int16>.size)
    }

    private nonisolated static func rmsLevel(buffer: AVAudioPCMBuffer) -> Float {
        guard let ch = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
        let count = Int(buffer.frameLength)
        var sum: Float = 0
        for i in 0..<count {
            sum += ch[i] * ch[i]
        }
        return min(1.0, sqrt(sum / Float(count)) * 4.0)
    }
}

// MARK: - Dictation WAV Recorder & TTS Player

public enum DictationError: LocalizedError, Sendable {
    case permissionDenied
    case recorderUnavailable

    public var errorDescription: String? {
        switch self {
        case .permissionDenied:
            return L10n.t("请在系统设置中允许 RokBot 访问麦克风", "Please allow microphone access in Settings")
        case .recorderUnavailable:
            return L10n.t("无法启动语音录制", "Unable to start voice recording")
        }
    }
}

private final class TTSPlayerDelegateBridge: NSObject, AVAudioPlayerDelegate, @unchecked Sendable {
    var onFinished: (@Sendable () -> Void)?

    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        onFinished?()
    }

    func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: (any Error)?) {
        onFinished?()
    }
}

@MainActor
@Observable
public final class AudioHelper {
    public private(set) var isRecording: Bool = false
    public private(set) var recordingLevel: Float = 0
    public private(set) var recordingDurationSec: TimeInterval = 0
    public private(set) var micPermissionDenied: Bool = false
    public private(set) var isPlayingTTS: Bool = false
    public private(set) var isTTSPaused: Bool = false
    public private(set) var ttsLabel: String? = nil

    private var recorder: AVAudioRecorder?
    private var player: AVAudioPlayer?
    private var playerDelegate: TTSPlayerDelegateBridge?
    private var tempFileURL: URL?
    private var meterTask: Task<Void, Never>?
    private var recordingStartedAt: Date?

    public init() {}

    public func ensureMicrophonePermission() async -> Bool {
#if os(iOS)
        if #available(iOS 17.0, *) {
            switch AVAudioApplication.shared.recordPermission {
            case .granted:
                micPermissionDenied = false
                return true
            case .denied:
                micPermissionDenied = true
                return false
            case .undetermined:
                let granted = await AVAudioApplication.requestRecordPermission()
                micPermissionDenied = !granted
                return granted
            @unknown default:
                return false
            }
        } else {
            return await withCheckedContinuation { cont in
                AVAudioSession.sharedInstance().requestRecordPermission { granted in
                    Task { @MainActor in
                        self.micPermissionDenied = !granted
                    }
                    cont.resume(returning: granted)
                }
            }
        }
#else
        return true
#endif
    }

    public func requestAndStartDictationRecording() async throws {
        let granted = await ensureMicrophonePermission()
        guard granted else {
            throw DictationError.permissionDenied
        }
        try startDictationRecording()
    }

    public func startDictationRecording() throws {
#if os(iOS)
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
        try session.setActive(true)
#endif
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("rokbot-dict-\(UUID().uuidString).wav")
        let settings: [String: Any] = [
            AVFormatIDKey: kAudioFormatLinearPCM,
            AVSampleRateKey: 16_000,
            AVNumberOfChannelsKey: 1,
            AVLinearPCMBitDepthKey: 16,
            AVLinearPCMIsFloatKey: false,
            AVLinearPCMIsBigEndianKey: false,
        ]
        let rec = try AVAudioRecorder(url: url, settings: settings)
        rec.isMeteringEnabled = true
        guard rec.record() else {
            throw DictationError.recorderUnavailable
        }
        recorder = rec
        tempFileURL = url
        recordingStartedAt = Date()
        recordingDurationSec = 0
        recordingLevel = 0
        isRecording = true

        meterTask?.cancel()
        meterTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 60_000_000)
                guard !Task.isCancelled, let self, let r = self.recorder, r.isRecording else { break }
                r.updateMeters()
                let db = r.averagePower(forChannel: 0)
                let norm = max(0.0, min(1.0, (db + 52.0) / 48.0))
                self.recordingLevel = norm
                if let started = self.recordingStartedAt {
                    self.recordingDurationSec = Date().timeIntervalSince(started)
                }
            }
        }
    }

    public func stopDictationRecording() -> Data? {
        meterTask?.cancel()
        meterTask = nil
        recorder?.stop()
        recorder = nil
        isRecording = false
        recordingLevel = 0
        recordingDurationSec = 0
        recordingStartedAt = nil
        guard let url = tempFileURL else { return nil }
        defer { try? FileManager.default.removeItem(at: url) }
        tempFileURL = nil
        return try? Data(contentsOf: url)
    }

    public func cancelDictationRecording() {
        meterTask?.cancel()
        meterTask = nil
        recorder?.stop()
        recorder = nil
        isRecording = false
        recordingLevel = 0
        recordingDurationSec = 0
        recordingStartedAt = nil
        if let url = tempFileURL {
            try? FileManager.default.removeItem(at: url)
        }
        tempFileURL = nil
    }

    public func playAudioData(_ data: Data, label: String? = nil) throws {
        player?.stop()
        let p = try AVAudioPlayer(data: data)
        let bridge = TTSPlayerDelegateBridge()
        bridge.onFinished = { [weak self] in
            Task { @MainActor in
                self?.isPlayingTTS = false
                self?.isTTSPaused = false
                self?.ttsLabel = nil
            }
        }
        p.delegate = bridge
        p.prepareToPlay()
        p.play()
        player = p
        playerDelegate = bridge
        ttsLabel = label
        isTTSPaused = false
        isPlayingTTS = true
    }

    public func pauseTTS() {
        guard let player, player.isPlaying else { return }
        player.pause()
        isPlayingTTS = false
        isTTSPaused = true
    }

    public func resumeTTS() {
        guard let player, isTTSPaused else { return }
        player.play()
        isPlayingTTS = true
        isTTSPaused = false
    }

    public func stopPlayback() {
        player?.delegate = nil
        player?.stop()
        player = nil
        playerDelegate = nil
        isPlayingTTS = false
        isTTSPaused = false
        ttsLabel = nil
    }
}
