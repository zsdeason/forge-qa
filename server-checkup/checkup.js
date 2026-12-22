/*
 * Server Checkup
 * Reads Minecraft server logs, configs and Skript files, then says what is wrong and what to do.
 * No network and no dependencies. The page in index.html is only a front end for check() and report().
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Checkup = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // The order the report is read in.
  const LEVELS = ['broken', 'slow', 'risky', 'look', 'ignore'];
  const LABELS = { broken: 'Fix first', slow: 'Slowing it down', risky: 'Risky', look: 'Worth a look', ignore: 'Safe to ignore' };

  // ---------------------------------------------------------------- text helpers

  const clean = (s) => s.replace(/\u001b\[[0-9;]*m/g, '').replace(/§[0-9a-fk-orx]/gi, '').replace(/\r$/, '');
  const toLines = (text) => text.replace(/^\uFEFF/, '').split('\n').map(clean);
  const count = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
  const list = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  const uniq = (a) => a.filter((x, i) => a.indexOf(x) === i);
  const base = (path) => path.split(/[\\/]/).pop();
  const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

  function span(seconds) {
    if (seconds < 90) return Math.round(seconds) + ' seconds';
    if (seconds < 5400) return count(Math.round(seconds / 60), 'minute');
    return count(Math.round(seconds / 3600), 'hour');
  }

  // Anything shown or copied goes through here, so a report is safe to paste in a public Discord.
  function redact(s) {
    return s
      .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[ip]')
      .replace(/\b(?:[0-9a-f]{1,4}:){5,7}[0-9a-f]{1,4}\b/gi, '[ip]')
      .replace(/[\w.+-]+@[\w-]+\.[a-z]{2,}\b/gi, '[email]')
      .replace(/((?:password|passwd|secret|token|api[-_ ]?key)["']?\s*[=:]\s*)\S+/gi, '$1[hidden]')
      .replace(/([\\/](?:Users|home)[\\/])[^\\/\s]+/g, '$1[user]');
  }

  // ---------------------------------------------------------------- logs

  const HEAD_FILE = /^\[(?:\d{1,2}[A-Za-z]{3}\d{4} )?(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?\] \[([^\]]*)\/(TRACE|DEBUG|INFO|WARN|ERROR|FATAL)\](?: \[[^\]]*\/[^\]]*\]| \([^)]*\))?:? ?(.*)$/;
  const HEAD_CONSOLE = /^\[(\d{2}):(\d{2}):(\d{2}) (TRACE|DEBUG|INFO|WARN|ERROR|FATAL)\]: ?(.*)$/;
  const TRACE_LINE = /^\s*(?:at [\w.$/<]|at .+\.jar\/|\.\.\. \d+ (?:more|common)|Caused by:|Suppressed:)/;

  // One entry per log message. Lines without a timestamp belong to the message above them.
  function parseLog(text) {
    const rows = toLines(text);
    const stamped = rows.some((r) => HEAD_FILE.test(r) || HEAD_CONSOLE.test(r));
    const entries = [];
    let day = 0;
    let last = -1;
    rows.forEach((raw, i) => {
      if (!raw.trim()) return;
      const file = HEAD_FILE.exec(raw);
      const console_ = file ? null : HEAD_CONSOLE.exec(raw);
      const m = file || console_;
      if (m) {
        let at = +m[1] * 3600 + +m[2] * 60 + +m[3] + day * 86400;
        if (last >= 0 && at < last - 3600) { day++; at += 86400; } // the log ran past midnight
        last = at;
        entries.push({ line: i + 1, at, level: file ? m[5] : m[4], text: file ? m[6] : m[5], more: [] });
      } else if (entries.length && (stamped || TRACE_LINE.test(raw))) {
        entries[entries.length - 1].more.push({ line: i + 1, text: raw });
      } else {
        entries.push({ line: i + 1, at: null, level: 'INFO', text: raw, more: [] });
      }
    });
    return entries;
  }

  // A message plus its stack trace. Some servers print the trace as separate messages, so follow those too.
  function traceOf(entries, i) {
    const out = [entries[i].text].concat(entries[i].more.map((m) => m.text));
    for (let j = i + 1; j < entries.length && out.length < 250; j++) {
      const t = entries[j].text;
      if (!TRACE_LINE.test(t) && !/^\s*[\w.$]+(?:Exception|Error)\b/.test(t)) break;
      out.push(t);
      entries[j].more.forEach((m) => out.push(m.text));
    }
    return out;
  }

  const SERVER_JAR = /^(?:paper|spigot|purpur|folia|pufferfish|craftbukkit|server|minecraft_server|mojang|leaves|leaf|patched|app)(?:[-_.]?(?:server|mojang|api)?[-_.]?v?\d[\w.+-]*)?\.jar$/i;

  // Paper writes "at Shop-1.2.jar//com.shop.Main.run(...)". Older servers write "[Shop-1.2.jar:?]".
  function pluginIn(trace) {
    for (const t of trace) {
      const m = /\bat ([^\s/]+(?: [^\s/]+)*?\.jar)\/\//.exec(t) || /\[([^\]\s:/]+\.jar)[:\]]/.exec(t);
      if (m && !SERVER_JAR.test(m[1])) return m[1];
    }
    return null;
  }

  const LIBRARIES = [
    [/net[./]milkbowl[./]vault/, 'Vault'], [/com[./]comphenix[./]protocol/, 'ProtocolLib'],
    [/me[./]clip[./]placeholderapi/, 'PlaceholderAPI'], [/com[./]sk89q[./]worldguard/, 'WorldGuard'],
    [/com[./]sk89q[./]worldedit/, 'WorldEdit'], [/net[./]luckperms/, 'LuckPerms'], [/ch[./]njol[./]skript/, 'Skript'],
    [/net[./]citizensnpcs/, 'Citizens'], [/com[./]github[./]retrooper[./]packetevents/, 'PacketEvents'],
    [/com[./]earth2me[./]essentials|net[./]essentialsx/, 'EssentialsX'], [/io[./]lumine[./]mythic/, 'MythicMobs'],
    [/net[./]coreprotect/, 'CoreProtect'], [/eu[./]decentsoftware/, 'DecentHolograms'],
  ];

  const INTERNALS = {
    v1_8_R3: '1.8.8', v1_12_R1: '1.12', v1_16_R3: '1.16.5', v1_17_R1: '1.17', v1_18_R2: '1.18.2', v1_19_R3: '1.19.4',
    v1_20_R1: '1.20.1', v1_20_R2: '1.20.2', v1_20_R3: '1.20.4', v1_20_R4: '1.20.6', v1_21_R1: '1.21.1', v1_21_R2: '1.21.3',
    v1_21_R3: '1.21.4', v1_21_R4: '1.21.5', v1_21_R5: '1.21.8',
  };

  const GET_RIGHT_BUILD = 'Get the build made for your Minecraft version. If the author has stopped updating it, replace it.';

  // Turns a stack trace into a reason and a next step. First match wins, most specific first.
  function explain(trace) {
    const all = trace.join('\n');
    let m = /class file version (\d+)(?:\.\d+)?\).*?up to (\d+)/s.exec(all);
    if (m) {
      const need = m[1] - 44;
      return { why: `It needs Java ${need}. The server is running Java ${m[2] - 44}.`, fix: `Switch the server to Java ${need} or newer. Most hosts have this under Startup.` };
    }
    m = /Unsupported API version ([\d.]+)/.exec(all);
    if (m) return { why: `It's made for Minecraft ${m[1]}, which is newer than this server.`, fix: 'Update the server, or get an older version of the plugin.' };
    if (/zip END header not found|ZipException|zip file is empty|error in opening zip file/.test(all)) {
      return { why: 'The jar is damaged, or it isn\'t really a jar.', fix: 'Download it again. If it\'s only a few KB, you saved a web page instead of the plugin.' };
    }
    if (/does not contain a (?:paper-plugin\.yml or )?plugin\.yml|Could not determine plugin type|Jar does not contain plugin\.yml/.test(all)) {
      return { why: 'It isn\'t a Paper or Spigot plugin.', fix: 'Check the download page. It may be a mod, or the BungeeCord or Velocity version.' };
    }
    m = /(?:NoClassDefFoundError|ClassNotFoundException)[^\n]*?\b(v1_\d+_R\d+)/.exec(all);
    if (m) return { why: `It's built for ${INTERNALS[m[1]] ? 'Minecraft ' + INTERNALS[m[1]] : m[1]} and can't find that version here.`, fix: GET_RIGHT_BUILD };
    m = /(?:NoClassDefFoundError|ClassNotFoundException):? ?(?:Could not initialize class )?([\w./$]+)/.exec(all);
    if (m) {
      const lib = LIBRARIES.find((l) => l[0].test(m[1]));
      if (lib) return { why: `It needs ${lib[1]}, which isn't loaded.`, fix: `Install ${lib[1]}, or check why it didn't start.`, missing: lib[1] };
      if (/^(?:net[./]minecraft|org[./]bukkit|com[./]mojang)/.test(m[1])) return { why: 'It uses a part of the server that isn\'t in this version.', fix: GET_RIGHT_BUILD };
      if (/^io[./]papermc|^com[./]destroystokyo/.test(m[1])) return { why: 'It needs Paper, and this server doesn\'t have the Paper feature it wants.', fix: 'Run it on an up to date Paper server, or use a plugin that supports yours.' };
      return { why: `It's missing a piece of code called ${clip(m[1].replace(/\//g, '.'), 70)}.`, fix: 'Usually another plugin it depends on. Check the "requires" list on its download page.' };
    }
    if (/NoSuchMethodError|NoSuchFieldError|AbstractMethodError|IncompatibleClassChangeError/.test(all)) {
      return { why: 'It calls something that doesn\'t exist in this server version.', fix: GET_RIGHT_BUILD };
    }
    if (/Access denied for user/.test(all)) return { why: 'The database refused its username or password.', fix: 'Copy the database details from your host panel into the plugin\'s config again.' };
    if (/Communications link failure|Connection refused|HikariPool|Unknown database|Could not connect to .*database/i.test(all)) {
      return { why: 'It can\'t reach its database.', fix: 'Check the address, port and database name in its config, and that the database is running.' };
    }
    if (/SQLITE_BUSY|database is locked/.test(all)) return { why: 'Its database file is locked.', fix: 'Something else has the file open, often a second copy of the server or a backup.' };
    if (/ScannerException|ParserException|ComposerException|InvalidConfigurationException/.test(all)) return yamlReason(all);
    if (/OutOfMemoryError/.test(all)) return { why: 'The server ran out of memory while it was working.', fix: 'See the memory note in this report.' };
    if (/Asynchronous [\w ]+!|IllegalStateException: .*(?:async|main thread|off-main)/i.test(all)) {
      return { why: 'It touches the world from a background thread, which the server blocks.', fix: 'That\'s a bug in the plugin. Update it, or report it with this trace.' };
    }
    if (/UnsupportedOperationException[\s\S]*?(?:FoliaGlobalRegion|CraftScheduler|io\.papermc\.paper\.threadedregions)/.test(all)) {
      return { why: 'It doesn\'t support Folia.', fix: 'Folia needs plugins written for it. Use a Folia build, or go back to Paper.' };
    }
    m = /NullPointerException[^\n]*because "([^"]+)" is null/.exec(all);
    if (m) return { why: `It looked for "${m[1].replace(/^.*\./, '')}" and found nothing.`, fix: 'Often a missing or half filled config entry. If the config is right, it\'s a plugin bug to report.' };
    m = /NullPointerException(?:: ([^\n]+))?/.exec(all);
    if (m) return { why: 'It expected something that wasn\'t there' + (m[1] ? ': ' + clip(m[1], 120) + '.' : '.'), fix: 'Often a missing or half filled config entry. If the config is right, it\'s a plugin bug to report.' };
    const causes = trace.filter((t) => /^(?:Caused by: )?[\w.$]+(?:Exception|Error)\b/.test(t.trim()));
    const lastCause = causes.length ? causes[causes.length - 1].trim().replace(/^Caused by: /, '').replace(/^[\w.$]*\./, '') : '';
    return { why: lastCause ? 'The error is ' + clip(lastCause, 140) + '.' : 'The log doesn\'t say why.', fix: 'Update the plugin first. If it still happens, send the author this part of the log.' };
  }

  function yamlReason(all) {
    const at = /line (\d+), column (\d+)/.exec(all);
    const where = at ? ` at line ${at[1]}` : '';
    if (/\\t\(TAB\)|character '\\t'/.test(all)) return { why: `There's a tab${where}. YAML only takes spaces.`, fix: 'Replace the tab with spaces and restart.' };
    if (/mapping values are not allowed/.test(all)) return { why: `A line${where} has an extra colon or is indented wrong.`, fix: 'Put quotes around text that has a colon in it, and line the setting up with the ones around it.' };
    if (/alias|anchor/.test(all)) return { why: `A value${where} starts with & or *, which means something special in YAML.`, fix: 'Put quotes around it, like "&cHello".' };
    if (/could not find expected ':'/.test(all)) return { why: `A line${where} has no colon.`, fix: 'Each setting needs "name: value". Check that line and the one above it.' };
    if (/expected <block end>/.test(all)) return { why: `The indentation breaks${where}.`, fix: 'Line that setting up with the others in its section.' };
    return { why: `The file isn't valid YAML${where}.`, fix: 'Check that line and the one above it for quotes, colons and spacing.' };
  }

  // Equal gaps between lag spikes mean something is on a timer.
  function rhythm(times) {
    const starts = times.filter((t, i) => i === 0 || t - times[i - 1] > 45);
    if (starts.length < 4) return null;
    const gaps = starts.slice(1).map((t, i) => t - starts[i]);
    const mid = gaps.slice().sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
    if (mid < 60) return null;
    const near = gaps.filter((g) => Math.abs(g / mid - Math.round(g / mid)) * mid <= Math.max(12, mid * 0.06) && Math.round(g / mid) <= 3);
    return near.length / gaps.length >= 0.75 ? mid : null;
  }

  function checkLog(file, text, ctx) {
    const entries = parseLog(text);
    const { add, facts } = ctx;
    const at = (e, t) => ({ file, line: e.line, text: t || e.text });
    const failed = {};       // jar -> { entry, reason }
    const missing = {};      // dependency -> { needs, where }
    const crashes = {};      // plugin -> { kinds, count, reason, where }
    const skript = {};       // script -> [{ line, message, code, where }]
    const lag = [];
    const quick = {};
    const noise = {};
    const seen = {};
    let doneAt = null;
    let frozen = null;

    const once = (key, fn) => { if (!seen[key]) { seen[key] = true; fn(); } };
    const crash = (plugin, kind, i) => {
      const c = crashes[plugin] || (crashes[plugin] = { kinds: {}, count: 0, reason: null, where: at(entries[i]) });
      c.kinds[kind] = (c.kinds[kind] || 0) + 1;
      c.count++;
      if (!c.reason) c.reason = explain(traceOf(entries, i));
    };

    entries.forEach((e, i) => {
      const t = e.text;
      let m;

      // What the server is
      if ((m = /Running Java (\d+)/.exec(t))) facts.java = m[1];
      if ((m = /This server is running (\S+) version (\S+)/.exec(t)) || (m = /Loading (Paper|Purpur|Folia|Pufferfish|Leaf) (\S+)/.exec(t))) facts.software = m[1].replace(/^CraftBukkit$/, 'Spigot or Bukkit');
      if ((m = /(?:Starting minecraft server version|for Minecraft) (\d[\w.]*)/.exec(t))) facts.minecraft = m[1];
      if ((m = /^Done \(([\d.,]+)s\)!/.exec(t))) { doneAt = e.at; facts.start = parseFloat(m[1].replace(',', '.')); facts.boots = (facts.boots || 0) + 1; }

      // Plugins that never loaded
      if ((m = /Could not load (?:plugin )?['"`]?([^'"`]+?\.jar)['"`]? in (?:folder )?['"`]?[^'"`]*plugins/i.exec(t))) {
        const trace = traceOf(entries, i);
        const joined = trace.join('\n');
        const dep = /UnknownDependencyException: (?:Unknown\/missing dependency plugins: \[([^\]]+)\]|Unknown dependency ([\w-]+)|([\w-]+)\s*$)/m.exec(joined);
        const name = (/to run '([^']+)'/.exec(joined) || [])[1] || pluginTitle(m[1]);
        if (dep) {
          (dep[1] || dep[2] || dep[3]).split(',').map((s) => s.trim()).filter(Boolean).forEach((d) => {
            const x = missing[d] || (missing[d] = { needs: [], where: [] });
            x.needs.push(name);
            x.where.push(at(e));
          });
        } else failed[base(m[1])] = { name, reason: explain(trace), where: at(e) };
        return;
      }
      if ((m = /Error occurred while enabling (.+?) v?(\S+) \(Is it up to date\?\)/.exec(t))) {
        failed[m[1]] = { name: m[1], reason: explain(traceOf(entries, i)), where: at(e), enabling: true };
        return;
      }
      if ((m = /Ambiguous plugin name [`'"](.+?)[`'"] for files [`'"](.+?)[`'"] and [`'"](.+?)[`'"]/.exec(t))) {
        add('broken', `${m[1]} is installed twice`, `Both ${base(m[2])} and ${base(m[3])} are in the plugins folder. The server picks one, and it may be the old one.`, 'Stop the server, delete the older jar, start again. Leave the plugin\'s folder alone so you keep its settings.', [at(e)]);
        return;
      }

      // Plugins that break while running
      if ((m = /Could not pass event (\w+) to (.+?)(?: v[\w.+-]+)?$/.exec(t))) return crash(m[2], m[1], i);
      if ((m = /Task #\d+ for (.+?) v\S+ generated an exception/.exec(t))) return crash(m[1], 'a scheduled task', i);
      if ((m = /Unhandled exception executing command '([^']+)' in plugin (.+?) v/.exec(t))) return crash(m[2], '/' + m[1].split(' ')[0], i);

      // Lag and freezes
      if ((m = /Can't keep up!.*?(\d+) ?ms (?:or|behind)/.exec(t))) { lag.push({ at: e.at, ms: +m[1], e }); return; }
      if (/The server has stopped responding!|A single server tick took|has not responded for \d+ seconds/.test(t)) {
        if (!frozen) {
          const dump = [];
          for (let j = i; j < entries.length && j < i + 400; j++) { dump.push(entries[j].text); entries[j].more.forEach((x) => dump.push(x.text)); }
          const start = dump.findIndex((d) => /Current Thread: Server thread|Server thread dump/.test(d));
          let own = start < 0 ? dump : dump.slice(start);
          const stop = own.slice(1).findIndex((d) => /Current Thread: (?!Server thread)|Entire Thread Dump/.test(d));
          if (stop > 0) own = own.slice(0, stop + 1);
          frozen = { e, plugin: pluginIn(own), body: own.join('\n') };
        }
        return;
      }
      if (/OutOfMemoryError/.test(t) || e.more.some((x) => /OutOfMemoryError/.test(x.text))) {
        once('oom', () => add('broken', 'The server ran out of memory', 'Java hit its memory limit. Things break at random after this, so don\'t trust other errors that come later in the log.', 'If the server has under 4 GB, give it more. If it already has 8 GB or more, something is leaking: take a heap summary with "/spark heapsummary" when memory is high.', [at(e)]));
      }

      // Skript errors: "Line 12: (shop.sk)", then the reason, then the line itself
      if ((m = /Line (\d+): ?\(([^)]+\.sk)\)/.exec(t))) {
        const next = e.more.map((x) => x.text);
        for (let j = i + 1; j < entries.length && next.length < 3; j++) next.push(entries[j].text);
        const said = next.map((s) => s.replace(/^\s*\[Skript\]/, '').trim()).filter(Boolean);
        const code = (said.slice(1, 3).find((s) => /^Line: /.test(s)) || '').replace(/^Line: /, '');
        (skript[base(m[2])] = skript[base(m[2])] || []).push({ line: +m[1], message: said[0] || '', code });
        ctx.skriptLogged[base(m[2]) + ':' + m[1]] = true;
        return;
      }

      // Things that stop the server or keep players out
      if (/FAILED TO BIND TO PORT|Address already in use|Cannot assign requested address/i.test(t + e.more.map((x) => x.text).join(' '))) {
        const wrongIp = /Cannot assign requested address/i.test(t + entries.slice(i, i + 4).map((x) => x.text + x.more.map((y) => y.text).join(' ')).join(' '));
        once('bind', () => (wrongIp
          ? add('broken', 'The server can\'t use the address it was given', 'server-ip in server.properties is set to an address this machine doesn\'t have.', 'Leave server-ip= empty.', [at(e)])
          : add('broken', 'The port is already taken', 'Something else is using the server\'s port. Usually it\'s an old copy of this server that never closed.', 'Stop the old one, or restart the machine. On a host, use Kill and then Start.', [at(e)])));
      }
      if (/session\.lock.*already locked|already locked \(possibly by other Minecraft instance/.test(t + e.more.map((x) => x.text).join(' '))) {
        once('lock', () => add('broken', 'The world is open in another server', 'Two servers can\'t use one world folder. An old copy is probably still running.', 'Close the old one first. Don\'t delete session.lock while anything is running, or you can damage the world.', [at(e)]));
      }
      if (/You need to agree to the EULA/.test(t)) once('eula', () => add('broken', 'The server stopped at the EULA', 'It won\'t start until you accept Mojang\'s terms.', 'Read the link in eula.txt. If you agree, change eula=false to eula=true.', [at(e)]));
      if (/OFFLINE\/INSECURE MODE/.test(t)) ctx.offline = ctx.offline || at(e);
      if (/enable it in your BungeeCord config|no data was forwarded by the proxy|requires you to connect with Velocity|Unable to verify player details/i.test(t)) {
        once('proxy', () => add('broken', 'Players can\'t get in through the proxy', 'The proxy and the server don\'t agree on how to pass player details along.', 'Velocity: use "modern" forwarding and put the same secret in config/paper-global.yml. BungeeCord: set ip_forward: true on the proxy and bungeecord: true in spigot.yml.', [at(e)]));
      }

      // Broken config files and worlds
      if (/ScannerException|ParserException|Cannot load (?:configuration|\S+\.yml)|InvalidConfigurationException/.test(t) || (/\.yml/.test(t) && e.more.some((x) => /ScannerException|ParserException|InvalidConfigurationException/.test(x.text)))) {
        const joined = traceOf(entries, i).join('\n');
        const f = /([\w ./\\-]+\.ya?ml)/.exec(joined);
        once('yaml' + (f ? f[1] : e.line), () => { const r = yamlReason(joined); add('broken', `${f ? f[1].trim().replace(/^.*?(plugins[\\/])/, '$1') : 'A config file'} can't be read`, r.why + ' The plugin falls back to defaults or doesn\'t start.', r.fix, [at(e)]); });
        return;
      }
      if (/Couldn't load chunk|Failed to (?:read|load) chunk|is in the wrong location|truncated header|Exception reading .*\.mca|Error loading chunk|RegionFile.*corrupt/i.test(t)) {
        const d = (ctx.damage = ctx.damage || { n: 0, where: at(e) });
        d.n++;
      }

      // Smaller things
      if ((m = /^(\S+) moved (?:too quickly|wrongly)!/.exec(t))) { quick[m[1]] = (quick[m[1]] || 0) + 1; return; }
      if (/Please note that this command is not supported and may cause issues/.test(t)) once('reload', () => add('look', 'Someone used /reload', '/reload leaves old copies of plugins half running. It causes memory leaks and errors that make no sense.', 'Restart instead. For one plugin, use its own reload command.', [at(e)]));
      if ((m = /^\[([^\]]+)\] You are running an unsupported server version/.exec(t))) once('unsup' + m[1], () => add('look', `${m[1]} doesn't support this server version`, 'It says so itself in the log. It may mostly work, but its errors won\'t get fixed.', 'Update it. If you\'re on the newest one, wait for a release before you update Minecraft next time.', [at(e)]));
      if ((m = /Detected supported permissions plugin (\S+) without Vault installed/.exec(t))) once('vault', () => add('look', `${m[1]} and Essentials can't talk without Vault`, 'Chat prefixes and anything based on ranks won\'t work.', 'Install Vault and restart.', [at(e)]));
      const harmless = [
        [/handleDisconnection\(\) called twice/, '"handleDisconnection() called twice"', 'A player\'s connection closed twice. Nothing is wrong.'],
        [/Ambiguity between arguments/, '"Ambiguity between arguments"', 'Two commands look alike to the server. Both still work.'],
        [/Mismatch in destroy block pos/, '"Mismatch in destroy block pos"', 'A player broke a block during a bit of lag.'],
        [/Fetching packet for removed entity/, '"Fetching packet for removed entity"', 'A plugin was a tick late updating something that\'s gone.'],
        [/Nag author\(s\)/, '"Nag author(s)"', 'A message for the plugin\'s author. Not something you can fix.'],
        [/Legacy plugin \S+ .*does not specify an api-version/, '"does not specify an api-version"', 'An old plugin. It works, but the server starts slower.'],
      ].find((h) => h[0].test(t));
      if (harmless) { const n = noise[harmless[1]] || (noise[harmless[1]] = { n: 0, say: harmless[2] }); n.n++; }
    });

    // ---- turn what was collected into findings

    Object.keys(missing).forEach((d) => {
      const x = missing[d];
      const needs = uniq(x.needs);
      const broken = Object.keys(failed).find((k) => squash(k).indexOf(squash(d)) === 0);
      add('broken', broken ? `${d} didn't start, and took ${list(needs)} with it` : `${d} is missing`,
        broken ? `${list(needs)} ${needs.length === 1 ? 'needs' : 'need'} it.` : `${list(needs)} won't load without it.`,
        broken ? `Fix ${d} first. The rest should come back on their own.` : `Install ${d} for your Minecraft version and restart.`, x.where);
    });
    Object.keys(failed).forEach((k) => {
      const f = failed[k];
      add('broken', `${f.name} ${f.enabling ? 'crashed while starting' : 'didn\'t load'}`, f.reason.why, f.reason.fix, [f.where]);
    });
    Object.keys(crashes).sort((a, b) => crashes[b].count - crashes[a].count).forEach((p) => {
      const c = crashes[p];
      const kinds = Object.keys(c.kinds).sort((a, b) => c.kinds[b] - c.kinds[a]);
      add('broken', `${p} keeps failing`, `${count(c.count, 'error')} in this log, from ${list(kinds.slice(0, 3))}${kinds.length > 3 ? ' and more' : ''}. ${c.reason.why}`, c.reason.fix, [c.where]);
    });
    Object.keys(skript).forEach((s) => {
      const errs = skript[s];
      add('broken', `${s} has ${count(errs.length, 'line')} Skript can't use`, (errs.length === 1 ? 'That line does nothing' : 'Those lines do nothing') + ', and the rest of the block may not run either.', skriptHint(errs), errs.slice(0, 6).map((x) => ({ file: s, line: x.line, text: x.message + (x.code && x.message.indexOf(x.code) < 0 ? '  →  ' + x.code : '') })));
    });
    if (frozen) {
      const b = frozen.body;
      const guess = frozen.plugin ? null
        : /[Hh]opper/.test(b) ? 'The freeze happened while hoppers were moving items.'
          : /[Pp]ath[Ff]ind|PathNavigation/.test(b) ? 'The freeze happened while mobs were finding their way around. Look for a very big mob farm.'
            : /getChunk|syncLoad|ChunkHolder|ServerChunkCache/.test(b) ? 'The freeze happened while waiting for a chunk to load. That\'s slow storage, or something forcing far away chunks to load.' : null;
      add('broken', frozen.plugin ? `The server froze inside ${frozen.plugin}` : 'The server froze', frozen.plugin ? `One tick took so long that the watchdog stepped in. ${pluginTitle(frozen.plugin)} is the first plugin in the frozen thread, so start there.` : 'One tick took so long that the watchdog stepped in. ' + (guess || 'No plugin shows up in the frozen thread.'), frozen.plugin ? `Update ${pluginTitle(frozen.plugin)}, or take it out for a day and see if the freezes stop.` : 'Run "/spark profiler start --timeout 120" when it slows down and look at the biggest branch under Server thread.', [at(frozen.e)]);
    }

    const starting = lag.filter((l) => doneAt !== null && l.at !== null && l.at >= doneAt - 5 && l.at <= doneAt + 90);
    const real = lag.filter((l) => starting.indexOf(l) < 0);
    if (real.length) {
      const total = real.reduce((s, l) => s + l.ms, 0) / 1000;
      const worst = real.reduce((a, l) => (l.ms > a.ms ? l : a));
      const times = real.map((l) => l.at).filter((x) => x !== null);
      const beat = rhythm(times);
      const hours = times.length > 1 ? (times[times.length - 1] - times[0]) / 3600 : 0;
      const mild = real.length <= 3 && worst.ms < 5000;
      add(mild ? 'look' : 'slow', `The server fell behind ${count(real.length, 'time')}`,
        `It lost ${span(total)} in total. The worst was ${(worst.ms / 1000).toFixed(1)} seconds at once.` + (beat ? ` The spikes come about every ${span(beat)}, so something is on a timer.` : hours > 1 ? ` That's over ${span(hours * 3600)}.` : ''),
        beat ? 'Look for whatever runs on that schedule: backups, item clearing, map rendering, or a script with "every". Move it to a quiet hour or spread it out.' : 'Run "/spark profiler start --timeout 120" while it lags. The biggest branch under Server thread is your answer. Newer Paper has spark built in.', [at(worst.e)]);
      if (!mild) ctx.lagging = true;
    }
    if (starting.length) noise['"Can\'t keep up!" right after starting'] = { n: starting.length, say: 'The server is catching up on loading. It only matters if it keeps going.' };

    const movers = Object.keys(quick).sort((a, b) => quick[b] - quick[a]);
    const moves = movers.reduce((s, k) => s + quick[k], 0);
    if (moves >= 20) {
      const one = quick[movers[0]] / moves > 0.7;
      add('look', `"Moved too quickly" ${count(moves, 'time')}`, one ? `Mostly ${movers[0]}. Could be elytra, a bad connection or a cheat.` : `Spread over ${count(movers.length, 'player')}, so it's more likely lag than cheating.`, one ? 'Watch that player before you change any setting.' : 'Fix the lag first. Only raise moved-too-quickly-multiplier in spigot.yml if normal players keep getting pulled back.', []);
    }
    Object.keys(noise).forEach((k) => add('ignore', k, `${noise[k].say} Seen ${count(noise[k].n, 'time')}.`, '', []));
  }

  const pluginTitle = (jar) => base(jar).replace(/\.jar$/i, '').replace(/[-_ ]v?\d[\w.+-]*$/i, '');

  function skriptHint(errs) {
    const all = errs.map((e) => e.message).join('\n');
    if (/indent/i.test(all)) return 'Use only tabs or only spaces in a block, and indent one step under each line that ends with a colon. Fix the first one, reload, and look again, because one mistake often causes the rest.';
    if (/Can't understand this structure/i.test(all)) return 'These lines aren\'t inside an event or a command, so Skript doesn\'t know when to run them. To run them once at startup, put them under "on load:" and indent them.';
    if (/Functions cannot be used here/i.test(all)) return 'Something inside the ( ) isn\'t right. Work it out on its own line first, save it in a {_variable}, and use that.';
    if (/Can't understand this/i.test(all)) return 'Check the spelling against the Skript docs. If the line is right, it needs an addon such as SkBee that isn\'t installed. Then run /sk reload with the file name.';
    return 'Fix the first one, run /sk reload with the file name, and look again. One mistake often causes the rest.';
  }

  // ---------------------------------------------------------------- YAML

  const YAML_KEY = /^( *)((?:- +)*)("[^"]*"|'[^']*'|[^\s'"#\-[{][^:]*(?::[^\s:][^:]*)*?)\s*:(?:\s+(.*))?$/;

  function quoteClosed(v) {
    return v[0] === "'" ? /^'(?:[^']|'')*'\s*(?:#.*)?$/.test(v) : /^"(?:[^"\\]|\\.)*"\s*(?:#.*)?$/.test(v);
  }

  // Not a full parser. It follows the structure closely enough to read settings and to catch
  // the mistakes people really make in server configs.
  function readYaml(text) {
    const rows = toLines(text);
    const values = {};
    const lineOf = {};
    const problems = [];
    const anchors = {};
    let stack = [{ indent: 0, path: '', keys: {} }];
    let opener = null; // path of the last line that ended in "name:"
    const bad = (kind, i, extra) => problems.push(Object.assign({ kind, line: i + 1, text: rows[i].trim() }, extra));

    // "name: &shared" with deeper lines below is a YAML anchor. "name: &aHello" is somebody's color code.
    const opensBlock = (v, i, indent) => {
      if (!/^&[\w-]+\s*(?:#.*)?$/.test(v)) return false;
      const next = rows.slice(i + 1).find((r) => r.trim() && !/^\s*#/.test(r));
      return !!next && /^ */.exec(next)[0].length > indent;
    };

    const scalar = (v, i, indent) => {
      if (!v) return i;
      if (v[0] === "'" || v[0] === '"') {
        if (quoteClosed(v)) return i;
        // It may close further down. If another setting starts first, it was never closed.
        for (let j = i + 1; j < rows.length; j++) {
          const k = YAML_KEY.exec(rows[j]);
          if (k && k[1].length <= indent) break;
          if (rows[j].indexOf(v[0]) >= 0) return j;
        }
        bad('quote', i);
        return i;
      }
      if (v[0] === '[' || v[0] === '{') {
        const end = v[0] === '[' ? ']' : '}';
        for (let j = i; j < rows.length && j < i + 200; j++) if (rows[j].indexOf(end) >= 0) return j;
        bad('bracket', i);
        return i;
      }
      const a = /^&([\w-]+)/.exec(v);
      if (a && (!/^&[0-9a-fk-or]/i.test(v) || opensBlock(v, i, indent))) { anchors[a[1]] = true; return i; }
      if (v[0] === '&') bad('ampersand', i);
      else if (v[0] === '*' && !anchors[v.slice(1).trim()]) bad('star', i);
      else if (/^[%@`]/.test(v)) bad('token', i, { ch: v[0] });
      else if (/:(?:\s|$)/.test(v.replace(/\s#.*$/, ''))) bad('colon', i);
      return i;
    };

    for (let i = 0; i < rows.length; i++) {
      const raw = rows[i];
      if (!raw.trim() || /^\s*#/.test(raw) || /^(?:---|\.\.\.)\s*$/.test(raw) || /^%YAML/.test(raw)) continue;
      if (/^ *\t/.test(raw)) { bad('tab', i); continue; }
      const m = YAML_KEY.exec(raw);
      if (!m) {
        const item = /^( *)-(?:\s+(.*))?$/.exec(raw);
        if (item) {
          while (stack.length > 1 && stack[stack.length - 1].indent > item[1].length) stack.pop();
          const v = (item[2] || '').replace(/^(?:- +)+/, '').trim();
          if (/^[|>][+-]?\d*$/.test(v)) i = skipBlock(rows, i, item[1].length);
          else i = scalar(v, i, item[1].length);
          opener = v ? null : stack[stack.length - 1].path;
          continue;
        }
        const indent = /^ */.exec(raw)[0].length;
        if (/^\s*[\w.-]+:(?:true|false|-?\d+(?:\.\d+)?|'.*'|".*")\s*(?:#.*)?$/.test(raw)) bad('space', i);
        else if (indent <= stack[stack.length - 1].indent && !/^\s*[\]}[{]/.test(raw)) bad('nocolon', i);
        continue;
      }
      const col = m[1].length + m[2].length;
      const key = m[3].replace(/^(['"])(.*)\1$/, '$2').trim();
      if (m[2]) {
        while (stack.length > 1 && stack[stack.length - 1].indent > m[1].length) stack.pop();
        stack.push({ indent: col, path: stack[stack.length - 1].path + '[].', keys: {} });
      } else {
        while (stack.length > 1 && stack[stack.length - 1].indent > col) stack.pop();
        if (stack[stack.length - 1].indent < col) {
          if (opener === null && Object.keys(lineOf).length) bad('indent', i);
          stack.push({ indent: col, path: opener === null ? '' : opener + '.', keys: {} });
        }
      }
      const here = stack[stack.length - 1];
      const path = here.path + key;
      if (here.keys[key]) bad('duplicate', i, { key, first: here.keys[key] });
      else here.keys[key] = i + 1;
      lineOf[path] = i + 1;
      const v = (m[4] || '').trim();
      if (!v || v[0] === '#') { opener = path; continue; }
      opener = null;
      if (/^[|>][+-]?\d*\s*(?:#.*)?$/.test(v)) { i = skipBlock(rows, i, col); continue; }
      if (opensBlock(v, i, col)) opener = path;
      values[path] = v.replace(/\s+#.*$/, '').replace(/^(['"])(.*)\1$/, '$2');
      i = scalar(v, i, col);
    }
    return { values, lineOf, problems };
  }

  function skipBlock(rows, i, indent) {
    let j = i + 1;
    while (j < rows.length && (!rows[j].trim() || /^ */.exec(rows[j])[0].length > indent)) j++;
    return j - 1;
  }

  const YAML_SAYS = {
    tab: ['a tab where YAML wants spaces', 'The whole file fails to load over one tab.', 'Replace it with spaces, the same number as the lines around it.'],
    space: ['no space after the colon', 'Without the space it isn\'t a setting, just text.', 'Write "name: value" with a space.'],
    nocolon: ['a line with no colon', 'YAML can\'t tell what this line is.', 'Write it as "name: value", or put # in front if it\'s a note.'],
    indent: ['a line indented too far', 'It sits under a line that already has a value, so the file won\'t load.', 'Line it up with the setting it belongs next to.'],
    quote: ['a quote that never closes', 'Everything after it is read as text.', 'Add the missing quote. Inside single quotes, write an apostrophe twice: \'don\'\'t\'.'],
    bracket: ['a bracket that never closes', 'Everything after it is read as part of the list.', 'Add the missing bracket.'],
    ampersand: ['a color code with no quotes', 'YAML uses & for something else, so the text loses its first word or the file won\'t load.', 'Put quotes around the whole text: "&cHello".'],
    star: ['a * with no quotes', 'YAML reads * as a link to another setting and gives up.', 'Put quotes around it: "*".'],
    token: ['a value that starts with a reserved character', 'YAML doesn\'t allow %, @ or ` at the start of a value.', 'Put quotes around the whole value.'],
    colon: ['a second colon in the text', 'YAML thinks the text is another setting and the file won\'t load.', 'Put quotes around the text.'],
  };

  function checkYaml(file, text, ctx) {
    const y = readYaml(text);
    const groups = {};
    y.problems.forEach((p) => (groups[p.kind] = groups[p.kind] || []).push(p));
    Object.keys(groups).forEach((kind) => {
      const g = groups[kind];
      const where = g.slice(0, 4).map((p) => ({ file, line: p.line, text: p.text }));
      if (kind === 'duplicate') {
        ctx.add('look', `${base(file)} has ${g.length === 1 ? `"${g[0].key}" twice` : 'settings written twice'}`, `Only the last one counts, so changing the first does nothing. First seen on line ${g[0].first}.`, 'Keep one and delete the other.', where);
        return;
      }
      const s = YAML_SAYS[kind];
      ctx.add('broken', `${base(file)} has ${g.length === 1 ? s[0] : s[0].replace(/^an? /, '') + ' in ' + g.length + ' places'}`, s[1], s[2], where);
    });
    ctx.yaml[base(file)] = { file, values: y.values, lineOf: y.lineOf };
  }

  // ---------------------------------------------------------------- server.properties and tuning

  function readProperties(text) {
    const values = {};
    const lineOf = {};
    toLines(text).forEach((raw, i) => {
      const m = /^\s*([^#!=:\s][^=:]*?)\s*[=:]\s*(.*)$/.exec(raw);
      if (m) { values[m[1]] = m[2].trim(); lineOf[m[1]] = i + 1; }
    });
    return { values, lineOf };
  }

  function checkSettings(ctx) {
    const { add, props, yaml } = ctx;
    const spigot = yaml['spigot.yml'];
    const global = yaml['paper-global.yml'];
    const bungee = spigot && spigot.values['settings.bungeecord'] === 'true';
    const velocity = global && global.values['proxies.velocity.enabled'] === 'true';
    const p = props && props.values;
    const at = (key, show) => ({ file: props.file, line: props.lineOf[key], text: show || key + '=' + p[key] });
    const offline = p ? p['online-mode'] === 'false' : !!ctx.offline;

    if (offline) {
      const where = p && p['online-mode'] === 'false' ? [at('online-mode')] : [ctx.offline];
      if (bungee || velocity) add('look', 'Offline mode, behind a proxy', 'That\'s the normal setup. It\'s only safe if nobody can reach this server without going through the proxy.', 'Check that the server\'s own port is closed to the internet, or only accepts the proxy.', where);
      else add('risky', 'Anyone can join as anyone', 'online-mode is off, so the server doesn\'t check accounts. Someone can join with your name and get your operator powers.', 'Set online-mode=true. If you run a proxy, turn on its forwarding and block direct connections.', where);
    }
    if (bungee && p && p['online-mode'] === 'true') add('broken', 'The proxy setting and online-mode clash', 'spigot.yml says there\'s a BungeeCord proxy, but this server still checks accounts itself, so joins through the proxy fail.', 'Behind a proxy, set online-mode=false here and leave the account check to the proxy.', [at('online-mode')]);
    if (bungee && velocity) add('broken', 'Both proxy types are switched on', 'Velocity and BungeeCord forwarding can\'t be on together.', 'Keep the one you use. With Velocity, set bungeecord: false in spigot.yml.', [{ file: spigot.file, line: spigot.lineOf['settings.bungeecord'], text: 'bungeecord: true' }]);
    if (velocity && !global.values['proxies.velocity.secret']) add('broken', 'Velocity is on but has no secret', 'Without the shared secret, nobody can join through the proxy.', 'Copy the text from forwarding.secret on the proxy into this setting.', [{ file: global.file, line: global.lineOf['proxies.velocity.secret'] || global.lineOf['proxies.velocity.enabled'], text: 'secret: (empty)' }]);

    if (p) {
      if (p['enable-rcon'] === 'true') {
        const weak = (p['rcon.password'] || '').length < 12;
        add(weak ? 'risky' : 'look', weak ? 'Remote console has a weak password' : 'Remote console is on', `Whoever gets into RCON can run any command. ${weak ? (p['rcon.password'] ? 'This password is short enough to guess.' : 'There\'s no password set.') : 'The password is a good length.'}`, weak ? 'Turn it off with enable-rcon=false if nothing uses it. If something does, use a long random password and close the port to the internet.' : 'Make sure the RCON port isn\'t open to the internet.', [at('enable-rcon')]);
      }
      if (p['server-ip']) add('look', 'server-ip is filled in', 'It should be empty unless your host told you to set it. The wrong value stops the server from starting.', 'Leave it as server-ip=', [at('server-ip', 'server-ip=' + p['server-ip'])]);
      const view = +p['view-distance'];
      const sim = +p['simulation-distance'];
      if (view > 12) add('slow', `View distance is ${view}`, `Each player loads up to ${(view * 2 + 1) ** 2} chunks. At 10 it would be 441.`, 'Try 8 to 10. Players barely notice, and memory use drops a lot.', [at('view-distance')]);
      if (sim > 10) add('slow', `Simulation distance is ${sim}`, 'Mobs, crops and redstone run that many chunks out in every direction from every player.', 'Try 6. This is usually the setting that helps most.', [at('simulation-distance')]);
      const range = spigot && +spigot.values['world-settings.default.mob-spawn-range'];
      if (sim && range && range > sim) add('look', 'Mobs spawn where nothing moves', `mob-spawn-range is ${range} but simulation-distance is ${sim}. Mobs that spawn out there stand still and use up the mob limit, so the world feels empty.`, `Set mob-spawn-range to ${Math.max(3, sim - 1)} in spigot.yml.`, [{ file: spigot.file, line: spigot.lineOf['world-settings.default.mob-spawn-range'], text: 'mob-spawn-range: ' + range }]);
    }

    if (global) {
      const dupes = ['allow-piston-duplication', 'allow-permanent-block-break-exploits', 'allow-headless-pistons'].filter((k) => global.values['unsupported-settings.' + k] === 'true');
      if (dupes.length) add('look', 'Duping is switched on', `${list(dupes)} ${dupes.length === 1 ? 'is' : 'are'} set to true. That allows things like TNT and carpet duping, or breaking bedrock.`, 'Fine if you chose it. If not, set to false.', dupes.map((k) => ({ file: global.file, line: global.lineOf['unsupported-settings.' + k], text: k + ': true' })));
    }

    // Only suggest tuning when the log shows real lag. Default settings aren't a problem by themselves.
    if (ctx.lagging) {
      const rows = [];
      const want = (src, key, test, to) => { if (src && src.values[key] !== undefined && test(src.values[key])) rows.push({ file: src.file, line: src.lineOf[key], text: `${key.split('.').slice(-2).join('.')}: ${src.values[key]}  →  ${to}` }); };
      want(props, 'view-distance', (v) => +v > 8 && +v <= 12, '8');
      want(props, 'simulation-distance', (v) => +v > 6 && +v <= 10, '6');
      want(yaml['bukkit.yml'], 'spawn-limits.monsters', (v) => +v > 50, '50');
      want(yaml['bukkit.yml'], 'ticks-per.monster-spawns', (v) => +v === 1, '5');
      const world = yaml['paper-world-defaults.yml'];
      want(world, 'environment.optimize-explosions', (v) => v === 'false', 'true');
      want(world, 'chunks.prevent-moving-into-unloaded-chunks', (v) => v === 'false', 'true');
      if (rows.length) add('slow', 'Settings I\'d change first', 'The log shows lag and these are still at their heavier values. Players won\'t notice most of them.', 'Change one or two, restart, and compare. If the lag stays the same, put them back, because the cause is somewhere else.', rows, 8);
    }
  }

  // ---------------------------------------------------------------- Skript

  const SK_BUILT_IN = 'floor round ceil ceiling abs mod exp ln log sqrt sin cos tan asin acos atan atan2 sum product max min clamp world location date vector calcexperience rgb player offlineplayer isnan concat formatnumber mean median root factorial permutations combinations quaternion axisangle touuid tobase frombase'.split(' ');

  // Splits a line into code and comment, and lists its strings.
  function skLine(raw) {
    let inText = false;
    let code = raw;
    const texts = [];
    let from = 0;
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      if (c === '"') { if (inText) texts.push(raw.slice(from, i)); else from = i + 1; inText = !inText; }
      else if (c === '#' && !inText) { if (raw[i + 1] === '#') i++; else { code = raw.slice(0, i); break; } }
    }
    return { code: code.replace(/\s+$/, ''), texts, open: inText };
  }

  // Every {variable} on a line, with nested ones. %...% parts become *, because they can be anything.
  function skVars(code) {
    const out = [];
    for (let i = 0; i < code.length; i++) {
      if (code[i] !== '{' || code[i + 1] === '@') continue;
      let depth = 0;
      let j = i;
      for (; j < code.length; j++) { if (code[j] === '{') depth++; else if (code[j] === '}' && --depth === 0) break; }
      if (depth) break;
      const name = code.slice(i + 1, j);
      let flat = '';
      let level = 0;
      let expr = false;
      for (const c of name) { // percent signs inside a nested {..} belong to that variable
        if (c === '{') level++; else if (c === '}') level--;
        if (c === '%' && !level) { if (!expr) flat += '*'; expr = !expr; } else if (!expr) flat += c;
      }
      out.push({ name, flat: flat.toLowerCase(), at: i });
    }
    return out;
  }

  const wild = (s) => new RegExp('^' + s.split('*').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+') + '$');

  function checkSkript(file, text, ctx) {
    const rows = toLines(text);
    const name = base(file);
    const found = {};
    const note = (kind, i) => { if (!ctx.skriptLogged[name + ':' + (i + 1)]) (found[kind] = found[kind] || []).push({ file: name, line: i + 1, text: rows[i].trim() }); };
    const sk = ctx.sk;
    let unit = null;      // the indentation of the current top level block, the way Skript works it out
    let depth = 0;
    let opened = false;
    let openedAt = -1;
    let waited = -1;
    let every = null;
    let inBlock = false;  // ### block comment ###

    rows.forEach((raw, i) => {
      if (/^\s*###\s*$/.test(raw)) { inBlock = !inBlock; return; }
      if (inBlock) return;
      const { code, texts, open } = skLine(raw);
      const body = code.trim();
      if (!body) return;
      const lead = /^\s*/.exec(code)[0];

      // Indentation, with the same rules Skript uses
      if (!lead) { unit = null; }
      else if (/ /.test(lead) && /\t/.test(lead)) { note('mixed', i); opened = /:$/.test(body); openedAt = i; return; }
      else if (unit === null) unit = lead;
      const steps = !lead ? 0 : lead[0] === unit[0] ? lead.length / unit.length : NaN;
      if (Number.isNaN(steps)) { note('mixed', i); opened = /:$/.test(body); openedAt = i; return; }
      if (steps % 1) note('uneven', i);
      else if (steps > depth + (opened ? 1 : 0)) note('deep', i);
      else if (opened && steps <= depth && openedAt >= 0) note('empty', openedAt);
      if (!lead) { waited = -1; every = null; }
      if (waited >= 0 && steps < waited) waited = -1;

      if (open) note('quote', i);
      if (texts.some((s) => (s.match(/%/g) || []).length % 2)) note('percent', i);
      const bare = code.replace(/"[^"]*"/g, '""');
      if (!open && ['{}', '()'].some((b) => bare.split(b[0]).length !== bare.split(b[1]).length)) note('bracket', i);

      const top = !lead;
      let noColon = false; // reported once, and the lines under it are then fine
      if (!/:$/.test(body) && (top ? /^(?:on |command \/?\w|every |(?:local )?function \w+\(|options$)/i : /^(?:if |else if |else$|loop |while |trigger$)/i).test(body)) { note('colon', i); noColon = true; }

      let m;
      if (top && (m = /^command \/?([^\s:<[(]+)/i.exec(body)) && m[1].indexOf('{@') < 0) {
        const c = m[1].toLowerCase();
        if (sk.commands[c]) ctx.add('broken', `/${c} is made twice`, `${sk.commands[c].file} line ${sk.commands[c].line} already has it. Only one of them can work.`, 'Rename or delete one.', [{ file: name, line: i + 1, text: body }]);
        else sk.commands[c] = { file: name, line: i + 1 };
      }
      if (top && (m = /^(?:local )?function (\w+)\(/i.exec(body))) sk.functions[m[1].toLowerCase()] = true;
      else {
        const calls = bare.replace(/\{[^{}]*\}/g, '');
        const re = /(?:^|[^\w'-])([a-z_]\w*)\(/gi;
        while ((m = re.exec(calls))) if (!sk.calls[m[1].toLowerCase()]) sk.calls[m[1].toLowerCase()] = { name: m[1], where: { file: name, line: i + 1, text: body } };
      }

      // Timers that do too much
      if (top && (m = /^every (?:(\d+(?:\.\d+)?|a|an) )?(tick|second|minute|hour)s?\b/i.exec(body))) {
        every = { ticks: (/^\d/.test(m[1] || '') ? +m[1] : 1) * { tick: 1, second: 20, minute: 1200, hour: 72000 }[m[2].toLowerCase()], i };
      } else if (every && every.ticks <= 20 && /^loop (?:all )?(?:entities|mobs|monsters|animals|dropped items|blocks)\b/i.test(body)) {
        ctx.add('slow', `${name} searches the world ${every.ticks === 1 ? '20 times a second' : every.ticks === 20 ? 'every second' : 'every ' + every.ticks + ' ticks'}`, `The timer on line ${every.i + 1} runs this loop over and over. It gets slower the more there is to go through.`, 'Run it every 10 seconds or more, or react to an event instead of searching.', [{ file: name, line: i + 1, text: body }]);
      }

      // The event is over after a wait, so it can't be cancelled any more
      if (/^wait\b/i.test(body)) { if (waited < 0) waited = steps; } else if (waited >= 0 && /^cancel (?:the )?event/i.test(body)) note('late', i);

      // Variables
      const write = /^set (\{)/i.test(body) ? body.indexOf('{') : -1;
      const into = /^(?:add|give) .* to (\{.*)$/i.exec(body);
      skVars(body).forEach((v) => {
        if (/^_/.test(v.flat)) return;
        if (!/^\*+$/.test(v.flat)) {
          if (v.at === write || (into && v.at === body.length - into[1].length)) sk.writes[v.flat] = true;
          else if (!/^(?:delete|clear|reset|remove)\b/i.test(body) && !sk.reads[v.flat]) sk.reads[v.flat] = { name: v.name, where: { file: name, line: i + 1, text: body } };
        }
        if (/%(?:the )?(?:player|victim|attacker|sender)(?:'s name)?%/i.test(v.name)) note('byname', i);
      });

      depth = steps % 1 ? depth : steps;
      opened = noColon || /:$/.test(body);
      if (opened) openedAt = noColon ? -1 : i;
    });

    const SAYS = {
      mixed: ['broken', 'mixes tabs and spaces', 'Skript allows either, but not both in one block. It skips lines it can\'t line up.', 'Pick one and convert the whole file. Most editors have "Convert indentation".'],
      uneven: ['broken', 'has uneven indentation', 'These lines aren\'t a whole number of steps in, so Skript skips them.', 'Use the same step everywhere in the block, such as 4 spaces.'],
      deep: ['broken', 'has lines indented too far', 'The line above doesn\'t end with a colon, so nothing can sit under it.', 'Move the line back one step, or add the colon above.'],
      empty: ['look', 'has a block with nothing in it', 'The line ends with a colon, but nothing under it is indented.', 'Indent what belongs under it, or remove the line.'],
      colon: ['broken', 'is missing a colon', 'Lines that start a block have to end with one.', 'Add : at the end.'],
      quote: ['broken', 'has a quote that never closes', 'The rest of the line is read as text.', 'Add the missing quote. To show a quote inside text, write it twice: "".'],
      percent: ['broken', 'has a lone % in some text', 'Skript looks for a second % and fails. Placeholders need one on each side.', 'Close it, like %player%. For a real percent sign, write %%.'],
      bracket: ['broken', 'has a bracket that never closes', 'Skript can\'t tell where the variable or function ends.', 'Count the { } and ( ) on the line.'],
      late: ['broken', 'cancels an event after waiting', 'The event is already over by then, so Skript refuses the line.', 'Cancel first, then wait.'],
      byname: ['risky', 'saves data under player names', 'If a player changes their name, they lose it, and whoever takes the old name gets it.', 'Use %player\'s uuid% inside the variable. Not a problem if "use player UUIDs in variable names" is true in Skript\'s config.sk. Move the old data before you change it.'],
    };
    Object.keys(SAYS).forEach((k) => {
      if (!found[k]) return;
      const s = SAYS[k];
      ctx.add(s[0], `${name} ${s[1]}`, (found[k].length > 1 ? `${found[k].length} lines. ` : '') + s[2], s[3], found[k].slice(0, 4));
    });
  }

  function finishSkript(ctx) {
    const { calls, functions, reads, writes } = ctx.sk;
    const unknown = Object.keys(calls).filter((f) => !functions[f] && SK_BUILT_IN.indexOf(f) < 0);
    if (unknown.length) ctx.add('look', `${list(unknown.slice(0, 4).map((f) => calls[f].name + '()'))} ${unknown.length === 1 ? 'isn\'t' : 'aren\'t'} in these files`, 'The scripts use it, but I can\'t find where it\'s made.', 'It may be in a script you didn\'t add, or come from an addon. If not, it\'s a typo.', unknown.slice(0, 4).map((f) => calls[f].where));
    const made = Object.keys(writes);
    const never = Object.keys(reads).filter((r) => !made.some((w) => wild(r).test(w.replace(/\*/g, 'x')) || wild(w).test(r.replace(/\*/g, 'x'))));
    if (never.length) ctx.add('look', never.length === 1 ? `{${reads[never[0]].name}} is used but never set` : `${never.length} variables are used but never set`, 'They will be empty unless another script sets them. A small typo in a variable name looks exactly like this.', 'Compare the spelling with the line that should set it.', never.slice(0, 5).map((r) => reads[r].where));
  }

  // ---------------------------------------------------------------- putting it together

  function kindOf(name, text) {
    const b = base(name).toLowerCase();
    if (/\.sk$/.test(b)) return 'skript';
    if (b === 'server.properties') return 'properties';
    if (/\.ya?ml$/.test(b)) return 'yaml';
    if (/\.log(?:\.gz)?$/.test(b)) return 'log';
    const head = text.slice(0, 20000);
    if (/^\[(?:\d{1,2}[A-Za-z]{3}\d{4} )?\d{2}:\d{2}:\d{2}/m.test(head) || /^\s+at [\w.$]+\(/m.test(head)) return 'log';
    if (/^(?:command \/\S.*|on [a-z][^=]*|every [^=]*|options|function \w+\(.*):\s*$/m.test(head)) return 'skript';
    if (/^(?:online-mode|server-port|level-name|motd|view-distance)=/m.test(head)) return 'properties';
    if (/^[\w-]+:(?: |$)/m.test(head)) return 'yaml';
    return 'log';
  }

  function check(files) {
    const findings = [];
    const add = (level, title, why, fix, where, keep) => findings.push({ level, title: redact(title), why: redact(why), fix, where: (where || []).slice(0, keep || 6).map((w) => ({ file: w.file, line: w.line, text: redact(clip(w.text.trim(), 220)) })) });
    const ctx = { add, facts: {}, yaml: {}, props: null, offline: null, lagging: false, damage: null, skriptLogged: {}, sk: { commands: {}, functions: {}, calls: {}, reads: {}, writes: {} } };
    const typed = files.map((f) => ({ name: f.name, text: f.text, kind: kindOf(f.name, f.text) }));
    const each = (kind, fn) => typed.filter((f) => f.kind === kind).forEach((f) => fn(f.name, f.text, ctx));

    each('log', checkLog); // first, because the settings and scripts are judged by what the log shows
    if (ctx.damage) add('broken', 'Part of the world is damaged', `${count(ctx.damage.n, 'message')} about chunks that can't be read. Usually from a crash while saving, or a full disk.`, 'Copy the world folder before you do anything else. Then restore those region files from a backup.', [ctx.damage.where]);
    each('yaml', checkYaml);
    each('properties', (file, text) => { ctx.props = Object.assign({ file }, readProperties(text)); });
    checkSettings(ctx);
    each('skript', checkSkript);
    finishSkript(ctx);

    findings.forEach((f, i) => { f.order = i; });
    findings.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.order - b.order);
    findings.forEach((f) => { delete f.order; });
    return { facts: ctx.facts, findings, files: typed.map((f) => ({ name: f.name, kind: f.kind })) };
  }

  function factLine(facts) {
    const out = [];
    if (facts.software || facts.minecraft) out.push([facts.software, facts.minecraft].filter(Boolean).join(' '));
    if (facts.java) out.push('Java ' + facts.java);
    if (facts.start) out.push('started in ' + facts.start.toFixed(1) + ' s');
    return out.join(' · ');
  }

  // Plain text, ready to paste.
  function report(result) {
    const out = ['Server Checkup'];
    const facts = factLine(result.facts);
    if (facts) out.push(facts);
    LEVELS.forEach((level) => {
      const group = result.findings.filter((f) => f.level === level);
      if (!group.length) return;
      out.push('', LABELS[level].toUpperCase());
      group.forEach((f) => {
        out.push('- ' + f.title + '. ' + f.why);
        if (f.fix) out.push('  Do this: ' + f.fix);
        f.where.forEach((w) => out.push(`  ${base(w.file)}:${w.line}  ${w.text}`));
      });
    });
    if (!result.findings.length) out.push('', 'Nothing wrong found in these files.');
    return out.join('\n');
  }

  return { check, report, factLine, redact, readYaml, parseLog, kindOf, LEVELS, LABELS };
});
