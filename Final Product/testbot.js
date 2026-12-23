/**
 * testbot.js — MERGED bot (1 tab per run)
 *
 * Combines:
 *   1st zip (New-OpenCode-2.0-Pass Redirection): pre-flow (target -> domain1 -> domain2)
 *                                                + steps 1-6 (Open, Next, Continue, Go to Link, Open Link)
 *   2nd zip (New-OpenCode-main): human-like browsing on final page (x.com redirect REMOVED)
 *
 * Flow (1 tab, sequential):
 *   1. Open target URL
 *   2. PRE-FLOW: browse target, find domain1 link, open in new tab, browse, find domain2 link,
 *      open in new tab, switch to domain2 tab
 *   3. STEPS 1-6: Click Open, Next, Continue, Go to Link, Open Link buttons (human-like)
 *   4. MAIN FLOW (2nd zip, no x.com): browse current page like a human, open random internal post
 *
 * Usage:
 *   npm i puppeteer-extra puppeteer-extra-plugin-stealth puppeteer
 *   node testbot.js <target_url> [options] --confirm-owned
 *
 * Example:
 *   node testbot.js https://your-target.com --confirm-owned --domain1=blogspot --domain2=tinyurl
 *     --runs=5 --interval=30000 --proxy --debug --confirm-owned
 *
 * IMPORTANT: Only run on domains you OWN or have explicit written permission to test.
 */

const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteer.use(StealthPlugin());

const { parseArgs, usage } = require('./config');
const { ProfileManager } = require('./bot/profileManager');
const { ProxyManager } = require('./bot/proxyManager');
const { runTabFlow } = require('./bot/flows');
const { sleep } = require('./bot/utils');
const { ensureCSV } = require('./bot/logger');

async function main() {
  const cfg = parseArgs();

  if (!cfg.target) {
    console.error(usage());
    process.exit(1);
  }
  if (!cfg.confirmOwned) {
    console.error('ERROR: This script requires --confirm-owned. Only run on domains you own or have permission to test.');
    process.exit(1);
  }

  cfg.targetHost = new URL(cfg.target).hostname;

  if (cfg.proxyMode && !cfg.proxyFile) {
    console.error('ERROR: --proxy enabled but no proxy file specified. Use --proxy-file=proxies.txt');
    process.exit(1);
  }

  const profileManager = new ProfileManager(cfg.uaFile);
  const proxyManager = new ProxyManager(cfg.proxyMode ? cfg.proxyFile : null, cfg.proxyRotation);

  if (cfg.proxyMode && !proxyManager.hasProxies()) {
    console.error(`ERROR: No proxies found in ${cfg.proxyFile}`);
    process.exit(1);
  }

  ensureCSV();

  console.log(`Starting MERGED bot — target: ${cfg.target}`);
  console.log(`Pre-flow domains: ${cfg.preFlowDomain1} -> ${cfg.preFlowDomain2}`);
  console.log(`Runs: ${cfg.runs}${cfg.forever ? ' (forever)' : ''}, interval=${cfg.interval}ms`);
  console.log(`Tabs per run: 1 (sequential, no parallel overload)`);
  console.log(`Proxy mode: ${cfg.proxyMode ? 'enabled' : 'disabled'}`);
  console.log(`Total UA profiles loaded: ${profileManager.getUaList().length}`);
  if (cfg.proxyMode) console.log(`Total proxies loaded: ${proxyManager.proxies.length}`);
  console.log(`x.com redirect: REMOVED — pre-flow replaces referrer redirect`);

  let run = 0;
  let stop = false;
  process.on('SIGINT', () => { console.log('\nSIGINT received — stopping after current run'); stop = true; });
  process.on('SIGTERM', () => { console.log('\nSIGTERM received — stopping after current run'); stop = true; });

  while (!stop && (cfg.forever || run < cfg.runs)) {
    run++;
    console.log(`\n=== Run ${run} ===`);

    // 1 TAB PER RUN — launch 1 browser, 1 page, navigate to target, run flow, close
    const browser = await puppeteer.launch({
      headless: cfg.headless,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-blink-features=AutomationControlled', '--disable-dev-shm-usage'],
    });

    const page = await browser.newPage();
    await page.setViewport({ width: 1366, height: 768 });

    // Set user agent + headers for human-like fingerprint
    const profile = profileManager.getProfile();
    await page.setUserAgent(profile.ua);
    await page.setExtraHTTPHeaders({
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Encoding': 'gzip, deflate, br',
      'DNT': '1',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'none',
      'Upgrade-Insecure-Requests': '1',
    });

    // Anti-automation stealth
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
      Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
      Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
      try { window.chrome = window.chrome || {}; window.chrome.runtime = {}; } catch (_) {}
    });

    // Navigate to target FIRST — this was missing before
    console.log(`  Navigating to target: ${cfg.target}`);
    await page.goto(cfg.target, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((err) => {
      console.error(`  Failed to navigate to target: ${err && err.message}`);
    });

    const proxy = cfg.proxyMode ? proxyManager.getProxy() : null;

    // Run the merged flow (pre-flow + steps 1-6 + human browsing)
    const result = await runTabFlow({ page, browser, cfg, run, tabIndex: 1, proxy, profile });

    const errPart = result.error ? ` error="${result.error}"` : '';
    const preFlowPart = result.preFlowCompleted ? ' [pre-flow ✅]' : '';
    console.log(` - result: success=${result.success} step=${result.step}${errPart}${preFlowPart}`);
    console.log(` - Final URL: ${await page.url().catch(() => 'unknown')}`);

    // Close page and browser cleanly
    try { await page.close(); } catch (_) {}
    try { await browser.close(); } catch (_) {}

    if (cfg.forever || run < cfg.runs) {
      if (stop) break;
      console.log(`Waiting ${cfg.interval}ms before next run...`);
      await sleep(cfg.interval);
    }
  }

  console.log('All runs complete. See sessions_log.csv for details.');
  process.exit(0);
}

main().catch((e) => {
  console.error('Fatal error:', e && e.message ? e.message : e);
  process.exit(1);
});
