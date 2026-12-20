/** Own only responsive Community navigation, focus and browser preferences. */
export function mountCommunityNavigation(root = document, view = window) {
  const panel = root.getElementById('community-navigation');
  const toggle = root.querySelector('[data-nav-toggle]');
  const close = root.querySelector('[data-nav-close]');
  const backdrop = root.querySelector('[data-nav-backdrop]');
  if (!panel || !toggle || !close || !backdrop) return null;
  const html = root.documentElement;
  const toolbar = root.querySelector('.egi-workspace-toolbar');
  /** Keep the menu below the actual shared bar, including zoom, wrapping and scroll. */
  function toolbarOffset() {
    if (!toolbar?.getBoundingClientRect || !root.documentElement.style?.setProperty) return;
    root.documentElement.style.setProperty('--egi-toolbar-bottom', Math.max(0, Math.ceil(toolbar.getBoundingClientRect().bottom)) + 'px');
  }
  if (toolbar) {
    if (typeof view.ResizeObserver === 'function') new view.ResizeObserver(toolbarOffset).observe(toolbar);
    view.addEventListener('resize', toolbarOffset);
    view.addEventListener('scroll', toolbarOffset, {passive: true});
    toolbarOffset();
  }

  if (view.location.pathname === '/community/catalogo' && new URLSearchParams(view.location.search).get('vista') === 'dati') {
    const fragment = view.location.hash.slice(1) || 'catalogo';
    for (const link of panel.querySelectorAll('[data-nav-fragment]')) {
      if (link.dataset.navFragment === fragment) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }
  const mobile = view.matchMedia('(max-width: 899px)');
  const key = 'egi.community.navigation.v1';
  const memory = {desktop: true, mobile: false};
  let open = false;
  let previousFocus = null;
  const focusable = () => [...panel.querySelectorAll('a[href],button:not([disabled]),[tabindex="0"]')]
    .filter(node => node.getClientRects().length && !node.hidden);
  function preference() {
    try {
      const saved = JSON.parse(view.localStorage.getItem(key));
      for (const mode of ['desktop', 'mobile']) {
        if (typeof saved?.[mode] === 'boolean') memory[mode] = saved[mode];
      }
    } catch { /* Denied or corrupt storage uses this document's preferences. */ }
    return memory[mobile.matches ? 'mobile' : 'desktop'];
  }
  function render(next, {persist = false, focus = false} = {}) {
    const wasOpen = open;
    open = Boolean(next);
    if (persist) {
      memory[mobile.matches ? 'mobile' : 'desktop'] = open;
      try { view.localStorage.setItem(key, JSON.stringify(memory)); } catch { /* Memory still works. */ }
    }
    html.dataset.communityNav = open ? 'open' : 'closed';
    panel.inert = !open;
    panel.setAttribute('aria-hidden', String(!open));
    toggle.setAttribute('aria-expanded', String(open));
    const label = open ? toggle.dataset.closeLabel : toggle.dataset.openLabel;
    toggle.setAttribute('aria-label', label);
    toggle.setAttribute('title', label);
    backdrop.hidden = !(mobile.matches && open);
    if (mobile.matches && open) {
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-modal', 'true');
    } else {
      panel.removeAttribute('role');
      panel.removeAttribute('aria-modal');
    }
    if (focus && mobile.matches && open && !wasOpen) {
      previousFocus = root.activeElement;
      (focusable()[0] || panel).focus();
    } else if (focus && !open && panel.contains(root.activeElement)) {
      (previousFocus?.isConnected ? previousFocus : toggle).focus();
    }
  }
  toggle.addEventListener('click', () => render(!open, {persist: true, focus: true}));
  close.addEventListener('click', () => render(false, {persist: true, focus: true}));
  backdrop.addEventListener('click', () => render(false, {persist: true, focus: true}));
  /** Close only presentation after an actual destination choice; preferences stay intact. */
  function navigationApproved() {
    if (!mobile.matches) return;
    try { view.sessionStorage.setItem(key + '.transient', 'closed'); } catch { /* No persistent grant depends on this. */ }
    render(false);
  }
  // B emits this data-free event only after its asynchronous leave/save guard succeeds.
  panel.addEventListener('egi:community-navigation-approved', event => {
    const link = event.target.closest?.('a[href]');
    if (link && panel.contains(link)) navigationApproved();
  });
  // Document editorial guards run before this window-phase listener.
  view.addEventListener('click', event => {
    const link = event.target.closest?.('a[href]');
    if (!mobile.matches || !link || !panel.contains(link) || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.target === '_blank' || link.hasAttribute('download')) return;
    navigationApproved();
  });
  root.addEventListener('keydown', event => {
    if (!mobile.matches || !open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      render(false, {persist: true, focus: true});
    } else if (event.key === 'Tab') {
      const items = focusable();
      const first = items[0] || panel, last = items.at(-1) || panel;
      if (event.shiftKey && (root.activeElement === first || root.activeElement === panel || !panel.contains(root.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (root.activeElement === last || !panel.contains(root.activeElement))) {
        event.preventDefault(); first.focus();
      }
    }
  });
  mobile.addEventListener('change', () => render(preference(), {focus: true}));
  let transient = false;
  try {
    transient = view.sessionStorage.getItem(key + '.transient') === 'closed';
    view.sessionStorage.removeItem(key + '.transient');
  } catch { /* The documented first-use default remains available. */ }
  const initial = preference();
  render(mobile.matches && transient ? false : initial);
  html.dataset.communityNavReady = 'true';
  return {isOpen: () => open};
}

if (typeof document !== 'undefined') mountCommunityNavigation();
