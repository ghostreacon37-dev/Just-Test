// flows.js - Step orchestration for HumanBrowserBot
const { humanClick, humanScroll, humanWheelScroll, humanMicroActions, humanHover, humanTextSelection, initRandomMousePosition } = require('./humanActions');
const { pickViewport } = require('./randomProfile');
const { sleep, rand } = require('./utils');
const cfg = require('../config');

// ---- Page load check (targeted website) ----
// Wait up to loadWaitMs (from command --wait=ms) for the page to load.
// Error pages (e.g. "This site can't be reached") are NOT loaded. If not loaded, refresh cfg.refreshCount times (default 2, --refresh=N). If still not loaded, caller terminates with reason.
async function getPageLoadState(page) {
  try {
    const url = page.url();
    if (!url || url === 'about:blank') return null;
    return await page.evaluate(() => {
      // Chrome error pages ("This site can't be reached") also reach readyState=complete,
      // so they must NOT count as loaded - detect error text/DOM and report 'error' once settled.
      const errEl = document.querySelector('#main-frame-error, #error-information-popup-container');
      const rawText = document.body ? (document.body.innerText || '') : '';
      const text = rawText.replace(/\u2019/g, "'").slice(0, 3000).toLowerCase();
      const errorPhrases = [
        "site can't be reached",
        'err_connection_', 'err_name_not_resolved', 'err_timed_out', 'err_internet_disconnected',
        'err_invalid_', 'err_ssl_', 'err_cert_', 'err_empty_response', 'err_too_many_redirects',
        'err_network_changed', 'err_address_unreachable', 'dns_probe_', 'no internet',
        'this webpage is not available', 'webpage not available',
      ];
      if (errEl || errorPhrases.some((p) => text.includes(p))) {
        return document.readyState === 'complete' ? 'error' : document.readyState;
      }
      return document.readyState;
    }).catch(() => null);
  } catch (_) { return null; }
}

async function isPageLoaded(page) {
  const state = await getPageLoadState(page);
  return state === 'interactive' || state === 'complete';
}

async function waitForPageLoaded(page, timeoutMs) {
  const started = Date.now();
  const timeout = timeoutMs || 60000;
  while (Date.now() - started < timeout) {
    const state = await getPageLoadState(page);
    if (state === 'interactive' || state === 'complete') return { loaded: true, elapsedMs: Date.now() - started };
    if (state === 'error') return { loaded: false, error: true, elapsedMs: Date.now() - started };
    await sleep(500);
  }
  return { loaded: await isPageLoaded(page), elapsedMs: Date.now() - started };
}

async function ensureTargetPageLoaded(page, cfg) {
  const loadWaitMs = cfg.loadWaitMs || 60000;
  const totalStarted = Date.now();
  try {
    if ((!page.url() || page.url() === 'about:blank') && cfg.target) {
      console.log('  [LOAD] Target page not opened yet - opening: ' + cfg.target);
      await page.goto(cfg.target, { waitUntil: 'domcontentloaded', timeout: loadWaitMs }).catch(() => {});
    }
  } catch (_) {}

  let wait = await waitForPageLoaded(page, loadWaitMs);
  if (wait.loaded) {
    console.log('  [LOAD] ✅ Page loaded in ~' + Math.round(wait.elapsedMs / 1000) + 's URL: ' + page.url());
    return { loaded: true, elapsedMs: wait.elapsedMs, reloadAttempts: 0, url: page.url() };
  }

  const refreshCount = (cfg.refreshCount === undefined || cfg.refreshCount === null || isNaN(cfg.refreshCount) || cfg.refreshCount < 0) ? 2 : cfg.refreshCount;
  console.log('  [LOAD] ❌ Page not loaded (or error page like "This site can\'t be reached") after waiting ' + loadWaitMs + 'ms - refreshing ' + refreshCount + ' time(s)...');
  for (let attempt = 1; attempt <= refreshCount; attempt++) {
    console.log('  [LOAD] Refresh ' + attempt + '/' + refreshCount + '...');
    try { await page.reload({ waitUntil: 'domcontentloaded', timeout: loadWaitMs }).catch(() => {}); } catch (_) {}
    wait = await waitForPageLoaded(page, loadWaitMs);
    if (wait.loaded) {
      console.log('  [LOAD] ✅ Page loaded after refresh ' + attempt + '/' + refreshCount + ' URL: ' + page.url());
      return { loaded: true, elapsedMs: Date.now() - totalStarted, reloadAttempts: attempt, url: page.url() };
    }
    console.log('  [LOAD] ❌ Still not loaded/error page after refresh ' + attempt + '/' + refreshCount);
  }

  const reason = 'Target page did not load (or error page) after waiting ' + loadWaitMs + 'ms and refreshing ' + refreshCount + ' time(s). URL: ' + page.url();
  console.log('  [BOT TERMINATED] Reason: ' + reason);
  return { loaded: false, elapsedMs: Date.now() - totalStarted, reloadAttempts: refreshCount, url: page.url(), reason };
}

