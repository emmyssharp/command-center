# Putting it somewhere else

Your Command Center quotes private messages, so keep it private wherever it lives.

## On your computer (default)

```bash
python3 cc.py serve
```

Open http://localhost:4680. Other devices can't reach it. Use `--port` to change the number.

## From your phone

The simplest safe way is a private network such as Tailscale, with its HTTPS option pointed at `http://localhost:4680`. If the page says to open it at localhost, set a password as below: the page then accepts other addresses.

## On a server

1. Set a password of 12 or more characters in `COMMAND_CENTER_PASSWORD`.
2. Run `python3 cc.py serve --host 0.0.0.0`. It won't start on a public address without the password.
3. Put it behind HTTPS with a proxy such as Caddy or nginx that passes the original `Host` header along. Without HTTPS, the password and your tasks travel in the clear.

Your browser asks for a name and password. Any name works.

The agent writes to the data folder on the machine it runs on, so run it on the same server, or keep the server for viewing and copy `~/.command-center` to it after each run.

## A read-only copy

```bash
python3 cc.py export today.html
```

This saves one HTML file that opens anywhere, with no server. It holds all your tasks, so treat it like the messages it quotes. Don't put it on GitHub Pages or any other public host.

## Another data folder

Use `--data /path/to/folder` before the command, or set `COMMAND_CENTER_HOME`. Keep it out of the code folder.
