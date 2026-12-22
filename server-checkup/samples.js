/* A made-up server with a bad week. The plugins and players don't exist. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CheckupSamples = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const log = [
    '[18:00:02] [ServerMain/INFO]: [bootstrap] Running Java 21 (OpenJDK 64-Bit Server VM 21.0.8+9-LTS) on Linux 6.8.0 (amd64)',
    '[18:00:02] [ServerMain/INFO]: [bootstrap] Loading Paper 1.21.8-60-main@29c8822 for Minecraft 1.21.8',
    '[18:00:09] [Server thread/ERROR]: [ModernPluginLoadingStrategy] Could not load \'plugins/MarketStalls-3.1.jar\' in \'plugins\'',
    'org.bukkit.plugin.UnknownDependencyException: Unknown/missing dependency plugins: [Vault]. Please download and install these plugins to run \'MarketStalls\'.',
    '\tat io.papermc.paper.plugin.entrypoint.strategy.modern.ModernPluginLoadingStrategy.loadProviders(ModernPluginLoadingStrategy.java:82) ~[paper-1.21.8.jar:1.21.8-60-29c8822]',
    '[18:00:09] [Server thread/ERROR]: [ModernPluginLoadingStrategy] Could not load \'plugins/DailyCrate-1.4.jar\' in \'plugins\'',
    'org.bukkit.plugin.UnknownDependencyException: Unknown/missing dependency plugins: [Vault]. Please download and install these plugins to run \'DailyCrate\'.',
    '[18:00:10] [Server thread/ERROR]: Ambiguous plugin name \'LanternMail\' for files \'plugins/LanternMail-1.9.jar\' and \'plugins/LanternMail-2.0.jar\' in \'plugins\'',
    '[18:00:12] [Server thread/ERROR]: Error occurred while enabling PetParade v4.2 (Is it up to date?)',
    'java.lang.NoClassDefFoundError: org/bukkit/craftbukkit/v1_20_R3/entity/CraftPlayer',
    '\tat PetParade-4.2.jar//com.petparade.Main.onEnable(Main.java:41) ~[?:?]',
    '[18:00:14] [Server thread/INFO]: [Skript] Loading scripts...',
    '[18:00:14] [Server thread/ERROR]: [Skript] Line 6: (spawn.sk)',
    '    Can\'t understand this condition/effect: telport player to {spawn}',
    '    Line: telport player to {spawn}',
    '[18:00:21] [Server thread/INFO]: Done (18.734s)! For help, type "help"',
    '[18:00:24] [Server thread/WARN]: Can\'t keep up! Is the server overloaded? Running 2304ms or 46 ticks behind',
    '[18:05:40] [Server thread/ERROR]: Could not pass event PlayerJoinEvent to MossyHomes v2.2',
    'java.lang.NullPointerException: Cannot invoke "org.bukkit.Location.getWorld()" because "home" is null',
    '\tat MossyHomes-2.2.jar//dev.mossy.homes.JoinListener.onJoin(JoinListener.java:28) ~[?:?]',
    '[18:11:02] [Server thread/ERROR]: Could not pass event PlayerJoinEvent to MossyHomes v2.2',
    'java.lang.NullPointerException: Cannot invoke "org.bukkit.Location.getWorld()" because "home" is null',
    '[18:20:05] [Server thread/WARN]: Can\'t keep up! Is the server overloaded? Running 5210ms or 104 ticks behind',
    '[18:24:31] [Server thread/WARN]: handleDisconnection() called twice',
    '[18:30:06] [Server thread/WARN]: Can\'t keep up! Is the server overloaded? Running 6875ms or 137 ticks behind',
    '[18:40:05] [Server thread/WARN]: Can\'t keep up! Is the server overloaded? Running 5544ms or 110 ticks behind',
    '[18:50:07] [Server thread/WARN]: Can\'t keep up! Is the server overloaded? Running 7120ms or 142 ticks behind',
    '[19:00:05] [Server thread/WARN]: Can\'t keep up! Is the server overloaded? Running 5980ms or 119 ticks behind',
  ].join('\n');

  const properties = [
    '#Minecraft server properties', 'difficulty=normal', 'enable-rcon=true', 'gamemode=survival', 'level-name=world',
    'max-players=60', 'online-mode=true', 'rcon.password=admin', 'rcon.port=25575', 'server-port=25565',
    'simulation-distance=12', 'view-distance=16',
  ].join('\n');

  const yaml = [
    '# MossyHomes', 'homes:', '  limit: 3', '  cooldown-seconds:30', 'messages:', '  set: &aHome saved.',
    '  missing: "You have no home yet."', '  limit: \'You can\'t have more homes.\'',
  ].join('\n');

  const skript = [
    'command /daily:',
    '    trigger:',
    '        if {daily::%player%} is set:',
    '            send "&cYou already got it. Come back in %difference between {daily::%player%} and now" to player',
    '            stop',
    '        set {daily::%player%} to now',
    '        give player 3 diamonds',
    '',
    'on death of player',
    '    broadcast "&7%victim% died."',
    '',
    'every second:',
    '    loop all entities:',
    '        if loop-entity is a dropped item:',
    '            delete loop-entity',
  ].join('\n');

  return [
    { name: 'logs/latest.log', text: log },
    { name: 'server.properties', text: properties },
    { name: 'plugins/MossyHomes/config.yml', text: yaml },
    { name: 'plugins/Skript/scripts/daily.sk', text: skript },
  ];
});
