// randomProfile.js - Modular randomized run profile: viewport, proxy (proxies.txt), user agent (uas.txt)
// Every call to createRunProfile() picks randomly (proxy/UA never repeat back-to-back in same process when pool > 1).

const fs = require('fs');
const path = require('path');
const { rand } = require('./utils');

const botRoot = path.join(__dirname, '..');

const DESKTOP_VIEWPORTS = [
  { width: 1366, height: 768 },
  { width: 1536, height: 864 },
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 1600, height: 900 },
  { width: 1920, height: 1080 },
  { width: 1680, height: 1050 },
  { width: 1280, height: 800 },
  { width: 1024, height: 768 },
];

const MOBILE_VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 393, height: 852 },
  { width: 360, height: 740 },
  { width: 412, height: 915 },
  { width: 375, height: 667 },
  { width: 820, height: 1180 },
];

// Used only when uas.txt is missing/empty. Put your own entries in uas.txt to replace this pool.
const BUILTIN_UAS = [
  { name: 'iPhone-15-Pro', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1', platform: 'iPhone', cores: 6, mem: 8 },
  { name: 'Windows-Chrome', ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36', platform: 'Windows', cores: 8, mem: 8 },
  { name: 'macOS-Chrome', ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36', platform: 'Mac', cores: 8, mem: 8 },
  { name: 'Android-Pixel', ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36', platform: 'Android', cores: 8, mem: 8 },
  { name: 'Windows-Firefox', ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0', platform: 'Windows', cores: 8, mem: 8 },
];

let lastProxy = null;
let lastUa = null;

function resolveDataFile(file) {
  if (!file) return null;
  if (path.isAbsolute(file)) return file;
  const fromCwd = path.resolve(process.cwd(), file);
  if (fs.existsSync(fromCwd)) return fromCwd;
  return path.join(botRoot, file);
}

function contentLines(file) {
  const dataFile = resolveDataFile(file);
  if (!dataFile || !fs.existsSync(dataFile)) return [];
  let raw;
  try { raw = fs.readFileSync(dataFile, 'utf8'); } catch (_) { return []; }
  return raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('//'));
}

// proxies.txt - one per line: http://IP:PORT | socks5://IP:PORT | socks4://IP:PORT (bare IP:PORT = http)
function loadProxies(file = 'proxies.txt') {
  const proxies = contentLines(file)
    .map((l) => l.replace(/,$/, '').replace(/^['"]|['"]$/g, '').trim())
    .filter((l) => /^(https?|socks4|socks5):\/\//i.test(l) || /^[\w.-]+:\d+$/.test(l) || /^[^/\s:]+:\d+$/.test(l))
    .map((l) => /^(https?|socks4|socks5):\/\//i.test(l) ? l : 'http://' + l);
  return [...new Set(proxies)];
}

// uas.txt - either one JS-style object per line ({ name: '...', ua: '...', platform: '...', cores: 6, mem: 8 })
// or a plain user-agent string per line.
function loadUserAgents(file = 'uas.txt') {
  const lines = contentLines(file);
  if (!lines.length) return [];
  const content = lines.join('\n');

  const uaMatches = [...content.matchAll(/ua\s*:\s*(['"])((?:\\.|(?!\1).)*)\1/g)];
  if (uaMatches.length) {
    const field = (segment, key, numeric) => {
      const re = numeric
        ? new RegExp(key + '\\s*:\\s*(\\d+)')
        : new RegExp(key + "\\s*:\\s*(['\"])((?:\\\\.|(?!\\1).)*)\\1");
      const m = segment.match(re);
      return m ? (numeric ? parseInt(m[1]) : m[2]) : null;
    };
    const entries = uaMatches.map((m, i) => {
      const beforeStart = i === 0 ? 0 : uaMatches[i - 1].index + uaMatches[i - 1][0].length;
      const before = content.slice(beforeStart, m.index);
      const afterEnd = i + 1 < uaMatches.length ? uaMatches[i + 1].index : content.length;
      const after = content.slice(m.index + m[0].length, afterEnd);
      return {
        name: field(before, 'name') || ('UA-' + (i + 1)),
        ua: m[2],
        platform: field(after, 'platform'),
        cores: field(after, 'cores', true),
        mem: field(after, 'mem', true),
      };
    });
    return entries.filter((e) => e.ua);
  }

  return lines
    .map((l) => l.replace(/,$/, '').replace(/^['"]|['"]$/g, '').trim())
    .filter((l) => l && (l.includes('Mozilla/') || l.includes('AppleWebKit/')))
    .map((l, i) => ({ name: 'UA-' + (i + 1), ua: l, platform: null, cores: null, mem: null }));
}

function pickRandomNoRepeat(pool, lastValue) {
  if (!pool.length) return { value: null, lastValue };
  let value = pool[rand(0, pool.length - 1)];
  let tries = 0;
  while (pool.length > 1 && value === lastValue && tries < 20) {
    value = pool[rand(0, pool.length - 1)];
    tries++;
  }
  return { value, lastValue: value };
}

function pickViewport(uaInfo) {
  const text = ((uaInfo && uaInfo.platform) || '') + ' ' + ((uaInfo && uaInfo.ua) || '');
  const isMobile = /iphone|ipad|android|mobile/i.test(text);
  const pool = isMobile ? MOBILE_VIEWPORTS : DESKTOP_VIEWPORTS;
  return { ...pool[rand(0, pool.length - 1)] };
}

function createRunProfile({ proxyFile = 'proxies.txt', uaFile = 'uas.txt', useProxy = false } = {}) {
  // Proxy is used ONLY when explicitly enabled from command (--Proxy / --proxy). UA/viewport stay random regardless.
  const proxies = loadProxies(proxyFile);
  const proxyPick = (useProxy && proxies.length) ? pickRandomNoRepeat(proxies, lastProxy) : { value: null };
  lastProxy = proxyPick.value;

  const uaPoolFromFile = loadUserAgents(uaFile);
  const uaPool = uaPoolFromFile.length ? uaPoolFromFile : BUILTIN_UAS;
  const uaPick = pickRandomNoRepeat(uaPool, lastUa && lastUa.ua ? uaPool.find((e) => e.ua === lastUa.ua) : null);
  const uaInfo = uaPick.value;
  lastUa = uaInfo;

  return {
    proxy: proxyPick.value,
    useProxy: !!useProxy,
    proxiesCount: proxies.length,
    uaInfo,
    uasCount: uaPool.length,
    uasFromFile: uaPoolFromFile.length > 0,
    viewport: pickViewport(uaInfo),
  };
}

module.exports = {
  DESKTOP_VIEWPORTS,
  MOBILE_VIEWPORTS,
  BUILTIN_UAS,
  loadProxies,
  loadUserAgents,
  pickViewport,
  createRunProfile,
};
