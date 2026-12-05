// laowuu-listen — records from the microphone and transcribes with the macOS
// Speech framework. Designed to be driven by the Laowuu desktop pet.
//
// Output is line oriented on stdout:
//   READY            recording has started
//   HOTKEY_READY     hotkey watcher is running
//   KEYDOWN          the hotkey went down (recording started)
//   KEYUP            the hotkey came up (recording stopped)
//   INTERIM:<text>   partial transcript
//   FINAL:<text>     final transcript
//   ERROR:<code>     something went wrong (may carry ":detail")
//   DONE             process is exiting
//
// Options:
//   --locale <id>   recognition locale (default en-US)
//   --cloud         allow Apple's cloud recognizer from the start
//   --file <path>   transcribe an audio file instead of the microphone
//   --hotkey <key>  watch a key (f1…f12) and record while it is held
//   --status        print current permission status and exit (never prompts)

import Foundation
import Speech
import AVFoundation
import AppKit
import CoreGraphics
import ApplicationServices

// ---------- arguments ----------

var localeId = "en-US"
var onDevice = true
var filePath: String? = nil
var statusMode = false
var hotkeyName: String? = nil

let args = CommandLine.arguments
var idx = 1
while idx < args.count {
    switch args[idx] {
    case "--locale":
        if idx + 1 < args.count { localeId = args[idx + 1]; idx += 1 }
    case "--cloud":
        onDevice = false
    case "--file":
        if idx + 1 < args.count { filePath = args[idx + 1]; idx += 1 }
    case "--hotkey":
        if idx + 1 < args.count { hotkeyName = args[idx + 1].lowercased(); idx += 1 }
    case "--status":
        statusMode = true
    default:
        break
    }
    idx += 1
}

func emit(_ line: String) {
    if let data = (line + "\n").data(using: .utf8) {
        FileHandle.standardOutput.write(data)
    }
}

// Reads "STOP" / "CANCEL" from stdin. Signals proved unreliable for ending a
// session (the process could ignore SIGTERM and never flush), so the parent
// now asks explicitly over stdin as well.
func watchStdin(_ onStop: @escaping () -> Void, _ onCancel: @escaping () -> Void) {
    DispatchQueue.global(qos: .userInitiated).async {
        while let line = readLine(strippingNewline: true) {
            let cmd = line.trimmingCharacters(in: .whitespaces).uppercased()
            if cmd == "STOP" {
                DispatchQueue.main.async(execute: onStop)
                return
            }
            if cmd == "CANCEL" {
                DispatchQueue.main.async(execute: onCancel)
                return
            }
        }
        // stdin closed (parent went away): treat as a stop so we never leak
        // with the microphone open.
        DispatchQueue.main.async(execute: onStop)
    }
}

func describe(_ error: Error) -> String {
    let ns = error as NSError
    let text = "\(ns.localizedDescription) (\(ns.domain) \(ns.code))"
    return text.replacingOccurrences(of: "\n", with: " ")
        .replacingOccurrences(of: ":", with: " ")
        .prefix(140)
        .description
}

func isNoSpeech(_ error: Error) -> Bool {
    let ns = error as NSError
    return ns.code == 1110 || ns.localizedDescription.lowercased().contains("no speech")
}

// ---------- status mode ----------

if statusMode {
    let speech: String
    switch SFSpeechRecognizer.authorizationStatus() {
    case .authorized: speech = "authorized"
    case .denied: speech = "denied"
    case .restricted: speech = "restricted"
    case .notDetermined: speech = "notDetermined"
    @unknown default: speech = "unknown"
    }
    let mic: String
    switch AVCaptureDevice.authorizationStatus(for: .audio) {
    case .authorized: mic = "authorized"
    case .denied: mic = "denied"
    case .restricted: mic = "restricted"
    case .notDetermined: mic = "notDetermined"
    @unknown default: mic = "unknown"
    }
    let onDevice: String
    let recognizer: String
    if let r = SFSpeechRecognizer(locale: Locale(identifier: localeId)) {
        recognizer = r.isAvailable ? "available" : "unavailable"
        onDevice = r.supportsOnDeviceRecognition ? "yes" : "no"
    } else {
        recognizer = "unavailable"
        onDevice = "no"
    }
    emit("STATUS:speech=\(speech);mic=\(mic);onDevice=\(onDevice);recognizer=\(recognizer)")
    exit(0)
}

// ---------- recorder ----------

struct ListenError: Error {
    let code: String
    init(_ code: String) { self.code = code }
}

