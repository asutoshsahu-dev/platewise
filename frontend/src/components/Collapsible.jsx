/**
 * Smooth CSS grid-row accordion (grid-rows-[0fr] -> grid-rows-[1fr]) with GPU opacity fade.
 */
export function Collapsible({ open, children, className = '', innerClassName = '' }) {
  return (
    <div
      className={`pw-accordion ${className}`}
      data-open={open ? 'true' : 'false'}
      aria-hidden={!open}
      inert={!open ? true : undefined}
    >
      <div className={`pw-accordion-inner ${innerClassName}`}>{children}</div>
    </div>
  );
}
