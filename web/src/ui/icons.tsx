import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 22, children, ...rest }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      {children}
    </svg>
  );
}

export const IconTonight = (p: P) => (
  <Svg {...p}><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" /><path d="M17 3v3M15.5 4.5h3" /></Svg>
);
export const IconOutlook = (p: P) => (
  <Svg {...p}><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></Svg>
);
export const IconGlobe = (p: P) => (
  <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.6 3.6 5.4 3.6 8.5s-1.1 5.9-3.6 8.5c-2.5-2.6-3.6-5.4-3.6-8.5S9.5 6.1 12 3.5Z" /></Svg>
);
export const IconPlaces = (p: P) => (
  <Svg {...p}><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" /><circle cx="12" cy="10" r="2.3" /></Svg>
);
export const IconChevron = (p: P) => (
  <Svg {...p}><path d="m7 10 5 5 5-5" /></Svg>
);
export const IconEye = (p: P) => (
  <Svg {...p}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.8" /></Svg>
);
export const IconActivity = (p: P) => (
  <Svg {...p}><path d="M3 17c3-1 4-9 6-9s2 7 4 7 3-10 5-10 2 6 3 7" /></Svg>
);
export const IconCloud = (p: P) => (
  <Svg {...p}><path d="M7 18.5h10a4 4 0 0 0 .6-7.96A5.5 5.5 0 0 0 7 10a4.25 4.25 0 0 0 0 8.5Z" /></Svg>
);
export const IconMoon = (p: P) => (
  <Svg {...p}><path d="M19 14.5A7.5 7.5 0 1 1 9.5 5a6 6 0 0 0 9.5 9.5Z" /></Svg>
);
export const IconWind = (p: P) => (
  <Svg {...p}><path d="M3 8h11a2.5 2.5 0 1 0-2.5-2.5M3 12h16a2.5 2.5 0 1 1-2.5 2.5M3 16h8" /></Svg>
);
export const IconRefresh = (p: P) => (
  <Svg {...p}><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4.5h-4.5" /></Svg>
);
export const IconPlus = (p: P) => (
  <Svg {...p}><path d="M12 5v14M5 12h14" /></Svg>
);
export const IconClose = (p: P) => (
  <Svg {...p}><path d="M6 6l12 12M18 6 6 18" /></Svg>
);
export const IconLocate = (p: P) => (
  <Svg {...p}><circle cx="12" cy="12" r="3" /><circle cx="12" cy="12" r="7.5" /><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22" /></Svg>
);
export const IconArrow = ({ angle = 0, ...p }: P & { angle?: number }) => (
  <Svg {...p} style={{ transform: `rotate(${angle}deg)` }}><path d="M12 5v14M6 13l6 6 6-6" /></Svg>
);
