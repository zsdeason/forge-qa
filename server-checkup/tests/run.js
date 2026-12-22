/*
 * Run with Node:        node tests/run.js
 * Or on a Mac, no Node: see README
 */
const inNode = typeof require === 'function' && typeof module === 'object';
const C = inNode ? require('../checkup.js') : globalThis.Checkup;
const S = inNode ? require('../samples.js') : globalThis.CheckupSamples;
const say = typeof print === 'function' ? print : console.log;

let passed = 0;
const failures = [];
const test = (name, fn) => { try { fn(); passed++; } catch (e) { failures.push(name + ': ' + e.message); } };
const ok = (x, msg) => { if (!x) throw new Error(msg || 'not true'); };
const one = (name, text) => C.check([{ name, text }]).findings;
const has = (list, level, part) => ok(list.some((f) => f.level === level && f.title.indexOf(part) >= 0), `no ${level} "${part}" in: ${list.map((f) => f.level + ' ' + f.title).join(' | ') || 'nothing'}`);
const none = (list) => ok(!list.length, 'expected nothing, got: ' + list.map((f) => f.title + ' @' + f.where.map((w) => w.line + ' ' + w.text)).join(' | '));
const T = (time, level, text) => `[${time}] [Server thread/${level}]: ${text}`;
const lag = (times) => times.map((t) => T(t, 'WARN', "Can't keep up! Is the server overloaded? Running 6000ms or 120 ticks behind")).join('\n');

// Logs
test('one missing plugin is one finding, however many need it', () => {
  const r = C.check(S).findings.filter((f) => f.title === 'Vault is missing');
  ok(r.length === 1 && /MarketStalls and DailyCrate/.test(r[0].why), JSON.stringify(r));
});
test('a dependency that failed is named as the cause', () => {
  const r = one('latest.log', [T('10:00:00', 'ERROR', "Could not load 'plugins/Bank-1.0.jar' in 'plugins'"), 'java.util.zip.ZipException: zip END header not found', T('10:00:01', 'ERROR', "Could not load 'plugins/Shop-2.jar' in 'plugins'"), "org.bukkit.plugin.UnknownDependencyException: Unknown/missing dependency plugins: [Bank]. Please download and install these plugins to run 'Shop'."].join('\n'));
  has(r, 'broken', "Bank didn't start, and took Shop with it");
});
test('Java versions come from the class file numbers', () => {
  const r = one('latest.log', [T('10:00:00', 'ERROR', "Could not load 'plugins/New-1.0.jar' in 'plugins'"), 'java.lang.UnsupportedClassVersionError: a/B has been compiled by a more recent version of the Java Runtime (class file version 69.0), this version of the Java Runtime only recognizes class file versions up to 65.0'].join('\n'));
  ok(/needs Java 25.*running Java 21/.test(r[0].why), r[0].why);
});
test('lag on a timer is spotted', () => ok(/every 10 minutes/.test(one('latest.log', lag(['10:00:00', '10:10:02', '10:19:59', '10:30:01', '10:40:00']))[0].why)));
test('lag at random is not called a timer', () => ok(!/timer/.test(one('latest.log', lag(['10:00:00', '10:03:10', '10:19:59', '10:21:40', '10:55:00']))[0].why)));
test('lag right after starting is ignored', () => {
  const r = one('latest.log', T('10:00:00', 'INFO', 'Done (12.1s)! For help, type "help"') + '\n' + lag(['10:00:04']));
  ok(r.length === 1 && r[0].level === 'ignore', JSON.stringify(r));
});
test('a log that runs past midnight keeps its order', () => {
  const e = C.parseLog(lag(['23:59:50', '00:00:10']));
  ok(e[1].at - e[0].at === 20, e[1].at - e[0].at);
});
test('a freeze is pinned on the plugin in the main thread', () => {
  const r = one('latest.log', [T('10:00:00', 'ERROR', 'The server has stopped responding! This is (probably) not a Paper bug.'), T('10:00:00', 'ERROR', 'Current Thread: Server thread'), T('10:00:00', 'ERROR', '\tjava.base@21/java.lang.Thread.sleep(Native Method)'), T('10:00:00', 'ERROR', '\tat BigMap-3.4.jar//com.big.Map.render(Map.java:9)'), T('10:00:00', 'ERROR', 'Current Thread: Other'), T('10:00:00', 'ERROR', '\tat Innocent-1.0.jar//x.Y.z(Y.java:1)')].join('\n'));
  has(r, 'broken', 'The server froze inside BigMap-3.4.jar');
});
test('a plugin called ServerSomething is not mistaken for the server', () => {
  const r = one('latest.log', [T('10:00:00', 'ERROR', 'The server has stopped responding!'), T('10:00:00', 'ERROR', '\tat paper-1.21.8.jar//net.minecraft.A.b(A.java:1)'), T('10:00:00', 'ERROR', '\tat ServerSigns-5.0.jar//x.Y.z(Y.java:1)')].join('\n'));
  has(r, 'broken', 'froze inside ServerSigns-5.0.jar');
});
test('Skript errors keep the script, line and reason', () => {
  const f = C.check(S).findings.find((x) => /^spawn\.sk/.test(x.title));
  ok(f.where[0].line === 6 && /telport/.test(f.where[0].text), JSON.stringify(f));
});
test('console copies without thread names work too', () => has(one('paste', "[10:00:00 WARN]: Can't keep up! Is the server overloaded? Running 9000ms or 180 ticks behind"), 'slow', 'fell behind 1 time'));

