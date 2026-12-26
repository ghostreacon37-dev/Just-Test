// HumanBrowserBot - config.js
// All timing parameters and configuration

// Wait time ranges (in milliseconds) - PATIENT VERSION
const step1WaitBeforeOpen = { min: 15000, max: 90000 };
const step2WaitAfterOpen = { min: 20000, max: 45000 };
const step2ScrollWait = { min: 10000, max: 20000 };
const step3WaitAfterClick = { min: 8000, max: 25000 };
const step3Probability = 67;
const step4WaitAfterContinue = { min: 8000, max: 15000 };
const step5WaitAfterGoToLink = { min: 5000, max: 20000 };
const step6WaitBeforeBrowse = { min: 5000, max: 15000 };

// Humanization settings
const humanization = {
  overshootProbability: 0.25,
  minSteps: 8,
  maxSteps: 25,
  minSpeed: 0.7,
  maxSpeed: 1.3,
};

const debug = false;
// Max time (ms) to wait for the targeted website to load (overridable with --wait=ms from command)
const loadWaitMs = 60000;
// Refreshes (reloads) to try if targeted website does not load / shows error page (overridable with --refresh=N)
const refreshCount = 2;

module.exports = {
  step1WaitBeforeOpen,
  step2WaitAfterOpen,
  step2ScrollWait,
  step3WaitAfterClick,
  step3Probability,
  step4WaitAfterContinue,
  step5WaitAfterGoToLink,
  step6WaitBeforeBrowse,
  humanization,
  debug,
  loadWaitMs,
  refreshCount,
  randMinMax: (min, max) => Math.floor(Math.random() * (max - min + 1)) + min,
  checkProbability: (percentage) => Math.random() * 100 < percentage,
  upgrade: function(updates) {
    if (updates.step1WaitBeforeOpen) Object.assign(this.step1WaitBeforeOpen, updates.step1WaitBeforeOpen);
    if (updates.step2WaitAfterOpen) Object.assign(this.step2WaitAfterOpen, updates.step2WaitAfterOpen);
    if (updates.step2ScrollWait) Object.assign(this.step2ScrollWait, updates.step2ScrollWait);
    if (updates.step3WaitAfterClick) Object.assign(this.step3WaitAfterClick, updates.step3WaitAfterClick);
    if (updates.step3Probability) this.step3Probability = updates.step3Probability;
    if (updates.step4WaitAfterContinue) Object.assign(this.step4WaitAfterContinue, updates.step4WaitAfterContinue);
    if (updates.step5WaitAfterGoToLink) Object.assign(this.step5WaitAfterGoToLink, updates.step5WaitAfterGoToLink);
    if (updates.step6WaitBeforeBrowse) Object.assign(this.step6WaitBeforeBrowse, updates.step6WaitBeforeBrowse);
    if (updates.humanization) Object.assign(this.humanization, updates.humanization);
    if (updates.debug !== undefined) this.debug = updates.debug;
    if (updates.loadWaitMs !== undefined) this.loadWaitMs = updates.loadWaitMs;
    if (updates.refreshCount !== undefined) this.refreshCount = updates.refreshCount;
    return this;
  },
};
