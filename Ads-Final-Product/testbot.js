// testbot.js - Main entry point for HumanBrowserBot
// Usage: node testbot.js <target_url> [options]

const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteer.use(StealthPlugin());

const { runTabFlow, ensureTargetPageLoaded } = require('./bot/flows');
const { createRunProfile } = require('./bot/randomProfile');
const { sleep, rand } = require('./bot/utils');
const cfg = require('./config');

function parseArgs() {
  const args = process.argv.slice(2);
  const result = { target: null, confirmOwned: false, domain1: null, domain2: null };
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const [key, value] = args[i].slice(2).split('=');
      if (key === 'confirm-owned') result.confirmOwned = true;
      else if (key === 'debug') result.debug = true;
      else if (key === 'headless') result.headless = (value !== 'false');
      else if (key === 'forever') result.forever = true;
      else if (key.toLowerCase() === 'proxy') result.proxyMode = (value !== 'false');
      else if (key === 'proxy-file') result.proxyFile = value;
      else if (key === 'ua-file') result.uaFile = value;
      else if (key === 'runs') result.runs = parseInt(value);
      else if (key === 'interval') result.interval = parseInt(value);
      else if (key === 'fixedInstances') result.fixedInstances = parseInt(value);
      else if (key === 'minTabs') result.minTabs = parseInt(value);
      else if (key === 'maxTabs') result.maxTabs = parseInt(value);
      else if (key === 'domain1') result.domain1 = value;
      else if (key === 'domain2') result.domain2 = value;
      else if (key === 'wait' || key === 'loadWait' || key === 'load-wait' || key === 'waitMs') result.loadWaitMs = parseInt(value);
      else if (key.toLowerCase() === 'refresh' || key.toLowerCase() === 'refreshes' || key.toLowerCase() === 'reloads' || key.toLowerCase() === 'refreshcount') result.refreshCount = parseInt(value);
    } else if (!result.target) {
      result.target = args[i];
    }
  }
  result.runs = result.runs || 1;
  result.interval = result.interval || 30000;
  if (result.loadWaitMs === undefined || isNaN(result.loadWaitMs)) result.loadWaitMs = 60000;
  if (result.refreshCount === undefined || isNaN(result.refreshCount) || result.refreshCount < 0) result.refreshCount = 2;
  result.proxyFile = result.proxyFile || 'proxies.txt';
  result.uaFile = result.uaFile || 'uas.txt';
  result.minTabs = 1;
  result.maxTabs = 1;
  result.headless = (result.headless === undefined) ? true : result.headless;
  return result;
}

function usage() {
  return `Usage: node testbot.js <target_url> [options]
Options: --confirm-owned (required), --debug, --domain1=NAME, --domain2=NAME, --runs=N, --interval=ms, --forever, --Proxy (use random proxy from proxies.txt; without it NO proxy), --proxy-file=F, --ua-file=F, --fixedInstances=N, --wait=ms (max time to wait for target site to load, default 60000), --refresh=N (refreshes if site not loaded/error, default 2)`;
}

