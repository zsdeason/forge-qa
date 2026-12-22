# Server Checkup

Drop in a Minecraft server log, your configs or your Skript files. You get a list of what's broken, what's slowing the server down, and what to change, with the file and line for each one.

**[Open it here](https://zsdeason.github.io/forge-qa/server-checkup/)** and press **See an example** if you just want to look.

![Part of a report from the example server](docs/report.svg)

When a server acts up, most of the log is noise and the line that matters is somewhere in the middle. This does the first pass for you: it finds the cause, skips the scary lines that don't matter, and says what to try first.

## Use it

Drop your files on the page. A whole server folder works too, and it skips your worlds and player files. If you'd rather run it offline, download this repository and open `server-checkup/index.html`.

Your files stay on your computer. Nothing in the page sends them anywhere, and its security policy makes the browser block requests anyway. **Copy report** gives you a text version with IP addresses, emails, passwords and home folder names removed, so you can paste it in a Discord.

## What it looks for

| File | Finds |
| --- | --- |
| `latest.log`, `.log.gz` | Missing dependencies, grouped by the plugin that caused them. Plugins built for the wrong Minecraft or Java version. The same plugin installed twice. Errors counted per plugin. Freezes, and which plugin was running. Lag, and whether it comes on a timer. Memory, port, proxy and world lock problems. Skript errors with the script and line. |
| `server.properties`, `spigot.yml`, `bukkit.yml`, Paper configs | Offline mode without a proxy, proxy settings that clash, weak remote console passwords, distances that cost too much. |
| Any `.yml` | Tabs, missing spaces, quotes that never close, color codes without quotes, settings written twice. |
| `.sk` scripts | Bad indentation, missing colons, a lone `%`, commands made twice, variables that are used but never set, timers that search the whole world, data saved under player names instead of UUIDs. |

It checks files against each other. If the log shows real lag, it lists the settings I'd change first with your current values. If it doesn't, it leaves your settings alone.

## Tests

`tests/run.js` has 41 checks. Several of them make sure it stays quiet on files that are fine. On a Mac, with nothing installed:

```sh
cd server-checkup
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc checkup.js samples.js tests/run.js
```

With Node it should be `node tests/run.js`. I run them on a Mac without Node, so tell me if that one breaks.

I also ran it on two real Paper servers (1.21.8 and 1.21.10), with their logs and about 35 config files, and fixed the false alarms that turned up.

## Limits

- It knows common problems, not every plugin. If it finds nothing, that doesn't prove the server is healthy.
- The YAML and Skript checks look for typical mistakes. They don't replace loading the file.
- For lag it can tell you when and how bad. To see what's using the time, run [spark](https://spark.lucko.me/).
- The log messages it reads come from Paper, Spigot and close relatives. Forge and Fabric logs open, but it recognizes much less in them.
- I test the page in Chrome. The example also runs in Safari's engine. I haven't tried Firefox.

The engine is in [checkup.js](checkup.js), the page in [index.html](index.html) and [app.js](app.js). The example server in [samples.js](samples.js) is made up.
