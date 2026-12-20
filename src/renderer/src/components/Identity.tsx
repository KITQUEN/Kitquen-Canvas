import { useState } from 'react'
import { KitquenMark } from './icons'

export function Identity() {
  const [unavailable, setUnavailable] = useState(false)

  return (
    <section className="settings-section">
      <h2>Account</h2>
      <div className="panel">
        <div className="row wrap">
          <KitquenMark size={30} />
          <div style={{ flex: 1 }}>
            <strong>KITQUEN ID</strong>
            <div className="muted" style={{ marginTop: 4 }}>
              All Canvas features are free. Projects stay local.
            </div>
          </div>
          <button type="button" className="btn" onClick={() => setUnavailable(true)}>
            Sign in
          </button>
        </div>
        {unavailable && <div className="banner red" role="alert">Sign-in failed. KITQUEN ID is unavailable in this version.</div>}
      </div>
    </section>
  )
}
