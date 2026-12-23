/**
 * jsdom (v26) implements no `window.matchMedia`, and `HrVerification.tsx`
 * reads it at module scope to detect touch devices. This stub must be
 * imported BEFORE the page module is evaluated (ESM imports run in source
 * order), so the component can load under test. Production code is
 * untouched — every real browser has `matchMedia`.
 */
if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  window.matchMedia = (query: string): MediaQueryList =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

export {};
