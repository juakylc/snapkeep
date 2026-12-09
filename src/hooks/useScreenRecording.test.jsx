import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import useScreenRecording from './useScreenRecording'

vi.mock('../functions/getDateTime', () => ({
    default: () => '01012026-123456'
}))

const MIME_TYPES = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=h264,opus'
]

class MockMediaRecorder {
    static supportedMimeTypes = new Set(MIME_TYPES)
    static constructorError = null
    static startError = null
    static startAfterStateError = null
    static stopError = null
    static keepInactiveOnStart = false
    static resolvedMimeType = ''

    constructor(stream, options) {
        if (MockMediaRecorder.constructorError) throw MockMediaRecorder.constructorError

        this.stream = stream
        this.options = options
        this.mimeType = options.mimeType || MockMediaRecorder.resolvedMimeType
        this.state = 'inactive'
        this.listeners = new Map()
        MockMediaRecorder.instances.push(this)
    }

    static instances = []

    static isTypeSupported(type) {
        return MockMediaRecorder.supportedMimeTypes.has(type)
    }

    addEventListener(type, listener, options = {}) {
        const listeners = this.listeners.get(type) || []
        listeners.push({ listener, once: options.once === true })
        this.listeners.set(type, listeners)
    }

    removeEventListener(type, listener) {
        const listeners = this.listeners.get(type) || []
        this.listeners.set(type, listeners.filter(item => item.listener !== listener))
    }

    start() {
        if (MockMediaRecorder.startError) throw MockMediaRecorder.startError
        if (!MockMediaRecorder.keepInactiveOnStart) this.state = 'recording'
        if (MockMediaRecorder.startAfterStateError) throw MockMediaRecorder.startAfterStateError
    }

    stop() {
        if (MockMediaRecorder.stopError) throw MockMediaRecorder.stopError
        this.state = 'inactive'
    }

    emit(type, event = {}) {
        const listeners = [...(this.listeners.get(type) || [])]
        listeners.forEach(({ listener, once }) => {
            listener(event)
            if (once) this.removeEventListener(type, listener)
        })
    }
}

function createTrack(settings = { width: 1280, height: 720, frameRate: 30 }) {
    const listeners = new Map()
    const track = {
        getSettings: vi.fn(() => settings),
        addEventListener: vi.fn((type, listener) => {
            const eventListeners = listeners.get(type) || new Set()
            eventListeners.add(listener)
            listeners.set(type, eventListeners)
        }),
        removeEventListener: vi.fn((type, listener) => {
            listeners.get(type)?.delete(listener)
        }),
        stop: vi.fn(),
        emit(type) {
            listeners.get(type)?.forEach(listener => listener())
        }
    }
    return track
}

function createStream({ settings, videoTracks = null } = {}) {
    const videoTrack = createTrack(settings)
    const audioTrack = createTrack()
    const tracks = [videoTrack, audioTrack]
    return {
        videoTrack,
        audioTrack,
        stream: {
            getTracks: vi.fn(() => tracks),
            getVideoTracks: vi.fn(() => videoTracks || [videoTrack])
        }
    }
}

async function beginRecording(result) {
    await act(async () => {
        result.current.toggleRecording()
        await Promise.resolve()
        await Promise.resolve()
    })
}

function emitData(recorder, text) {
    recorder.emit('dataavailable', { data: new Blob([text]) })
}

