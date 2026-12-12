import Link from "next/link";

// The mark: a plate seen from above, with one stained colony.
export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="10.5" fill="#fff" stroke="var(--ink)" strokeWidth="1.5" />
      <circle cx="12" cy="12" r="7.5" fill="var(--agar-soft)" />
      <circle cx="14.2" cy="10" r="2.6" fill="var(--violet)" />
      <circle cx="9.4" cy="14.2" r="1.3" fill="var(--agar)" />
    </svg>
  );
}

export function Brand({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="brand">
      <Mark />
      <b>OpenPersona</b>
      <span className="label" style={{ color: "var(--violet)" }}>Lab</span>
    </Link>
  );
}
