import { useEffect, useRef, useState } from 'react'
import getDateTime from '../functions/getDateTime'

const STOP_EVENT_FALLBACK_DELAY = 5000

/**
 * @typedef {object} RecordingSession
 * @property {MediaStream} stream Display capture stream owned by this session.
 * @property {MediaRecorder} recorder Recorder attached to the display stream.
 * @property {MediaStreamTrack} videoTrack Video track whose end stops recording.
 * @property {(() => void) | null} onTrackEnded Listener attached to the video track.
 * @property {boolean} started Whether `MediaRecorder.start()` completed successfully.
 * @property {boolean} stopped Whether this session has entered its stop flow.
 * @property {boolean} stopEventReceived Whether the recorder emitted its final event.
 * @property {boolean} tracksStopped Whether all session tracks have been released.
 * @property {number | null} stopFallbackId Timer that releases tracks if `stop` never arrives.
 */

/**
 * Stops all capture tracks so Chrome releases the selected display and audio.
 *
 * @param {MediaStream} stream The display stream whose tracks should be released.
 */
function stopStreamTracks(stream) {
    stream.getTracks().forEach(track => track.stop())
}

/**
 * Combines captured fragments into one downloadable WebM recording.
 *
 * @param {Blob[]} chunks Non-empty fragments emitted by MediaRecorder.
 * @param {string} mimeType MIME type used to create the final Blob.
 */
function downloadRecording(chunks, mimeType) {
    const blob = new Blob(chunks, { type: mimeType })
    if (!blob.size) return

    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `snapkeep-record-${getDateTime()}.webm`
    anchor.click()
    setTimeout(URL.revokeObjectURL, 1000, url)
}

/**
 * Owns screen capture state and the MediaRecorder lifecycle for the Side Panel.
 *
 * The effect also handles unmounts: a pending capture request is cancelled safely,
 * while an active recording is stopped and its tracks are released.
 *
 * @returns {{ recording: boolean, error: string, toggleRecording: () => void }}
 *   The current recording state, any user-facing error, and the toggle action.
 */
