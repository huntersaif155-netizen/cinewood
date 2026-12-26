module.exports = ({ config }) => {
  if (process.env.APP_VARIANT !== 'preview') {
    return config;
  }

  return {
    ...config,
    name: 'Cinewood Preview',
    ios: {
      ...config.ios,
      bundleIdentifier: 'com.saifullah99.cinewood.preview',
    },
    android: {
      ...config.android,
      package: 'com.saifullah99.cinewood.preview',
      googleServicesFile: './google-services.preview.json',
    },
  };
};
