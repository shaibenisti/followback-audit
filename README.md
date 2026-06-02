# followback-audit

> **Ever wondered who doesn't follow you back on Instagram — and couldn't find a
> tool you actually trust? You've come to the right place.**

**followback-audit** is a safe, **local, read-only** tool that finds the
accounts **you follow that don't follow you back** — in one click, on your own
computer, without ever handing your password to anyone.

- 🔒 **Private by design** — runs 100% locally. No servers, no third parties.
- 🙅 **Never asks for your password** — you log in yourself, in a real browser.
- 👀 **Read-only** — it never follows, unfollows, likes, comments, or DMs.
- 🧠 **Zero setup fuss** — it even detects your username automatically.
- 📄 **Clean output** — a single tidy report listing exactly who to know about.

It opens Microsoft Edge, lets you log in manually, remembers your session
locally, scans your followers and following lists, compares them, and saves a
clear, dated report on your computer.

---

## What this tool does

- Opens Instagram in a browser window (Microsoft Edge).
- Lets **you** log in manually inside that window.
- **Auto-detects your username** from the logged-in session — no typing needed.
- Remembers your login session in a local browser profile (so you usually only
  log in once).
- Scans your **followers** list and your **following** list.
- Compares them and finds: `not following back = following − followers`.
- Saves a timestamped report folder with the results.

### What this tool does NOT do

- It **never stores your Instagram password**.
- It **never asks for your password in the terminal**.
- It **only reads data**. It does **not** follow, unfollow, like, comment,
  message, or change anything in your account.

---

## Requirements

- **Windows** (with **Microsoft Edge**, which ships with Windows 10/11)
- **Node.js** (LTS recommended) — download from <https://nodejs.org/>
- An internet connection (to install the npm dependency the first time and to
  load Instagram)

> **No extra browser is downloaded.** This tool drives the Microsoft Edge that
> is already installed on your computer, so nothing new is added to your system.

---

## Installation

You normally don't need to install anything manually — `START.BAT` handles it.

If you prefer to do it by hand:

```bat
npm install
```

That's it — there is no browser to download. The tool uses your existing
Microsoft Edge installation.

---

## How to run

1. Double-click **`START.BAT`**.
2. The script installs npm dependencies on first run (if needed), then starts
   the tool. No browser download is required — it uses your installed Edge.
3. A Microsoft Edge window opens at Instagram. Log in if needed.
4. The tool **auto-detects your username** from the session — you don't type
   anything (it only asks in the terminal as a fallback if detection fails).

If everything works, the window closes automatically when finished.
If something fails, the window stays open and shows the error.

> For extra logging that always stays on screen, use **`START_DEBUG.BAT`**
> instead. It does the same thing but always pauses at the end so you can read
> the output.

---

## First login

The **first time** you run the tool:

1. The browser opens to Instagram.
2. **Log in manually** in that browser window.
3. The script waits and automatically detects when you are logged in.
4. Your session is saved locally in the `browser-profile/` folder.

On **later runs**, the saved session is reused, so you usually won't have to log
in again. If your session expires, just log in manually again when prompted.

---

## Where reports are saved

Every run creates a new dated folder containing a single file:

```
reports/YYYY-MM-DD_HH-mm/
└─ not-following-back.txt
```

The file starts with a short summary header, then lists one username per line:

```
followback-audit — @your_username
Followers: 494
Following: 197
Not following you back: 30
------------------------------------------
someone_who_doesnt_follow_back
another_one
...
```

The same totals are also printed in the terminal at the end of each run.

---

## Privacy notes

- **Your password is never stored by this script.** Login happens entirely
  inside the browser window, by you.
- **Session data is stored locally** in the `browser-profile/` folder on your
  own computer. It is not uploaded anywhere.
- The generated `reports/` and the `browser-profile/` folders are excluded from
  git by `.gitignore`, so they won't be accidentally committed.
- **To reset your login**, simply delete the `browser-profile/` folder. The next
  run will start a fresh login.

---

## Troubleshooting

**The browser opens but nothing is scanned / "dialog did not open".**
- Make sure you are fully logged in before scanning starts.
- Make sure the detected username matches your account (the tool prints it).

**It times out waiting for login.**
- You have 5 minutes to log in manually. Re-run and log in promptly.

**It collected far fewer accounts than expected.**
- Large lists load slowly. The tool scrolls slowly on purpose to stay safe.
  Try running it again; results can vary with network speed.

**"Browser is not installed" / Edge cannot be launched.**
- This tool uses Microsoft Edge (`channel: 'msedge'`). Edge ships with Windows;
  make sure it is present and up to date (Settings → Windows Update).
- If you ever want to use Playwright's bundled Chromium instead, run
  `npx playwright install chromium` and change `channel: 'msedge'` to remove that
  line in `index.js`.

**It used to work but now finds nothing / "the dialog did not open".**
- Instagram changes its website layout from time to time. When that happens, the
  CSS selectors used in `index.js` may need updating. Look at the functions
  `isLoggedIn`, `openListDialog`, and `collectVisibleUsernames` in `index.js`.
- When the followers/following box can't be found, the tool saves a screenshot
  and the page's HTML to **`reports/_debug/`**. Those files show exactly what the
  page looked like and make fixing the selector much easier.

**Reset everything.**
- Delete `browser-profile/` to clear the login session.
- Delete `node_modules/` and re-run `START.BAT` to reinstall dependencies.

---

## Notes & disclaimer

- Use this tool responsibly and only on **your own** account.
- Automated scraping may be against Instagram's Terms of Service. This tool is
  intentionally read-only and slow, but you use it at your own risk.
- Instagram may change its interface at any time, which can break selectors and
  require maintenance.

---

## License

MIT