// ---- Button recheck + refresh + backup trio ----
// Normal path unchanged: if CURRENT button is found, return it and caller clicks it as before.
// Only if current is missing: recheck whole page 2 times, then refresh page 2 times, searching
// the trio (before = previous clicked button, current = missing button, after = next step's button)
// each time, in that priority order. Before/after found -> return it, caller clicks it as BACKUP
// and continues the bot (after-button also covers "current already clicked by mistake/forgot").
// No trio button found after rechecks + 2 refreshes -> return null (caller terminates with reason).
async function findWithRechecks(page, findFn, label, cfg, prevFindFn, prevLabel, nextFindFn, nextLabel) {
  async function searchTrio() {
    const current = await findFn().catch(() => null);
    if (current) return { el: current, kind: 'current' };
    if (prevFindFn) {
      const prev = await prevFindFn().catch(() => null);
      if (prev) return { el: prev, kind: 'before' };
    }
    if (nextFindFn) {
      const next = await nextFindFn().catch(() => null);
      if (next) return { el: next, kind: 'after' };
    }
    return { el: null, kind: null };
  }
  function foundMessage(result) {
    if (result.kind === 'before') return 'Before button ' + prevLabel + ' found while looking for ' + label + ' - clicking it as backup and continuing bot...';
    if (result.kind === 'after') return 'After button ' + nextLabel + ' found while looking for ' + label + ' (current may already be clicked) - clicking it as backup and continuing bot...';
    return label + ' found';
  }

  let found = await findFn().catch(() => null);
  if (found) return found;
  for (let recheck = 1; recheck <= 2; recheck++) {
    console.log('  [RECHECK] ' + label + ' not found - rechecking whole page trio (before/current/after) (' + recheck + '/2)...');
    await sleep(2000);
    const result = await searchTrio();
    if (result.el) {
      console.log('  [RECHECK] ✅ ' + foundMessage(result) + ' (recheck ' + recheck + '/2)');
      return result.el;
    }
  }
  const loadWaitMs = (cfg && cfg.loadWaitMs) || 60000;
  for (let attempt = 1; attempt <= 2; attempt++) {
    console.log('  [REFRESH] ' + label + ' still not found - refreshing page (' + attempt + '/2) and searching trio again...');
    try { await page.reload({ waitUntil: 'domcontentloaded', timeout: loadWaitMs }).catch(() => {}); } catch (_) {}
    await sleep(3000);
    const result = await searchTrio();
    if (result.el) {
      console.log('  [REFRESH] ✅ ' + foundMessage(result) + ' (refresh ' + attempt + '/2)');
      return result.el;
    }
    console.log('  [REFRESH] ❌ No trio button found after refresh ' + attempt + '/2');
  }
  console.log('  [BOT TERMINATED] Reason: ' + label + ' not found after rechecking whole page twice and refreshing page 2 times (also searched before/after buttons).');
  return null;
}

