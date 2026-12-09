import { useEffect, useRef, useState } from 'react'
import getDateTime from '../functions/getDateTime'

const STOP_EVENT_FALLBACK_DELAY = 5000
const SUPPORTED_MIME_TYPES = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=h264,opus'
]

/**
 * @typedef {object} RecordingSession
 * @property {MediaStream} stream Display capture stream owned by this session.
 * @property {MediaRecorder} recorder Recorder attached to the display stream.
 * @property {MediaStreamTrack} videoTrack Video track whose end stops recording.
 * @property {(() => void) | null} onTrackEnded Listener attached to the video track.
 * @property {Blob[]} chunks Non-empty fragments accumulated for this recording.
 * @property {string | undefined} mimeType MIME type selected before recorder startup.
 * @property {boolean} started Whether `MediaRecorder.start()` completed successfully.
 * @property {boolean} stopped Whether this session has entered its stop flow.
 * @property {boolean} stopEventReceived Whether the recorder emitted its final event.
 * @property {boolean} finalized Whether this session has already been finalized.
 * @property {boolean} tracksStopped Whether all session tracks have been released.
 * @property {number | null} stopFallbackId Timer that releases tracks if `stop` never arrives.
 */

/**
 * @typedef {object} RecordingContext
 * @property {() => boolean} isCancelled Whether this effect instance has been cleaned up.
 * @property {import('react').MutableRefObject<RecordingSession | null>} sessionRef Active session reference.
 * @property {(message: string) => void} setError Updates the visible error message.
 * @property {import('react').Dispatch<import('react').SetStateAction<boolean>>} setRecording Updates UI state.
 */

/**
 * Stops all capture tracks so Chrome releases the selected display and audio.
 *
 * @param {MediaStream | null} stream Stream whose tracks should be released.
 */
function stopStreamTracks(stream) {
    stream?.getTracks().forEach(track => track.stop())
}

/**
 * Combines captured fragments into one downloadable WebM recording.
 *
 * @param {Blob[]} chunks Non-empty fragments emitted by MediaRecorder.
 * @param {string} mimeType MIME type used to create the final Blob.
 */
function downloadRecording(chunks, mimeType) {
    const blob = new Blob(chunks, { type: mimeType })

    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `snapkeep-record-${getDateTime()}.webm`
    try {
        anchor.click()
    } finally {
        setTimeout(URL.revokeObjectURL, 1000, url)
    }
}

/**
 * Builds codec and bitrate options from the selected display track.
 *
 * @param {MediaStreamTrack} videoTrack Selected video track.
 * @returns {{ options: MediaRecorderOptions, mimeType: string | undefined }} Recorder options and selected MIME type.
 */
function buildRecorderOptions(videoTrack) {
    const mimeType = SUPPORTED_MIME_TYPES.find(type => MediaRecorder.isTypeSupported(type))
    const settings = videoTrack.getSettings()
    const width = settings.width || 1920
    const height = settings.height || 1080
    const frameRate = settings.frameRate || 60
    const pixelsPerSecond = width * height * frameRate
    const adaptiveBitrate = Math.round(pixelsPerSecond * 0.18)
    const videoBitsPerSecond = Math.min(100_000_000, Math.max(1_000_000, adaptiveBitrate))
    const options = {
        videoBitsPerSecond,
        audioBitsPerSecond: 256_000
    }

    if (mimeType) options.mimeType = mimeType
    return { options, mimeType }
}

/**
 * Resolves the MIME type at finalization so recorder-populated values are honored.
 *
 * @param {RecordingSession} session Session whose final MIME type is needed.
 * @returns {string} The selected type, recorder type, or WebM fallback.
 */
function resolveMimeType(session) {
    return session.mimeType || session.recorder.mimeType || 'video/webm'
}

/**
 * Changes recording state to false without scheduling a redundant update.
 *
 * @param {RecordingContext} context State setters and cancellation state.
 */
function finishRecording(context) {
    if (!context.isCancelled()) {
        context.setRecording(false)
    }
}

