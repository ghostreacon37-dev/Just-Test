# Merged Bot — Final Product

## What was merged

Two different codebases were combined into one clean, working bot:

| Source | Zip File | Role |
|--------|----------|------|
| **1st zip** | `New-OpenCode-2.0-Pass (Redirection).zip` | Pre-flow: target → domain1 → domain2, then Steps 1–6 (Open, Next, Continue, Go to Link, Open Link buttons) |
| **2nd zip** | `New-OpenCode-main.zip` | Human-like browsing on final page (browseTargetHomepage, openRandomInternalPostAndWait) |

## What changed

- **Removed**: The `x.com` redirecting part from the 2nd zip's `RandomT.sh` (the referrer URL `https://x.com/GhostReacondev/status/...` was deleted).
- **Added**: The 1st zip's complete pre-flow + steps 1–6 logic replaces the x.com redirect. The bot now lands on the target via domain1 → domain2, then continues with human-like browsing.
- **No other code was changed.** All functions, timing, waits, and logic from both zips are preserved exactly as-is.

## How the merged flow works (one command, everything runs)

1. **Open target** — Bot navigates to your target URL.
2. **PRE-FLOW (1st zip)** — Browses target, scans for a `domain1` link (e.g. blogspot), opens it in a new tab, browses it, scans for a `domain2` link (e.g. tinyurl), opens it in a new tab, switches to that tab.
3. **STEPS 1–6 (1st zip)** — Clicks Open → Next → Continue → Go to Link → Open Link buttons with human-like mouse movement, random waits, scrolling, and 67/100 probability checks.
4. **MAIN FLOW (2nd zip, x.com removed)** — Once the 1st zip finishes, the bot continues directly on the current page: browses like a real human (scrolls, hovers, micro-actions) and opens a random internal post. No referrer, no x.com, no link-hunting — just human browsing.

## Project structure

```
Final Product/
├── testbot.js          # Main entry point (merged)
├── config.js           # CLI args + 1st zip timing config
├── package.json        # Dependencies (puppeteer, stealth, etc.)
├── proxies.txt         # Proxy list (you supply your own)
├── uas.txt             # User-Agent list
├── RandomT.sh          # 24-hour loop shell script (x.com removed)
├── README.md           # This file
├── sessions_log.csv    # Auto-generated run log
└── bot/
    ├── browserFactory.js   # Session/browser management (2nd zip)
    ├── flows.js            # MERGED: pre-flow + steps 1-6 + human browsing
    ├── humanActions.js     # Human-like mouse/click/scroll (2nd zip + humanWheelScroll from 1st)
    ├── pageActions.js      # Page actions: browse homepage, open random post (2nd zip)
    ├── profileManager.js   # UA/viewport profiles (2nd zip)
    ├── proxyManager.js     # Proxy rotation (2nd zip)
    ├── utils.js            # Random/sleep utilities (2nd zip)
    └── logger.js           # CSV session logging (2nd zip)
```

## Quick start

```bash
# 1. Install dependencies
cd "D:\Downloads\Bot-Related\Final Product"
npm install

# 2. Run the bot (1 URL needed, --confirm-owned required)
node testbot.js https://your-target.com --confirm-owned

# 3. With custom domain keywords
node testbot.js https://your-target.com --confirm-owned --domain1=blogspot --domain2=tinyurl

# 4. With debug output (watch every click)
node testbot.js https://your-target.com --confirm-owned --debug

# 5. Run the 24-hour shell loop
bash RandomT.sh
```

## Options

| Option | Description |
|--------|-------------|
| `<target_url>` | Target website URL (required) |
| `--confirm-owned` | Required — confirms you own or have permission to test the domain |
| `--domain1=NAME` | Pre-flow domain1 keyword (default: blogspot) |
| `--domain2=NAME` | Pre-flow domain2 keyword (default: tinyurl) |
| `--runs=N` | Number of runs (default: 1) |
| `--forever` | Run forever until interrupted |
| `--interval=MS` | Delay between runs in ms (default: 10000) |
| `--debug` | Verbose debug logging |
| `--headless` | Run in headless mode |
| `--proxy` | Enable proxy mode (reads proxies.txt) |
| `--proxy-file=FILE` | Custom proxy list file |

## Warning

Only run this bot on domains you own or have explicit written permission to test. Unauthorized automation against third-party websites may violate their terms of service.

## Save location

`D:\Downloads\Bot-Related\Final Product`