async function runTabFlow({ page, browser, cfg: passedCfg, run, tabIndex, profile: passedProfile }) {
  const started = Date.now();
  const cfg = passedCfg || require('../config');
  let refClicked = false;
  const uaInfo = passedProfile && passedProfile.uaInfo ? passedProfile.uaInfo : null;
  const viewport = (passedProfile && passedProfile.viewport) || pickViewport(uaInfo);

  // PRE-FLOW: target -> new tab(domain1) -> browse -> scroll -> new tab(domain2) -> old flow
  const domain1 = cfg.preFlowDomain1 || 'blogspot';
  const domain2 = cfg.preFlowDomain2 || 'tinyurl';

  let loadInfo = null;

  try {
    // Already on target page (navigated by testbot.js)
    console.log('  [PRE-FLOW] On target page: ' + cfg.target);
    loadInfo = await ensureTargetPageLoaded(page, cfg);
    if (!loadInfo.loaded) {
      const reason = loadInfo.reason || 'Target page did not load.';
      return { tab: tabIndex, success: false, step: 'load', reason, error: reason };
    }
    await sleep(3000);

    if (uaInfo && uaInfo.ua) await page.setUserAgent(uaInfo.ua).catch(() => {});
    await initRandomMousePosition(page);

    // Browse target for 10-20 seconds
    const preBrowse1 = cfg.randMinMax(10000, 20000);
    console.log('  [PRE-FLOW] Browsing target for ~' + Math.round(preBrowse1 / 1000) + 's...');
    await humanMicroActions(page, preBrowse1, { debug: cfg.debug });

    // Scan whole page for domain1 containing link (matches any TLD or random path suffix)
    console.log('  [PRE-FLOW] Scanning whole page for ' + domain1 + ' link...');
    const domain1Link = await findLinkContaining(page, domain1, cfg.debug);
    if (!domain1Link) {
      console.log('  [PRE-FLOW] ❌ No ' + domain1 + ' link found on target - terminating process');
      return { tab: tabIndex, success: false, step: 'pre-flow', error: domain1 + ' link not found' };
    }

    const domain1Href = await domain1Link.evaluate((node) => node.getAttribute('href') || '').catch(() => '');
    console.log('  [PRE-FLOW] Found ' + domain1 + ' link: ' + domain1Href + ' ! Opening in NEW TAB...');

    // Open domain1 in a NEW TAB
    const d1Page = await browser.newPage();
    await d1Page.setViewport(viewport);
    if (uaInfo && uaInfo.ua) await d1Page.setUserAgent(uaInfo.ua).catch(() => {});
    await d1Page.goto(domain1Href, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    // DOMAIN1 LOAD CHECK: if not loaded / "This site can't be reached", refresh cfg.refreshCount times (default 2).
    // Works after refresh -> continue. Still failing -> terminate with reason.
    const d1Load = await ensureTargetPageLoaded(d1Page, { ...cfg, target: domain1Href });
    if (!d1Load.loaded) {
      const reason = 'Domain1 page did not load: ' + (d1Load.reason || 'unknown load error');
      return { tab: tabIndex, success: false, step: 'load-domain1', reason, error: reason };
    }
    await sleep(3000);
    await d1Page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {});
    await initRandomMousePosition(d1Page);

    // Properly browse domain1 page with real wheel scrolling + human actions
    console.log('  [PRE-FLOW] Properly browsing ' + domain1 + ' page...');
    await humanWheelScroll(d1Page, { times: 8, minPx: 500, maxPx: 1000, minDelay: 800, maxDelay: 1500 });
    await humanMicroActions(d1Page, cfg.randMinMax(10000, 27000), { debug: cfg.debug });

    // Scan domain1 page for domain2 containing link
    console.log('  [PRE-FLOW] Scanning ' + domain1 + ' page for ' + domain2 + ' link...');
    const domain2Link = await findLinkContaining(d1Page, domain2, cfg.debug);
    if (!domain2Link) {
      console.log('  [PRE-FLOW] ❌ No ' + domain2 + ' link found on ' + domain1 + ' page - terminating process');
      return { tab: tabIndex, success: false, step: 'pre-flow', error: domain2 + ' link not found' };
    }

    const domain2Href = await domain2Link.evaluate((node) => node.getAttribute('href') || '').catch(() => '');
    console.log('  [PRE-FLOW] Found ' + domain2 + ' link: ' + domain2Href + ' ! Opening in NEW TAB...');

    // Open domain2 in a NEW TAB
    const d2Page = await browser.newPage();
    await d2Page.setViewport(viewport);
    if (uaInfo && uaInfo.ua) await d2Page.setUserAgent(uaInfo.ua).catch(() => {});
    await d2Page.goto(domain2Href, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    // DOMAIN2 LOAD CHECK: if not loaded / "This site can't be reached", refresh cfg.refreshCount times (default 2).
    // Works after refresh -> continue. Still failing -> terminate with reason.
    const d2Load = await ensureTargetPageLoaded(d2Page, { ...cfg, target: domain2Href });
    if (!d2Load.loaded) {
      const reason = 'Domain2 page did not load: ' + (d2Load.reason || 'unknown load error');
      return { tab: tabIndex, success: false, step: 'load-domain2', reason, error: reason };
    }
    // Lowered time after going to domain2 (goto sleeps only; Step1 waits unchanged)
    await sleep(1000);
    await d2Page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 10000 }).catch(() => {});
    await initRandomMousePosition(d2Page);

    // Switch to d2Page so old flow continues on the tinyurl tab
    page = d2Page;
    console.log('  [PRE-FLOW] ✅ Switched to ' + domain2 + ' tab. Continuing old flow...');

  } catch (e) {
    if (cfg.debug) console.log('  pre-flow error:', e && (e.message || e));
    return { tab: tabIndex, success: false, step: 'pre-flow', error: e && e.message };
  }

  // STEP 1: Wait on current page (already on domain2/tinyurl tab), then click Open
  try {
    console.log('  [STEP 1] Waiting on current page...');
    await sleep(3000);
    try {
      await page.screenshot({ path: 'screenshot_start_' + Date.now() + '.png' });
      console.log('  [SCREENSHOT] Initial page saved');
    } catch (e) {}
    console.log('  [STEP 1] Page ready. Now waiting before scanning for Open button...');
    await sleep(5000);
    const wait1 = cfg.randMinMax(cfg.step1WaitBeforeOpen.min, cfg.step1WaitBeforeOpen.max);
    if (cfg.debug) console.log('  step-1 wait ~' + Math.round(wait1 / 1000) + 's before Open');
    await humanMicroActions(page, wait1, { debug: cfg.debug });
    console.log('  [STEP 1] Scanning page for Open button (exact text match)...');
    const openButton = await findWithRechecks(page, () => findOpenButton(page, cfg.debug), 'Open button (STEP 1)', cfg, null, null, () => findNextButton(page, cfg.debug), 'Next button (STEP 2)');
    if (!openButton) {
      if (cfg.debug) console.log('  step-1: Open button not found');
      console.log('  [STEP 1] No Open button found - trying to scan all buttons...');
      const allBtns = await page.$$('button, a').catch(() => []);
      console.log('  [STEP 1] Found ' + allBtns.length + ' buttons/links on page');
      try {
        await page.screenshot({ path: 'screenshot_step1_' + Date.now() + '.png' });
        console.log('  [STEP 1] Screenshot saved: screenshot_step1_' + Date.now() + '.png');
      } catch (e) {}
      const reason = 'Open button not found after rechecking whole page twice and refreshing page 2 times, also searched Next button (STEP 1)';
      return { tab: tabIndex, success: false, step: 1, reason, error: reason };
    }
    console.log('  [STEP 1] Found button! Clicking it...');
    const clicked = await humanClick(page, openButton, { debug: cfg.debug });
    if (!clicked) {
      console.log('  [STEP 1] Failed to click Open button');
      const reason = 'Failed to click Open button (STEP 1)';
      return { tab: tabIndex, success: false, step: 1, reason, error: reason };
    }
    console.log('  [STEP 1] ✅ Button CLICKED successfully!');
    console.log('  [STEP 1] Waiting before moving to next step...');
    const wait2 = cfg.randMinMax(cfg.step2WaitAfterOpen.min, cfg.step2WaitAfterOpen.max);
    if (cfg.debug) console.log('  step-2 wait ~' + Math.round(wait2 / 1000) + 's after Open');
    await humanMicroActions(page, wait2, { debug: cfg.debug });
    console.log('  [STEP 1] Wait complete. Moving to Step 2...');
    await sleep(3000);
    const nextButton = await findWithRechecks(page, () => findNextButton(page, cfg.debug), 'Next button (STEP 2)', cfg, () => findOpenButton(page, cfg.debug), 'Open button (STEP 1)', () => findContinueButton(page, cfg.debug), 'Continue button (STEP 4)');
    if (!nextButton) {
      const reason = 'Next button not found after rechecking whole page twice and refreshing page 2 times, also searched Open and Continue buttons (STEP 2)';
      return { tab: tabIndex, success: false, step: 2, reason, error: reason };
    }
    console.log('  [STEP 2] Found button! Clicking it...');
    await humanClick(page, nextButton, { debug: cfg.debug });
    console.log('  [STEP 2] ✅ Button CLICKED!');
    const scrollDownAppears = await checkScrollDown(page, cfg.debug);
    if (scrollDownAppears) {
      console.log('  [STEP 2] Scroll Down appeared! Scrolling down...');
      await humanScroll(page, { maxBursts: 3, maxViewports: 1 });
      console.log('  [STEP 2] ✅ Scrolled down!');
    } else {
      console.log('  [STEP 2] No Scroll Down element found');
    }
    const wait3 = cfg.randMinMax(cfg.step2ScrollWait.min, cfg.step2ScrollWait.max);
    if (cfg.debug) console.log('  step-2 extra wait ~' + Math.round(wait3 / 1000) + 's');
    await humanMicroActions(page, wait3, { debug: cfg.debug });
  } catch (e) {
    if (cfg.debug) console.log('  step-1/2 error:', e && (e.message || e));
    return { tab: tabIndex, success: false, step: 1, error: e && e.message };
  }

  // Wait between Step 2 and Step 3
  console.log('  [PAUSE] Resting between Step 2 and Step 3 (with micro-actions)...');
  await humanMicroActions(page, cfg.randMinMax(5000, 10000), { debug: cfg.debug });

  // STEP 3: Click Open, reload, 67/100 probability
  try {
    const openButton2 = await findWithRechecks(page, () => findOpenButton(page, cfg.debug), 'Open button (STEP 3)', cfg, () => findNextButton(page, cfg.debug), 'Next button (STEP 2)', () => findContinueButton(page, cfg.debug), 'Continue button (STEP 4)');
    if (!openButton2) {
      const reason = 'Open button not found after rechecking whole page twice and refreshing page 2 times, also searched Next and Continue buttons (STEP 3)';
      return { tab: tabIndex, success: false, step: 3, reason, error: reason };
    }
    console.log('  [STEP 3] Found button! Clicking...');
    await humanClick(page, openButton2, { debug: cfg.debug });
    console.log('  [STEP 3] ✅ Button CLICKED!');
    console.log('  [STEP 3] Reloading page...');
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    await sleep(5000);
    console.log('  [STEP 3] Page reloaded and rendered!');
    const probCheck = cfg.checkProbability(cfg.step3Probability);
    console.log('  [STEP 3] Probability check: ' + cfg.step3Probability + '% -> ' + (probCheck ? 'PASSED ✅' : 'FAILED ❌'));
    if (probCheck) {
      console.log('  [STEP 3] Scrolling for humanize...');
      await humanScroll(page, { maxBursts: rand(2, 5), maxViewports: 2 });
      console.log('  [STEP 3] ✅ Scrolled for humanize!');
    } else {
      console.log('  [STEP 3] Skipping scroll (probability failed)');
    }
    const wait4 = cfg.randMinMax(cfg.step3WaitAfterClick.min, cfg.step3WaitAfterClick.max);
    if (cfg.debug) console.log('  step-3 wait ~' + Math.round(wait4 / 1000) + 's');
    await humanMicroActions(page, wait4, { debug: cfg.debug });
  } catch (e) {
    if (cfg.debug) console.log('  step-3 error:', e && (e.message || e));
  }

  // Wait between Step 3 and Step 4
  console.log('  [PAUSE] Resting between Step 3 and Step 4 (with micro-actions)...');
  await humanMicroActions(page, cfg.randMinMax(3000, 8000), { debug: cfg.debug });

  // STEP 4: Click Continue + wait
  try {
    await sleep(2000);
    const continueButton = await findWithRechecks(page, () => findContinueButton(page, cfg.debug), 'Continue button (STEP 4)', cfg, () => findOpenButton(page, cfg.debug), 'Open button (STEP 3)', () => findGoToLinkButton(page, cfg.debug), 'Go to Link button (STEP 5)');
    if (!continueButton) {
      const reason = 'Continue button not found after rechecking whole page twice and refreshing page 2 times, also searched Open and Go to Link buttons (STEP 4)';
      return { tab: tabIndex, success: false, step: 4, reason, error: reason };
    }
    console.log('  [STEP 4] Found button! Clicking...');
    await humanClick(page, continueButton, { debug: cfg.debug });
    console.log('  [STEP 4] ✅ Button CLICKED!');
    const wait5 = cfg.randMinMax(cfg.step4WaitAfterContinue.min, cfg.step4WaitAfterContinue.max);
    if (cfg.debug) console.log('  step-4 wait ~' + Math.round(wait5 / 1000) + 's');
    await humanMicroActions(page, wait5, { debug: cfg.debug });
  } catch (e) {
    if (cfg.debug) console.log('  step-4 error:', e && (e.message || e));
  }

  // Wait between Step 4 and Step 5
  console.log('  [PAUSE] Resting between Step 4 and Step 5 (with micro-actions)...');
  await humanMicroActions(page, cfg.randMinMax(3000, 7000), { debug: cfg.debug });

  // STEP 5: Click Go to Link + wait
  try {
    await sleep(2000);
    const goToLinkButton = await findWithRechecks(page, () => findGoToLinkButton(page, cfg.debug), 'Go to Link button (STEP 5)', cfg, () => findContinueButton(page, cfg.debug), 'Continue button (STEP 4)', () => findOpenLinkButton(page, cfg.debug), 'Open Link button (STEP 6)');
    if (!goToLinkButton) {
      const reason = 'Go to Link button not found after rechecking whole page twice and refreshing page 2 times, also searched Continue and Open Link buttons (STEP 5)';
      return { tab: tabIndex, success: false, step: 5, reason, error: reason };
    }
    console.log('  [STEP 5] Found button! Clicking...');
    await humanClick(page, goToLinkButton, { debug: cfg.debug });
    console.log('  [STEP 5] ✅ Button CLICKED!');
    const wait6 = cfg.randMinMax(cfg.step5WaitAfterGoToLink.min, cfg.step5WaitAfterGoToLink.max);
    if (cfg.debug) console.log('  step-5 wait ~' + Math.round(wait6 / 1000) + 's');
    await humanMicroActions(page, wait6, { debug: cfg.debug });
  } catch (e) {
    if (cfg.debug) console.log('  step-5 error:', e && (e.message || e));
  }

  // Wait between Step 5 and Step 6
  console.log('  [PAUSE] Resting between Step 5 and Step 6 (with micro-actions)...');
  await humanMicroActions(page, cfg.randMinMax(3000, 8000), { debug: cfg.debug });

  // STEP 6: Click Open Link + continue browse like human
  try {
    await sleep(2000);
    const openLinkButton = await findWithRechecks(page, () => findOpenLinkButton(page, cfg.debug), 'Open Link button (STEP 6)', cfg, () => findGoToLinkButton(page, cfg.debug), 'Go to Link button (STEP 5)', null, null);
    if (!openLinkButton) {
      const reason = 'Open Link button not found after rechecking whole page twice and refreshing page 2 times, also searched Go to Link button (STEP 6)';
      return { tab: tabIndex, success: false, step: 6, reason, error: reason };
    }
    console.log('  [STEP 6] Found button! Clicking...');
    await humanClick(page, openLinkButton, { debug: cfg.debug });
    console.log('  [STEP 6] ✅ Button CLICKED!');
    const browseDuration = cfg.randMinMax(3000, 15000);
    if (cfg.debug) console.log('  step-6: Browsing for ~' + Math.round(browseDuration / 1000) + 's like a real human');
    await humanMicroActions(page, browseDuration, { debug: cfg.debug });
  } catch (e) {
    if (cfg.debug) console.log('  step-6 error:', e && (e.message || e));
  }

  return { tab: tabIndex, success: true, step: 6 };
}

