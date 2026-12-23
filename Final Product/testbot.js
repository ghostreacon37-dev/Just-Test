/**
 * testbot.js — MERGED bot
 *
 * Combines:
 *   1st zip (New-OpenCode-2.0-Pass Redirection): pre-flow (target -> domain1 -> domain2)
 *                                                + steps 1-6 (Open, Next, Continue, Go to Link, Open Link)
 *   2nd zip (New-OpenCode-main): human-like browsing on final page (x.com redirect REMOVED)
 *
 * Flow:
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
const { sleep, rand } = require('./bot/utils');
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
  if (cfg.fixedInstances) {
    console.log(`Using fixed instances: ${cfg.fixedInstances}`);
  } else {
    console.log(`Tabs per run: random ${cfg.minTabs}..${cfg.maxTabs}`);
  }
  console.log(`Proxy mode: ${cfg.proxyMode ? 'enabled' : 'disabled'} ${cfg.oneBrowserPerTab ? '(one browser per tab)' : '(single browser)'}`);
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

    const tabCount = cfg.fixedInstances ? cfg.fixedInstances : rand(cfg.minTabs, cfg.maxTabs);
    const flows = [];
    let sharedCleanup = null;

    if (cfg.oneBrowserPerTab) {
      // Each tab gets its own browser so it can have its own proxy.
      for (let t = 0; t < tabCount; t++) {
        flows.push(
          runTabFlow({ puppeteer, profileManager, proxyManager, cfg, run, tabIndex: t + 1 })
        );
        await sleep(rand(300, 1200)); // stagger launches
      }
    } else {
      // Shared browser with multiple tabs (no per-tab proxy support).
      const { createSession, destroySession } = require('./bot/browserFactory');
      const session = await createSession({ puppeteer, profileManager, proxyManager, cfg, tabIndex: 0 });
      for (let t = 0; t < tabCount; t++) {
        flows.push(
          runTabFlow({ puppeteer, profileManager, proxyManager, cfg, run, tabIndex: t + 1, sharedSession: session })
        );
        await sleep(rand(300, 1200));
      }
      sharedCleanup = () => destroySession(session);
    }

    const results = await Promise.allSettled(flows);
    if (typeof sharedCleanup === 'function') {
      try { await sharedCleanup(); } catch (_) {}
    }
    results.forEach((r) => {
      if (r.status === 'fulfilled') {
        const v = r.value;
        const errPart = v.error ? ` error="${v.error}"` : '';
        const preFlowPart = v.preFlowCompleted ? ' [pre-flow ✅]' : '';
        console.log(` - tab${v.tab}: clicked=${v.clicked} postOpened=${v.postOpened} url=${v.finalUrl}${errPart}${preFlowPart}`);
      } else {
        console.log(' - tab failed:', r.reason);
      }
    });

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
