// Instead of the one in a real project
exports.transform = params => params;
exports.getCacheKey = ({ projectRoot }) => 'key of ' + projectRoot;
