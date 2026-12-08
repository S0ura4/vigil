/** Shown immediately on any navigation (e.g. right after signing in) while the page renders on the server. */
export default function Loading() {
  return (
    <div className="page-loading" aria-busy="true" aria-label="Loading">
      <div className="skel-line" style={{ width: 180, height: 22 }} />
      <div className="skel-line" style={{ width: 260, height: 12, marginTop: 10 }} />
      <div className="skel-grid">{Array.from({ length: 4 }, (_, i) => <div key={i} className="card skel-card" />)}</div>
    </div>
  );
}
