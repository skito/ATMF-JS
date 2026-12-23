const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');
const { withATMF } = require('atmf-js/metro');

const config = withATMF(getDefaultConfig(__dirname));

// Needed only here, because the demo uses the library and the files from the same repository
const repository = path.resolve(__dirname, '../..');
config.watchFolders = [repository];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
config.resolver.blockList = [config.resolver.blockList, path.join(repository, 'node_modules')].flat().filter(Boolean)
    .map(item => item instanceof RegExp ? item : new RegExp('^' + item.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&') + '[\\\\/]'));

module.exports = config;
