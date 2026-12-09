import RecordButton from './components/RecordButton'
import './App.css'

/**
 * Renders the brand, centered recording controls, and attribution in the Side Panel.
 *
 * @returns {JSX.Element} The SnapKeep Side Panel interface.
 */
function App() {
  return (
    <>
      {/* Keep the brand text and microphone mark in markup for accessibility. */}
      <header className="brand">
        <div className="brand-mark" aria-hidden="true">
          <span className="mic-stem" />
          <span className="mic-base" />
        </div>
        <h1>SnapKeep</h1>
      </header>
      {/* This main region occupies the central flexible row of the page layout. */}
      <main className="app-shell">
        <RecordButton />
      </main>
      {/* The attribution occupies the final row of the page layout. */}
      <footer className="brand-credit">@JuakyLc</footer>
    </>
  )
}

export default App