final class Recorder {
    private let engine = AVAudioEngine()
    private let recognizer: SFSpeechRecognizer
    private var preferOnDevice: Bool
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var buffers: [AVAudioPCMBuffer] = []
    private var lastText = ""
    private var settled = false
    private var retriedCloud = false
    private var retryInFlight = false
    private var replaying = false
    private var audioEnded = false
    private(set) var bufferCount = 0

    let maxBuffers = 700

    var onInterim: ((String) -> Void)?
    var onFinal: ((String, String?) -> Void)?
    private(set) var recording = false

    init(locale: String, onDevice: Bool) throws {
        guard let r = SFSpeechRecognizer(locale: Locale(identifier: locale)) else {
            throw ListenError("recognizer_unavailable")
        }
        recognizer = r
        preferOnDevice = onDevice

        // Install the tap once for the lifetime of the recorder; buffers are
        // routed to whichever request is currently active.
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else {
            throw ListenError("no_input_device")
        }
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
            guard let self = self else { return }
            // The tap lives for the whole process, so it also fires between
            // presses. Only keep audio that belongs to the current press,
            // otherwise a cloud retry would replay stale room noise.
            guard self.recording else { return }
            self.bufferCount += 1
            self.buffers.append(buffer)
            if self.buffers.count > self.maxBuffers { self.buffers.removeFirst() }
            // While replaying into the cloud request, live audio would be
            // appended on top of the replay and garble the transcript.
            if !self.replaying { self.request?.append(buffer) }
        }
    }

    private func settle(_ text: String, _ error: String?) {
        if settled { return }
        settled = true
        recording = false
        retryInFlight = false
        task = nil
        request = nil
        buffers.removeAll(keepingCapacity: true)
        onFinal?(text, error)
    }

    private func startTask(_ req: SFSpeechAudioBufferRecognitionRequest) {
        task = recognizer.recognitionTask(with: req) { [weak self] result, error in
            guard let self = self else { return }
            if let result = result {
                self.lastText = result.bestTranscription.formattedString
                self.onInterim?(self.lastText)
                if result.isFinal { self.settle(self.lastText, nil) }
            } else if let error = error {
                if isNoSpeech(error) {
                    self.settle("", "no_speech:buffers=\(self.bufferCount)")
                    return
                }
                // On-device models are not always downloaded. If that is what
                // failed, replay the captured audio through the cloud recognizer.
                if self.preferOnDevice && !self.retriedCloud {
                    self.retryWithCloud()
                    return
                }
                self.settle(self.lastText, "recognition_failed:\(describe(error)):buffers=\(self.bufferCount)")
            }
        }
    }

    private func retryWithCloud() {
        retriedCloud = true
        retryInFlight = true
        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        // Replay the audio captured during this press.
        replaying = true
        for buffer in buffers { req.append(buffer) }
        replaying = false
        request = req
        startTask(req)
        // If the key was already released, the original request had endAudio()
        // called on it — the replacement needs the same, or it never finalises.
        if audioEnded { req.endAudio() }
    }

    func start() throws {
        if recording { return }
        settled = false
        retriedCloud = false
        retryInFlight = false
        audioEnded = false
        lastText = ""
        bufferCount = 0
        buffers.removeAll(keepingCapacity: true)
        guard recognizer.isAvailable else { throw ListenError("recognizer_not_available") }

        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        if preferOnDevice && recognizer.supportsOnDeviceRecognition {
            req.requiresOnDeviceRecognition = true
        }
        request = req
        engine.prepare()
        do { try engine.start() } catch { throw ListenError("audio_start_failed") }
        recording = true
        startTask(req)

        // If the parent never sends a stop (lost mouseup, crashed renderer),
        // do not hold the microphone open forever. Bail out on our own.
        DispatchQueue.main.asyncAfter(deadline: .now() + 90) { [weak self] in
            guard let self = self, !self.settled else { return }
            self.settle(self.lastText, "recognition_timeout:buffers=\(self.bufferCount)")
        }
    }

    func stop() {
        // Never silently no-op: if we are already stopped (or never started),
        // still settle so the helper cannot hang waiting for a finish signal.
        if !recording {
            if !settled {
                settle(lastText, lastText.isEmpty ? "no_speech:buffers=\(bufferCount)" : nil)
            }
            return
        }
        recording = false
        audioEnded = true
        request?.endAudio()
        engine.stop()
        // Give the recognizer a moment to flush, then report what we have.
        // If a cloud retry is still running, let it finish instead of
        // settling early with an empty transcript.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
            guard let self = self else { return }
            if self.retryInFlight && !self.settled { return }
            if self.lastText.isEmpty {
                self.settle("", "no_speech:buffers=\(self.bufferCount)")
            } else {
                self.settle(self.lastText, nil)
            }
        }
    // Hard ceiling so a wedged cloud retry can never hang the session.
    DispatchQueue.main.asyncAfter(deadline: .now() + 12) { [weak self] in
        guard let self = self, !self.settled else { return }
        if self.lastText.isEmpty {
            self.settle("", "no_speech:buffers=\(self.bufferCount)")
        } else {
            self.settle(self.lastText, nil)
        }
    }
}
}

