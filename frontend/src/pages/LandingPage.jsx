import { Link } from 'react-router-dom'

function LandingPage() {
  return (
    <main className="page">
      <nav className="nav">
        <Link className="brand" to="/">ReFound</Link>
        <span className="nav-note">Smart Campus Lost &amp; Found</span>
      </nav>

      <section className="hero">
        <p className="eyebrow">YOUR CAMPUS RECOVERY HUB</p>
        <h1>ReFound</h1>
        <p className="tagline">Lost something? Find your way back to it.</p>
        <p className="intro">
          A simple place for the campus community to report lost belongings
          and help return found items to their owners.
        </p>
        <div className="hero-actions">
          <Link className="btn btn-primary" to="/items">Browse items</Link>
          <Link className="btn btn-secondary" to="/login">Login</Link>
        </div>
      </section>
    </main>
  )
}

export default LandingPage
