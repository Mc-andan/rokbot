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

    private let http: RokBotHTTPClient
    private var webSocket: URLSessionWebSocketTask?
    private var receiveTask: Task<Void, Never>?
    private var timerTask: Task<Void, Never>?
    private var audioEngine: AVAudioEngine?
    private var playerNode: AVAudioPlayerNode?
    private let pcmFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 24_000, channels: 1, interleaved: true)!
    private let playbackFloatFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24_000, channels: 1, interleaved: false)!

    public init(http: RokBotHTTPClient) {
        self.http = http
    }

    public func startCall(agentId: String) async {
        stopCall()
        state = .connecting
        errorMessage = nil
        userTranscript = ""
        botTranscript = ""
        durationSeconds = 0

        do {
            let sessionInfo = try await http.createVoiceSession(agentId: agentId)
            guard let secret = sessionInfo["clientSecret"]?.text,
                  let wsString = sessionInfo["websocketUrl"]?.text,
                  let wsURL = resolveWebSocketURL(wsString) else {
                throw RokBotError.invalidResponse("Invalid voice session response")
            }

            try configureAudioSession(speaker: isSpeakerOn)

            var req = URLRequest(url: wsURL)
            req.setValue("xai-client-secret.\(secret)", forHTTPHeaderField: "Sec-WebSocket-Protocol")
            let ws = URLSession.shared.webSocketTask(with: req)
            self.webSocket = ws
            ws.resume()

            try startAudioPipeline()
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

    public func stopCall() {
        timerTask?.cancel()
        timerTask = nil
        receiveTask?.cancel()
        receiveTask = nil

        if let ws = webSocket {
            Task {
                try? await ws.send(.string(#"{"type":"session.close"}"#))
                ws.cancel(with: .normalClosure, reason: nil)
            }
        }
        webSocket = nil

        audioEngine?.inputNode.removeTap(onBus: 0)
        playerNode?.stop()
        audioEngine?.stop()
        audioEngine = nil
        playerNode = nil
        inputLevel = 0
        outputLevel = 0
        if state != .idle {
            state = .ended
        }
    }

    public func toggleMute() {
        isMuted.toggle()
    }

    public func toggleSpeaker() {
        isSpeakerOn.toggle()
        try? configureAudioSession(speaker: isSpeakerOn)
    }

    public func interruptAssistant() {
        sendEvent(["type": "response.cancel"])
        playerNode?.stop()
        playerNode?.play()
        state = .listening
    }

    // MARK: - Private Audio + WebSocket

    private func resolveWebSocketURL(_ raw: String) -> URL? {
        if let url = URL(string: raw), url.scheme == "ws" || url.scheme == "wss" {
            return url
        }
        return nil
    }

    private func configureAudioSession(speaker: Bool) throws {
#if os(iOS)
        let session = AVAudioSession.sharedInstance()
        var options: AVAudioSession.CategoryOptions = [.allowBluetoothHFP]
        if speaker { options.insert(.defaultToSpeaker) }
        try session.setCategory(.playAndRecord, mode: .voiceChat, options: options)
        try session.setPreferredSampleRate(24_000)
        try session.setActive(true)
#endif
    }

    private func startAudioPipeline() throws {
        let engine = AVAudioEngine()
        let player = AVAudioPlayerNode()
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: playbackFloatFormat)

        let inputNode = engine.inputNode
        let hwFormat = inputNode.outputFormat(forBus: 0)
        let converter = AVAudioConverter(from: hwFormat, to: pcmFormat)

        inputNode.installTap(onBus: 0, bufferSize: 2400, format: hwFormat) { [weak self] buffer, _ in
            guard let self else { return }
            let rms = Self.rmsLevel(buffer: buffer)
            let pcmData = Self.convertToPCM16(buffer: buffer, converter: converter, targetFormat: self.pcmFormat)
            Task { @MainActor [weak self] in
                guard let self else { return }
                self.inputLevel = self.isMuted ? 0 : rms
                if !self.isMuted, let pcmData, !pcmData.isEmpty {
                    let b64 = pcmData.base64EncodedString()
                    self.sendEvent(["type": "input_audio_buffer.append", "audio": b64])
                }
            }
        }

        engine.prepare()
        try engine.start()
        player.play()
        self.audioEngine = engine
        self.playerNode = player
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
            }
        case "response.audio_transcript.delta":
            if let delta = json["delta"]?.string {
                botTranscript += delta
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
        guard let player = playerNode else { return }
        let sampleCount = pcm16Data.count / MemoryLayout<Int16>.size
        guard sampleCount > 0,
              let buffer = AVAudioPCMBuffer(pcmFormat: playbackFloatFormat, frameCapacity: AVAudioFrameCount(sampleCount)) else {
            return
        }
        buffer.frameLength = AVAudioFrameCount(sampleCount)
        guard let floatData = buffer.floatChannelData?[0] else { return }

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
        guard let ws = webSocket, let data = try? JSONSerialization.data(withJSONObject: dict),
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

@MainActor
@Observable
public final class AudioHelper {
    public private(set) var isRecording: Bool = false
    public private(set) var isPlayingTTS: Bool = false
    private var recorder: AVAudioRecorder?
    private var player: AVAudioPlayer?
    private var tempFileURL: URL?

    public init() {}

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
        rec.record()
        recorder = rec
        tempFileURL = url
        isRecording = true
    }

    public func stopDictationRecording() -> Data? {
        recorder?.stop()
        recorder = nil
        isRecording = false
        guard let url = tempFileURL else { return nil }
        defer { try? FileManager.default.removeItem(at: url) }
        tempFileURL = nil
        return try? Data(contentsOf: url)
    }

    public func playAudioData(_ data: Data) throws {
        player?.stop()
        let p = try AVAudioPlayer(data: data)
        p.prepareToPlay()
        p.play()
        player = p
        isPlayingTTS = true
    }

    public func stopPlayback() {
        player?.stop()
        player = nil
        isPlayingTTS = false
    }
}
