import type { SVGProps } from 'react';

// One small line-icon set, drawn on a 20px grid at 1.7px stroke, so the rail, buttons and
// empty states share the same weight. Add a name here rather than pasting SVG into pages.
const PATHS = {
  dashboard: 'M3 3h6v8H3zM11 3h6v5h-6zM11 10h6v7h-6zM3 13h6v4H3z',
  layers: 'm10 3 7 3.5-7 3.5-7-3.5zM3 10l7 3.5 7-3.5M3 13.5 10 17l7-3.5',
  draft: 'M4 16h12M12.5 3.5l2 2L7 13H5v-2zM11 5l2 2',
  published: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM7 10l2 2 4-4',
  sales: 'M5 3h10v14l-2.5-1.5L10 17l-2.5-1.5L5 17zM8 7h4M8 10h4',
  runs: 'M16 10a6 6 0 0 1-10.4 4.1M4 10a6 6 0 0 1 10.4-4.1M14 3v3.5h-3.5M6 17v-3.5h3.5',
  manage: 'M3 6h8M14 6h3M3 14h3M9 14h8M11 4v4M6 12v4',
  users: 'M7 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 17a5 5 0 0 1 10 0M13.5 9a2.5 2.5 0 1 0 0-5M15 12a4 4 0 0 1 3 5',
  bell: 'M5 13V9a5 5 0 0 1 10 0v4l1.5 2h-13zM8.5 17a1.5 1.5 0 0 0 3 0',
  user: 'M10 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3.5 17.5a6.5 6.5 0 0 1 13 0',
  logout: 'M8 3H4v14h4M13 14l4-4-4-4M17 10H8',
  search: 'M9 14A5 5 0 1 0 9 4a5 5 0 0 0 0 10zM13 13l4 4',
  close: 'm5 5 10 10M15 5 5 15',
  plus: 'M10 4v12M4 10h12',
  chevron: 'm6 8 4 4 4-4',
  chevronLeft: 'm12 5-5 5 5 5',
  chevronRight: 'm8 5 5 5-5 5',
  sun: 'M10 13.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M4.3 15.7l1.4-1.4M14.3 5.7l1.4-1.4',
  moon: 'M16 12.5A7 7 0 0 1 7.5 4a7 7 0 1 0 8.5 8.5z',
  copy: 'M7 7h9v9H7zM4 13V4h9',
  external: 'M11 3h6v6M17 3l-8 8M14 11v6H3V6h6',
  warning: 'M10 3 18 17H2zM10 8v4M10 14.5v.5',
  info: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM10 9v5M10 6.5v.5',
  check: 'm4 10.5 4 4 8-9',
  trash: 'M4 6h12M8 6V4h4v2M6 6l1 11h6l1-11M8.5 9v5M11.5 9v5',
  edit: 'm12 4 4 4-8 8H4v-4zM10 6l4 4',
  restore: 'M4 10a6 6 0 1 1 1.8 4.3M4 6v4h4',
  filter: 'M3 5h14l-5.5 6v5l-3-1.5V11z',
  calendar: 'M4 5h12v12H4zM4 9h12M7 3v3M13 3v3',
  clock: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM10 6.5V10l2.5 2',
  link: 'M8.5 11.5a3 3 0 0 0 4.2 0l2.3-2.3a3 3 0 0 0-4.2-4.2L9.6 6.2M11.5 8.5a3 3 0 0 0-4.2 0L5 10.8a3 3 0 0 0 4.2 4.2l1.2-1.2',
  eye: 'M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5zM10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  eyeOff: 'M3 3l14 14M8.2 8.3A2.5 2.5 0 0 0 11.7 11.8M6 6.2C3.7 7.6 2 10 2 10s3 5 8 5c1.2 0 2.3-.3 3.3-.7M9 5.1c.3 0 .7-.1 1-.1 5 0 8 5 8 5s-.8 1.3-2.2 2.6',
  publish: 'M10 14V4M6 8l4-4 4 4M4 16h12',
  download: 'M10 4v9M6 9l4 4 4-4M4 16h12',
  menu: 'M3 5h14M3 10h14M3 15h14',
  arrowRight: 'M4 10h12M11 5l5 5-5 5',
  spark: 'M10 3v3M10 14v3M3 10h3M14 10h3M5.5 5.5l2 2M12.5 12.5l2 2M5.5 14.5l2-2M12.5 7.5l2-2',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18, ...rest }: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, 'name'>) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false" {...rest}>
      <path d={PATHS[name]} />
    </svg>
  );
}