async function main() {
  const cfg_parsed = parseArgs();
  if (!cfg_parsed.target) {
    console.error(usage());
    process.exit(1);
  }
  if (!cfg_parsed.confirmOwned) {
    console.error('ERROR: This script requires --confirm-owned. Only run on domains you own or have permission to test.');
    process.exit(1);
  }

  const config = cfg;
  config.target = cfg_parsed.target;
  config.debug = cfg_parsed.debug || false;
  config.preFlowDomain1 = cfg_parsed.domain1 || 'blogspot';
  config.preFlowDomain2 = cfg_parsed.domain2 || 'tinyurl';
  config.loadWaitMs = cfg_parsed.loadWaitMs;
  config.refreshCount = cfg_parsed.refreshCount;

  console.log('Starting HumanBrowserBot - target: ' + config.target);
  console.log('Domain1: ' + config.preFlowDomain1 + ', Domain2: ' + config.preFlowDomain2);
  console.log('Runs: ' + cfg_parsed.runs + (cfg_parsed.forever ? ' (forever)' : '') + ', interval=' + cfg_parsed.interval + 'ms');
  console.log('Proxy mode: ' + (cfg_parsed.proxyMode ? 'enabled (--Proxy given, random pick from ' + cfg_parsed.proxyFile + ' every run)' : 'disabled (no --Proxy in command, direct connection)'));
  console.log('User agents file: ' + cfg_parsed.uaFile + ' (random pick every run)');
  console.log('Target load wait: ' + cfg_parsed.loadWaitMs + 'ms (if not loaded/error page, page will be refreshed ' + cfg_parsed.refreshCount + ' times, then run will terminate with reason)');
  console.log('Tabs: 1 (testing mode - patient)');
  console.log('');
  console.log('Bot will be PATIENT - all waits are longer for more human-like behavior');
  console.log('Browser window will open (headless=false) so you can watch every click');
  console.log('');

  let run = 0;
  let stop = false;
  process.on('SIGINT', () => { console.log('\nSIGINT received - stopping after current run'); stop = true; });
  process.on('SIGTERM', () => { console.log('\nSIGTERM received - stopping after current run'); stop = true; });

  while (!stop && (cfg_parsed.forever || run < cfg_parsed.runs)) {
    run++;
    console.log('\n=== Run ' + run + ' ===');
    const tabCount = cfg_parsed.fixedInstances ? cfg_parsed.fixedInstances : rand(cfg_parsed.minTabs, cfg_parsed.maxTabs);
    const flows = [];
    const browsers = [];
    for (let t = 0; t < tabCount; t++) {
      const profile = createRunProfile({ proxyFile: cfg_parsed.proxyFile, uaFile: cfg_parsed.uaFile, useProxy: !!cfg_parsed.proxyMode });
      console.log('  [PROFILE] Viewport: ' + profile.viewport.width + 'x' + profile.viewport.height + ' | UA: ' + (profile.uaInfo ? profile.uaInfo.name : 'default') + ' (' + profile.uasCount + (profile.uasFromFile ? ' from uas.txt' : ' builtin') + ') | Proxy: ' + (profile.proxy || 'none') + ' (' + profile.proxiesCount + ' in proxies.txt)');
      const launchArgs = ['--no-sandbox', '--disable-setuid-sandbox'];
      if (profile.proxy) launchArgs.push('--proxy-server=' + profile.proxy);
      const browser = await puppeteer.launch({
        headless: cfg_parsed.headless !== false,
        args: launchArgs,
      });
      browsers.push(browser);
      const page = await browser.newPage();
      await page.setViewport(profile.viewport);
      if (profile.uaInfo && profile.uaInfo.ua) await page.setUserAgent(profile.uaInfo.ua).catch(() => {});
      // Navigate to target URL (bot start)
      await page.goto(config.target, { waitUntil: 'domcontentloaded', timeout: config.loadWaitMs || 60000 }).catch((err) => {
        console.error('  Failed to navigate to target: ' + (err && err.message));
      });
      // STARTUP CHECK (while starting the bot): if not loaded / "This site can't be reached" error page, refresh cfg.refreshCount times (default 2, --refresh=N) before starting the flow. Still failing -> terminate this run with reason.
      console.log('  [START] Checking target website loaded (will refresh ' + config.refreshCount + ' time(s) if not loaded/error)...');
      let startupLoad;
      try { startupLoad = await ensureTargetPageLoaded(page, config); }
      catch (e) { startupLoad = { loaded: false, reason: 'Target page did not load at startup: ' + (e && e.message ? e.message : e) }; }
      if (!startupLoad.loaded) {
        const reason = startupLoad.reason || 'Target page did not load at startup.';
        flows.push(Promise.resolve({ tab: t + 1, success: false, step: 'load', reason, error: reason }));
      } else {
        flows.push(runTabFlow({ page, browser, cfg: config, run, tabIndex: t + 1, profile }));
      }
      await sleep(rand(300, 1200));
    }
    const results = await Promise.allSettled(flows);
    results.forEach((r) => {
      if (r.status === 'fulfilled') {
        const v = r.value;
        console.log(' - tab' + v.tab + ': success=' + v.success + ' step=' + v.step);
        if (!v.success && (v.reason || v.error)) console.log('   [BOT TERMINATED] Reason: ' + (v.reason || v.error));
      } else {
        console.log(' - tab failed:', r.reason);
      }
    });
    for (const b of browsers) { try { await b.close(); } catch (_) {} }
    if (cfg_parsed.forever || run < cfg_parsed.runs) {
      if (stop) break;
      console.log('Waiting ' + cfg_parsed.interval + 'ms before next run...');
      await sleep(cfg_parsed.interval);
    }
  }
  console.log('All runs complete.');
  process.exit(0);
}

main().catch((e) => {
  console.error('Fatal error:', e && e.message ? e.message : e);
  process.exit(1);
});
