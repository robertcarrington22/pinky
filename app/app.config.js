// Publishing for Expo Go (EXPO_GO=1) needs Expo Go's own runtime label; real builds keep the appVersion policy.
module.exports = ({ config }) =>
  process.env.EXPO_GO ? { ...config, runtimeVersion: 'exposdk:57.0.0' } : config;
