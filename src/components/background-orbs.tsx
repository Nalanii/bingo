export function BackgroundOrbs() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div className="bg-accent/40 absolute -top-24 -left-24 h-72 w-72 rounded-full blur-3xl" />
      <div className="bg-secondary/30 absolute top-40 -right-24 h-72 w-72 rounded-full blur-3xl" />
    </div>
  );
}
