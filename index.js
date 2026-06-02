// followback-audit
// -----------------------------------------------------------------------------
// A safe, local, READ-ONLY tool that:
//   1. Opens Instagram in Microsoft Edge.
//   2. Lets you log in manually (the script never sees or stores your password).
//   3. Remembers your session in a local persistent browser profile.
//   4. Scans your followers list and your following list.
//   5. Reports which accounts you follow that do NOT follow you back.
//
// This tool only READS data. It never follows, unfollows, likes, comments,
// messages, or modifies anything in your account.
// -----------------------------------------------------------------------------

import { chromium } from 'playwright';
import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Resolve paths relative to this file so the tool works no matter where it is run from.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROFILE_DIR = path.join(__dirname, 'browser-profile');
const REPORTS_DIR = path.join(__dirname, 'reports');

// -----------------------------------------------------------------------------
// Small utilities
// -----------------------------------------------------------------------------

/** Pause for the given number of milliseconds. */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Create a filesystem-safe timestamp string: YYYY-MM-DD_HH-mm */
function createTimestamp() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const year = now.getFullYear();
  const month = pad(now.getMonth() + 1);
  const day = pad(now.getDate());
  const hours = pad(now.getHours());
  const minutes = pad(now.getMinutes());
  return `${year}-${month}-${day}_${hours}-${minutes}`;
}

/** Make sure a directory exists (creates parent folders as needed). */
function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

/** Print a clearly formatted progress message. */
function log(message) {
  console.log(message);
}

/**
 * Save a screenshot + the page's HTML to reports/_debug/ so layout problems can
 * be diagnosed. Never throws (debugging must not break the run).
 */
async function captureDebug(page, label) {
  try {
    const debugDir = path.join(REPORTS_DIR, '_debug');
    ensureDir(debugDir);
    const stamp = `${label}_${createTimestamp()}`;
    const pngPath = path.join(debugDir, `${stamp}.png`);
    const htmlPath = path.join(debugDir, `${stamp}.html`);
    await page.screenshot({ path: pngPath, fullPage: true }).catch(() => {});
    const html = await page.content().catch(() => '');
    if (html) {
      fs.writeFileSync(htmlPath, html, 'utf8');
    }
    log(`  Saved debug snapshot to: ${debugDir}`);
  } catch {
    // Ignore debug-capture failures entirely.
  }
}

// -----------------------------------------------------------------------------
// Terminal input
// -----------------------------------------------------------------------------

/**
 * Ask the user for their Instagram username in the terminal.
 * NOTE: We only ask for the public username, never the password.
 */
