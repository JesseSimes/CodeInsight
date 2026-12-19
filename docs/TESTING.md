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
| `tourist` | A public Codeforces handle with thousands of submissions |
| `no_such_user_zz9q` | A Codeforces handle that doesn't exist |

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

## 2. Linking accounts

| # | Do | Expect |
|---|---|---|
| 2.1 | **Coding accounts**: add `haoel/leetcode` | The button shows it is busy, then the repo shows **synced** and "525 problems · synced *date*". It can take a minute |
| 2.2 | Add `https://github.com/haoel/leetcode` | "Repository already linked" |
| 2.3 | Add `codeinsight-test/does-not-exist` | The repo shows **failed** and "Repository not found or private" |
| 2.4 | Add `https://gitlab.com/haoel/leetcode` | "Enter a GitHub repository as owner/name or its URL" |
| 2.5 | Press **Sync** on `haoel/leetcode` | Still 525 problems, with a newer sync time |
| 2.6 | Press **Remove** on the failed repo | It disappears; the other repo stays |
| 2.7 | Add a public LeetHub repo of your own, if you have one | **synced**, with the number of problems you solved |
| 2.8 | Under **Codeforces handle**, link `a b` | "Enter a Codeforces handle: 3 to 24 letters, digits, _ . or -" |
| 2.9 | Link `no_such_user_zz9q` | It shows **failed** and "Codeforces handle not found"; remove it |
| 2.10 | Link `tourist` | **Codeforces: tourist**, **synced**, "3068 problems solved" or more. The Codeforces form disappears: one handle per account |
| 2.11 | Open **Overview** | **Coding accounts** lists both accounts (GH and CF); **Problems solved** still counts LeetCode only, "from 1 repository" |
| 2.12 | Turn off Wi-Fi, press **Sync** on `haoel/leetcode`, then turn it back on and sync again | First "Could not reach GitHub, try again in a minute" (not "not found"), then **synced** again |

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

## 5. Practice

With `haoel/leetcode` and `tourist` linked:

| # | Do | Expect |
|---|---|---|
| 5.1 | Open **Practice** in the sidebar | **Consistency**, **Attempts and success**, and **LeetCode and Codeforces** |
| 5.2 | Read **Consistency** | Current and longest streak in days, active days, active weeks "of 52", and a bar per weekday with its count |
| 5.3 | Read **Attempts and success** | Solve rate, first try, submissions to solve and accepted submissions, all with their counts; **By difficulty** table with Easy, Medium and Hard |
| 5.4 | Read **Why submissions failed** | Verdicts such as Wrong answer and Time limit exceeded, largest first; no "Partial" |
| 5.5 | Click a problem in **Still unsolved** | Opens that problem on codeforces.com in a new tab |
| 5.6 | Read **LeetCode and Codeforces** | A difficulty split for each platform and a topic table with counts and shares on both |
| 5.7 | Remove the Codeforces account, open **Practice** | Consistency still shows; instead of attempts, "Link Codeforces for attempts and comparison" with a button to Coding accounts |
| 5.8 | On a new account with nothing linked, open **Practice** | "Nothing to analyze yet" |

## 6. Skills

Needs the ML service (setup step 2). With `haoel/leetcode` and `tourist` linked:

| # | Do | Expect |
|---|---|---|
| 6.1 | Open **Skills** in the sidebar | **Skill profile**, **Weakness patterns** and **Difficulty prediction**; it can take a few seconds for a long Codeforces history |
| 6.2 | Read **Skill profile** | A group name (two topics and a difficulty), how many users share it, topics above and below typical with both percentages, and a difficulty mix table |
| 6.3 | Read **Weakness patterns** | Up to 5 rows such as "Time limit exceeded on Two Pointers", each with a multiple (like 2.8×), the count and the typical count; or "No unusual failure patterns" |
| 6.4 | Read **Difficulty prediction** | A stretch rating, a chance for every 200 rating points that falls as the rating rises, and your unsolved problems with a chance each, highest first |
| 6.5 | Remove the Codeforces account, open **Skills** | The profile still shows (from LeetCode); patterns and prediction ask you to link Codeforces |
| 6.6 | Stop the ML service, reload **Skills** | "The ML service is not running" |

