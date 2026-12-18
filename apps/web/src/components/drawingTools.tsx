import type { ReactElement } from 'react';
import type { DrawingType } from '@tradiya/shared';

export type DrawingToolGroupId =
  | 'lines'
  | 'fib_gann'
  | 'shapes'
  | 'annotations'
  | 'patterns'
  | 'forecast';

export interface DrawingToolGroupDef {
  id: DrawingToolGroupId;
  titleKey: string;
  defaultTool: DrawingType;
  tools: DrawingType[];
}

export const DRAWING_TOOL_GROUPS: DrawingToolGroupDef[] = [
  {
    id: 'lines',
    titleKey: 'toolGroup.lines',
    defaultTool: 'trendline',
    tools: [
      'trendline',
      'ray',
      'info_line',
      'extended_line',
      'trend_angle',
      'hline',
      'hray',
      'vline',
      'cross_line',
      'channel',
      'disjoint_channel',
      'flat_channel',
    ],
  },
  {
    id: 'fib_gann',
    titleKey: 'toolGroup.fib_gann',
    defaultTool: 'fib_retracement',
    tools: [
      'fib_retracement',
      'fib_extension',
      'fib_channel',
      'fib_time_zone',
      'fib_fan',
      'fib_circles',
      'pitchfork',
      'gann_box',
      'gann_fan',
    ],
  },
  {
    id: 'shapes',
    titleKey: 'toolGroup.shapes',
    defaultTool: 'rect',
    tools: [
      'brush',
      'highlighter',
      'rect',
      'rotated_rect',
      'circle',
      'ellipse',
      'triangle',
      'arc',
      'polyline',
      'arrow',
      'arrow_marker',
    ],
  },
  {
    id: 'annotations',
    titleKey: 'toolGroup.annotations',
    defaultTool: 'text',
    tools: [
      'text',
      'anchored_note',
      'callout',
      'price_label',
      'flag_mark',
    ],
  },
  {
    id: 'patterns',
    titleKey: 'toolGroup.patterns',
    defaultTool: 'xabcd_pattern',
    tools: [
      'xabcd_pattern',
      'abcd_pattern',
      'triangle_pattern',
      'head_shoulders',
      'elliott_impulse',
      'elliott_correction',
      'cyclic_lines',
    ],
  },
  {
    id: 'forecast',
    titleKey: 'toolGroup.forecast',
    defaultTool: 'long_position',
    tools: [
      'long_position',
      'short_position',
      'forecast',
      'bars_pattern',
      'price_range',
      'date_range',
      'date_price_range',
    ],
  },
];

