# Command Center

A private page that tells you what needs you today, kept up to date by an AI agent that reads your chat, email, meetings and calendar.

![The Command Center page: dropped conversations, today's tasks, a calendar and agent tasks](docs/today.png)

Twice each weekday it:

- **Finds what you owe and what you're owed**, and turns it into tasks with a size, priority and date.
- **Catches dropped conversations** in both directions, with a suggested reply for each.
- **Plans today** around your actual meetings, instead of handing you an endless list.
- **Closes what's finished** when it sees the evidence, and unblocks what was waiting.
- **Writes agendas** for your 1:1s from what was left open last time.
- **Keeps a weekly record** of what you got done, ready for your manager.
- **Learns** from what you drop and the notes you leave. You can remove any rule it makes.

It never sends messages or changes anything in your apps. It reads, and it drafts.

## Try it with made-up data

You need Python 3.8 or later. There's nothing else to install.

```bash
git clone https://github.com/emmyssharp/command-center.git
cd command-center
python3 cc.py demo
```

Open http://localhost:4681/?tour for a two-minute tour. "Take the tour" at the top of the page brings it back any time.

## Set up your own

You need [Claude Code](https://claude.com/claude-code) (the desktop app or the terminal), with the apps you want it to read connected in Claude.

1. Open this folder in Claude Code.
2. Say **"set up my command center"**.
3. Answer its questions in the chat, or on the page's **Setup** page. Skip anything and come back to it later.

Claude tests each connection, asks before it schedules anything, and does the first run with you. The schedule works while Claude is open on your computer. You can also say "run my triage" any time.

## Update it

Say **"update my command center"**, or run `git pull`. If the page is open, stop it with Ctrl+C, start it again and refresh your browser. Updates don't touch your tasks or answers.

## Where it lives

| Option | Good for |
|---|---|
| **Website page on your computer** (default) | Most people. Only you can open it. |
| **Your own server or private network** | Checking it from your phone. See [docs/hosting.md](docs/hosting.md). |
| **A saved HTML file** | A read-only copy: `python3 cc.py export today.html` |
| **Notion** | People who already work there. Choose it during setup. |

## Your data

- Your tasks and answers are two files in `~/.command-center`, outside this folder, so you can fork or share the code without sharing them.
- There are no accounts, API keys, analytics or outside requests in this code. It uses the connections you already have in Claude, and what the agent reads is processed by Claude under your own plan.
- Your tasks quote other people's messages. Check your employer's rules before you connect work accounts, and don't put the page on the public internet.

To delete everything, remove the scheduled task and the `~/.command-center` folder.

## How it works

[docs/how-it-works.md](docs/how-it-works.md) explains every part and how to change it.

## License

[MIT](LICENSE)