// ---------- authorization ----------

func requestSpeech(_ done: @escaping () -> Void) {
    SFSpeechRecognizer.requestAuthorization { status in
        switch status {
        case .authorized:
            DispatchQueue.main.async(execute: done)
        case .denied:
            emit("ERROR:speech_permission_denied"); exit(3)
        case .restricted:
            emit("ERROR:speech_permission_restricted"); exit(3)
        case .notDetermined:
            emit("ERROR:speech_permission_not_determined"); exit(3)
        @unknown default:
            emit("ERROR:speech_permission_unknown"); exit(3)
        }
    }
}

func requestMic(_ done: @escaping () -> Void) {
    AVCaptureDevice.requestAccess(for: .audio) { granted in
        guard granted else {
            emit("ERROR:mic_permission_denied")
            exit(3)
        }
        done()
    }
}

// ---------- modes ----------

func runFile(_ path: String) {
    guard FileManager.default.fileExists(atPath: path) else {
        emit("ERROR:file_not_found")
        exit(6)
    }
    let req = SFSpeechURLRecognitionRequest(url: URL(fileURLWithPath: path))
    req.shouldReportPartialResults = true
    if let r = SFSpeechRecognizer(locale: Locale(identifier: localeId)), onDevice, r.supportsOnDeviceRecognition {
        req.requiresOnDeviceRecognition = true
    }
    emit("READY")
    _ = SFSpeechRecognizer(locale: Locale(identifier: localeId))?.recognitionTask(with: req) { result, error in
        if let result = result {
            let text = result.bestTranscription.formattedString
            emit("INTERIM:\(text)")
            if result.isFinal { emit("FINAL:\(text)"); emit("DONE"); exit(0) }
        } else if let error = error {
            emit("ERROR:recognition_failed:\(describe(error))")
            emit("DONE")
            exit(5)
        }
    }
}

var liveRecorder: Recorder?
var liveFinished = false

func runLive() {
    let recorder: Recorder
    do {
        recorder = try Recorder(locale: localeId, onDevice: onDevice)
    } catch let e as ListenError {
        emit("ERROR:\(e.code)")
        exit(4)
    } catch {
        emit("ERROR:audio_start_failed")
        exit(4)
    }
    liveRecorder = recorder
    recorder.onInterim = { emit("INTERIM:\($0)") }
    recorder.onFinal = { text, error in
        if let error = error { emit("ERROR:\(error)") }
        emit("FINAL:\(text)")
        emit("DONE")
        exit(error == nil ? 0 : 5)
    }

    do { try recorder.start() } catch let e as ListenError {
        emit("ERROR:\(e.code)")
        exit(4)
    } catch {
        emit("ERROR:audio_start_failed")
        exit(4)
    }
    emit("READY")

    signal(SIGTERM, SIG_IGN)
    signal(SIGINT, SIG_IGN)
    let stop = {
        if liveFinished { return }
        liveFinished = true
        recorder.stop()
    }
    let termSource = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
    let intSource = DispatchSource.makeSignalSource(signal: SIGINT, queue: .main)
    termSource.setEventHandler(handler: stop)
    intSource.setEventHandler(handler: stop)
    termSource.resume()
    intSource.resume()

    // Explicit stdin control, independent of signal delivery.
    watchStdin(stop, { exit(0) })
}

// ---------- hotkey mode ----------

let KEYCODES: [String: CGKeyCode] = [
    "f1": 122, "f2": 120, "f3": 99, "f4": 118, "f5": 96, "f6": 97,
    "f7": 98, "f8": 100, "f9": 101, "f10": 109, "f11": 103, "f12": 111,
]

