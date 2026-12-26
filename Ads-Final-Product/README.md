# HumanBrowserBot

Modular human-like browser automation bot - custom redirect method replacement for x.com-style redirects.

## Quick Start

1. Install dependencies:
   npm install

2. Run the bot (only 1 URL needed):
   node testbot.js https://your-target.com --confirm-owned

3. With custom domain keywords:
   node testbot.js https://your-target.com --confirm-owned --domain1=blogspot --domain2=tinyurl

4. With debug output:
   node testbot.js https://your-target.com --confirm-owned --debug

## Project Structure

- config.js - All timing ranges and 67/100 probability
- bot/humanActions.js - Human-like mouse/click/scroll functions
- bot/flows.js - Steps 1-6 orchestration + pre-flow
- bot/pageActions.js - Main browser automation entry point
- bot/utils.js - Random utilities (rand, sleep, chance, clamp)
- testbot.js - Main entry point

## Steps Executed (PATIENT VERSION - slower, more human-like)

PRE-FLOW:
1. Go to target website
2. Browse 10-20s, scan page for --domain1 link, click it
3. Browse 10-27s, scan page for --domain2 link, click it
   - If domain2 not found -> bot terminates

OLD FLOW (runs only if domain2 found):
4. Wait, click Open button, wait 20-45s, click Next, handle Scroll Down, wait 10-20s
5. Click Open again, reload, 67/100 probability scroll, wait 8-25s
6. Click Continue, wait 8-15s
7. Click Go to Link, wait 5-20s
8. Click Open Link, browse like human for 3-15s

## Testing Mode

- Only 1 tab opens (for testing)
- All waits are longer for more patient, human-like behavior
- Browser window opens (headless=false) so you can watch every click
- Micro-actions between steps (cursor wandering, tiny scrolls)
- Screenshots saved at each step

## Modular Customization

- Edit config.js to change all timing ranges
- Edit bot/flows.js to modify button detection text
- Edit bot/humanActions.js to change humanization settings
- Add proxies to proxies.txt
- Add user agents to uas.txt

## Location

D:\New-Working-Opencode-2.0\HumanBrowserBot\
