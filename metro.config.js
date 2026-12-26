const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);
config.resolver.unstable_enablePackageExports = false;
// Replit's workspace cache can contain more files than Linux's inotify
// watcher limit. It is not app source and should never be traversed by
// Metro's file watcher or resolver.
config.resolver.blockList = [
  ...(config.resolver.blockList || []),
  /[\\/]\.cache([\\/]|$)/,
];

module.exports = withNativeWind(config, { input: './global.css' });
