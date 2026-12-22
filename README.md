# Forge QA

Small tools that each do one job. There's no account to make, and your files stay on your computer.

| Tool | What it does | See it |
| --- | --- | --- |
| [Server Checkup](server-checkup/README.md) | Reads a Minecraft server's logs, configs and Skript files. Says what's broken, what's slowing it down and what to change. | [Try it](https://zsdeason.github.io/forge-qa/server-checkup/) |
| [Lights On](lights-on/README.md) | Cuts homework into steps of ten minutes or less. Every step you finish turns on a light. | [Try it](https://zsdeason.github.io/forge-qa/lights-on/) |
| [Link check](link-check/README.md) | Finds the dead links on a website, including removed videos and expired sites. Saves a spreadsheet that says which page to fix. | [See a report](link-check/README.md) |
| [Lesson review](#lesson-review) | Shows how a missing score, a zero and an absence change the same class average. | [Try it](https://zsdeason.github.io/forge-qa/lesson-review.html) |
| [Headset check](#headset-check) | Measures your mic against the room noise and gives you setup hints before a call. | [Try it](https://zsdeason.github.io/forge-qa/mic-check.html) |

[![Part of a Server Checkup report: missing plugins, lag on a timer and a script that saves data under player names](server-checkup/docs/report.svg)](https://zsdeason.github.io/forge-qa/server-checkup/)

## Lesson review

Open the [live page](https://zsdeason.github.io/forge-qa/lesson-review.html), or [lesson-review.html](lesson-review.html) from a local checkout, and select lesson 03. Learner B attended but has no score. Learner D earned zero. Learner F was absent. Each case changes a different part of the calculation.

| Lesson 03 | Attendance | Recorded scores | Missing | Mean |
| --- | --- | --- | --- | --- |
| Original | 4 of 6 | 3 | 1 | 3.00 |
| After adding B’s score of 4 | 4 of 6 | 4 | 0 | 3.25 |

Use **Undo** to restore the original example. To check the same calculation in a spreadsheet, open [Lesson-review.xlsx](Lesson-review.xlsx) and change Register E7 from Missing to 4. All records are fictional.

![Attendance calculation with four attendees, three scores and one missing value](attendance.png)

The [Swift example](attendance.swift) draws this smaller six-seat example using AppKit. Run `swift attendance.swift` on macOS to regenerate it.

## Headset check

Open the [live page](https://zsdeason.github.io/forge-qa/mic-check.html) or [mic-check.html](mic-check.html), start the test and allow microphone access if desired. Stay quiet for three seconds, then speak for eight. The page compares the median room level with the 75th percentile speech level and checks the peak separately. These are setup hints, not calibrated measurements.

The sample stays in memory for replay. Clearing the test, hiding the tab or leaving the page releases it. A late permission response after cancellation immediately stops the returned track. Browser rules for local files vary. If the local copy can't reach your microphone, run `python3 -m http.server 8000 --bind 127.0.0.1` in this folder and open [the local page](http://127.0.0.1:8000/mic-check.html).

## Verify

```sh
node --test tests/tools.test.mjs
python3 tests/check_workbook.py
```

Use Node 20+ and Python 3.9+. The JavaScript tests run the embedded scripts with simulated audio and permission responses. The Python check recomputes 66 cached spreadsheet values from the register. It reads the shipped workbook format directly and does not run Excel.

Server Checkup has its own 41 checks. On a Mac they need nothing installed, and the command is in [its README](server-checkup/README.md#tests). Lights On has 17 that [run the same way](lights-on/README.md#tests). Link check has 22 of its own, and [those](link-check/README.md#tests) only need Python.
