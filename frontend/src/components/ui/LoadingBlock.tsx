export function LoadingBlock({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <span className="loading__spinner" aria-hidden />
      <span>{label}</span>
    </div>
  );
}
