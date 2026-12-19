import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
} from 'react';
import { createPortal } from 'react-dom';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { IconCheck, IconChevronDown } from './Icons';

export interface CustomSelectOption<T extends string | number = string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface CustomSelectProps<T extends string | number = string> {
  value: T;
  options: ReadonlyArray<CustomSelectOption<T>>;
  onChange: (value: T) => void;
  disabled?: boolean;
  size?: 'sm' | 'md';
  align?: 'left' | 'right';
  className?: string;
  menuClassName?: string;
  ariaLabel?: string;
  placeholder?: string;
}

const VIEWPORT_MARGIN = 8;
const MENU_OFFSET = 6;
const MENU_MAX_HEIGHT = 260;

export function CustomSelect<T extends string | number = string>({
  value,
  options,
  onChange,
  disabled = false,
  size = 'md',
  align = 'left',
  className = '',
  menuClassName = '',
  ariaLabel,
  placeholder = '',
}: CustomSelectProps<T>): ReactElement {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [placeAbove, setPlaceAbove] = useState(false);
  const [menuStyle, setMenuStyle] = useState<CSSProperties | undefined>(undefined);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const { mounted, exiting } = useAnimatedPresence(open, 130);

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const findNextEnabled = useCallback(
    (start: number, step: 1 | -1): number => {
      const len = options.length;
      if (len === 0) return -1;
      for (let i = 0; i < len; i++) {
        const idx = (start + step * i + len) % len;
        if (!options[idx]?.disabled) return idx;
      }
      return -1;
    },
    [options],
  );

  const findEdgeEnabled = useCallback(
    (edge: 'first' | 'last'): number => {
      if (edge === 'first') {
        return options.findIndex((o) => !o.disabled);
      }
      for (let i = options.length - 1; i >= 0; i--) {
        if (!options[i]?.disabled) return i;
      }
      return -1;
    },
    [options],
  );

  const openMenu = useCallback(() => {
    if (disabled || options.length === 0) return;
    const initial =
      selectedIndex >= 0 && !options[selectedIndex]?.disabled
        ? selectedIndex
        : findEdgeEnabled('first');
    setHighlightedIndex(initial);
    setOpen(true);
  }, [disabled, options, selectedIndex, findEdgeEnabled]);

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
    }
  }, [disabled, open]);

  // Position menu in viewport coordinates via portal so parent overflow never clips it
  useLayoutEffect(() => {
    if (!open || !mounted) return;
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const minWidth = Math.max(rect.width, 128);
    const maxWidth = Math.min(360, vw - VIEWPORT_MARGIN * 2);

    const measuredEl = menuRef.current;
    const fallbackHeight = Math.min(
      options.length * (size === 'sm' ? 31 : 36) + 12,
      MENU_MAX_HEIGHT,
    );
    const neededHeight = Math.min(
      measuredEl ? measuredEl.scrollHeight : fallbackHeight,
      MENU_MAX_HEIGHT,
    );
    const spaceBelow = vh - rect.bottom - MENU_OFFSET - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - MENU_OFFSET - VIEWPORT_MARGIN;
    const shouldPlaceAbove = spaceBelow < neededHeight && spaceAbove > spaceBelow;

    const estimatedWidth = Math.min(
      Math.max(measuredEl ? measuredEl.offsetWidth : minWidth, minWidth),
      maxWidth,
    );

    let left = align === 'right' ? rect.right - estimatedWidth : rect.left;
    if (left + estimatedWidth > vw - VIEWPORT_MARGIN) {
      left = vw - estimatedWidth - VIEWPORT_MARGIN;
    }
    if (left < VIEWPORT_MARGIN) {
      left = VIEWPORT_MARGIN;
    }

    const nextStyle: CSSProperties = {
      position: 'fixed',
      zIndex: 80,
      minWidth,
      maxWidth,
      left,
      maxHeight: Math.max(
        120,
        Math.min(MENU_MAX_HEIGHT, shouldPlaceAbove ? spaceAbove : spaceBelow),
      ),
      ...(shouldPlaceAbove
        ? { bottom: vh - rect.top + MENU_OFFSET }
        : { top: rect.bottom + MENU_OFFSET }),
    };

    setPlaceAbove(shouldPlaceAbove);
    setMenuStyle(nextStyle);

    // Ensure selected option is visible once menu opens
    const targetIdx = selectedIndex >= 0 ? selectedIndex : 0;
    const targetEl = optionRefs.current[targetIdx];
    if (targetEl && measuredEl) {
      targetEl.scrollIntoView({ block: 'nearest' });
    }
  }, [open, mounted, align, options.length, selectedIndex, size]);

  // Outside click, scroll, and resize handling while open
  useEffect(() => {
    if (!open) return;

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleResize = () => {
      setOpen(false);
    };

    window.addEventListener('mousedown', handleMouseDown, true);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown, true);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [open]);

  // Capture-phase keyboard navigation while open so Escape closes only this menu
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }

      if (e.key === 'Tab') {
        setOpen(false);
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setHighlightedIndex((prev) => {
          const next = findNextEnabled(prev < 0 ? 0 : prev + 1, 1);
          if (next >= 0) {
            optionRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          }
          return next;
        });
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setHighlightedIndex((prev) => {
          const next = findNextEnabled(
            prev < 0 ? options.length - 1 : prev - 1,
            -1,
          );
          if (next >= 0) {
            optionRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          }
          return next;
        });
        return;
      }

      if (e.key === 'Home') {
        e.preventDefault();
        e.stopPropagation();
        const first = findEdgeEnabled('first');
        setHighlightedIndex(first);
        if (first >= 0) {
          optionRefs.current[first]?.scrollIntoView({ block: 'nearest' });
        }
        return;
      }

      if (e.key === 'End') {
        e.preventDefault();
        e.stopPropagation();
        const last = findEdgeEnabled('last');
        setHighlightedIndex(last);
        if (last >= 0) {
          optionRefs.current[last]?.scrollIntoView({ block: 'nearest' });
        }
        return;
      }

      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        const opt = highlightedIndex >= 0 ? options[highlightedIndex] : undefined;
        if (opt && !opt.disabled) {
          onChange(opt.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, options, highlightedIndex, onChange, findNextEnabled, findEdgeEnabled]);

  const handleTriggerKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (open || disabled) return;
    if (
      e.key === 'ArrowDown' ||
      e.key === 'ArrowUp' ||
      e.key === 'Enter' ||
      e.key === ' '
    ) {
      e.preventDefault();
      e.stopPropagation();
      openMenu();
    }
  };

  const sizeClass =
    size === 'sm' ? 'h-[30px] px-2.5 text-[12px] gap-1.5' : 'h-[34px] px-3 text-[13px] gap-2';

  const animClass = placeAbove
    ? exiting
      ? 'tv-animate-popover-up-out'
      : 'tv-animate-popover-up'
    : exiting
      ? 'tv-animate-popover-out'
      : 'tv-animate-popover';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={(e) => {
          e.stopPropagation();
          if (open) {
            setOpen(false);
          } else {
            openMenu();
          }
        }}
        onKeyDown={handleTriggerKeyDown}
        className={`tv-select-trigger ${sizeClass} ${open ? 'is-open' : ''} ${className}`}
      >
        <span
          className="truncate"
          style={selectedOption ? undefined : { color: 'var(--tv-text-sec)' }}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <IconChevronDown
          size={size === 'sm' ? 12 : 13}
          className={`shrink-0 opacity-75 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {mounted &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            style={menuStyle}
            className={`tv-popover fixed z-[80] p-1.5 flex flex-col gap-0.5 overflow-y-auto ${animClass} ${menuClassName}`}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {options.map((opt, idx) => {
              const selected = opt.value === value;
              const highlighted = idx === highlightedIndex;
              return (
                <button
                  key={String(opt.value)}
                  ref={(el) => {
                    optionRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  disabled={opt.disabled}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onClick={() => {
                    if (opt.disabled) return;
                    onChange(opt.value);
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                  className={`tv-select-option ${
                    size === 'sm' ? 'px-2.5 py-1.5 text-[12px]' : 'px-3 py-2 text-[12.5px]'
                  } ${selected ? 'is-selected' : ''} ${
                    highlighted ? 'is-highlighted' : ''
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {selected && (
                    <span style={{ color: 'var(--tv-accent)' }} className="shrink-0 flex">
                      <IconCheck size={13} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
