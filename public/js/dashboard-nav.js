(function setupDashboardNavigation() {
  if (window.__missaDashboardNavBound) return;
  window.__missaDashboardNavBound = true;
  let sectionNavigationPending = false;

  function getMainContent() {
    return document.getElementById('main-content');
  }

  function getSidebarNav() {
    return document.getElementById('sidebar-nav');
  }

  function closeMobileDrawer() {
    const sidebar = document.getElementById('app-sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    const toggle = document.querySelector('[data-drawer-toggle]');
    if (sidebar) sidebar.classList.remove('is-open');
    if (backdrop) backdrop.classList.remove('is-open');
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
  }

  function setActiveNavLink(triggerEl, sectionKey) {
    const sidebarNav = getSidebarNav();
    if (sidebarNav) {
      sidebarNav.querySelectorAll('.nav-link').forEach((btn) => {
        btn.classList.remove('active');
        btn.removeAttribute('aria-current');
      });
      if (!triggerEl && sectionKey) {
        triggerEl = sidebarNav.querySelector(`.nav-link[data-section="${sectionKey}"]`);
      }
    }
    if (triggerEl) {
      triggerEl.classList.add('active');
      triggerEl.setAttribute('aria-current', 'page');
    }
  }

  async function loadSection(refreshUrl, sectionKey, triggerEl, explicitSourceEl) {
    const mainContent = getMainContent();
    if (!refreshUrl || !mainContent) return;
    if (sectionNavigationPending || window.missaWave?.isTransitioning?.()) return;
    sectionNavigationPending = true;

    const sourceEl = explicitSourceEl || triggerEl || null;
    const sourceRect =
      sourceEl && typeof sourceEl.getBoundingClientRect === 'function'
        ? sourceEl.getBoundingClientRect()
        : null;

    closeMobileDrawer();

    mainContent.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch(refreshUrl, {
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      });
      if (!response.ok) {
        throw new Error('Impossible de charger cette section.');
      }
      const html = await response.text();

      const updateUrl = () => {
        if (sectionKey) {
          const nextUrl = new URL(window.location.href);
          if (nextUrl.searchParams.get('section') !== sectionKey) {
            nextUrl.searchParams.set('section', sectionKey);
            window.history.pushState({ missaSection: sectionKey }, '', nextUrl.toString());
          }
        }
      };

      const onAfterSwap = () => {
        setActiveNavLink(triggerEl, sectionKey);
        updateUrl();
      };

      if (window.missaWave?.transitionSection) {
        await window.missaWave.transitionSection(html, {
          sourceEl,
          sourceRect,
          targetUrl: sectionKey ? `/page/tableau_bords?section=${sectionKey}` : refreshUrl,
          onAfterSwap,
        });
      } else {
        mainContent.innerHTML = html;
        onAfterSwap();
        window.missaUI?.applyFilters?.();
        window.missaBorderBeam?.mount?.();
      }
    } catch (error) {
      console.error(error);
    } finally {
      mainContent.removeAttribute('aria-busy');
      closeMobileDrawer();
      sectionNavigationPending = false;
    }
  }

  function registerApi() {
    window.missaDashboardNav = {
      reloadActiveSection: async function reloadActiveSection() {
        const sidebarNav = getSidebarNav();
        const active = sidebarNav ? sidebarNav.querySelector('.nav-link.active') : null;
        const url = active ? active.getAttribute('data-refresh-url') : '/refresh/refresh_firt';
        const section = active ? active.getAttribute('data-section') : 'overview';
        await loadSection(url, section, active, active);
      },
    };
  }

  window.missaInitDashboardNav = registerApi;
  registerApi();

  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const navLink = target.closest('#sidebar-nav .nav-link[data-refresh-url]');
    if (navLink) {
      event.preventDefault();
      const refreshUrl = navLink.getAttribute('data-refresh-url');
      const sectionKey = navLink.getAttribute('data-section');
      void loadSection(refreshUrl, sectionKey, navLink, navLink);
      return;
    }

    const navTrigger = target.closest('[data-nav-target]');
    if (navTrigger) {
      event.preventDefault();
      const sectionKey = navTrigger.getAttribute('data-nav-target');
      const sidebarNav = getSidebarNav();
      const matchingLink = sidebarNav
        ? sidebarNav.querySelector(`.nav-link[data-section="${sectionKey}"]`)
        : null;
      if (matchingLink instanceof HTMLElement) {
        const refreshUrl = matchingLink.getAttribute('data-refresh-url');
        void loadSection(refreshUrl, sectionKey, matchingLink, navTrigger);
      }
      return;
    }

    const logoutBtn = target.closest('[data-logout-btn]');
    if (logoutBtn) {
      event.preventDefault();
      if (window.missaWave?.navigate) {
        void window.missaWave.navigate('/page/logout', {
          source: logoutBtn,
          palette: 'mono',
        });
      } else {
        window.location.href = '/page/logout';
      }
    }
  });
})();
