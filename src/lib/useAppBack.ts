import { useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * Reliable back handler for Android/iOS PWA gestures and desktop browsers.
 * Pops the real browser history entry when one exists instead of pushing a
 * duplicate "/" loop that breaks the Back button / exits the app unexpectedly.
 */
export function useAppBack(fallbackPath = '/'): () => void {
  const navigate = useNavigate();

  return useCallback(() => {
    const state = window.history.state as { idx?: number } | null;
    if (state && typeof state.idx === 'number' && state.idx > 0) {
      navigate(-1);
      return;
    }
    navigate(fallbackPath, { replace: true });
  }, [navigate, fallbackPath]);
}

/**
 * Connects an open modal/lightbox/viewer to the browser history stack so
 * pressing Android's Back button or swiping from the edge closes the modal
 * instead of exiting VaultMed.
 */
export function useModalHistory(open: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const pushedRef = useRef(false);
  const closedByPopRef = useRef(false);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;

    closedByPopRef.current = false;
    const modalToken = `vm-modal-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const prevState = (window.history.state as Record<string, unknown> | null) ?? {};
    window.history.pushState({ ...prevState, __vmModal: modalToken }, '');
    pushedRef.current = true;

    const handlePopState = () => {
      if (!pushedRef.current) return;
      pushedRef.current = false;
      closedByPopRef.current = true;
      onCloseRef.current();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      // If the user closed the modal with an X/Cancel button, unwind our synthetic entry cleanly
      if (pushedRef.current && !closedByPopRef.current) {
        pushedRef.current = false;
        const current = window.history.state as { __vmModal?: string } | null;
        if (current?.__vmModal === modalToken) {
          window.history.back();
        }
      }
    };
  }, [open]);
}
