// Three dots in a travelling wave: the shared "activity in progress" mark for
// a pending model reply, a running tool call and the collapsed activity
// summary. Purely decorative; the surrounding text carries the meaning.
// Reduced motion keeps the opacity wave and drops the float (see chat.css).

export function RippleDots(props: { class?: string }) {
  return (
    <span class={`ripple-dots ${props.class ?? ""}`.trim()} aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}
