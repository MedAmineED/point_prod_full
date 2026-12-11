interface Props {
  /** Ring diameter in px. */
  size?: number;
  /** Text under the ring (page loads); the ring alone is enough inside a button. */
  label?: string;
  /** Centred in its container with the brand mark inside the ring: for whole pages and panels. */
  page?: boolean;
  className?: string;
}

// The one loading indicator of the app: a brand-gold arc that chases itself around a quiet track.
// Buttons use it bare (`<Loader size={16} />`), pages and panels use `page` with a label.
export function Loader({ size = 28, label, page, className }: Props) {
  const stroke = size <= 18 ? 2.4 : 2.8;
  return (
    <div className={`loader${page ? ' loader-page' : ''}${className ? ` ${className}` : ''}`} role="status" aria-live="polite" aria-label={label ?? 'Chargement'}>
      <span className="loader-ring" style={{ width: size, height: size }}>
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
          <circle className="loader-track" cx="12" cy="12" r="10" fill="none" strokeWidth={stroke} />
          <circle className="loader-arc" cx="12" cy="12" r="10" fill="none" strokeWidth={stroke} strokeLinecap="round" />
        </svg>
        {page && <img className="loader-mark" src="/brand/lbh-mark.png" alt="" width={Math.round(size * 0.5)} height={Math.round(size * 0.5)} />}
      </span>
      {label && <span className="loader-label">{label}</span>}
    </div>
  );
}

/** A full panel that is still loading: ring, label, same frame as the content it replaces. */
export function PanelLoader({ label = 'Chargement…' }: { label?: string }) {
  return (
    <section className="panel">
      <Loader page size={44} label={label} />
    </section>
  );
}
