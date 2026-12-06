/** Line icons for the bottom tabs. Decorative: the tab label next to each one is what screen readers announce. */
const base = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

export const SteeringIcon = () => (
  <svg {...base}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.2" /><path d="M3.5 10.5c3-1 5.8-1.2 8.5-1.2s5.5.2 8.5 1.2M10 13.8 6.5 20M14 13.8l3.5 6.2" /></svg>
);
export const ClockIcon = () => (
  <svg {...base}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.2 2" /></svg>
);
export const CarIcon = () => (
  <svg {...base}><path d="M4 16v-3.5l1.8-4.6A2 2 0 0 1 7.7 6.6h8.6a2 2 0 0 1 1.9 1.3l1.8 4.6V16" /><path d="M3 16h18v2.2a.8.8 0 0 1-.8.8H18.8a.8.8 0 0 1-.8-.8V16M6 16v2.2a.8.8 0 0 1-.8.8H3.8a.8.8 0 0 1-.8-.8" /><path d="M4.5 12.5h15" /><circle cx="7.5" cy="14.3" r=".6" /><circle cx="16.5" cy="14.3" r=".6" /></svg>
);
export const RoadIcon = () => (
  <svg {...base}><path d="M8 3 4 21M16 3l4 18M12 4v2.5M12 10.5v3M12 17.5V20" /></svg>
);
export const WalletIcon = () => (
  <svg {...base}><rect x="3" y="6" width="18" height="13" rx="2.5" /><path d="M3 10h18M16.5 14.5h1" /><path d="M6 6l9.5-2.6a1.5 1.5 0 0 1 1.9 1V6" /></svg>
);