// Configs
const yamlCases = { 'a:\n\tb: 1': 'tab', 'enabled:true': 'space', 'msg: &cHello': 'color code', 'perm: *': '*', 'a: 1\n  b: 2': 'indented too far', "msg: 'oops\nb: 2": 'quote', 'msg: Note: hi': 'second colon', 'msg: %player% joined': 'reserved', 'list: [a, b\nc: 1': 'bracket', 'a: 1\njust words': 'no colon' };
Object.keys(yamlCases).forEach((text) => test('YAML ' + yamlCases[text], () => has(one('config.yml', text), 'broken', yamlCases[text])));
test('YAML settings written twice', () => has(one('config.yml', 'a: 1\nb: 2\na: 3'), 'look', '"a" twice'));
test('normal YAML is left alone', () => none(one('config.yml', ['# note', "msg: '&cDon''t'", 'url: https://example.com:8080/a', 'time: 12:30', 'blocks:', '- minecraft:stone', '- minecraft:dirt', 'list:', '  - name: a', '    size: 1', '  - name: b', '    size: 2', 'text: |', '  any: thing: goes', 'empty: {}', 'more:', '  {}', 'long: "starts here', '  and ends here"', 'base: &default', '  x: 1', 'copy: *default', 'after: 1 # note: fine'].join('\n'))));
test('settings are read by their full path', () => ok(C.readYaml('a:\n  b:\n    c: 5\n  d: 6').values['a.d'] === '6'));

// Settings
test('offline mode is risky alone', () => has(one('server.properties', 'online-mode=false'), 'risky', 'Anyone can join'));
test('offline mode is normal behind a proxy', () => has(C.check([{ name: 'server.properties', text: 'online-mode=false' }, { name: 'spigot.yml', text: 'settings:\n  bungeecord: true' }]).findings, 'look', 'behind a proxy'));
test('the RCON password never shows up', () => ok(C.report(C.check(S)).indexOf('admin') < 0));
test('normal settings are left alone', () => none(one('server.properties', 'online-mode=true\nenable-rcon=false\nserver-ip=\nview-distance=10\nsimulation-distance=10\nmotd=A \\u00A7cServer: hi')));

// Skript
const sk = (body) => one('x.sk', body);
test('Skript missing colon', () => has(sk('on join\n    send "hi" to player'), 'broken', 'missing a colon'));
test('Skript missing colon is one finding, not two', () => ok(sk('on join\n    send "hi" to player').length === 1));
test('Skript lone percent', () => has(sk('on join:\n    send "%player joined" to player'), 'broken', 'lone %'));
test('Skript open quote', () => has(sk('on join:\n    send "hi to player'), 'broken', 'quote'));
test('Skript mixed indentation', () => has(sk('on join:\n    send "a"\n\tsend "b"'), 'broken', 'tabs and spaces'));
test('Skript too deep', () => has(sk('on join:\n    send "a"\n        send "b"'), 'broken', 'too far'));
test('Skript command made twice', () => has(sk('command /a:\n    trigger:\n        stop\ncommand /A:\n    trigger:\n        stop'), 'broken', '/a is made twice'));
test('Skript cancel after wait', () => has(sk('on chat:\n    wait 1 second\n    cancel event'), 'broken', 'after waiting'));
test('Skript data under names', () => has(sk('on join:\n    set {coins::%player%} to 5\n    send "%{coins::%player%}%"'), 'risky', 'player names'));
test('Skript typo in a variable', () => has(sk('on join:\n    add 1 to {joins}\n    broadcast "%{jions}%"'), 'look', '{jions}'));
test('Skript heavy timer', () => has(sk('every 2 ticks:\n    loop all entities:\n        delete loop-entity'), 'slow', 'searches the world'));
test('a healthy script is left alone', () => none(sk(['options:', '    prefix: &7[Shop]', '', 'function price(n: number) :: number:', '\treturn round({_n} * 1.2)', '', 'command /shop [<text>]:', '    permission: shop.use', '    trigger:', '        if arg-1 is not set: # comment with "quotes', '            send "{@prefix} Say ""what"" you want (100%% off)" to player', '            stop', "        set {shop::%player's uuid%::last} to arg-1", '        loop {shop::*}:', "            send \"%{shop::%player's uuid%::last}% costs %price(5)%\" to player"].join('\n'))));

// Sharing
test('addresses, emails, passwords and home folders are hidden', () => {
  const t = C.redact('10.1.2.3 joe@example.com password: hunter2 /home/joe/server Paper 1.21.8');
  ok(t === '[ip] [email] password: [hidden] /home/[user]/server Paper 1.21.8', t);
});

say(`${passed} passed, ${failures.length} failed`);
failures.forEach((f) => say('FAIL ' + f));
if (inNode) process.exitCode = failures.length ? 1 : 0;