## 7. Progress

With `haoel/leetcode` and `tourist` linked:

| # | Do | Expect |
|---|---|---|
| 7.1 | Open **Progress** in the sidebar | **Weekly goals**, **Learning path** and **Difficulty progression** |
| 7.2 | Before setting a goal, read **Last 8 weeks** | Problems and medium-or-hard counts per week, newest first; no Goal column |
| 7.3 | Set 3 problems per week, 1 medium or hard, press **Set goal** | Tiles for this week ("0 of 3" or more), medium or hard, and the streak; the table gains a Goal column with met, missed and "in progress" for this week |
| 7.4 | Set 0 problems per week, or more medium-or-hard than total | The browser or the server refuses it with a message; nothing is saved |
| 7.5 | Reload the page | The goal is still there |
| 7.6 | Read **Learning path** with **Path to** on Automatic | The path to the deepest topic still to learn, numbered from its first prerequisite, each step done, learn now or later; learn-now steps list 3 LeetCode problems |
| 7.7 | Pick **Dynamic Programming** in **Path to** | The path changes to Array, Recursion, Memoization, Dynamic Programming (or the steps that apply), and stays after a reload |
| 7.8 | Read **Difficulty progression** | A LeetCode table (2014 to 2016 for `haoel/leetcode`) and a Codeforces table, each with its own quarters, and a trend tile per platform |
| 7.9 | Press **Clear goal** | The goal tiles go away and **Set a weekly goal** shows; the path choice is unchanged |

## 8. Settings and look

| # | Do | Expect |
|---|---|---|
| 8.1 | Open **Settings** | Your name and email, and a **Delete account** button |
| 8.2 | Switch the theme (moon or sun button), reload | The theme stays as chosen |
| 8.3 | Make the window phone-sized | The sidebar becomes a menu button; the drawer opens and closes, also with Escape |
| 8.4 | Use the app with only the keyboard (Tab, Enter, Escape) | Every link and button can be reached and has a visible focus ring |

## 9. Two users

| # | Do | Expect |
|---|---|---|
| 9.1 | Create a second account and open Overview | **Getting started**, none of the first account's repos or data |
| 9.2 | Link `haoel/leetcode` on the second account too | Synced; the first account still has it as well |
| 9.3 | Remove it from the second account | The first account's data doesn't change |

## 10. Delete account

Do these last: they delete the account you tested with. Use a throwaway account linked to `haoel/leetcode` and `tourist`.

| # | Do | Expect |
|---|---|---|
| 10.1 | **Settings**, **Delete account** | A warning that it can't be undone, a password field, **Delete my account** and **Cancel** |
| 10.2 | **Cancel** | The form closes; nothing is deleted |
| 10.3 | Open the form again, enter a wrong password, **Delete my account** | "Could not delete your account: Incorrect password"; you stay signed in |
| 10.4 | Enter the right password, **Delete my account** | You land on **Log in** with "Your account was deleted" |
| 10.5 | Log in with the deleted account | "User not found" |
| 10.6 | In another browser that was still signed in to it, reload | Signed out, back on **Log in** |
| 10.7 | Log in as your second account (section 9) | Its repos and analysis are untouched |

## Known limits (not bugs)

- Only public GitHub repos can be read.
- Some file names in `haoel/leetcode` can't be matched to a problem (about 8%), so it shows 525 problems, not every file.
- Attempt and success analysis uses Codeforces only: GitHub repos keep accepted solutions, not failed ones.
- Codeforces difficulty comes from the problem rating in fixed bands (Easy below 1200, Medium 1200 to 1899, Hard 1900 and up). Unrated problems have no difficulty.
- Recommendations come from LeetCode only.
- The learning path uses LeetCode topic levels only. Solves on `haoel/leetcode` are from 2014 to 2016 and fade by half every year, so most of its topics show as weak.
- Weakness patterns and difficulty prediction use Codeforces only. A profile from LeetCode alone compares LeetCode's own difficulty labels with the Codeforces rating bands, so its difficulty mix is approximate. The model learned from solves up to 2026-08-31, so it never suggests newer problems.
