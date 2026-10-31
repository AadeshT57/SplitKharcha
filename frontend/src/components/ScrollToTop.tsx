import { useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

const sectionOf = (state: unknown) => (state as { section?: string } | null)?.section;

/**
 * Resets the window and the page's own scroll container (portal and auth layouts scroll `#main`)
 * on first load and on every navigation, including re-clicking the current page's link.
 * Landing-page section links carry `state.section` and scroll themselves, so they are left alone.
 */
export function ScrollToTop() {
  const location = useLocation();
  const previousState = useRef<unknown>(null);

  useLayoutEffect(() => {
    const skip = sectionOf(location.state) || sectionOf(previousState.current);
    previousState.current = location.state;
    if (skip) return;
    // `instant` overrides the stylesheet's smooth scrolling, so a new page never glides up from below.
    const top: ScrollToOptions = { top: 0, left: 0, behavior: 'instant' };
    window.scrollTo(top);
    document.getElementById('main')?.scrollTo(top);
  }, [location.key, location.state]);

  return null;
}