async function findOpenButton(page, debug) {
  try {
    const buttonHandle = await page.evaluateHandle(() => {
      const allButtons = document.querySelectorAll('button');
      const openButtons = [...allButtons].filter(button =>
        button.textContent.trim().toLowerCase() === 'open'
      );
      console.log('Found ' + openButtons.length + ' Open button(s)');
      return openButtons.length > 0 ? openButtons[0] : null;
    }).catch(() => null);

    if (!buttonHandle) {
      if (debug) console.log('  findOpenButton: No Open button found via evaluateHandle');
      const buttons = await page.$$('button').catch(() => []);
      for (const btn of buttons) {
        try {
          const text = await btn.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
          const lowerText = text.toLowerCase().trim();
          if (lowerText === 'open' || lowerText.includes('open')) {
            const box = await btn.boundingBox();
            if (box && box.width > 10 && box.height > 5) { return btn; }
          }
        } catch (_) {}
      }
      return null;
    }

    const element = buttonHandle.asElement();
    if (!element) {
      if (debug) console.log('  findOpenButton: evaluateHandle returned non-element');
      return null;
    }

    const box = await element.boundingBox().catch(() => null);
    if (!box || box.width < 10 || box.height < 5) {
      if (debug) console.log('  findOpenButton: Button found but not visible');
      return null;
    }

    if (debug) console.log('  findOpenButton: Found Open button at (' + Math.round(box.x) + ', ' + Math.round(box.y) + ')');
    return element;
  } catch (e) {
    if (debug) console.log('  findOpenButton error:', e && e.message);
    return null;
  }
}