describe('useScreenRecording', () => {
    let activeCapture
    let getDisplayMedia
    let downloadedBlobs
    let clickedAnchors
    let urlApi

    beforeEach(() => {
        vi.useRealTimers()
        activeCapture = createStream()
        getDisplayMedia = vi.fn().mockResolvedValue(activeCapture.stream)
        Object.defineProperty(navigator, 'mediaDevices', {
            configurable: true,
            value: { getDisplayMedia }
        })

        MockMediaRecorder.supportedMimeTypes = new Set(MIME_TYPES)
        MockMediaRecorder.constructorError = null
        MockMediaRecorder.startError = null
        MockMediaRecorder.startAfterStateError = null
        MockMediaRecorder.stopError = null
        MockMediaRecorder.keepInactiveOnStart = false
        MockMediaRecorder.resolvedMimeType = ''
        MockMediaRecorder.instances = []
        downloadedBlobs = []
        clickedAnchors = []
        urlApi = {
            createObjectURL: vi.fn(blob => {
                downloadedBlobs.push(blob)
                return 'blob:snapkeep-recording'
            }),
            revokeObjectURL: vi.fn()
        }

        vi.stubGlobal('MediaRecorder', MockMediaRecorder)
        vi.stubGlobal('URL', urlApi)
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
            clickedAnchors.push({ href: this.href, download: this.download })
        })
    })

    afterEach(() => {
        cleanup()
        delete navigator.mediaDevices
        vi.useRealTimers()
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })

    it('starts in the idle state and downloads the accumulated chunks once after stop', async () => {
        vi.useFakeTimers()
        const { result } = renderHook(() => useScreenRecording())
        expect(result.current.recording).toBe(false)

        await beginRecording(result)
        expect(result.current.recording).toBe(true)
        expect(getDisplayMedia).toHaveBeenCalledWith({
            video: { frameRate: { ideal: 60, max: 60 } },
            audio: true,
            systemAudio: 'include'
        })

        const recorder = MockMediaRecorder.instances[0]
        expect(recorder.options).toEqual({
            mimeType: MIME_TYPES[0],
            videoBitsPerSecond: 4_976_640,
            audioBitsPerSecond: 256_000
        })
        expect(activeCapture.videoTrack.addEventListener).toHaveBeenCalledWith(
            'ended',
            expect.any(Function)
        )

        act(() => result.current.toggleRecording())
        expect(recorder.state).toBe('inactive')
        expect(activeCapture.videoTrack.removeEventListener).toHaveBeenCalledWith(
            'ended',
            expect.any(Function)
        )
        expect(activeCapture.videoTrack.stop).not.toHaveBeenCalled()

        act(() => {
            recorder.emit('dataavailable', { data: new Blob([]) })
            emitData(recorder, 'first')
            emitData(recorder, 'second')
            recorder.emit('stop')
        })

        expect(downloadedBlobs).toHaveLength(1)
        expect(downloadedBlobs[0].size).toBe('first'.length + 'second'.length)
        expect(downloadedBlobs[0].type).toBe(MIME_TYPES[0])
        expect(clickedAnchors).toEqual([{
            href: 'blob:snapkeep-recording',
            download: 'snapkeep-record-01012026-123456.webm'
        }])
        expect(activeCapture.videoTrack.stop).toHaveBeenCalledOnce()
        expect(activeCapture.audioTrack.stop).toHaveBeenCalledOnce()

        await act(async () => {
            await vi.advanceTimersByTimeAsync(1000)
        })
        expect(urlApi.revokeObjectURL).toHaveBeenCalledWith('blob:snapkeep-recording')
    })

    it.each([
        [new Set([MIME_TYPES[1]]), MIME_TYPES[1]],
        [new Set([MIME_TYPES[2]]), MIME_TYPES[2]]
    ])('selects the first supported codec from the configured priority', async (supported, expectedMimeType) => {
        MockMediaRecorder.supportedMimeTypes = supported
        const { result, unmount } = renderHook(() => useScreenRecording())

        await beginRecording(result)

        expect(MockMediaRecorder.instances[0].options.mimeType).toBe(expectedMimeType)
        unmount()
    })

    it('uses the resolution and frame-rate defaults when track settings are zero', async () => {
        activeCapture = createStream({ settings: { width: 0, height: 0, frameRate: 0 } })
        getDisplayMedia.mockResolvedValue(activeCapture.stream)
        const { result, unmount } = renderHook(() => useScreenRecording())

        await beginRecording(result)

        expect(MockMediaRecorder.instances[0].options.videoBitsPerSecond).toBe(22_394_880)
        unmount()
    })

    it('clamps the adaptive video bitrate to its minimum and maximum', async () => {
        activeCapture = createStream({ settings: { width: 1, height: 1, frameRate: 1 } })
        getDisplayMedia.mockResolvedValue(activeCapture.stream)
        const { result, unmount } = renderHook(() => useScreenRecording())

        await beginRecording(result)
        expect(MockMediaRecorder.instances[0].options.videoBitsPerSecond).toBe(1_000_000)
        unmount()

        activeCapture = createStream({ settings: { width: 7680, height: 4320, frameRate: 120 } })
        getDisplayMedia.mockResolvedValue(activeCapture.stream)
        const secondHook = renderHook(() => useScreenRecording())
        await beginRecording(secondHook.result)

        expect(MockMediaRecorder.instances[1].options.videoBitsPerSecond).toBe(100_000_000)
        secondHook.unmount()
    })

    it('falls back to the recorder MIME type, then to WebM when no codec is reported', async () => {
        MockMediaRecorder.supportedMimeTypes = new Set()
        MockMediaRecorder.resolvedMimeType = 'video/webm;codecs=vp8,opus'
        const { result } = renderHook(() => useScreenRecording())

        await beginRecording(result)
        expect(MockMediaRecorder.instances[0].options).not.toHaveProperty('mimeType')
        emitData(MockMediaRecorder.instances[0], 'recorder mime')
        act(() => MockMediaRecorder.instances[0].emit('stop'))

        expect(downloadedBlobs[0].type).toBe('video/webm;codecs=vp8,opus')

        MockMediaRecorder.resolvedMimeType = ''
        const secondHook = renderHook(() => useScreenRecording())
        await beginRecording(secondHook.result)
        emitData(MockMediaRecorder.instances[1], 'webm fallback')
        act(() => MockMediaRecorder.instances[1].emit('stop'))

        expect(downloadedBlobs[1].type).toBe('video/webm')
        secondHook.unmount()
    })

    it('reports unsupported display capture and restores the idle state', async () => {
        Object.defineProperty(navigator, 'mediaDevices', {
            configurable: true,
            value: undefined
        })
        const { result } = renderHook(() => useScreenRecording())

        await beginRecording(result)

        expect(result.current.recording).toBe(false)
        expect(result.current.error).toBe('Screen capture is not supported by this browser.')
    })

    it('reports capture permission errors without retaining a stream', async () => {
        getDisplayMedia.mockRejectedValue(new Error('Permission denied'))
        const { result } = renderHook(() => useScreenRecording())

        await beginRecording(result)

        expect(result.current.error).toBe('Unable to start screen recording: Permission denied')
        expect(result.current.recording).toBe(false)
        expect(MockMediaRecorder.instances).toHaveLength(0)
    })

    it('releases a stream that resolves after the recording effect was cancelled', async () => {
        let resolveCapture
        getDisplayMedia.mockReturnValue(new Promise(resolve => {
            resolveCapture = resolve
        }))
        const { result } = renderHook(() => useScreenRecording())

        act(() => result.current.toggleRecording())
        act(() => result.current.toggleRecording())
        await act(async () => {
            resolveCapture(activeCapture.stream)
            await Promise.resolve()
        })

        expect(activeCapture.videoTrack.stop).toHaveBeenCalledOnce()
        expect(activeCapture.audioTrack.stop).toHaveBeenCalledOnce()
        expect(MockMediaRecorder.instances).toHaveLength(0)
    })

    it('reports a capture without a video track and releases its tracks', async () => {
        activeCapture = createStream({ videoTracks: [] })
        getDisplayMedia.mockResolvedValue(activeCapture.stream)
        const { result } = renderHook(() => useScreenRecording())

        await beginRecording(result)

        expect(result.current.error).toContain('does not provide a video track')
        expect(activeCapture.videoTrack.stop).toHaveBeenCalledOnce()
        expect(activeCapture.audioTrack.stop).toHaveBeenCalledOnce()
    })

    it('cleans up the stream and reports a MediaRecorder construction error', async () => {
        MockMediaRecorder.constructorError = new Error('Unsupported recorder options')
        const { result } = renderHook(() => useScreenRecording())

        await beginRecording(result)

        expect(result.current.error).toBe('Unable to start screen recording: Unsupported recorder options')
        expect(activeCapture.videoTrack.stop).toHaveBeenCalledOnce()
        expect(MockMediaRecorder.instances).toHaveLength(0)
    })

    it('cleans up a session if MediaRecorder.start throws', async () => {
        MockMediaRecorder.startError = new Error('Start failed')
        const { result } = renderHook(() => useScreenRecording())

        await beginRecording(result)

        expect(result.current.error).toBe('Unable to start screen recording: Start failed')
        expect(activeCapture.videoTrack.removeEventListener).toHaveBeenCalledWith(
            'ended',
            expect.any(Function)
        )
        expect(activeCapture.videoTrack.stop).toHaveBeenCalledOnce()
        expect(result.current.recording).toBe(false)
    })

    it('keeps waiting for stop if start throws after the recorder became active', async () => {
        vi.useFakeTimers()
        MockMediaRecorder.startAfterStateError = new Error('Start interrupted')
        const { result } = renderHook(() => useScreenRecording())

        await beginRecording(result)

        expect(result.current.error).toBe('Unable to start screen recording: Start interrupted')
        expect(result.current.recording).toBe(false)
        expect(activeCapture.videoTrack.stop).not.toHaveBeenCalled()

        await act(async () => {
            await vi.advanceTimersByTimeAsync(5000)
        })
        expect(activeCapture.videoTrack.stop).toHaveBeenCalledOnce()
    })

    it('reports stop errors and finalizes the active session', async () => {
        const { result } = renderHook(() => useScreenRecording())
        await beginRecording(result)
        MockMediaRecorder.stopError = new Error('Stop failed')

        act(() => result.current.toggleRecording())

        expect(result.current.error).toBe('Unable to stop screen recording: Stop failed')
        expect(activeCapture.videoTrack.stop).toHaveBeenCalledOnce()
        expect(activeCapture.audioTrack.stop).toHaveBeenCalledOnce()
    })

    it('downloads accumulated chunks from the fallback and ignores a late stop event', async () => {
        vi.useFakeTimers()
        const { result } = renderHook(() => useScreenRecording())
        await beginRecording(result)
        const recorder = MockMediaRecorder.instances[0]
        emitData(recorder, 'partial recording')

        act(() => result.current.toggleRecording())
        await act(async () => {
            await vi.advanceTimersByTimeAsync(5000)
        })

        expect(downloadedBlobs).toHaveLength(1)
        expect(activeCapture.videoTrack.stop).toHaveBeenCalledOnce()
        expect(result.current.recording).toBe(false)

        act(() => recorder.emit('stop'))
        expect(downloadedBlobs).toHaveLength(1)
    })

    it('releases tracks on fallback without downloading when there are no chunks', async () => {
        vi.useFakeTimers()
        const { result } = renderHook(() => useScreenRecording())
        await beginRecording(result)

        act(() => result.current.toggleRecording())
        await act(async () => {
            await vi.advanceTimersByTimeAsync(5000)
        })

        expect(urlApi.createObjectURL).not.toHaveBeenCalled()
        expect(activeCapture.videoTrack.stop).toHaveBeenCalledOnce()
    })

    it('schedules the fallback when the recorder is inactive after a successful start', async () => {
        vi.useFakeTimers()
        MockMediaRecorder.keepInactiveOnStart = true
        const { result } = renderHook(() => useScreenRecording())
        await beginRecording(result)

        const recorder = MockMediaRecorder.instances[0]
        expect(recorder.state).toBe('inactive')
        act(() => result.current.toggleRecording())

        await act(async () => {
            await vi.advanceTimersByTimeAsync(5000)
        })
        expect(activeCapture.videoTrack.stop).toHaveBeenCalledOnce()
    })

    it('clears the fallback when the stop event arrives and does not download twice', async () => {
        vi.useFakeTimers()
        const { result } = renderHook(() => useScreenRecording())
        await beginRecording(result)
        const recorder = MockMediaRecorder.instances[0]
        emitData(recorder, 'complete')

        act(() => result.current.toggleRecording())
        act(() => recorder.emit('stop'))
        await act(async () => {
            await vi.advanceTimersByTimeAsync(5000)
        })

        expect(downloadedBlobs).toHaveLength(1)
        expect(activeCapture.videoTrack.stop).toHaveBeenCalledOnce()
    })

    it('stops and downloads normally when the capture track ends', async () => {
        const { result } = renderHook(() => useScreenRecording())
        await beginRecording(result)
        const recorder = MockMediaRecorder.instances[0]

        act(() => activeCapture.videoTrack.emit('ended'))
        expect(result.current.recording).toBe(false)
        expect(recorder.state).toBe('inactive')

        emitData(recorder, 'track ended')
        act(() => recorder.emit('stop'))

        expect(downloadedBlobs).toHaveLength(1)
        expect(activeCapture.videoTrack.stop).toHaveBeenCalledOnce()
    })

    it('finalizes a recorder stop event that arrives without a button press', async () => {
        const { result } = renderHook(() => useScreenRecording())
        await beginRecording(result)
        const recorder = MockMediaRecorder.instances[0]
        emitData(recorder, 'spontaneous stop')

        act(() => recorder.emit('stop'))

        expect(downloadedBlobs).toHaveLength(1)
        expect(result.current.recording).toBe(false)
        expect(activeCapture.videoTrack.stop).toHaveBeenCalledOnce()
    })

    it('surfaces download failures but still releases the session', async () => {
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
            throw new Error('Download blocked')
        })
        const { result } = renderHook(() => useScreenRecording())
        await beginRecording(result)
        const recorder = MockMediaRecorder.instances[0]
        emitData(recorder, 'download error')

        act(() => recorder.emit('stop'))

        expect(result.current.error).toBe('Unable to download screen recording: Download blocked')
        expect(activeCapture.videoTrack.stop).toHaveBeenCalledOnce()
        expect(urlApi.revokeObjectURL).not.toHaveBeenCalled()
    })

    it('does not finalize twice if unmount occurs during the download click', async () => {
        const hook = renderHook(() => useScreenRecording())
        await beginRecording(hook.result)
        const recorder = MockMediaRecorder.instances[0]
        emitData(recorder, 'reentrant finalization')
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
            hook.unmount()
        })

        act(() => recorder.emit('stop'))

        expect(urlApi.createObjectURL).toHaveBeenCalledOnce()
        expect(activeCapture.videoTrack.stop).toHaveBeenCalledOnce()
    })

    it('releases an active session on unmount without downloading', async () => {
        vi.useFakeTimers()
        const { result, unmount } = renderHook(() => useScreenRecording())
        await beginRecording(result)

        unmount()
        await act(async () => {
            await vi.advanceTimersByTimeAsync(5000)
        })

        expect(activeCapture.videoTrack.stop).toHaveBeenCalledOnce()
        expect(activeCapture.audioTrack.stop).toHaveBeenCalledOnce()
        expect(downloadedBlobs).toHaveLength(0)
    })

    it('clears a pending fallback on unmount and discards late recorder events', async () => {
        vi.useFakeTimers()
        const { result, unmount } = renderHook(() => useScreenRecording())
        await beginRecording(result)
        const recorder = MockMediaRecorder.instances[0]
        emitData(recorder, 'pending stop')
        act(() => result.current.toggleRecording())

        unmount()
        await act(async () => {
            await vi.advanceTimersByTimeAsync(5000)
        })
        act(() => recorder.emit('stop'))

        expect(downloadedBlobs).toHaveLength(0)
        expect(activeCapture.videoTrack.stop).toHaveBeenCalledOnce()
    })
})
