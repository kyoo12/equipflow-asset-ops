import type { AssetCategory } from '../../types/api';

interface CategorySchematicSvgProps {
  category: AssetCategory;
  className?: string;
}

export function CategorySchematicSvg({ category, className = 'h-11 w-20' }: CategorySchematicSvgProps) {
  switch (category) {
    case 'OPTICS':
      return (
        <svg viewBox="0 0 88 52" fill="none" aria-hidden="true" className={className}>
          <g stroke="currentColor" strokeWidth="1">
            <line x1="4" y1="26" x2="84" y2="26" strokeOpacity="0.28" strokeDasharray="2.5 2.5" vectorEffect="non-scaling-stroke" />
            <rect x="7" y="17" width="5" height="18" rx="0.5" vectorEffect="non-scaling-stroke" />
            <rect x="12" y="13" width="13" height="26" vectorEffect="non-scaling-stroke" />
            <rect x="25" y="10" width="17" height="32" vectorEffect="non-scaling-stroke" />
            <line x1="29" y1="10" x2="29" y2="42" strokeOpacity="0.5" vectorEffect="non-scaling-stroke" />
            <line x1="33" y1="10" x2="33" y2="42" strokeOpacity="0.5" vectorEffect="non-scaling-stroke" />
            <line x1="37" y1="10" x2="37" y2="42" strokeOpacity="0.5" vectorEffect="non-scaling-stroke" />
            <rect x="42" y="8" width="10" height="36" vectorEffect="non-scaling-stroke" />
            <path d="M52 10 C56 18, 56 34, 52 42" vectorEffect="non-scaling-stroke" />
            <circle cx="71" cy="26" r="12" vectorEffect="non-scaling-stroke" />
            <polygon points="71,19 77,22.5 77,29.5 71,33 65,29.5 65,22.5" strokeOpacity="0.75" vectorEffect="non-scaling-stroke" />
          </g>
        </svg>
      );

    case 'LIGHTING':
      return (
        <svg viewBox="0 0 88 52" fill="none" aria-hidden="true" className={className}>
          <g stroke="currentColor" strokeWidth="1">
            <path d="M12 14 H18 M12 19 H18 M12 24 H18 M12 29 H18" vectorEffect="non-scaling-stroke" />
            <rect x="18" y="11" width="28" height="21" rx="1.5" vectorEffect="non-scaling-stroke" />
            <circle cx="32" cy="21.5" r="5" strokeOpacity="0.65" vectorEffect="non-scaling-stroke" />
            <path d="M46 13 L59 7 L59 36 L46 30 Z M59 7 L69 4 M59 36 L69 39" vectorEffect="non-scaling-stroke" />
            <path d="M62 15 L81 11 M62 21.5 L82 21.5 M62 28 L81 32" strokeOpacity="0.4" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
            <path d="M32 32 L32 41 L42 41 M24 22 L24 41 L32 41" vectorEffect="non-scaling-stroke" />
            <rect x="29" y="41" width="6" height="7" vectorEffect="non-scaling-stroke" />
          </g>
        </svg>
      );

    case 'POWER':
      return (
        <svg viewBox="0 0 88 52" fill="none" aria-hidden="true" className={className}>
          <g stroke="currentColor" strokeWidth="1">
            <path d="M14 14 H10 V38 H14 M74 14 H78 V38 H74" vectorEffect="non-scaling-stroke" />
            <rect x="14" y="9" width="60" height="34" rx="1.5" vectorEffect="non-scaling-stroke" />
            <line x1="14" y1="24" x2="74" y2="24" strokeOpacity="0.45" vectorEffect="non-scaling-stroke" />
            <rect x="20" y="13" width="7" height="7" vectorEffect="non-scaling-stroke" />
            <rect x="30" y="13" width="7" height="7" vectorEffect="non-scaling-stroke" />
            <rect x="40" y="13" width="7" height="7" vectorEffect="non-scaling-stroke" />
            <rect x="50" y="13" width="7" height="7" vectorEffect="non-scaling-stroke" />
            <rect x="60" y="13" width="9" height="7" strokeOpacity="0.65" vectorEffect="non-scaling-stroke" />
            <circle cx="26" cy="33.5" r="5" vectorEffect="non-scaling-stroke" />
            <circle cx="44" cy="33.5" r="5" vectorEffect="non-scaling-stroke" />
            <circle cx="62" cy="33.5" r="5" vectorEffect="non-scaling-stroke" />
          </g>
          <circle cx="26" cy="33.5" r="1" fill="currentColor" />
          <circle cx="44" cy="33.5" r="1" fill="currentColor" />
          <circle cx="62" cy="33.5" r="1" fill="currentColor" />
        </svg>
      );

    case 'MEASUREMENT':
      return (
        <svg viewBox="0 0 88 52" fill="none" aria-hidden="true" className={className}>
          <g stroke="currentColor" strokeWidth="1">
            <path d="M44 4 V46 M14 21 H74" strokeOpacity="0.28" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
            <rect x="31" y="8" width="26" height="24" rx="4" vectorEffect="non-scaling-stroke" />
            <circle cx="44" cy="20" r="7" vectorEffect="non-scaling-stroke" />
            <line x1="39" y1="25" x2="49" y2="15" strokeOpacity="0.7" vectorEffect="non-scaling-stroke" />
            <rect x="35" y="32" width="18" height="5" vectorEffect="non-scaling-stroke" />
            <rect x="27" y="37" width="34" height="4" vectorEffect="non-scaling-stroke" />
            <path d="M31 41 L28 47 M44 41 V47 M57 41 L60 47" vectorEffect="non-scaling-stroke" />
            <path d="M64 11 A18 18 0 0 1 64 31" strokeOpacity="0.55" vectorEffect="non-scaling-stroke" />
          </g>
        </svg>
      );

    case 'RIGGING':
      return (
        <svg viewBox="0 0 88 52" fill="none" aria-hidden="true" className={className}>
          <g stroke="currentColor" strokeWidth="1">
            <line x1="6" y1="44" x2="82" y2="44" vectorEffect="non-scaling-stroke" />
            <line x1="10" y1="47" x2="78" y2="47" strokeOpacity="0.45" vectorEffect="non-scaling-stroke" />
            <circle cx="24" cy="39.5" r="4.5" vectorEffect="non-scaling-stroke" />
            <circle cx="64" cy="39.5" r="4.5" vectorEffect="non-scaling-stroke" />
            <rect x="16" y="30" width="56" height="5" rx="1" vectorEffect="non-scaling-stroke" />
            <rect x="38" y="16" width="12" height="14" vectorEffect="non-scaling-stroke" />
            <rect x="33" y="12" width="22" height="4" vectorEffect="non-scaling-stroke" />
            <path d="M21 30 L15 16 H10 M44 7 V12 M39 7 H49" vectorEffect="non-scaling-stroke" />
          </g>
        </svg>
      );
  }
}