// On a stock Mac the F-keys arrive as media keys (NX_SYSDEFINED), not as
// regular keyDown/keyUp, unless "Use F1, F2, etc. as standard function keys"
// is switched on. These are the NX_KEYTYPE values macOS uses for them.
let MEDIA_KEYCODES: [String: Int] = [
    "f1": 3,   // brightness down
    "f2": 2,   // brightness up
    "f3": 13,  // mission control
    "f5": 22,  // keyboard illumination down
    "f6": 21,  // keyboard illumination up
    "f7": 18,  // previous
    "f8": 16,  // play / pause
    "f9": 17,  // next
    "f10": 7,  // mute
    "f11": 9,  // volume down
    "f12": 8,  // volume up
]

var hotkeyRecorder: Recorder?
var hotkeyCode: CGKeyCode = 96
var mediaCode: Int? = nil
var hotkeyDown = false
var eventTap: CFMachPort?

func handleHotkey(down: Bool) {
    if down {
        if hotkeyDown { return } // ignore auto-repeat
        hotkeyDown = true
        DispatchQueue.main.async {
            guard let recorder = hotkeyRecorder else { return }
            do {
                try recorder.start()
                emit("KEYDOWN")
            } catch let e as ListenError {
                emit("ERROR:\(e.code)")
            } catch {
                emit("ERROR:audio_start_failed")
            }
        }
    } else {
        if !hotkeyDown { return }
        hotkeyDown = false
        emit("KEYUP")
        DispatchQueue.main.async { hotkeyRecorder?.stop() }
    }
}

let tapCallback: CGEventTapCallBack = { _, type, event, _ in
    if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
        if let tap = eventTap { CGEvent.tapEnable(tap: tap, enable: true) }
        return Unmanaged.passUnretained(event)
    }

    // Media keys (brightness, volume, illumination…).
    if type.rawValue == 14 {
        if let ns = NSEvent(cgEvent: event), ns.subtype.rawValue == 8, let wanted = mediaCode {
            let data1 = ns.data1
            let key = (data1 & 0xFFFF0000) >> 16
            let state = (data1 & 0x0000FF00) >> 8
            if key == wanted {
                if state == 0x0A { handleHotkey(down: true) }
                else if state == 0x0B { handleHotkey(down: false) }
            }
        }
        return Unmanaged.passUnretained(event)
    }

    if type == .keyDown || type == .keyUp {
        let code = CGKeyCode(event.getIntegerValueField(.keyboardEventKeycode))
        if code == hotkeyCode { handleHotkey(down: type == .keyDown) }
    }
    return Unmanaged.passUnretained(event)
}

func runHotkey(_ name: String) {
    guard let code = KEYCODES[name] else {
        emit("ERROR:unknown_hotkey:\(name)")
        exit(9)
    }
    hotkeyCode = code
    mediaCode = MEDIA_KEYCODES[name]

    guard AXIsProcessTrusted() else {
        emit("ERROR:accessibility_denied")
        exit(8)
    }

    let recorder: Recorder
    do {
        recorder = try Recorder(locale: localeId, onDevice: onDevice)
    } catch let e as ListenError {
        emit("ERROR:\(e.code)")
        exit(4)
    } catch {
        emit("ERROR:audio_start_failed")
        exit(4)
    }
    hotkeyRecorder = recorder
    recorder.onInterim = { emit("INTERIM:\($0)") }
    recorder.onFinal = { text, error in
        if let error = error { emit("ERROR:\(error)") }
        emit("FINAL:\(text)")
    }

    let mask = CGEventMask(1 << CGEventType.keyDown.rawValue)
        | CGEventMask(1 << CGEventType.keyUp.rawValue)
        | CGEventMask(1 << 14) // NX_SYSDEFINED
    guard let tap = CGEvent.tapCreate(
        tap: .cgSessionEventTap,
        place: .headInsertEventTap,
        options: .listenOnly,
        eventsOfInterest: mask,
        callback: tapCallback,
        userInfo: nil
    ) else {
        emit("ERROR:hotkey_tap_failed")
        exit(7)
    }
    eventTap = tap
    let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
    CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
    CGEvent.tapEnable(tap: tap, enable: true)
    emit("HOTKEY_READY")
    CFRunLoopRun()
}

// ---------- entry ----------

func begin() {
    if let path = filePath {
        requestSpeech { runFile(path) }
        return
    }
    if let key = hotkeyName {
        requestMic { requestSpeech { runHotkey(key) } }
        return
    }
    requestMic { requestSpeech { runLive() } }
}

begin()
dispatchMain()