/**
 * Cancels and clears the pending stop-event fallback.
 *
 * @param {RecordingSession | null} session Session whose timer should be cleared.
 */
function clearStopFallback(session) {
    if (session?.stopFallbackId != null) {
        clearTimeout(session.stopFallbackId)
        session.stopFallbackId = null
    }
}

/**
 * Detaches the video track listener and clears its stored reference.
 *
 * @param {RecordingSession | null} session Session whose listener is removed.
 */
function detachTrackEnded(session) {
    if (session?.onTrackEnded && session.videoTrack) {
        session.videoTrack.removeEventListener('ended', session.onTrackEnded)
        session.onTrackEnded = null
    }
}

/**
 * Releases session tracks once and clears the shared session reference.
 *
 * @param {RecordingSession} session Session whose tracks should be stopped.
 * @param {RecordingContext} context Session reference and React state context.
 */
function releaseTracks(session, context) {
    clearStopFallback(session)
    try {
        detachTrackEnded(session)
    } finally {
        if (!session.tracksStopped) {
            session.tracksStopped = true
            try {
                stopStreamTracks(session.stream)
            } finally {
                if (context.sessionRef.current === session) context.sessionRef.current = null
            }
        }
    }
}

/**
 * Finalizes a session once, even if a fallback and recorder event race.
 *
 * @param {RecordingSession | null} session Session to finalize.
 * @param {RecordingContext} context Session reference and React state context.
 * @param {{ shouldDownload?: boolean }} options Whether accumulated chunks should be downloaded.
 */
function finalizeSession(session, context, { shouldDownload = false } = {}) {
    if (!session) {
        finishRecording(context)
        return
    }
    if (session.finalized) return

    session.finalized = true
    session.stopped = true

    try {
        if (shouldDownload && session.chunks.length > 0) {
            downloadRecording(session.chunks, resolveMimeType(session))
        }
    } catch (downloadError) {
        context.setError(`Unable to download screen recording: ${downloadError.message}`)
    } finally {
        try {
            releaseTracks(session, context)
        } finally {
            finishRecording(context)
        }
    }
}

/**
 * Finalizes an active session without downloading when the hook unmounts.
 *
 * @param {RecordingContext['sessionRef']} sessionRef Reference to the active recording session.
 * @param {RecordingContext} context State context used to release the session.
 */
function finalizeUnmountedSession(sessionRef, context) {
    finalizeSession(sessionRef.current, context, { shouldDownload: false })
}

/**
 * Starts a bounded fallback for sessions whose recorder never emits `stop`.
 *
 * @param {RecordingSession} session Session awaiting the recorder event.
 * @param {RecordingContext} context Session reference and React state context.
 */
function scheduleStopFallback(session, context) {
    if (
        session.finalized ||
        session.stopFallbackId !== null ||
        session.stopEventReceived ||
        session.tracksStopped
    ) {
        return
    }

    session.stopFallbackId = setTimeout(() => {
        session.stopFallbackId = null
        if (!session.stopEventReceived && !session.finalized) {
            finalizeSession(session, context, { shouldDownload: session.chunks.length > 0 })
        }
    }, STOP_EVENT_FALLBACK_DELAY)
}

/**
 * Requests recorder shutdown and keeps tracks alive for the final data event.
 *
 * @param {RecordingSession | null} session Session to stop.
 * @param {RecordingContext} context Session reference, error setter, and state.
 */
function stopRecording(session, context) {
    if (!session || session.finalized) return
    if (session.stopped) {
        if (session.recorder.state === 'inactive' && !session.stopEventReceived) {
            scheduleStopFallback(session, context)
        }
        return
    }

    session.stopped = true
    try {
        detachTrackEnded(session)
        if (session.recorder.state === 'inactive') {
            if (!session.started) {
                finalizeSession(session, context)
            } else {
                scheduleStopFallback(session, context)
            }
            return
        }

        session.recorder.stop()
        scheduleStopFallback(session, context)
    } catch (stopError) {
        context.setError(`Unable to stop screen recording: ${stopError.message}`)
        finalizeSession(session, context)
    }
}

