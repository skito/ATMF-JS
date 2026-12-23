// For metro.config.js. The HTML templates become a part of the app, so they can be imported as a text.
const ownTransformer = require.resolve('./metro-transformer.cjs');

exports.withATMF = config => {
    const { resolver, transformer } = config;
    if (!resolver?.assetExts || !resolver.sourceExts || !transformer?.babelTransformerPath)
        throw new Error('ATMF Error: withATMF() needs the whole configuration, e.g. withATMF(getDefaultConfig(__dirname))');

    if (transformer.babelTransformerPath != ownTransformer) process.env.ATMF_BABEL_TRANSFORMER = transformer.babelTransformerPath;

    return {
        ...config,
        resolver: {
            ...resolver,
            assetExts: resolver.assetExts.filter(ext => ext != 'html'),
            sourceExts: [...new Set([...resolver.sourceExts, 'html'])]
        },
        transformer: {
            ...transformer,
            babelTransformerPath: ownTransformer,
            unstable_allowRequireContext: true // require.context() finds all files in a folder. It's always on with Expo.
        }
    };
};