export function renderDrawingToolIcon(tool: DrawingType, size = 20): ReactElement {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.65,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };

  switch (tool) {
    case 'trendline':
      return (
        <svg {...common}>
          <circle cx="6" cy="17" r="2" />
          <circle cx="18" cy="7" r="2" />
          <path d="M7.6 15.7L16.4 8.3" />
        </svg>
      );
    case 'ray':
      return (
        <svg {...common}>
          <circle cx="6" cy="17" r="2" />
          <path d="M7.6 15.7L20 5M16 5h4v4" />
        </svg>
      );
    case 'info_line':
      return (
        <svg {...common}>
          <path d="M4 17L16 7" />
          <circle cx="6" cy="15.3" r="1.6" />
          <circle cx="14" cy="8.7" r="1.6" />
          <rect x="13" y="13" width="8" height="6" rx="1" />
        </svg>
      );
    case 'extended_line':
      return (
        <svg {...common}>
          <path d="M3 19L21 5" />
          <circle cx="9" cy="14.3" r="1.6" fill="currentColor" />
          <circle cx="15" cy="9.7" r="1.6" fill="currentColor" />
        </svg>
      );
    case 'trend_angle':
      return (
        <svg {...common}>
          <path d="M4 17h15M4 17L17 6" />
          <path d="M11 17a7 7 0 0 0-1.9-4.7" />
        </svg>
      );
    case 'hline':
      return (
        <svg {...common}>
          <path d="M3 12h18" />
          <circle cx="12" cy="12" r="2" fill="currentColor" />
        </svg>
      );
    case 'hray':
      return (
        <svg {...common}>
          <circle cx="6" cy="12" r="2" />
          <path d="M8 12h13M18 9l3 3-3 3" />
        </svg>
      );
    case 'vline':
      return (
        <svg {...common}>
          <path d="M12 3v18" />
          <circle cx="12" cy="12" r="2" fill="currentColor" />
        </svg>
      );
    case 'cross_line':
      return (
        <svg {...common}>
          <path d="M3 12h18M12 3v18" />
          <circle cx="12" cy="12" r="2" fill="currentColor" />
        </svg>
      );
    case 'channel':
      return (
        <svg {...common}>
          <path d="M4 15L18 5M6 19L20 9" />
          <path d="M5 17L19 7" strokeDasharray="2.5 2.5" />
        </svg>
      );
    case 'disjoint_channel':
      return (
        <svg {...common}>
          <path d="M4 15L20 6M4 19h16" />
          <circle cx="6" cy="14" r="1.4" fill="currentColor" />
          <circle cx="18" cy="19" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'flat_channel':
      return (
        <svg {...common}>
          <path d="M4 7L20 12M4 18h16" />
        </svg>
      );
    case 'fib_retracement':
      return (
        <svg {...common}>
          <path d="M4 5h16M4 10h16M4 15h16M4 19h16" />
          <path d="M6 19L18 5" strokeDasharray="2.5 2.5" />
        </svg>
      );
    case 'fib_extension':
      return (
        <svg {...common}>
          <path d="M4 17l5-8 4 4" />
          <path d="M10 6h10M10 10h10M10 18h10" />
        </svg>
      );
    case 'fib_channel':
      return (
        <svg {...common}>
          <path d="M4 12L17 4M5 16L18 8M6 20L19 12" />
        </svg>
      );
    case 'fib_time_zone':
      return (
        <svg {...common}>
          <path d="M4 4v16M7 4v16M12 4v16M19 4v16" />
        </svg>
      );
    case 'fib_fan':
      return (
        <svg {...common}>
          <circle cx="5" cy="18" r="1.8" />
          <path d="M6.5 16.5L19 5M6.5 17L20 10M6.5 17.5L20 15" />
        </svg>
      );
    case 'fib_circles':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <circle cx="12" cy="12" r="6.2" />
          <circle cx="12" cy="12" r="9.2" strokeDasharray="2.5 2.5" />
        </svg>
      );
    case 'pitchfork':
      return (
        <svg {...common}>
          <path d="M5 19L19 5M7 9l10-4M15 17l4-10M10 14L17 7" />
        </svg>
      );
    case 'gann_box':
      return (
        <svg {...common}>
          <rect x="4" y="5" width="16" height="14" rx="1" />
          <path d="M4 19L20 5M4 5l16 14M12 5v14M4 12h16" />
        </svg>
      );
    case 'gann_fan':
      return (
        <svg {...common}>
          <path d="M4 19V5M4 19h16M4 19L20 5M4 19L13 5M4 19L20 13" />
        </svg>
      );
    case 'brush':
      return (
        <svg {...common}>
          <path d="M4 17c3-6 6 2 9-4s4 2 7-5" />
        </svg>
      );
    case 'highlighter':
      return (
        <svg {...common}>
          <path d="M5 17l10-10 4 4-10 10H5v-4z" />
          <path d="M4 20h16" strokeWidth="2.4" />
        </svg>
      );
    case 'rect':
      return (
        <svg {...common}>
          <rect x="4" y="6" width="16" height="12" rx="1" />
        </svg>
      );
    case 'rotated_rect':
      return (
        <svg {...common}>
          <polygon points="5,13 13,5 19,11 11,19" />
        </svg>
      );
    case 'circle':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="7.5" />
        </svg>
      );
    case 'ellipse':
      return (
        <svg {...common}>
          <ellipse cx="12" cy="12" rx="8.5" ry="5.5" />
        </svg>
      );
    case 'triangle':
      return (
        <svg {...common}>
          <polygon points="12,5 20,18 4,18" />
        </svg>
      );
    case 'arc':
      return (
        <svg {...common}>
          <path d="M4 17C7 6 17 6 20 17" />
          <circle cx="12" cy="9" r="1.5" fill="currentColor" />
        </svg>
      );
    case 'polyline':
      return (
        <svg {...common}>
          <path d="M4 16l4-8 6 7 6-9" />
          <circle cx="4" cy="16" r="1.4" fill="currentColor" />
          <circle cx="8" cy="8" r="1.4" fill="currentColor" />
          <circle cx="14" cy="15" r="1.4" fill="currentColor" />
          <circle cx="20" cy="6" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'arrow':
      return (
        <svg {...common}>
          <path d="M5 19L19 5M11 5h8v8" />
        </svg>
      );
    case 'arrow_marker':
      return (
        <svg {...common}>
          <polygon points="12,4 19,14 14.5,14 14.5,20 9.5,20 9.5,14 5,14" />
        </svg>
      );
    case 'text':
      return (
        <svg {...common}>
          <path d="M5 6h14M12 6v13M9 19h6" />
        </svg>
      );
    case 'anchored_note':
      return (
        <svg {...common}>
          <rect x="6" y="4" width="14" height="10" rx="1.5" />
          <path d="M9 8h8M9 11h5M6 14l-2 5" />
        </svg>
      );
    case 'callout':
      return (
        <svg {...common}>
          <path d="M5 5h14v10H10l-4 4v-4H5V5z" />
          <path d="M8 9h8M8 12h5" />
        </svg>
      );
    case 'price_label':
      return (
        <svg {...common}>
          <path d="M4 12l5-5h11v10H9l-5-5z" />
          <path d="M11 12h6" />
        </svg>
      );
    case 'flag_mark':
      return (
        <svg {...common}>
          <path d="M6 20V4M6 4h11l-2.5 4L17 12H6" />
        </svg>
      );
    case 'xabcd_pattern':
      return (
        <svg {...common}>
          <path d="M3 17L7 7l5 9 4-11 5 11" />
          <circle cx="7" cy="7" r="1.4" fill="currentColor" />
          <circle cx="16" cy="5" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'abcd_pattern':
      return (
        <svg {...common}>
          <path d="M4 17L9 7l6 8 5-9" />
          <path d="M4 17L15 15M9 7l11-1" strokeDasharray="2 2" />
        </svg>
      );
    case 'triangle_pattern':
      return (
        <svg {...common}>
          <path d="M4 6l15 5-15 7z" />
          <path d="M5 17l4-9 4 7 4-5" />
        </svg>
      );
    case 'head_shoulders':
      return (
        <svg {...common}>
          <path d="M3 16l3-6 3 6 3-10 3 10 3-6 3 6" />
          <path d="M4 16h16" strokeDasharray="2.5 2.5" />
        </svg>
      );
    case 'elliott_impulse':
      return (
        <svg {...common}>
          <path d="M3 18l4-7 3 3 5-9 3 4 3-5" />
        </svg>
      );
    case 'elliott_correction':
      return (
        <svg {...common}>
          <path d="M4 6l5 10 5-6 6 9" />
        </svg>
      );
    case 'cyclic_lines':
      return (
        <svg {...common}>
          <path d="M5 4v16M10 4v16M15 4v16M20 4v16" />
          <path d="M5 19h15" strokeDasharray="2 2" />
        </svg>
      );
    case 'long_position':
      return (
        <svg {...common}>
          <rect x="5" y="4" width="14" height="8" rx="1" />
          <rect x="5" y="12" width="14" height="8" rx="1" />
          <path d="M4 12h16" strokeWidth="2" />
        </svg>
      );
    case 'short_position':
      return (
        <svg {...common}>
          <rect x="5" y="4" width="14" height="7" rx="1" />
          <rect x="5" y="11" width="14" height="9" rx="1" />
          <path d="M4 11h16" strokeWidth="2" />
        </svg>
      );
    case 'forecast':
      return (
        <svg {...common}>
          <rect x="4" y="5" width="16" height="14" rx="1" strokeDasharray="2.5 2.5" />
          <path d="M6 16l5-6 4 2 4-5" />
        </svg>
      );
    case 'bars_pattern':
      return (
        <svg {...common}>
          <path d="M6 16V9M10 15V6M14 17v-7M18 14V7" />
        </svg>
      );
    case 'price_range':
      return (
        <svg {...common}>
          <path d="M5 17V7h14v10M12 7v10m-3-3l3 3 3-3" />
        </svg>
      );
    case 'date_range':
      return (
        <svg {...common}>
          <path d="M5 6v12M19 6v12M5 12h14m-3-3l3 3-3 3" />
        </svg>
      );
    case 'date_price_range':
      return (
        <svg {...common}>
          <rect x="4" y="5" width="16" height="14" rx="1" />
          <path d="M12 7v10M7 12h10" />
        </svg>
      );
  }
}
