/** A page with its tabs tucked behind it, the way the side works. */
export const Logo = () => (
  <span className="logo">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="var(--coral)" d="M0 4h8v4.5H0z" /><path fill="var(--amber)" d="M2 10h6v4.5H2z" /><path fill="var(--rose)" d="M0 16h8v4.5H0z" />
      <rect x="6.5" y="1.5" width="17" height="21" rx="3" fill="var(--paper)" stroke="var(--surface-0)" strokeWidth="1.5" />
    </svg>
    tabless
  </span>
);
