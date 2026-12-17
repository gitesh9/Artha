/** The app's logo and name, so every screen shows the same mark as the browser tab. */
export function Brand() {
  return (
    <span className="inline-flex items-center gap-3">
      <img src="/icon.svg" alt="" width="36" height="36" className="h-9 w-9" />
      <span>
        Artha<span className="text-primary">.</span>
      </span>
    </span>
  );
}
