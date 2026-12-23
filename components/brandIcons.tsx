// Eyas menu icons, from the brand package's SVGs. They take the same props as a
// lucide icon and draw in the current text colour, so states style them.
import type { ComponentType, ReactNode } from "react";

export type IconProps = { className?: string; strokeWidth?: number | string };
export type Icon = ComponentType<IconProps>;

const icon = (shapes: ReactNode): Icon =>
  function BrandIcon({ className, strokeWidth = 1.75 }) {
    return (
      <svg
        viewBox="0 0 24 24"
        width={24}
        height={24}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={className}
      >
        {shapes}
      </svg>
    );
  };

export const HomeIcon = icon(
  <>
    <path d="M3 10.5 12 3l9 7.5M5 9.5V21h5v-7h4v7h5V9.5"/>
  </>,
);

export const DetectionsIcon = icon(
  <>
    <path d="M12 3 4.5 6v6.5c0 4 3 6.7 7.5 9 4.5-2.3 7.5-5 7.5-9V6L12 3Z"/>
    <path d="m8.5 12 2.3 2.4 4.7-5"/>
  </>,
);

export const InvestigationsIcon = icon(
  <>
    <circle cx="12" cy="12" r="7"/>
    <circle cx="12" cy="12" r="2.5"/>
    <path d="M12 2v5m0 10v5M2 12h5m10 0h5"/>
  </>,
);

export const HuntsIcon = icon(
  <>
    <rect x="5" y="7" width="14" height="10" rx="2"/>
    <path d="M12 3v4m-10 5h3m14 0h3m-10 5v4"/>
    <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>
  </>,
);

export const AgentsIcon = icon(
  <>
    <path d="m12 3 9 5-9 5-9-5 9-5Z M3 12l9 5 9-5M3 16l9 5 9-5"/>
  </>,
);

export const McpIcon = icon(
  <>
    <circle cx="12" cy="5" r="2.5"/>
    <circle cx="5" cy="18" r="2.5"/>
    <circle cx="19" cy="18" r="2.5"/>
    <path d="m10.7 7.2-4.4 8.6m7-8.6 4.4 8.6"/>
  </>,
);

export const WorkflowsIcon = icon(
  <>
    <path d="M7 3.5 20 12 7 20.5V3.5Z"/>
  </>,
);

export const LlmIcon = icon(
  <>
    <rect x="6" y="6" width="12" height="12" rx="1"/>
    <rect x="9" y="9" width="6" height="6" rx=".4"/>
    <path d="M9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4"/>
  </>,
);

export const AnalyticsIcon = icon(
  <>
    <path d="M3 21h18M6 17v-5m6 5V8m6 9V3"/>
  </>,
);

export const TasksIcon = icon(
  <>
    <rect x="4" y="4" width="16" height="16" rx="2"/>
    <path d="m8 12 2.5 2.5 5.5-6"/>
  </>,
);

export const SettingsIcon = icon(
  <>
    <path d="m10 2-.6 3a7.4 7.4 0 0 0-1.6.9L4.9 5 2.9 8.5l2.3 2a7.5 7.5 0 0 0 0 2.1l-2.3 2 2 3.5 2.9-.9c.5.4 1 .7 1.6.9l.6 3h4l.6-3c.6-.2 1.1-.5 1.6-.9l2.9.9 2-3.5-2.3-2a7.5 7.5 0 0 0 0-2.1l2.3-2-2-3.5-2.9.9a7.4 7.4 0 0 0-1.6-.9L14 2Z"/>
    <circle cx="12" cy="11.5" r="3.5"/>
  </>,
);

export const AlertsIcon = icon(
  <>
    <path d="M18.5 9a6.5 6.5 0 0 0-13 0c0 5-1.9 6.8-2.5 7.5h18c-.6-.7-2.5-2.5-2.5-7.5ZM10 20a2 2 0 0 0 4 0"/>
  </>,
);