async function findNextButton(page, debug) {
  try {
    const buttons = await page.$$('button').catch(() => []);
    for (const btn of buttons) {
      try {
        const text = await btn.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        const lowerText = text.toLowerCase().trim();
        if (lowerText === 'next' || lowerText.includes('next')) {
          const box = await btn.boundingBox();
          if (box && box.width > 10 && box.height > 5) { return btn; }
        }
      } catch (_) {}
    }
    const links = await page.$$('a').catch(() => []);
    for (const link of links) {
      try {
        const text = await link.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        const lowerText = text.toLowerCase().trim();
        if (lowerText === 'next' || lowerText.includes('next')) {
          const box = await link.boundingBox();
          if (box && box.width > 10 && box.height > 5) { return link; }
        }
      } catch (_) {}
    }
    return null;
  } catch (e) {
    if (debug) console.log('  findNextButton error:', e && e.message);
    return null;
  }
}

async function checkScrollDown(page, debug) {
  try {
    const elements = await page.$$('div, span, p, a, button').catch(() => []);
    for (const el of elements) {
      try {
        const text = await el.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        const lowerText = text.toLowerCase().trim();
        if (lowerText.includes('scroll down') || lowerText.includes('scroll') || lowerText.includes('down')) {
          const box = await el.boundingBox();
          if (box && box.width > 50 && box.height > 5) { return true; }
        }
      } catch (_) {}
    }
    return false;
  } catch (e) {
    if (debug) console.log('  checkScrollDown error:', e && e.message);
    return false;
  }
}

