const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');

// Metro runs it in other processes, so the transformer of the project comes from metro.cjs with the environment
const path = process.env.ATMF_BABEL_TRANSFORMER;
const transformer = require(path);

exports.transform = params => transformer.transform(/\.html$/i.test(params.filename)
    ? { ...params, src: `module.exports = ${JSON.stringify(params.src.replace(/^\uFEFF/, ''))};` }
    : params);

// Metro builds everything again after a change in a transformer, but it knows only about this one
exports.getCacheKey = options => createHash('sha1')
    .update([path, readFileSync(path), transformer.getCacheKey?.(options)].join())
    .digest('hex');
