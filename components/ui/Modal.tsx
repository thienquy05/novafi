'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useTranslation } from '@/lib/i18n/context';
import { motion, AnimatePresence, useDragControls } from 'framer-motion';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  className?: string;
}

export function Modal({ open, onClose, title, children, className }: ModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  const dragControls = useDragControls();
  const titleId = useId();
  const { t } = useTranslation();
  // Portal to <body> so the modal escapes the app shell's stacking context. The
  // page lives inside <main class="relative z-10">, a sibling of the sticky
  // mobile header (z-40); without the portal the modal's z-[200] only competes
  // INSIDE main's z-10 layer, so the header painted over the modal's top (the
  // title was clipped and the backdrop never covered it). Mount-gated to avoid
  // SSR/hydration mismatch (document is unavailable on the server).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      // Keep Tab inside the dialog (focus trap): wrap from last → first and back.
      if (e.key !== 'Tab' || !ref.current) return;
      const items = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE))
        .filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (items.length === 0) { e.preventDefault(); ref.current.focus(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === ref.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    if (open) document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  // Move focus into the dialog when it opens and give it back to whatever opened
  // it when it closes. The panel itself takes focus (not the first field), so a
  // phone keyboard doesn't pop up uninvited; fields with autoFocus keep theirs.
  useEffect(() => {
    if (!open || !mounted) return;
    const opener = document.activeElement as HTMLElement | null;
    const id = requestAnimationFrame(() => {
      const panel = ref.current;
      if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(id);
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
    };
  }, [open, mounted]);

  // Swipe-to-close starts from the top of the sheet, phones only (on desktop
  // it's a centred dialog and the title stays selectable). Taps on buttons in
  // that area (the X) are never turned into a drag.
  const startSwipe = (e: React.PointerEvent) => {
    if (window.matchMedia('(min-width: 640px)').matches) return;
    if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) return;
    dragControls.start(e);
  };

  // Lock body scroll while modal is open
  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  const content = (
    <AnimatePresence>
      {open && (
        /*
         * On mobile: bottom sheet lifted above the fixed nav bar.
         * pb uses env(safe-area-inset-bottom) so the sheet clears the
         * home indicator on iPhone X+ devices as well.
         * On sm+: centered dialog with standard padding.
         */
        <div className="fixed inset-0 z-[200] flex items-end justify-center p-0 sm:p-6 sm:items-center"
          style={{
            paddingTop: 'env(safe-area-inset-top, 0px)',
            paddingBottom: 'var(--mnav-top)',
          }}
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
            onClick={onClose}
          />

          {/* Sheet panel — drag="y" controlled only from the handle strip */}
          <motion.div
            ref={ref}
            // Announced as a modal dialog named by its title (screen readers).
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0 }}
            dragElastic={0}
            dragMomentum={false}
            // Only straight down closes it: a short swipe or a quick flick.
            // If it doesn't close, it springs back to where it was.
            dragSnapToOrigin
            onDragEnd={(_, { offset, velocity }) => {
              if (offset.y > 70 || velocity.y > 400) onClose();
            }}
            initial={{ opacity: 0, y: '100%' }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: '100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 340 }}
            style={{ willChange: 'transform' }}
            className={cn(
              'relative z-10 w-full max-w-lg bg-white dark:bg-slate-800 shadow-2xl',
              // Never wider than the screen, and nothing inside can push it sideways.
              'min-w-0 overflow-hidden',
              'rounded-t-[2rem] sm:rounded-3xl',
              'flex flex-col outline-none',
              // Cap the sheet so its top (title + close button) always clears the
              // status bar / app top frame instead of being clipped under it. The
              // height budget subtracts the bottom nav offset, both safe-area
              // insets, and a small gap. Desktop stays a centered 90vh dialog.
              'max-h-[calc(100dvh-var(--mnav-top)-env(safe-area-inset-top,0px)-1rem)] sm:max-h-[90vh]',
              className
            )}
          >
            {/* Grab area — on phones the whole top (handle bar + title row)
                swipes the sheet down, not just the thin bar. touch-none stops
                the browser from panning the page instead. The close button is
                left out so a tap on it is always a tap. */}
            <div
              className="shrink-0 touch-none select-none sm:touch-auto sm:select-text"
              onPointerDown={startSwipe}
            >
            {/* Drag handle — mobile only (visual cue). */}
            <div className="pt-3 pb-1.5 sm:hidden flex justify-center cursor-grab active:cursor-grabbing tap-highlight-none">
              <div className="w-10 h-1 rounded-full bg-slate-200 dark:bg-slate-600" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between px-6 pt-3 pb-3 sm:px-8 sm:pt-6 sm:pb-4">
              <h2 id={titleId} className="text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">{title}</h2>
              <button
                onClick={onClose}
                aria-label={t('common.close')}
                className="h-9 w-9 rounded-full flex items-center justify-center text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors duration-150 tap-highlight-none shrink-0"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            </div>
            </div>

            {/* Scrollable body — scrolls up/down only: overflow-x-hidden + pan-y
                so a sideways finger move never slides the form left/right;
                overscroll-contain prevents page scroll bleed. */}
            <div className="overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y min-w-0 flex-1 px-6 sm:px-8">
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  // Until mounted, render nothing (server + first client paint) so the markup
  // matches; afterwards portal into <body> to escape the app shell's z-context.
  return mounted ? createPortal(content, document.body) : null;
}
