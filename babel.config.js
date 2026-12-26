module.exports = function (api) {
  api.cache(true);
  return {
    presets: [
      ['babel-preset-expo', { jsxImportSource: 'nativewind' }],
      'nativewind/babel',
    ],
    // No plugins array needed — babel-preset-expo automatically wires up
    // the Reanimated/Worklets plugin as of Expo SDK 54. Adding
    // 'react-native-reanimated/plugin' manually here causes a duplicate-
    // registration crash (this is what broke the build last time).
  };
};