import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { TaskSize } from '../../entities/Task';

export interface SizeDropdownProps {
    value: TaskSize | null | undefined;
    onChange: (value: TaskSize | null) => void;
    /** When true the trigger is rendered but no menu opens */
    readOnly?: boolean;
    /** In list/row contexts: compact button, hide "Unset" label when no size set */
    compact?: boolean;
    /** aria-label suffix or override */
    ariaLabel?: string;
}

const SIZE_OPTIONS: Array<{ value: TaskSize | null; label: string }> = [
    { value: null, label: 'Unset' },
    { value: 'S', label: 'S' },
    { value: 'M', label: 'M' },
    { value: 'L', label: 'L' },
    { value: 'XL', label: 'XL' },
];

const SizeDropdown: React.FC<SizeDropdownProps> = ({
    value,
    onChange,
    readOnly = false,
    compact = false,
    ariaLabel,
}) => {
    const { t } = useTranslation();
    const [isOpen, setIsOpen] = useState(false);
    const [focusedIndex, setFocusedIndex] = useState<number>(-1);
    const [position, setPosition] = useState({
        top: 0,
        left: 0,
        openUpward: false,
    });
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);

    const displayValue = value ?? null;
    const unsetLabel = t('size.unset', 'Unset');
    const selectedLabel =
        displayValue !== null
            ? displayValue
            : compact
              ? null
              : unsetLabel;

    const computedAriaLabel =
        ariaLabel ??
        t('size.ariaLabel', 'Task size: {{value}}', {
            value: displayValue !== null ? displayValue : unsetLabel,
        });

    const openMenu = useCallback(() => {
        if (readOnly || !triggerRef.current) return;
        const rect = triggerRef.current.getBoundingClientRect();
        const menuHeight = SIZE_OPTIONS.length * 36 + 8;
        const spaceBelow = window.innerHeight - rect.bottom;
        const openUpward = spaceBelow < menuHeight && rect.top > menuHeight;
        setPosition({
            top: openUpward ? rect.top - menuHeight - 4 : rect.bottom + 4,
            left: rect.left,
            openUpward,
        });
        setFocusedIndex(SIZE_OPTIONS.findIndex((o) => o.value === displayValue));
        setIsOpen(true);
    }, [readOnly, displayValue]);

    const closeMenu = useCallback(() => {
        setIsOpen(false);
        setFocusedIndex(-1);
    }, []);

    const handleTriggerClick = useCallback(
        (e: React.MouseEvent) => {
            e.stopPropagation();
            e.preventDefault();
            if (isOpen) {
                closeMenu();
            } else {
                openMenu();
            }
        },
        [isOpen, openMenu, closeMenu]
    );

    const handleSelect = useCallback(
        (option: TaskSize | null, e: React.MouseEvent) => {
            e.stopPropagation();
            e.preventDefault();
            onChange(option);
            closeMenu();
        },
        [onChange, closeMenu]
    );

    const handleTriggerKeyDown = useCallback(
        (e: React.KeyboardEvent) => {
            if (readOnly) return;
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
                e.stopPropagation();
                e.preventDefault();
                if (!isOpen) openMenu();
                else
                    setFocusedIndex((i) =>
                        i < SIZE_OPTIONS.length - 1 ? i + 1 : 0
                    );
            } else if (e.key === 'ArrowUp') {
                e.stopPropagation();
                e.preventDefault();
                if (!isOpen) openMenu();
                else
                    setFocusedIndex((i) =>
                        i > 0 ? i - 1 : SIZE_OPTIONS.length - 1
                    );
            } else if (e.key === 'Escape') {
                e.stopPropagation();
                closeMenu();
            }
        },
        [readOnly, isOpen, openMenu, closeMenu]
    );

    const handleMenuKeyDown = useCallback(
        (e: React.KeyboardEvent) => {
            if (e.key === 'ArrowDown') {
                e.stopPropagation();
                e.preventDefault();
                setFocusedIndex((i) =>
                    i < SIZE_OPTIONS.length - 1 ? i + 1 : 0
                );
            } else if (e.key === 'ArrowUp') {
                e.stopPropagation();
                e.preventDefault();
                setFocusedIndex((i) =>
                    i > 0 ? i - 1 : SIZE_OPTIONS.length - 1
                );
            } else if (e.key === 'Enter' || e.key === ' ') {
                e.stopPropagation();
                e.preventDefault();
                if (focusedIndex >= 0 && focusedIndex < SIZE_OPTIONS.length) {
                    onChange(SIZE_OPTIONS[focusedIndex].value);
                    closeMenu();
                }
            } else if (e.key === 'Escape' || e.key === 'Tab') {
                e.stopPropagation();
                closeMenu();
                triggerRef.current?.focus();
            }
        },
        [focusedIndex, onChange, closeMenu]
    );

    // Close on outside click
    useEffect(() => {
        if (!isOpen) return;
        const handler = (e: MouseEvent) => {
            if (
                triggerRef.current &&
                !triggerRef.current.contains(e.target as Node) &&
                menuRef.current &&
                !menuRef.current.contains(e.target as Node)
            ) {
                closeMenu();
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [isOpen, closeMenu]);

    // Read-only: show a non-interactive badge (nothing for null in compact mode)
    if (readOnly) {
        if (displayValue === null && compact) return null;
        return (
            <span
                className="inline-flex items-center text-xs font-medium px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 select-none"
                aria-label={computedAriaLabel}
                data-testid="size-badge"
            >
                {displayValue !== null ? displayValue : unsetLabel}
            </span>
        );
    }

    return (
        <div className="inline-flex items-center" data-testid="size-dropdown-wrapper">
            <button
                ref={triggerRef}
                type="button"
                role="combobox"
                aria-expanded={isOpen}
                aria-haspopup="listbox"
                aria-label={computedAriaLabel}
                onClick={handleTriggerClick}
                onKeyDown={handleTriggerKeyDown}
                data-testid="size-dropdown-trigger"
                className={
                    compact
                        ? 'inline-flex items-center text-xs font-medium px-1.5 py-0.5 rounded cursor-pointer ' +
                          (displayValue !== null
                              ? 'bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-200 dark:hover:bg-indigo-800/50'
                              : 'bg-gray-100 dark:bg-gray-700/50 text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700')
                        : 'inline-flex items-center justify-between w-full px-3 py-2 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-gray-100 border border-gray-300 dark:border-gray-700 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500'
                }
            >
                {selectedLabel !== null ? (
                    <span>{selectedLabel}</span>
                ) : compact ? (
                    <span className="opacity-60">{unsetLabel}</span>
                ) : (
                    <span className="text-gray-400 dark:text-gray-500">{unsetLabel}</span>
                )}
            </button>

            {isOpen &&
                createPortal(
                    <div
                        ref={menuRef}
                        role="listbox"
                        aria-label={t('size.label', 'Size')}
                        onKeyDown={handleMenuKeyDown}
                        tabIndex={-1}
                        className="fixed z-[9999] bg-white dark:bg-gray-800 shadow-lg rounded-md border border-gray-200 dark:border-gray-600 py-1 min-w-[80px]"
                        style={{ top: `${position.top}px`, left: `${position.left}px` }}
                        data-testid="size-dropdown-menu"
                    >
                        {SIZE_OPTIONS.map((option, idx) => (
                            <button
                                key={option.value ?? 'unset'}
                                role="option"
                                aria-selected={option.value === displayValue}
                                data-testid={`size-option-${option.value ?? 'unset'}`}
                                className={
                                    'flex items-center w-full px-3 py-1.5 text-sm text-left ' +
                                    (idx === focusedIndex
                                        ? 'bg-indigo-50 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300'
                                        : option.value === displayValue
                                          ? 'bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100 font-medium'
                                          : 'text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700')
                                }
                                onClick={(e) => handleSelect(option.value, e)}
                                onMouseEnter={() => setFocusedIndex(idx)}
                            >
                                {option.label}
                            </button>
                        ))}
                    </div>,
                    document.body
                )}
        </div>
    );
};

export default SizeDropdown;
