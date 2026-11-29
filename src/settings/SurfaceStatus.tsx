// Readiness chip shared by the optional model settings pages. The label comes
// from the page (ready / needs setup / disabled / off); only the visual tone
// is decided here.

export function SurfaceStatus(props: { ready: boolean; label: string }) {
  return (
    <span classList={{ "surface-status": true, ready: props.ready, off: !props.ready }}>
      {props.label}
    </span>
  );
}
