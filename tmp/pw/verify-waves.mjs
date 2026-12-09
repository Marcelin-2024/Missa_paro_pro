import { createRequire } from 'node:module';
const require = createRequire('/tmp/pw/package.json');
const { chromium } = require('playwright-core');

const BASE_URL = 'http://localhost:3000';
const CHROME_PATH = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function installWaveObserver(page) {
  await page.addInitScript(() => {
    if (window !== window.top) return;
    if (window.__waveProbeInstalled) return;
    window.__waveProbeInstalled = true;
    window.__waveEvents = [];

    const record = (kind, detail) => {
      window.__waveEvents.push({
        t: performance.now(),
        kind,
        url: location.pathname + location.search,
        detail,
      });
    };

    const obs = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'attributes' && m.target instanceof Element) {
          if (m.target.id === 'missa-wave-portal' && m.attributeName === 'data-wave-phase') {
            const phase = m.target.getAttribute('data-wave-phase');
            const revealedLayer = m.target.querySelector('[data-dw-layer="revealed"]');
            const bodyHasTargetMarker = Boolean(
              document.body.querySelector('#payment-success-panel:not(.hidden)')
            );
            record('portal_phase', {
              phase,
              action: m.target.getAttribute('data-wave-action'),
              revealedOpacity: revealedLayer instanceof HTMLElement ? revealedLayer.style.opacity : null,
              hasCanvas: Boolean(m.target.querySelector('canvas')),
              bodyHasSuccessPanelVisible: bodyHasTargetMarker,
              bodyHeading: document.querySelector('h1, h2')?.textContent?.trim() || '',
            });
          }
        }
      }
    });

    const attachObserver = () => {
      if (!document.documentElement) return false;
      obs.observe(document.documentElement, {
        subtree: true,
        attributes: true,
        attributeFilter: ['data-wave-phase'],
      });
      return true;
    };

    if (!attachObserver()) {
      window.addEventListener('DOMContentLoaded', attachObserver, { once: true });
    }
  });
}

async function resetEvents(page) {
  await page.evaluate(() => {
    window.__waveEvents = [];
  });
}

async function getEvents(page) {
  return page.evaluate(() => window.__waveEvents || []);
}

