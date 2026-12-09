import useScreenRecording from '../hooks/useScreenRecording'
import './RecordButton.css'

/**
 * Presents the recording toggle and reports any capture errors accessibly.
 *
 * @returns {JSX.Element} The recording button and an optional alert message.
 */
export default function RecordButton() {
    // The hook owns capture state; the component only selects the matching UI.
    const { recording, error, toggleRecording } = useScreenRecording()
    const type = recording ? "stop-button" : "record-button"

    return (
        <>
            <button className={type} onClick={toggleRecording}>
                {recording ? 'STOP' : 'RECORD'}
            </button>
            {error && <p className="record-error" role="alert">{error}</p>}
        </>
    )
}