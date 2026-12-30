/**
 * Concept 4 — Architectural Shield + Stack geometric brand mark for Elimstac.
 * Cleanly renders on both Soft Ivory (#FAF8F3) and Midnight Black (#08090B) surfaces.
 */
export function ElimstacMark({ className = "w-8 h-9" }: { className?: string }) {
  return (
    <svg
      viewBox="1.5 1 33 36.8"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M3 4C3 2.89543 3.89543 2 5 2H31C32.1046 2 33 2.89543 33 4V24.2C33 26.5 31.8 28.6 29.8 29.8L19.1 36.4C18.4 36.8 17.6 36.8 16.9 36.4L6.2 29.8C4.2 28.6 3 26.5 3 24.2V4Z"
        className="fill-[#08090B] dark:fill-[#161920] stroke-transparent dark:stroke-[#363A45]"
        strokeWidth="1.5"
      />
      <rect x="10" y="9" width="16" height="4" rx="1.2" fill="#CDF22B" />
      <rect x="10" y="15.5" width="12.5" height="4" rx="1.2" fill="#FAF8F3" />
      <rect x="10" y="22" width="16" height="4" rx="1.2" fill="#FAF8F3" />
    </svg>
  );
}
