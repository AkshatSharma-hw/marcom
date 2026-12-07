/**
 * The mark beside a required field's label.
 *
 * It sits next to the label rather than inside it, so the label's own text,
 * which is the field's accessible name, stays exactly the word it was. The
 * input says it is required to assistive tech through `aria-required`.
 */
export function RequiredMark() {
  return (
    <span className="text-sm leading-none text-destructive" aria-hidden="true">
      *
    </span>
  );
}