/**
 * Handles the recorder's final event: download first, then release the stream.
 *
 * @param {RecordingSession} session Session whose recorder finished.
 * @param {RecordingContext} context Session reference and React state context.
 */
function handleRecorderStop(session, context) {
    session.stopEventReceived = true
    if (session.finalized) return

    finalizeSession(session, context, { shouldDownload: session.chunks.length > 0 })
}

/**
 * Requests display access, configures MediaRecorder, and starts a session.
 *
 * @param {RecordingContext} context Per-effect cancellation and session context.
 * @param {(session: RecordingSession) => void} setSession Stores the created session for effect cleanup.
 * @returns {Promise<void>} Resolves after capture setup or its handled failure.
 */
async function startRecording(context, setSession) {
    if (!navigator.mediaDevices?.getDisplayMedia) {
        context.setError('Screen capture is not supported by this browser.')
        finishRecording(context)
        return
    }

    let stream = null
    let session = null

    try {
        stream = await navigator.mediaDevices.getDisplayMedia({
            video: {
                frameRate: { ideal: 60, max: 60 }
            },
            audio: true,
            systemAudio: 'include'
        })

        if (context.isCancelled()) {
            stopStreamTracks(stream)
            return
        }

        const videoTrack = stream.getVideoTracks()[0]
        if (!videoTrack) {
            stopStreamTracks(stream)
            stream = null
            throw new Error('The selected capture does not provide a video track.')
        }

        const { options, mimeType } = buildRecorderOptions(videoTrack)
        const recorder = new MediaRecorder(stream, options)
        session = {
            stream,
            recorder,
            videoTrack,
            onTrackEnded: null,
            chunks: [],
            mimeType,
            started: false,
            stopped: false,
            stopEventReceived: false,
            finalized: false,
            tracksStopped: false,
            stopFallbackId: null
        }
        setSession(session)
        context.sessionRef.current = session

        recorder.addEventListener('dataavailable', event => {
            if (event.data.size > 0) session.chunks.push(event.data)
        })
        recorder.addEventListener('stop', () => {
            handleRecorderStop(session, context)
        }, { once: true })

        session.onTrackEnded = () => {
            stopRecording(session, context)
            finishRecording(context)
        }
        videoTrack.addEventListener('ended', session.onTrackEnded)
        recorder.start()
        session.started = true
        context.setError('')
    } catch (startError) {
        if (!context.isCancelled()) {
            context.setError(`Unable to start screen recording: ${startError.message}`)
        }
        if (session) {
            stopRecording(session, context)
            if (!session.finalized) finishRecording(context)
        } else {
            if (stream) stopStreamTracks(stream)
            finishRecording(context)
        }
    }
}

/**
 * Owns screen capture state and the MediaRecorder lifecycle for the Side Panel.
 *
 * @returns {{ recording: boolean, error: string, toggleRecording: () => void }} UI state and the recording toggle.
 */
export default function useScreenRecording() {
    const [recording, setRecording] = useState(false)
    const [error, setError] = useState('')
    const sessionRef = useRef(null)

    // Keep actual unmount cleanup separate from recording changes, which must still download on STOP.
    useEffect(() => {
        const unmountContext = {
            isCancelled: () => true,
            sessionRef,
            setError,
            setRecording
        }

        return () => finalizeUnmountedSession(sessionRef, unmountContext)
    }, [])

    useEffect(() => {
        let cancelled = false
        let session = null
        const context = {
            isCancelled: () => cancelled,
            sessionRef,
            setError,
            setRecording
        }

        if (recording) {
            startRecording(context, activeSession => {
                session = activeSession
            })
        }

        return () => {
            cancelled = true
            stopRecording(session, context)
        }
    }, [recording])

    /**
     * Toggles capture; the effect starts or stops the associated session.
     */
    function toggleRecording() {
        setError('')
        setRecording(previous => !previous)
    }

    return { recording, error, toggleRecording }
}
