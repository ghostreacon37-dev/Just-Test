// pageActions.js - Main browser automation entry point
const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteer.use(StealthPlugin());

const { runTabFlow } = require('./flows');
const { createRunProfile } = require('./randomProfile');
const { sleep, rand } = require('./utils');

async function main() {
  const args = process.argv.slice(2);
  const targetUrl = args[0];
  const options = {};
  for (let i = 1; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith('--')) {
      const [key, value] = arg.slice(2).split('=');
      options[key] = value ? value : true;
    }
  }
  if (!targetUrl) {
    console.error('Usage: node pageActions.js <target_url> [options]');
    console.error('Options: --debug, --confirm-owned, --domain1=NAME, --domain2=NAME, --runs=N, --interval=ms, --wait=ms, --refresh=N, --Proxy (use proxy from proxies.txt)');
    process.exit(1);
  }
  if (options['confirm-owned'] !== true && options.confirmOwned !== true && options.c === undefined) {
    console.error('ERROR: This script requires --confirm-owned. Only run on domains you own or have permission to test.');
    process.exit(1);
  }
  const cfg = require('../config');
  cfg.target = targetUrl;
  cfg.referrer = options.referrer || '';
  cfg.debug = options.debug || false;
  cfg.preFlowDomain1 = options.domain1 || 'blogspot';
  cfg.preFlowDomain2 = options.domain2 || 'tinyurl';
  cfg.loadWaitMs = parseInt(options.wait || options.loadWait || options['load-wait'] || options.waitMs) || 60000;
  const refreshVal = parseInt(options.refresh || options.refreshes || options.reloads || options.refreshCount || options['refresh-count']);
  cfg.refreshCount = (refreshVal === undefined || isNaN(refreshVal) || refreshVal < 0) ? 2 : refreshVal;
  const proxyKey = Object.keys(options).find((k) => k.toLowerCase() === 'proxy');
  const useProxy = !!proxyKey && options[proxyKey] !== 'false';

  console.log('Starting HumanBrowserBot - target: ' + cfg.target);
  console.log('Domain1: ' + cfg.preFlowDomain1 + ', Domain2: ' + cfg.preFlowDomain2);
  console.log('Runs: ' + (options.runs || 1) + (options.forever ? ' (forever)' : ''));
  console.log('Debug mode: ' + cfg.debug);

  let run = 0;
  const totalRuns = options.forever ? Infinity : (options.runs || 1);
  while (!options.forever || run < totalRuns) {
    run++;
    console.log('\n=== Run ' + run + ' ===');
    // Per-run profile (random viewport/UA, proxy only with --Proxy) + fresh browser, so every run differs
    const profile = createRunProfile({
      proxyFile: options['proxy-file'] || 'proxies.txt',
      uaFile: options['ua-file'] || 'uas.txt',
      useProxy,
    });
    console.log('Viewport: ' + profile.viewport.width + 'x' + profile.viewport.height + ' | UA: ' + (profile.uaInfo ? profile.uaInfo.name : 'default') + ' | Proxy: ' + (profile.proxy || 'none') + ' (' + profile.proxiesCount + ' in proxies.txt)');
    const launchArgs = ['--no-sandbox', '--disable-setuid-sandbox'];
    if (profile.proxy) launchArgs.push('--proxy-server=' + profile.proxy);
    const browser = await puppeteer.launch({
      headless: options.headless !== false,
      args: launchArgs,
    });
    const page = await browser.newPage();
    await page.setViewport(profile.viewport);
    if (profile.uaInfo && profile.uaInfo.ua) await page.setUserAgent(profile.uaInfo.ua).catch(() => {});
    const result = await runTabFlow({ page, browser, cfg, run, tabIndex: 1, profile });
    console.log('  Run ' + run + ' result: tab' + result.tab + ' success=' + result.success + ' step=' + result.step);
    if (!result.success && (result.reason || result.error)) console.log('  [BOT TERMINATED] Reason: ' + (result.reason || result.error));
    console.log('  Final URL: ' + await page.url());
    await page.close();
    await browser.close().catch(() => {});
    if (options.forever || run < totalRuns) {
      const interval = options.interval || 30000;
      console.log('Waiting ' + interval + 'ms before next run...');
      await sleep(interval);
    }
  }
  console.log('All runs complete.');
  process.exit(0);
}

main().catch((e) => {
  console.error('Fatal error:', e && e.message ? e.message : e);
  process.exit(1);
});