function askForUsername() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question('Enter your Instagram username (without @): ', (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

/**
 * Normalize a raw username:
 *  - trim surrounding whitespace
 *  - remove a leading '@' if the user typed it
 *  - lowercase it (Instagram usernames are case-insensitive)
 * Throws if the result is empty.
 */
function normalizeUsername(username) {
  let cleaned = String(username || '').trim();
  if (cleaned.startsWith('@')) {
    cleaned = cleaned.slice(1);
  }
  cleaned = cleaned.trim().toLowerCase();
  if (!cleaned) {
    throw new Error('Username cannot be empty.');
  }
  return cleaned;
}

// -----------------------------------------------------------------------------
// Login handling
// -----------------------------------------------------------------------------

/**
 * Detect whether the user appears to be logged in.
 * When logged in, Instagram shows navigation elements that are absent on the
 * login screen (e.g. the Home link / nav bar). We use a few resilient signals.
 */
async function isLoggedIn(page) {
  // The login form has a password input; if it is present, we are NOT logged in.
  const passwordVisible = await page
    .locator('input[name="password"]')
    .first()
    .isVisible()
    .catch(() => false);
  if (passwordVisible) {
    return false;
  }

  // Look for signals that only appear once authenticated.
  const loggedInSignals = [
    'svg[aria-label="Home"]',
    'a[href="/"] svg',
    'a[href*="/direct/inbox"]',
    'svg[aria-label="New post"]',
    '[aria-label="Search"]',
  ];

  for (const selector of loggedInSignals) {
    const visible = await page
      .locator(selector)
      .first()
      .isVisible()
      .catch(() => false);
    if (visible) {
      return true;
    }
  }
  return false;
}

/**
 * Detect the logged-in user's own username straight from the session, so the
 * user never has to type it. We read it from the profile link in Instagram's
 * navigation (the avatar links to "/your_username/").
 * Returns the username, or null if it could not be detected.
 */
async function detectLoggedInUsername(page) {
  // Make sure we are on the home page, where the nav/profile link exists.
  await page
    .goto('https://www.instagram.com/', { waitUntil: 'domcontentloaded', timeout: 30000 })
    .catch(() => {});
  await sleep(2500);

  const href = await page.evaluate(() => {
    const anchors = Array.from(document.querySelectorAll('a[href^="/"]'));
    for (const a of anchors) {
      const h = a.getAttribute('href') || '';
      // Profile links are a single path segment, e.g. "/jane.doe/".
      if (!/^\/[A-Za-z0-9._]+\/$/.test(h)) continue;
      // The profile nav link wraps the user's own avatar image.
      const img = a.querySelector('img');
      const alt = img && (img.getAttribute('alt') || '');
      if (alt && /profile (picture|photo)/i.test(alt)) {
        return h;
      }
    }
    return null;
  }).catch(() => null);

  if (href) {
    const match = href.match(/^\/([A-Za-z0-9._]+)\/?$/);
    if (match) {
      return match[1].toLowerCase();
    }
  }
  return null;
}

/**
 * Wait for the user to finish logging in manually inside the opened browser.
 * Polls the page until login signals appear. The persistent profile saves the
 * session automatically, so future runs usually skip this step.
 */
async function waitForLogin(page) {
  log('\n-----------------------------------------------------------');
  log('  Please LOG IN manually in the opened browser window.');
  log('  (This script never sees or stores your password.)');
  log('  Waiting for login to complete...');
  log('-----------------------------------------------------------\n');

  const maxWaitMs = 5 * 60 * 1000; // wait up to 5 minutes for manual login
  const pollIntervalMs = 2000;
  const startTime = Date.now();

  // If already logged in (returning user), we're done immediately.
  if (await isLoggedIn(page)) {
    log('Existing session detected. You are already logged in.\n');
    return;
  }

  while (Date.now() - startTime < maxWaitMs) {
    await sleep(pollIntervalMs);
    if (await isLoggedIn(page)) {
      log('Login detected. Continuing...\n');
      // Give Instagram a moment to settle after login.
      await sleep(2000);
      return;
    }
  }

  throw new Error('Timed out waiting for manual login (5 minutes).');
}

// -----------------------------------------------------------------------------
// Scrolling + scraping the followers / following dialog
// -----------------------------------------------------------------------------

/**
 * Open the followers or following dialog for the current profile page.
 * listType is either 'followers' or 'following'.
 * Returns the dialog locator once it is visible.
 */
async function openListDialog(page, username, listType) {
  const profileUrl = `https://www.instagram.com/${username}/`;
  const listUrl = `https://www.instagram.com/${username}/${listType}/`;
  log(`Navigating to ${listType} list...`);

  // 1. Load the profile page first (more reliable than opening the list URL
  //    directly, because the list opens as a JavaScript modal).
  let onProfile = false;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.goto(profileUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      onProfile = true;
      break;
    } catch (err) {
      log(`  Profile navigation attempt ${attempt} failed: ${err.message}`);
      await sleep(2000);
    }
  }
  if (!onProfile) {
    throw new Error('Could not open your profile page after 3 attempts.');
  }
  await sleep(2500);

  // 2. Open the list by clicking the followers/following count, which opens the
  //    modal. The count is matched by its accessible text (e.g. "81 followers");
  //    a word boundary keeps "followers" and "following" distinct.
  const wordRegex = new RegExp(`\\b${listType}\\b`, 'i');
  const clickCandidates = [
    page.getByRole('link', { name: wordRegex }),
    page.getByRole('button', { name: wordRegex }),
    page.locator('span[role="link"]', { hasText: wordRegex }),
    page.locator('[role="link"]', { hasText: wordRegex }),
  ];

  let clicked = false;
  for (const candidate of clickCandidates) {
    const el = candidate.first();
    if (await el.isVisible().catch(() => false)) {
      await el.click({ timeout: 5000 }).catch(() => {});
      clicked = true;
      break;
    }
  }

  // 3. Fallback: open the list URL directly if the count could not be clicked.
  if (!clicked) {
    log(`  Opening ${listType} list directly...`);
    await page.goto(listUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  }

  // 4. Wait for the modal dialog to appear and contain at least one user link.
  const dialog = page.locator('div[role="dialog"]').last();
  try {
    await dialog.waitFor({ state: 'visible', timeout: 30000 });
    // Wait until the list actually renders user rows inside the dialog.
    await dialog
      .locator('a[role="link"][href^="/"]')
      .first()
      .waitFor({ state: 'visible', timeout: 20000 });
  } catch {
    // Save a snapshot so the exact layout can be inspected, then fail clearly.
    await captureDebug(page, `${listType}-dialog-not-found`);
    throw new Error(
      `The ${listType} dialog did not open (no user list found). This usually ` +
        `means Instagram changed its layout, or the account is private/empty. ` +
        `A screenshot + page HTML were saved in reports/_debug for diagnosis.`
    );
  }

  // Give the first batch of rows time to render.
  await sleep(2000);
  return dialog;
}

/**
 * Collect all currently-rendered usernames inside the dialog.
 * Instagram renders each entry as a link to /username/. We read those hrefs.
 */
async function collectVisibleUsernames(dialog) {
  // Each user row in the dialog is an <a href="/username/">. Read every anchor.
  const hrefs = await dialog.locator('a[href^="/"]').evaluateAll((nodes) =>
    nodes
      .map((node) => node.getAttribute('href'))
      .filter(Boolean)
  );

  // Reserved single-segment paths that are NOT usernames.
  const reserved = new Set([
    'explore', 'reels', 'reel', 'direct', 'stories', 'accounts',
    'about', 'p', 'tv', 'developer', 'legal', 'privacy', 'terms',
  ]);

  const usernames = new Set();
  for (const href of hrefs) {
    // hrefs look like "/some_user/". Extract the first path segment.
    const match = href.match(/^\/([A-Za-z0-9._]+)\/?$/);
    if (match) {
      const name = match[1].toLowerCase();
      if (!reserved.has(name)) {
        usernames.add(name);
      }
    }
  }
  return usernames;
}

/**
 * Scroll the dialog slowly and safely, collecting usernames as we go.
 * Stops when no new usernames appear after several consecutive scroll attempts.
 */
async function scrollDialogUntilStable(page, dialog, listType) {
  const collected = new Set();
  let stableRounds = 0;
  const maxStableRounds = 6; // stop after this many scrolls with no new names
  let round = 0;

  // Find the inner scrollable element of the dialog. We scroll the element that
  // actually holds the scrollable list, falling back to the dialog itself.
  while (stableRounds < maxStableRounds) {
    round++;

    // 1. Grab whatever is currently rendered.
    const before = collected.size;
    const visible = await collectVisibleUsernames(dialog);
    for (const name of visible) {
      collected.add(name);
    }

    // 2. Report progress.
    if (collected.size !== before) {
      log(`  [${listType}] collected ${collected.size} usernames...`);
    }

    // 3. Scroll down inside the dialog to load more rows.
    await dialog.evaluate((node) => {
      // Find the tallest scrollable descendant (the virtualized list container).
      const candidates = node.querySelectorAll('div');
      let scroller = node;
      let maxScroll = 0;
      for (const el of candidates) {
        if (el.scrollHeight > el.clientHeight && el.scrollHeight > maxScroll) {
          maxScroll = el.scrollHeight;
          scroller = el;
        }
      }
      scroller.scrollBy(0, scroller.clientHeight * 1.5);
    });

    // 4. Wait for new content to load. Slow + safe.
    await sleep(1500);

    // 5. Decide whether anything new showed up.
    const after = collected.size;
    if (after === before) {
      stableRounds++;
    } else {
      stableRounds = 0;
    }

    // Safety cap so the script can never loop forever.
    if (round > 1000) {
      log('  Reached maximum scroll rounds; stopping for safety.');
      break;
    }
  }

  return Array.from(collected);
}

/**
 * High-level helper: open a list dialog and scrape every username from it.
 */
async function scrapeUsernamesFromDialog(page, username, listType) {
  const dialog = await openListDialog(page, username, listType);
  const usernames = await scrollDialogUntilStable(page, dialog, listType);
  log(`  Done. Found ${usernames.length} ${listType}.\n`);
  return usernames;
}

/** Scan the followers list. */
async function scanFollowers(page, username) {
  log('Scanning followers...');
  return scrapeUsernamesFromDialog(page, username, 'followers');
}

/** Scan the following list. */
async function scanFollowing(page, username) {
  log('Scanning following...');
  return scrapeUsernamesFromDialog(page, username, 'following');
}

// -----------------------------------------------------------------------------
// Reporting
// -----------------------------------------------------------------------------

/**
 * Save the report into a new dated folder under reports/.
 * Writes not-following-back.txt: a short header with the totals, followed by
 * one username per line. Returns the path of the report folder.
 */
function saveReport(data) {
  const { timestamp, username, followersCount, followingCount, notFollowingBack } = data;

  const reportDir = path.join(REPORTS_DIR, timestamp);
  ensureDir(reportDir);

  const header = [
    `followback-audit — @${username}`,
    `Followers: ${followersCount}`,
    `Following: ${followingCount}`,
    `Not following you back: ${notFollowingBack.length}`,
    '------------------------------------------',
    '',
  ];
  const body = notFollowingBack.length ? notFollowingBack.join('\n') + '\n' : '';

  const txtPath = path.join(reportDir, 'not-following-back.txt');
  fs.writeFileSync(txtPath, header.join('\n') + body, 'utf8');

  return reportDir;
}

/**
 * Compute the set difference: accounts I follow that do NOT follow me back.
 * notFollowingBack = following - followers
 */
function computeNotFollowingBack(followers, following) {
  const followerSet = new Set(followers);
  return following.filter((name) => !followerSet.has(name)).sort();
}

// -----------------------------------------------------------------------------
// Main
// -----------------------------------------------------------------------------

async function main() {
  log('\n===========================================================');
  log('  followback-audit  —  read-only Instagram follower audit');
  log('===========================================================\n');
  log('This tool ONLY reads data. It never follows, unfollows, likes,');
  log('comments, messages, or changes anything in your account.\n');

  // 1. Make sure the supporting folders exist.
  ensureDir(PROFILE_DIR);
  ensureDir(REPORTS_DIR);

  // 2. Launch a persistent browser context so the login session is remembered.
  //    We use the Microsoft Edge that is already installed on Windows
  //    (channel: 'msedge'), so nothing extra needs to be downloaded.
  log('Opening Microsoft Edge browser...');
  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: 'msedge',
    headless: false,
    viewport: { width: 1280, height: 900 },
    locale: 'en-US',
    // Hide the automation signals that sites like Instagram look for.
    ignoreDefaultArgs: ['--enable-automation'],
    args: [
      '--disable-blink-features=AutomationControlled',
      '--no-default-browser-check',
    ],
  });

  // Extra masking: many sites check navigator.webdriver. Remove it before any
  // page script runs. This makes the manual login behave like a normal browser.
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  });

  // Reuse the first open page if present, otherwise create one.
  const page = context.pages()[0] || (await context.newPage());

  try {
    // 3. Go to Instagram and let the user log in manually if needed.
    await page.goto('https://www.instagram.com/', {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await sleep(2000);
    await waitForLogin(page);

    // 4. Figure out which account we are logged in as — no terminal typing.
    log('Detecting your username from the logged-in session...');
    let username = await detectLoggedInUsername(page);
    if (username) {
      log(`Detected username: ${username}\n`);
    } else {
      // Fallback if auto-detection cannot find the username in the session.
      log('Could not auto-detect your username from the session.');
      const rawUsername = await askForUsername();
      username = normalizeUsername(rawUsername);
      log(`Using username: ${username}\n`);
    }

    // 5. Scan followers and following.
    const followers = await scanFollowers(page, username);
    const following = await scanFollowing(page, username);

    if (followers.length === 0 && following.length === 0) {
      throw new Error(
        'No followers or following were collected. The account may be ' +
          'private/empty, or Instagram may have changed its layout.'
      );
    }

    // 6. Compare the two lists.
    const notFollowingBack = computeNotFollowingBack(followers, following);

    // 7. Save the report.
    const timestamp = createTimestamp();
    const reportDir = saveReport({
      timestamp,
      username,
      followersCount: followers.length,
      followingCount: following.length,
      notFollowingBack,
    });

    // 8. Print a final summary to the terminal.
    log('===========================================================');
    log('  RESULTS');
    log('===========================================================');
    log(`  Followers found        : ${followers.length}`);
    log(`  Following found        : ${following.length}`);
    log(`  Not following you back : ${notFollowingBack.length}`);
    log(`  Report saved to        : ${reportDir}`);
    log('===========================================================\n');
  } finally {
    // 9. Always close the browser, even if something failed.
    log('Closing browser...');
    await context.close();
  }
}

// -----------------------------------------------------------------------------
// Entry point with top-level error handling and explicit exit codes.
// -----------------------------------------------------------------------------

main()
  .then(() => {
    log('Done. ✔');
    process.exit(0);
  })
  .catch((err) => {
    console.error('\nERROR:', err.message);
    console.error('\nIf this looks like a layout/selector problem, Instagram may');
    console.error('have changed its interface. See the README troubleshooting section.\n');
    process.exit(1);
  });