async function runTests() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
  });

  const consoleErrors = [];
  const pageErrors = [];

  try {
    // =========================================================================
    // CONTEXTE 1 : DESKTOP (1440x900) — WebGL2 actif
    // =========================================================================
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage(); page.setDefaultTimeout(60000);
    let expectIntentional401 = false;
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (expectIntentional401 && text.includes('status of 401')) return;
        consoleErrors.push(text);
      }
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await installWaveObserver(page);

    const waitReady = async (p) => {
      await p.waitForFunction(
        () =>
          Boolean(window.missaValidationWave) &&
          (!document.querySelector('[data-border-beam]') ||
            Boolean(document.querySelector('.beam-wrapper'))),
        null,
        { timeout: 15000 }
      );
    };

    console.log('1) Navigations classiques SANS Distortion Waves...');
    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    await waitReady(page);
    const webgl2Ok = await page.evaluate(() => {
      const c = document.createElement('canvas');
      return Boolean(c.getContext('webgl2'));
    });
    console.log('   WebGL2 détecté:', webgl2Ok);
    assert(webgl2Ok, 'WebGL2 doit être actif sous SwiftShader');

    await resetEvents(page);
    await page.click('a[href="/page/inscription"]');
    await page.waitForURL('**/page/inscription');
    await page.waitForTimeout(200);
    assert((await getEvents(page)).length === 0, 'Navigation / -> /page/inscription ne doit PAS déclencher DistortionWave');

    await page.click('a[href="/demande-intention"]');
    await page.waitForURL('**/demande-intention');
    await page.waitForTimeout(200);
    assert((await getEvents(page)).length === 0, 'Navigation /page/inscription -> /demande-intention ne doit PAS déclencher DistortionWave');

    await page.click('a[href="/annuaire"]');
    await page.waitForURL('**/annuaire');
    await page.waitForTimeout(200);
    assert((await getEvents(page)).length === 0, 'Navigation -> /annuaire ne doit PAS déclencher DistortionWave');

    await page.goBack({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(200);
    assert((await getEvents(page)).length === 0, 'Bouton Retour navigateur (popstate) ne doit PAS déclencher DistortionWave');

    console.log('2) Connexion échouée (401) : AUCUN DistortionWave...');
    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    await waitReady(page);
    await resetEvents(page);
    expectIntentional401 = true;
    await page.fill('input[name="gmail"]', `inexistant.${Date.now()}@missaparo.com`);
    await page.fill('input[name="motdepasse"]', 'mauvais-mot-de-passe');
    await page.click('button[type="submit"]');
    await page.waitForSelector('.alert-error', { timeout: 15000 });
    expectIntentional401 = false;
    await waitReady(page);
    await page.waitForTimeout(250);
    const failedLoginEvents = await getEvents(page);
    assert(failedLoginEvents.length === 0, `Connexion échouée ne doit PAS déclencher DistortionWave (reçu ${failedLoginEvents.length})`);

    console.log('3) Connexion réussie -> verification.ejs -> Tableau de bord (synchronisation stricte)...');
    await resetEvents(page);
    await page.fill('input[name="gmail"]', 'marcelin@missaparo.com');
    await page.fill('input[name="motdepasse"]', 'password123');
    await page.click('button[type="submit"]');

    await page.waitForSelector('[data-verify-session-link]', { state: 'attached', timeout: 15000 });
    // Attendre que le portail repasse proprement à idle après onFinish
    await page.waitForFunction(
      () => document.getElementById('missa-wave-portal')?.getAttribute('data-wave-phase') === 'idle',
      null,
      { polling: 100, timeout: 30000 }
    );

    const loginEvents = await getEvents(page);
    console.log('   Événements login:', loginEvents.map((e) => `${e.detail.phase}(${e.detail.action || ''})`).join(' -> '));
    const prepLogin = loginEvents.find((e) => e.detail.phase === 'preparing');
    const animLogin = loginEvents.find((e) => e.detail.phase === 'animating');
    const idleLogin = loginEvents.find((e) => e.detail.phase === 'idle');
    assert(prepLogin && animLogin && idleLogin, 'Login réussi doit exécuter preparing -> animating -> idle');
    assert(prepLogin.detail.action === 'auth_login', 'Action doit être auth_login');
    assert(prepLogin.detail.revealedOpacity === '0', `Couche revealed doit être à opacity:0 au départ (reçu ${prepLogin.detail.revealedOpacity})`);
    assert(
      !prepLogin.detail.bodyHeading.includes('Connexion vérifiée'),
      'La nouvelle page ne doit PAS être dans document.body avant la fin de la vague'
    );
    assert(
      idleLogin.detail.bodyHeading.includes('Connexion vérifiée'),
      'La nouvelle page doit apparaître dans document.body exactement à la fin'
    );

    // Continuer vers le tableau de bord
    await resetEvents(page);
    await page.click('[data-verify-session-link]');
    await page.waitForFunction(
      () =>
        location.pathname.includes('/page/tableau_bords') &&
        document.getElementById('missa-wave-portal')?.getAttribute('data-wave-phase') === 'idle',
      null,
      { polling: 100, timeout: 30000 }
    );
    const verifyEvents = await getEvents(page);
    assert(
      verifyEvents.some((e) => e.detail.phase === 'preparing' && e.detail.action === 'auth_verify_access'),
      'Continuer vers mon espace doit déclencher auth_verify_access'
    );
    assert(
      verifyEvents.some((e) => e.detail.phase === 'idle'),
      'La vague verify_access doit se terminer proprement (retour à idle)'
    );

    console.log('4) Navigation interne Tableau de bord SANS DistortionWave...');
    await resetEvents(page);
    await page.waitForFunction(() => Boolean(window.missaDashboardNav), null, { timeout: 10000 });
    await page.waitForSelector('#sidebar-nav .nav-link[data-section="payments"]', { timeout: 10000 });
    await page.click('#sidebar-nav .nav-link[data-section="payments"]');
    await page.waitForFunction(
      () => new URLSearchParams(location.search).get('section') === 'payments',
      null,
      { timeout: 10000 }
    );
    await page.click('#sidebar-nav .nav-link[data-section="masses"]');
    await page.waitForFunction(
      () => new URLSearchParams(location.search).get('section') === 'masses',
      null,
      { timeout: 10000 }
    );
    await page.click('#sidebar-nav .nav-link[data-section="overview"]');
    await page.waitForFunction(
      () => new URLSearchParams(location.search).get('section') === 'overview',
      null,
      { timeout: 10000 }
    );
    await page.waitForTimeout(200);
    assert((await getEvents(page)).length === 0, 'Onglets sidebar dashboard ne doivent PAS déclencher DistortionWave');

    // Notifications & paramètres + Logout sans DistortionWave
    const notifToggle = page.locator('#notification-btn');
    if (await notifToggle.count()) {
      await notifToggle.click();
      await page.waitForTimeout(150);
    }
    assert((await getEvents(page)).length === 0, 'Notifications ne doivent PAS déclencher DistortionWave');

    await page.click('[data-logout-btn]');
    await page.waitForURL(`${BASE_URL}/`, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForTimeout(200);
    assert((await getEvents(page)).length === 0, 'Déconnexion ne doit PAS déclencher DistortionWave');

    await context.close();

    const context2 = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const fidelePage = await context2.newPage(); fidelePage.setDefaultTimeout(60000);
    fidelePage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    fidelePage.on('pageerror', (err) => pageErrors.push(err.message));
    await installWaveObserver(fidelePage);

    console.log('5) Inscription échouée vs Inscription réussie...');
    await fidelePage.goto(`${BASE_URL}/page/inscription`, { waitUntil: 'domcontentloaded' });
    await waitReady(fidelePage);
    // Choisir province / diocèse / paroisse
    await fidelePage.waitForFunction(() => document.querySelectorAll('#provinceId option').length > 1);
    const provVal = await fidelePage.evaluate(() => document.querySelectorAll('#provinceId option')[1].getAttribute('value'));
    await fidelePage.selectOption('#provinceId', provVal);
    await fidelePage.waitForFunction(() => !document.querySelector('#dioceseId').disabled && document.querySelectorAll('#dioceseId option').length > 1);
    const diocVal = await fidelePage.evaluate(() => document.querySelectorAll('#dioceseId option')[1].getAttribute('value'));
    await fidelePage.selectOption('#dioceseId', diocVal);
    await fidelePage.waitForFunction(() => !document.querySelector('#parishId').disabled && document.querySelectorAll('#parishId option').length > 1);
    const parishVal = await fidelePage.evaluate(() => {
      const opts = Array.from(document.querySelectorAll('#parishId option'));
      const real = opts.find((o) => o.value && o.value !== '__missing__');
      return real ? real.value : '';
    });
    await fidelePage.selectOption('#parishId', parishVal);

    // Cas A : mots de passe différents (échec client) -> AUCUN DistortionWave
    await resetEvents(fidelePage);
    await fidelePage.fill('input[name="nom_complet"]', 'Test Fidèle Wave');
    await fidelePage.fill('input[name="telephone"]', '+225 07 11 22 33 44');
    const uniqueEmail = `wave.test.${Date.now()}@missaparo.ci`;
    await fidelePage.fill('input[name="gmail"]', uniqueEmail);
    await fidelePage.fill('input[name="motdepasse"]', 'PassWord123!');
    await fidelePage.fill('input[name="confirmationmotdepasse"]', 'AutrePass123!');
    await fidelePage.click('button[type="submit"]');
    await fidelePage.waitForSelector('#password-match-error:not(.hidden)');
    await fidelePage.waitForTimeout(150);
    assert((await getEvents(fidelePage)).length === 0, 'Erreur inscription ne doit PAS déclencher DistortionWave');

    // Cas B : inscription valide -> DistortionWave vers '/'
    await resetEvents(fidelePage);
    await fidelePage.fill('input[name="confirmationmotdepasse"]', 'PassWord123!');
    await fidelePage.click('button[type="submit"]');
    await fidelePage.waitForFunction(
      () =>
        location.pathname === '/' &&
        document.getElementById('missa-wave-portal')?.getAttribute('data-wave-phase') === 'idle',
      null,
      { polling: 100, timeout: 30000 }
    );
    const signupEvents = await getEvents(fidelePage);
    assert(
      signupEvents.some((e) => e.detail.phase === 'preparing' && e.detail.action === 'signup'),
      'Inscription réussie doit déclencher DistortionWave (signup)'
    );
    assert(
      signupEvents.some((e) => e.detail.phase === 'idle'),
      'Vague inscription doit se terminer proprement'
    );

    console.log('6) Confirmation d’intention de messe + Paiement échoué & réussi...');
    await fidelePage.goto(`${BASE_URL}/demande-intention`, { waitUntil: 'domcontentloaded' });
    await waitReady(fidelePage);
    await fidelePage.waitForFunction(() => document.querySelectorAll('#provinceId option').length > 1);
    await fidelePage.selectOption('#provinceId', provVal);
    await fidelePage.waitForFunction(() => !document.querySelector('#dioceseId').disabled && document.querySelectorAll('#dioceseId option').length > 1);
    await fidelePage.selectOption('#dioceseId', diocVal);
    await fidelePage.waitForFunction(() => !document.querySelector('#parishId').disabled && document.querySelectorAll('#parishId option').length > 1);
    await fidelePage.selectOption('#parishId', parishVal);

    await fidelePage.fill('#requesterName', 'Marie-Claire Kouassi');
    await fidelePage.fill('#requesterPhone', '+225 07 88 99 00 11');
    await fidelePage.fill('#requesterEmail', 'marie.kouassi@exemple.ci');
    await fidelePage.fill('#objet', 'Action de grâce pour la paix familiale');
    await fidelePage.fill('#details', 'Action de grâce pour la paix et la santé de toute la famille.');

    await resetEvents(fidelePage);
    await fidelePage.click('form[action="/page/demande-intention"] button[type="submit"]');
    await fidelePage.waitForSelector('.alert-success .credential-code', { state: 'attached', timeout: 15000 });
    await fidelePage.waitForFunction(
      () => document.getElementById('missa-wave-portal')?.getAttribute('data-wave-phase') === 'idle',
      null,
      { polling: 100, timeout: 30000 }
    );
    const intentionEvents = await getEvents(fidelePage);
    const prepInt = intentionEvents.find((e) => e.detail.phase === 'preparing');
    assert(prepInt && prepInt.detail.action === 'intention_confirm', 'Confirmation intention doit déclencher intention_confirm');
    assert(prepInt.detail.revealedOpacity === '0', 'La confirmation intention ne doit pas apparaître avant la vague');

    const trackingRef = (await fidelePage.locator('.alert-success .credential-code').textContent())?.trim();
    console.log('   Intention créée:', trackingRef);
    assert(trackingRef && trackingRef.startsWith('INT-'), `Référence tracking invalide: ${trackingRef}`);

    // Aller sur la page de paiement (navigation classique sans wave)
    await resetEvents(fidelePage);
    await fidelePage.click(`a[href*="/paiement/${encodeURIComponent(trackingRef)}"]`);
    await fidelePage.waitForURL(`**/paiement/${trackingRef}`, { timeout: 10000 });
    await fidelePage.waitForTimeout(200);
    assert((await getEvents(fidelePage)).length === 0, 'Navigation vers page de paiement AVANT confirmation ne doit PAS déclencher DistortionWave');

    // Paiement simulé ÉCHOUÉ -> AUCUN DistortionWave
    await resetEvents(fidelePage);
    await fidelePage.click('[data-select-provider="WAVE"]');
    await fidelePage.fill('#checkout-phone', '0707070707');
    await fidelePage.selectOption('#checkout-scenario', 'FAILED');
    await fidelePage.click('#confirm-payment-btn');
    await fidelePage.waitForSelector('#payment-failure-panel:not(.hidden)', { timeout: 15000 });
    await fidelePage.waitForTimeout(250);
    assert((await getEvents(fidelePage)).length === 0, 'Paiement échoué ne doit PAS déclencher DistortionWave');

    // Réessai paiement simulé RÉUSSI -> DistortionWave SYNCHRONISÉ
    await resetEvents(fidelePage);
    await fidelePage.selectOption('#retry-scenario-select', 'SUCCESS');
    await fidelePage.click('#retry-payment-btn');
    await fidelePage.waitForSelector('#payment-success-panel:not(.hidden)', { state: 'attached', timeout: 15000 });
    await fidelePage.waitForFunction(
      () => document.getElementById('missa-wave-portal')?.getAttribute('data-wave-phase') === 'idle',
      null,
      { polling: 100, timeout: 30000 }
    );

    const payEvents = await getEvents(fidelePage);
    const payPrep = payEvents.find((e) => e.detail.phase === 'preparing');
    const payIdle = payEvents.find((e) => e.detail.phase === 'idle');
    assert(payPrep && payPrep.detail.action === 'payment_success', 'Paiement réussi doit déclencher payment_success');
    assert(!payPrep.detail.bodyHasSuccessPanelVisible, 'Le reçu NE DOIT PAS être visible dans le DOM réel avant la fin de la vague');
    assert(payPrep.detail.revealedOpacity === '0', 'revealedContent doit rester caché (opacity 0) avant le passage de la vague');
    assert(Boolean(payIdle), 'La vague paiement doit se terminer proprement (idle)');

    const receiptAmount = await fidelePage.locator('#receipt-amount').textContent();
    const receiptStatusVisible = await fidelePage.locator('#payment-success-panel:not(.hidden)').count();
    console.log('   Reçu paiement affiché:', receiptAmount, 'count:', receiptStatusVisible);
    assert(receiptStatusVisible === 1 && receiptAmount && receiptAmount.includes('XOF'), 'Reçu paiement complet doit être visible une seule fois');

    console.log('7) Test Fallback WebGL2 indisponible + prefers-reduced-motion + Mobile 390x844...');
    await context2.close();

    // Contexte Mobile 390x844 avec reducedMotion='reduce'
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const mobilePage = await mobileCtx.newPage(); mobilePage.setDefaultTimeout(60000);
    mobilePage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    mobilePage.on('pageerror', (err) => pageErrors.push(err.message));
    await installWaveObserver(mobilePage);

    await mobilePage.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    await waitReady(mobilePage);
    // Simuler aussi absence WebGL2 pour valider les 2 fallbacks ensemble
    await mobilePage.evaluate(() => {
      window.__MISSA_FORCE_NO_WEBGL2 = true;
    });
    await mobilePage.fill('input[name="gmail"]', 'marcelin@missaparo.com');
    await mobilePage.fill('input[name="motdepasse"]', 'password123');
    await mobilePage.click('button[type="submit"]');
    await mobilePage.waitForSelector('[data-verify-session-link]', { state: 'attached', timeout: 15000 });
    await mobilePage.waitForFunction(
      () => document.getElementById('missa-wave-portal')?.getAttribute('data-wave-phase') === 'idle',
      null,
      { polling: 100, timeout: 30000 }
    );

    await mobilePage.click('[data-verify-session-link]');
    await mobilePage.waitForFunction(
      () =>
        location.pathname.includes('/page/tableau_bords') &&
        document.getElementById('missa-wave-portal')?.getAttribute('data-wave-phase') === 'idle',
      null,
      { polling: 100, timeout: 30000 }
    );

    // Tester drawer mobile sans DistortionWave
    await resetEvents(mobilePage);
    await mobilePage.waitForFunction(() => Boolean(window.missaDashboardNav), null, { timeout: 10000 });
    await mobilePage.click('[data-drawer-toggle]');
    await mobilePage.waitForSelector('#app-sidebar.is-open', { timeout: 5000 });
    await mobilePage.click('#sidebar-nav .nav-link[data-section="payments"]');
    await mobilePage.waitForFunction(
      () => new URLSearchParams(location.search).get('section') === 'payments',
      null,
      { timeout: 10000 }
    );
    assert((await getEvents(mobilePage)).length === 0, 'Drawer mobile et navigation section ne doivent PAS déclencher DistortionWave');

    await mobileCtx.close();

    assert(consoleErrors.length === 0, `Erreurs console détectées: ${consoleErrors.join(' | ')}`);
    assert(pageErrors.length === 0, `Erreurs page détectées: ${pageErrors.join(' | ')}`);

    console.log('✅ TOUS LES SCÉNARIOS PLAYWRIGHT DESKTOP + MOBILE + FALLBACKS ONT RÉUSSI SANS ERREUR.');
  } finally {
    await browser.close();
  }
}

runTests().catch((err) => {
  console.error('❌ ÉCHEC TEST PLAYWRIGHT:', err);
  process.exit(1);
});