async function findContinueButton(page, debug) {
  try {
    const buttons = await page.$$('button').catch(() => []);
    for (const btn of buttons) {
      try {
        const text = await btn.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        const lowerText = text.toLowerCase().trim();
        if (lowerText === 'continue' || lowerText.includes('continue')) {
          const box = await btn.boundingBox();
          if (box && box.width > 10 && box.height > 5) { return btn; }
        }
      } catch (_) {}
    }
    const links = await page.$$('a').catch(() => []);
    for (const link of links) {
      try {
        const text = await link.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        const lowerText = text.toLowerCase().trim();
        if (lowerText === 'continue' || lowerText.includes('continue')) {
          const box = await link.boundingBox();
          if (box && box.width > 10 && box.height > 5) { return link; }
        }
      } catch (_) {}
    }
    return null;
  } catch (e) {
    if (debug) console.log('  findContinueButton error:', e && e.message);
    return null;
  }
}

async function findGoToLinkButton(page, debug) {
  try {
    const buttons = await page.$$('button').catch(() => []);
    for (const btn of buttons) {
      try {
        const text = await btn.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        const lowerText = text.toLowerCase().trim();
        if (lowerText === 'go to link' || lowerText.includes('go to link') || lowerText.includes('goto') || lowerText.includes('visit')) {
          const box = await btn.boundingBox();
          if (box && box.width > 10 && box.height > 5) { return btn; }
        }
      } catch (_) {}
    }
    const links = await page.$$('a').catch(() => []);
    for (const link of links) {
      try {
        const text = await link.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        const lowerText = text.toLowerCase().trim();
        if (lowerText === 'go to link' || lowerText.includes('go to link') || lowerText.includes('goto') || lowerText.includes('visit')) {
          const box = await link.boundingBox();
          if (box && box.width > 10 && box.height > 5) { return link; }
        }
      } catch (_) {}
    }
    return null;
  } catch (e) {
    if (debug) console.log('  findGoToLinkButton error:', e && e.message);
    return null;
  }
}

