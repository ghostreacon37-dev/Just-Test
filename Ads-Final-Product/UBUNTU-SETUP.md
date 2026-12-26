# Ubuntu / Linux Setup for HumanBrowserBot

## 1. Install Node.js
```bash
sudo apt update
sudo apt install -y nodejs npm
```

## 2. Install Chromium dependencies (Puppeteer needs these)
```bash
sudo apt install -y ca-certificates fonts-liberation libasound2 libatk-bridge2.0-0 libatk1.0-0 libc6 libcairo2 libcups2 libdbus-1-3 libexpat1 libfontconfig1 libgbm1 libgcc1 libglib2.0-0 libgtk-3-0 libnspr4 libnss3 libpango-1.0-0 libpangocairo-1.0-0 libstdc++6 libx11-6 libx11-xcb1 libxcb1 libxcomposite1 libxcursor1 libxdamage1 libxext6 libxfixes3 libxi6 libxrandr2 libxrender1 libxss1 libxtst6 libappindicator3-1 lsb-release xdg-utils wget
```

## 3. Install bot dependencies
```bash
cd /path/to/HumanBrowserBot
npm install
```

## 4. Run the bot
```bash
node testbot.js https://your-target-website.com --confirm-owned --domain1=blogspot --domain2=tinyurl
```

Optional flags:
- `--debug` - verbose logging
- `--headless=false` - show browser window (needs desktop GUI)
- `--runs=N` - number of runs
- `--interval=ms` - wait between runs

## 5. Run headless (default, no GUI)
```bash
node testbot.js https://your-target-website.com --confirm-owned
```
