# Command Center

A personal triage assistant. If someone opens this folder and asks to set up, run or change their command center, use the `command-center` skill in `.claude/skills/command-center/`.

When working on the code:
- Python 3.8+ standard library only, plain browser JavaScript, no build step and no dependencies.
- Personal data lives in `~/.command-center`. Never write it into this repo, and never use real names, companies or messages in examples. Demo data is in `command_center/demo.py` and is fictional.
- Rules that must always hold go in `command_center/store.py`, with a test. Judgment goes in `references/triage.md`.
- In `web/app.js`, put text on the page with `el()`, never `innerHTML`: tasks quote other people's messages.
- Test with `python3 -m unittest discover tests`. Look at changes with `python3 cc.py demo`.
