const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)

// Expo Router discovers routes even when Git ignores them.
config.resolver.blockList = [
  ...config.resolver.blockList,
  /[/\\]src[/\\]app[/\\]engine-probe\.tsx$/,
]

module.exports = config
