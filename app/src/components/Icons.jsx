// Small line icons drawn to match the mock-up. Always decorative: the button carries the words.
const base = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true };

export const SearchIcon = (p) => (
  <svg width="20" height="20" viewBox="0 0 24 24" strokeWidth="2" {...base} {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-4-4" />
  </svg>
);
export const PlusIcon = (p) => (
  <svg width="18" height="18" viewBox="0 0 24 24" strokeWidth="2.4" {...base} {...p}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const CameraIcon = ({ size = 28, ...p }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth="1.6" {...base} {...p}>
    <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
    <circle cx="12" cy="13" r="3.5" />
  </svg>
);
export const BackIcon = (p) => (
  <svg width="20" height="20" viewBox="0 0 24 24" strokeWidth="2.2" {...base} {...p}>
    <path d="M15 5l-7 7 7 7" />
  </svg>
);
export const SunIcon = (p) => (
  <svg width="18" height="18" viewBox="0 0 24 24" strokeWidth="2" {...base} {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </svg>
);
export const ShareIcon = (p) => (
  <svg width="18" height="18" viewBox="0 0 24 24" strokeWidth="2" {...base} {...p}>
    <path d="M12 3v12M7 8l5-5 5 5M5 14v6h14v-6" />
  </svg>
);
export const BookIcon = (p) => (
  <svg width="18" height="18" viewBox="0 0 24 24" strokeWidth="1.8" {...base} {...p}>
    <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" />
    <path d="M4 19V5M8 7h7" />
  </svg>
);