async function findOpenLinkButton(page, debug) {
  try {
    const buttons = await page.$$('button').catch(() => []);
    for (const btn of buttons) {
      try {
        const text = await btn.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        const lowerText = text.toLowerCase().trim();
        if (lowerText === 'open link' || lowerText.includes('open link') || lowerText === 'open') {
          const box = await btn.boundingBox();
          if (box && box.width > 10 && box.height > 5) { return btn; }
        }
      } catch (_) {}
    }
    const links = await page.$$('a').catch(() => []);
    for (const link of links) {
      try {
        const text = await link.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        const lowerText = text.toLowerCase().trim();
        if (lowerText === 'open link' || lowerText.includes('open link') || lowerText === 'open') {
          const box = await link.boundingBox();
          if (box && box.width > 10 && box.height > 5) { return link; }
        }
      } catch (_) {}
    }
    return null;
  } catch (e) {
    if (debug) console.log('  findOpenLinkButton error:', e && e.message);
    return null;
  }
}

async function findLinkContaining(page, searchText, debug) {
  try {
    const links = await page.$$('a').catch(() => []);
    for (const link of links) {
      try {
        const href = await link.evaluate((node) => node.getAttribute('href') || '').catch(() => '');
        const text = await link.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        const combined = (href + ' ' + text).toLowerCase();
        if (combined.includes(searchText.toLowerCase())) {
          const box = await link.boundingBox();
          if (box && box.width > 10 && box.height > 5) { return link; }
        }
      } catch (_) {}
    }
    return null;
  } catch (e) {
    if (debug) console.log('  findLinkContaining error:', e && e.message);
    return null;
  }
}

module.exports = { runTabFlow, ensureTargetPageLoaded, getPageLoadState, isPageLoaded, findWithRechecks };
