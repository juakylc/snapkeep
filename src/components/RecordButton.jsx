import { useEffect, useRef, useState } from 'react'
import getDateTime from '../functions/getDateTime'
import "./RecordButton.css"

function stopTrack(track) {
    track.stop()
}

function stopStreamTracks(stream) {
    stream.getTracks().forEach(stopTrack)
}

function downloadChunk(event) {
    if (!event.data.size) return

    const url = URL.createObjectURL(event.data)
    const anchor = document.createElement("a")
    anchor.href = url
    anchor.download = "snapkeep-record-" + getDateTime() + ".webm"
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(URL.revokeObjectURL, 1000, url)
}

export default function RecordButton() {
    const [recording, setRecording] = useState()
    const mediaRef = useRef()
    const type = recording ? "stop-button" : "record-button"

    useEffect(() => {
        let cancelled = false

        function stopRecording() {
            if (!mediaRef.current) return

            const [displayMedia, mediaRecorder] = mediaRef.current
            if (mediaRecorder.state !== "inactive") {
                mediaRecorder.stop()
            }
            stopStreamTracks(displayMedia)
            mediaRef.current = null
        }

        async function startRecording() {
            if (!navigator.mediaDevices?.getDisplayMedia) {
                console.error("Screen capture is not supported by this browser")
                setRecording(false)
                return
            }

            try {
                const displayMedia = await navigator.mediaDevices.getDisplayMedia({
                    video: {
                        frameRate: { ideal: 60, max: 60 }
                    },
                    audio: true,
                    systemAudio: "include"
                })

                if (cancelled) {
                    stopStreamTracks(displayMedia)
                    return
                }

                const supportedTypes = [
                    "video/webm;codecs=vp9,opus",
                    "video/webm;codecs=vp8,opus",
                    "video/webm;codecs=h264,opus"
                ]
                const mimeType = supportedTypes.find(type => MediaRecorder.isTypeSupported(type))

                const videoTrack = displayMedia.getVideoTracks()[0]
                const { width = 1920, height = 1080, frameRate = 60 } = videoTrack?.getSettings() || {}
                const pixelCount = width * height
                const pixelsPerSecond = pixelCount * frameRate
                const adaptiveBitrate = Math.round(pixelsPerSecond * 0.18)
                const videoBitsPerSecond = Math.min(100_000_000, Math.max(25_000_000, adaptiveBitrate))

                const options = {
                    videoBitsPerSecond,
                    audioBitsPerSecond: 256_000
                }
                if (mimeType) options.mimeType = mimeType

                const mediaRecorder = new MediaRecorder(displayMedia, options)
                mediaRef.current = [displayMedia, mediaRecorder]

                mediaRecorder.addEventListener("dataavailable", downloadChunk)

                videoTrack.addEventListener("ended", () => {
                    if (mediaRecorder.state !== "inactive") {
                        mediaRecorder.stop()
                    }
                    stopStreamTracks(displayMedia)
                    mediaRef.current = null
                    setRecording(false)
                })

                mediaRecorder.start()
            } catch (error) {
                console.error("Unable to start screen recording", error)
                stopRecording()
                setRecording(false)
            }
        }

        if (recording) {
            startRecording()
        } else if (recording === false) {
            stopRecording()
        }

        return () => {
            cancelled = true
            stopRecording()
        }
    }, [recording])

    function record() {
        setRecording(previous => !previous)
    }

    return (
        <button className={type} onClick={record}>
            {recording ? "STOP" : "RECORD"}
        </button>
    )
}