# Test checklist

Manual end-to-end checks for CodeInsight. Each row says what to do and what you should see. Mark a row failed if anything differs, and report it with the row number, what you saw, and a screenshot.

## Setup

1. Follow **Running locally** in the [README](../README.md): databases, API server, client.
2. Start the ML service too (step 4). The trained model is in the repo, so a fresh clone runs it after the Python setup in [ml-service/README.md](../ml-service/README.md#training).
3. Wait for `Loaded … LeetCode problems` in the API server's terminal the first time it starts.
4. Use a new browser profile or a private window, so no old session gets in the way.

**Test data:** use a made-up email such as `tester1@example.test`, never a real one.

| Repo | Use for |
|---|---|
| `haoel/leetcode` | Main test repo: a large public repo, 525 problems after sync |
| `https://github.com/haoel/leetcode` | The same repo as a full URL |
| `codeinsight-test/does-not-exist` | A repo that doesn't exist |
| `https://gitlab.com/haoel/leetcode` | A host that isn't GitHub |

## 1. Accounts and sign-in

| # | Do | Expect |
|---|---|---|
| 1.1 | Open <http://localhost:5173>, choose **Create account**, submit the empty form | "Enter your name.", "Enter your email address." and "Create a password." under the fields; nothing is sent |
| 1.2 | Enter an email without `@` and a 5-character password | "Enter a valid email address, like name@example.com." and "Use at least 8 characters." |
| 1.3 | Fill in a name, a new email and an 8+ character password | Account created, you land on **Overview** with **Getting started** |
| 1.4 | Sign out (**Settings** or the sidebar), then create another account with the same email | "Could not create your account": "An account with this email already exists. Log in instead, or use a different email." |
| 1.5 | Log in with the right email and a wrong password | "Could not log you in": incorrect password |
| 1.6 | Log in with an email that has no account | "Could not log you in": user not found |
| 1.7 | Log in correctly with **Keep me signed in** ticked, close the browser, open the app again | Still signed in |
| 1.8 | Log in with **Keep me signed in** unticked, close the tab, open the app in a new tab | Signed out |
| 1.9 | Signed out, open <http://localhost:5173/analytics> | Redirected to **Log in** with "Log in to continue"; after logging in you land on Analytics |
| 1.10 | Open <http://localhost:5173/nope> | The not-found page |

## 2. Linking repos

| # | Do | Expect |
|---|---|---|
| 2.1 | **Coding accounts**: add `haoel/leetcode` | The button shows it is busy, then the repo shows **synced** and "525 problems · synced *date*". It can take a minute |
| 2.2 | Add `https://github.com/haoel/leetcode` | "Repository already linked" |
| 2.3 | Add `codeinsight-test/does-not-exist` | The repo shows **failed** and "Repository not found, private or empty" |
| 2.4 | Add `https://gitlab.com/haoel/leetcode` | "Enter a GitHub repository as owner/name or its URL" |
| 2.5 | Press **Sync** on `haoel/leetcode` | Still 525 problems, with a newer sync time |
| 2.6 | Press **Remove** on the failed repo | It disappears; the other repo stays |
| 2.7 | Add a public LeetHub repo of your own, if you have one | **synced**, with the number of problems you solved |

## 3. Overview

With `haoel/leetcode` synced:

| # | Do | Expect |
|---|---|---|
| 3.1 | Open **Overview** | Stat tiles, **Activity**, **Most practiced topics**, **Difficulty**, **Recommended problems** (top 5), **Learn next** and **Coding accounts** panels, all with data |
| 3.2 | Hover or tab to the chart bars | A tooltip with the numbers for that bar |
| 3.3 | Click **Details** on **Learn next** | Opens Analytics |
| 3.4 | Click a problem link in **Learn next** | Opens that problem on leetcode.com in a new tab |

## 4. Analytics

| # | Do | Expect |
|---|---|---|
| 4.1 | Open **Analytics** | **Knowledge tree**, **Recommended problems**, **Learn next**, **Strengths**, **Weaknesses** and **All topics** |
| 4.2 | Hover a topic in the knowledge tree | Its chain of prerequisites is highlighted |
| 4.3 | Read the **Recommended problems** caption | "Picked by the CodeInsight model…", with up to 10 problems, none of them already solved and none paid-only |
| 4.4 | Stop the ML service, reload Analytics | Still up to 10 problems; the caption now says "The ML service is not running." |
| 4.5 | Start the ML service again, reload | The caption says "Picked by the CodeInsight model…" again |
| 4.6 | Check a few **Strengths** and **Weaknesses** | Strengths are topics with many solves; each weakness has a reason ("Few problems solved", "Only easy problems solved" or "Not practiced recently") |

## 5. Settings and look

| # | Do | Expect |
|---|---|---|
| 5.1 | Open **Settings** | Your name and email; **Delete account** is disabled |
| 5.2 | Switch the theme (moon or sun button), reload | The theme stays as chosen |
| 5.3 | Make the window phone-sized | The sidebar becomes a menu button; the drawer opens and closes, also with Escape |
| 5.4 | Use the app with only the keyboard (Tab, Enter, Escape) | Every link and button can be reached and has a visible focus ring |

## 6. Two users

| # | Do | Expect |
|---|---|---|
| 6.1 | Create a second account and open Overview | **Getting started**, none of the first account's repos or data |
| 6.2 | Link `haoel/leetcode` on the second account too | Synced; the first account still has it as well |
| 6.3 | Remove it from the second account | The first account's data doesn't change |

## Known limits (not bugs)

- Only public GitHub repos can be read.
- Some file names in `haoel/leetcode` can't be matched to a problem (about 8%), so it shows 525 problems, not every file.
- Recommendations come from LeetCode only. The model learned from solves up to 2026-08-31, so it never suggests newer problems.
- **Delete account** is not built yet.