export default function useScreenRecording() {
    const [recording, setRecording] = useState(false)
    const [error, setError] = useState('')
    const sessionRef = useRef(null)

    /**
     * Request the inactive state only once, even if stop/error events overlap.
     */
    function finishRecording() {
        setRecording(current => current ? false : current)
    }

    useEffect(() => {
        let cancelled = false
        let session = null

        /**
         * Release tracks idempotently and clear the active-session reference.
         *
         * @param {RecordingSession} activeSession Session whose tracks are released.
         */
        function releaseTracks(activeSession) {
            if (activeSession.stopFallbackId !== null) {
                clearTimeout(activeSession.stopFallbackId)
                activeSession.stopFallbackId = null
            }
            if (activeSession.tracksStopped) return

            activeSession.tracksStopped = true
            stopStreamTracks(activeSession.stream)
            if (sessionRef.current === activeSession) sessionRef.current = null
        }

        /**
         * Release tracks if the recorder's final event never arrives.
         *
         * @param {RecordingSession} activeSession Session awaiting its `stop` event.
         */
        function scheduleStopFallback(activeSession) {
            if (
                activeSession.stopFallbackId !== null ||
                activeSession.stopEventReceived ||
                activeSession.tracksStopped
            ) {
                return
            }

            activeSession.stopFallbackId = setTimeout(() => {
                activeSession.stopFallbackId = null
                if (!activeSession.stopEventReceived) releaseTracks(activeSession)
            }, STOP_EVENT_FALLBACK_DELAY)
        }

        /**
         * Stops one recorder session and detaches its display-track listener.
         *
         * Running sessions keep their tracks until the recorder's `stop` event,
         * allowing its final `dataavailable` fragment to be delivered first.
         *
         * @param {RecordingSession | null} activeSession The session to stop.
         */
        function stopRecording(activeSession) {
            if (!activeSession) return
            if (activeSession.stopped) {
                if (
                    activeSession.recorder.state === 'inactive' &&
                    !activeSession.stopEventReceived
                ) {
                    scheduleStopFallback(activeSession)
                }
                return
            }

            activeSession.stopped = true
            if (activeSession.onTrackEnded) {
                activeSession.videoTrack.removeEventListener('ended', activeSession.onTrackEnded)
            }

            if (activeSession.recorder.state === 'inactive') {
                // A started recorder may be inactive while its queued `stop` event is pending.
                if (!activeSession.started || activeSession.stopEventReceived) {
                    releaseTracks(activeSession)
                } else {
                    scheduleStopFallback(activeSession)
                }
                return
            }

            try {
                activeSession.recorder.stop()
                scheduleStopFallback(activeSession)
            } catch (stopError) {
                setError(`Unable to stop screen recording: ${stopError.message}`)
                releaseTracks(activeSession)
            }
        }

        /**
         * Requests display access, configures the recorder, and starts capture.
         */
        async function startRecording() {
            if (!navigator.mediaDevices?.getDisplayMedia) {
                setError('Screen capture is not supported by this browser.')
                finishRecording()
                return
            }

            let stream = null
            try {
                stream = await navigator.mediaDevices.getDisplayMedia({
                    video: {
                        frameRate: { ideal: 60, max: 60 }
                    },
                    audio: true,
                    systemAudio: 'include'
                })

                if (cancelled) {
                    stopStreamTracks(stream)
                    return
                }

                const videoTrack = stream.getVideoTracks()[0]
                if (!videoTrack) {
                    stopStreamTracks(stream)
                    stream = null
                    throw new Error('The selected capture does not provide a video track.')
                }

                const supportedTypes = [
                    'video/webm;codecs=vp9,opus',
                    'video/webm;codecs=vp8,opus',
                    'video/webm;codecs=h264,opus'
                ]
                const mimeType = supportedTypes.find(type => MediaRecorder.isTypeSupported(type))
                const settings = videoTrack.getSettings()
                const width = settings.width || 1920
                const height = settings.height || 1080
                const frameRate = settings.frameRate || 60
                // Scale bitrate with capture workload, then bound it for encoder compatibility.
                const pixelsPerSecond = width * height * frameRate
                const adaptiveBitrate = Math.round(pixelsPerSecond * 0.18)
                const videoBitsPerSecond = Math.min(100_000_000, Math.max(1_000_000, adaptiveBitrate))
                const options = {
                    videoBitsPerSecond,
                    audioBitsPerSecond: 256_000
                }

                if (mimeType) options.mimeType = mimeType

                const recorder = new MediaRecorder(stream, options)
                const chunks = []
                session = {
                    stream,
                    recorder,
                    videoTrack,
                    onTrackEnded: null,
                    started: false,
                    stopped: false,
                    stopEventReceived: false,
                    tracksStopped: false,
                    stopFallbackId: null
                }
                sessionRef.current = session

                // Keep every non-empty fragment so the stop event can save one complete file.
                recorder.addEventListener('dataavailable', event => {
                    if (event.data.size > 0) chunks.push(event.data)
                })
                recorder.addEventListener('stop', () => {
                    session.stopEventReceived = true
                    session.stopped = true
                    if (session.stopFallbackId !== null) {
                        clearTimeout(session.stopFallbackId)
                        session.stopFallbackId = null
                    }
                    if (session.onTrackEnded) {
                        videoTrack.removeEventListener('ended', session.onTrackEnded)
                    }

                    try {
                        downloadRecording(chunks, mimeType || recorder.mimeType || 'video/webm')
                    } finally {
                        releaseTracks(session)
                        if (!cancelled) finishRecording()
                    }
                }, { once: true })

                session.onTrackEnded = () => {
                    stopRecording(session)
                    if (!cancelled) finishRecording()
                }
                videoTrack.addEventListener('ended', session.onTrackEnded)
                recorder.start()
                session.started = true
                setError('')
            } catch (startError) {
                if (!cancelled) {
                    setError(`Unable to start screen recording: ${startError.message}`)
                    if (session) {
                        stopRecording(session)
                    } else if (stream) {
                        stopStreamTracks(stream)
                    }
                    finishRecording()
                }
            }
        }

        if (recording) startRecording()

        return () => {
            cancelled = true
            stopRecording(session)
        }
    }, [recording])

    /**
     * Toggles capture; the effect performs the corresponding start or stop.
     */
    function toggleRecording() {
        setError('')
        setRecording(previous => !previous)
    }

    return { recording, error, toggleRecording }
}
