// flows.js - Step orchestration for HumanBrowserBot
const { humanClick, humanScroll, humanWheelScroll, humanMicroActions, humanHover, humanTextSelection } = require('./humanActions');
const { sleep, rand } = require('./utils');
const cfg = require('../config');

async function runTabFlow({ page, browser, cfg: passedCfg, run, tabIndex }) {
  const started = Date.now();
  const cfg = passedCfg || require('../config');
  let refClicked = false;

  // PRE-FLOW: target -> new tab(domain1) -> browse -> new tab(domain2) -> old flow
  const domain1 = cfg.preFlowDomain1 || 'blogspot';
  const domain2 = cfg.preFlowDomain2 || 'tinyurl';
  try {
    // Already on target page
    console.log('  [PRE-FLOW] On target page: ' + cfg.target);
    await sleep(3000);

    // Browse target for 10-20 seconds
    const preBrowse1 = cfg.randMinMax(10000, 20000);
    console.log('  [PRE-FLOW] Browsing target for ~' + Math.round(preBrowse1 / 1000) + 's...');
    await humanMicroActions(page, preBrowse1, { debug: cfg.debug });

    // Scan whole page for domain1 containing link (matches any TLD or random path suffix)
    console.log('  [PRE-FLOW] Scanning whole page for ' + domain1 + ' link...');
    const domain1Link = await findLinkContaining(page, domain1, cfg.debug);
    if (domain1Link) {
      const domain1Href = await domain1Link.evaluate((node) => node.getAttribute('href') || '').catch(() => '');
      console.log('  [PRE-FLOW] Found ' + domain1 + ' link: ' + domain1Href + ' ! Opening in NEW TAB...');

      // Open domain1 in a NEW TAB
      const domain1Page = await browser.newPage();
      await domain1Page.setViewport({ width: 1366, height: 768 });
      await domain1Page.goto(domain1Href, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
      await sleep(3000);
      await domain1Page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {});

      // Properly browse domain1 page with real wheel scrolling + human actions
      console.log('  [PRE-FLOW] Properly browsing ' + domain1 + ' page...');
      await humanWheelScroll(domain1Page, { times: 8, minPx: 500, maxPx: 1000, minDelay: 800, maxDelay: 1500 });
      await humanMicroActions(domain1Page, preBrowse2, { debug: cfg.debug });

      // Scan domain1 page for domain2 containing link
      console.log('  [PRE-FLOW] Scanning ' + domain1 + ' page for ' + domain2 + ' link...');
      const domain2Link = await findLinkContaining(domain1Page, domain2, cfg.debug);
      if (domain2Link) {
        const domain2Href = await domain2Link.evaluate((node) => node.getAttribute('href') || '').catch(() => '');
        console.log('  [PRE-FLOW] Found ' + domain2 + ' link: ' + domain2Href + ' ! Opening in NEW TAB...');

        // Open domain2 in a NEW TAB
        const domain2Page = await browser.newPage();
        await domain2Page.setViewport({ width: 1366, height: 768 });
        await domain2Page.goto(domain2Href, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
        await sleep(3000);
        await domain2Page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {});

        // Switch main page to domain2Page so old flow continues on the tinyurl tab
        page = domain2Page;
        console.log('  [PRE-FLOW] ✅ Switched to ' + domain2 + ' tab. Continuing old flow...');
      } else {
        console.log('  [PRE-FLOW] ❌ No ' + domain2 + ' link found on ' + domain1 + ' page - terminating process');
        return { tab: tabIndex, success: false, step: 'pre-flow', error: domain2 + ' link not found' };
      }
    } else {
      console.log('  [PRE-FLOW] No ' + domain1 + ' link found on target - continuing old flow on target page');
    }
  } catch (e) {
    if (cfg.debug) console.log('  pre-flow error:', e && (e.message || e));
    return { tab: tabIndex, success: false, step: 'pre-flow', error: e && e.message };
  }

  // STEP 1: Wait on current page (pre-flow already opened target), then click Open
  try {
    console.log('  [STEP 1] Waiting on current page...');
    // Wait for page to fully load
    await sleep(3000);
    // Take screenshot of initial page
    try {
      await page.screenshot({ path: 'screenshot_start_' + Date.now() + '.png' });
      console.log('  [SCREENSHOT] Initial page saved');
    } catch (e) {}
    console.log('  [STEP 1] Page ready. Now waiting before scanning for Open button...');
    // Wait for page to fully render (extra patience)
    await sleep(5000);
    const wait1 = cfg.randMinMax(cfg.step1WaitBeforeOpen.min, cfg.step1WaitBeforeOpen.max);
    if (cfg.debug) console.log('  step-1 wait ~' + Math.round(wait1 / 1000) + 's before Open');
    await humanMicroActions(page, wait1, { debug: cfg.debug });
    console.log('  [STEP 1] Scanning page for Open button (exact text match)...');
    const openButton = await findOpenButton(page, cfg.debug);
    if (!openButton) {
      if (cfg.debug) console.log('  step-1: Open button not found');
      console.log('  [STEP 1] No Open button found - trying to scan all buttons...');
      const allBtns = await page.$$('button, a').catch(() => []);
      console.log('  [STEP 1] Found ' + allBtns.length + ' buttons/links on page');
      // Take screenshot for debugging
      try {
        await page.screenshot({ path: 'screenshot_step1_' + Date.now() + '.png' });
        console.log('  [STEP 1] Screenshot saved: screenshot_step1_' + Date.now() + '.png');
      } catch (e) {}
      return { tab: tabIndex, success: false, step: 1 };
    }
    console.log('  [STEP 1] Found Open button! Clicking it...');
    const clicked = await humanClick(page, openButton, { debug: cfg.debug });
    if (!clicked) {
      console.log('  [STEP 1] Failed to click Open button');
      return { tab: tabIndex, success: false, step: 1 };
    }
    console.log('  [STEP 1] ✅ Open button CLICKED successfully!');
    console.log('  [STEP 1] Waiting before moving to next step...');
    const wait2 = cfg.randMinMax(cfg.step2WaitAfterOpen.min, cfg.step2WaitAfterOpen.max);
    if (cfg.debug) console.log('  step-2 wait ~' + Math.round(wait2 / 1000) + 's after Open');
    await humanMicroActions(page, wait2, { debug: cfg.debug });
    console.log('  [STEP 1] Wait complete. Moving to Step 2...');
    await sleep(3000);  // Extra patience before Step 2
    const nextButton = await findNextButton(page, cfg.debug);
    if (nextButton) {
      console.log('  [STEP 2] Found Next button! Clicking it...');
      await humanClick(page, nextButton, { debug: cfg.debug });
      console.log('  [STEP 2] ✅ Next button CLICKED!');
    } else {
      console.log('  [STEP 2] No Next button found on page');
    }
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
    await sleep(wait3);
  } catch (e) {
    if (cfg.debug) console.log('  step-1/2 error:', e && (e.message || e));
    return { tab: tabIndex, success: false, step: 1, error: e && e.message };
  }

  // Wait between Step 2 and Step 3 (human-like pause with micro-actions)
  console.log('  [PAUSE] Resting between Step 2 and Step 3 (with micro-actions)...');
  await humanMicroActions(page, cfg.randMinMax(5000, 10000), { debug: cfg.debug });
  
  // STEP 3: Click Open, reload, 67/100 probability
  try {
    const openButton2 = await findOpenButton(page, cfg.debug);
    if (openButton2) {
      console.log('  [STEP 3] Found Open button again! Clicking...');
      await humanClick(page, openButton2, { debug: cfg.debug });
      console.log('  [STEP 3] ✅ Open button CLICKED!');
    } else {
      console.log('  [STEP 3] No Open button found');
    }
    console.log('  [STEP 3] Reloading page...');
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    await sleep(5000);  // Wait for page to fully render after reload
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
    await sleep(wait4);
  } catch (e) {
    if (cfg.debug) console.log('  step-3 error:', e && (e.message || e));
  }

  // Wait between Step 3 and Step 4 (human-like pause with micro-actions)
  console.log('  [PAUSE] Resting between Step 3 and Step 4 (with micro-actions)...');
  await humanMicroActions(page, cfg.randMinMax(3000, 8000), { debug: cfg.debug });
  
  // STEP 4: Click Continue + wait
  try {
    await sleep(2000);  // Extra patience before Step 4
    const continueButton = await findContinueButton(page, cfg.debug);
    if (continueButton) {
      console.log('  [STEP 4] Found Continue button! Clicking...');
      await humanClick(page, continueButton, { debug: cfg.debug });
      console.log('  [STEP 4] ✅ Continue button CLICKED!');
    } else {
      console.log('  [STEP 4] No Continue button found');
    }
    const wait5 = cfg.randMinMax(cfg.step4WaitAfterContinue.min, cfg.step4WaitAfterContinue.max);
    if (cfg.debug) console.log('  step-4 wait ~' + Math.round(wait5 / 1000) + 's');
    await sleep(wait5);
  } catch (e) {
    if (cfg.debug) console.log('  step-4 error:', e && (e.message || e));
  }

  // Wait between Step 4 and Step 5 (human-like pause with micro-actions)
  console.log('  [PAUSE] Resting between Step 4 and Step 5 (with micro-actions)...');
  await humanMicroActions(page, cfg.randMinMax(3000, 7000), { debug: cfg.debug });
  
  // STEP 5: Click Go to Link + wait
  try {
    await sleep(2000);  // Extra patience before Step 5
    const goToLinkButton = await findGoToLinkButton(page, cfg.debug);
    if (goToLinkButton) {
      console.log('  [STEP 5] Found Go to Link button! Clicking...');
      await humanClick(page, goToLinkButton, { debug: cfg.debug });
      console.log('  [STEP 5] ✅ Go to Link button CLICKED!');
    } else {
      console.log('  [STEP 5] No Go to Link button found');
    }
    const wait6 = cfg.randMinMax(cfg.step5WaitAfterGoToLink.min, cfg.step5WaitAfterGoToLink.max);
    if (cfg.debug) console.log('  step-5 wait ~' + Math.round(wait6 / 1000) + 's');
    await sleep(wait6);
  } catch (e) {
    if (cfg.debug) console.log('  step-5 error:', e && (e.message || e));
  }

  // Wait between Step 5 and Step 6 (human-like pause with micro-actions)
  console.log('  [PAUSE] Resting between Step 5 and Step 6 (with micro-actions)...');
  await humanMicroActions(page, cfg.randMinMax(3000, 8000), { debug: cfg.debug });
  
  // STEP 6: Click Open Link + continue browse like human
  try {
    await sleep(2000);  // Extra patience before Step 6
    const openLinkButton = await findOpenLinkButton(page, cfg.debug);
    if (openLinkButton) {
      console.log('  [STEP 6] Found Open Link button! Clicking...');
      await humanClick(page, openLinkButton, { debug: cfg.debug });
      console.log('  [STEP 6] ✅ Open Link button CLICKED!');
    } else {
      console.log('  [STEP 6] No Open Link button found');
    }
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
    // Use the user's exact code pattern to find "Open" button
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
      // Fallback: try broader search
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

    // Convert handle to element handle
    const element = buttonHandle.asElement();
    if (!element) {
      if (debug) console.log('  findOpenButton: evaluateHandle returned non-element');
      return null;
    }

    // Verify it's visible and clickable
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
    // Exact text match first (like user's code)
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
    // Fallback: also check links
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
    // Exact text match first (like user's code for Open)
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
    // Fallback: check links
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
    // Exact text match first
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
    // Fallback: check links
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
    // Exact text match first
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
    // Fallback: check links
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

module.exports = { runTabFlow };
