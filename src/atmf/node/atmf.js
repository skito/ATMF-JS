import * as fs from 'fs'
import ATMFEngine from '../engine/engine.js'
import ATMFPlurals from '../engine/core/plurals.js'
import DateExtension from '../engine/ext/date.js'
import Strings from '../engine/ext/strings.js'
import MathOperations from '../engine/ext/math.js'

DateExtension.Register(ATMFEngine);
Strings.Register(ATMFEngine);
MathOperations.Register(ATMFEngine);


ATMFEngine.prototype.GetTemplate = function (name) {
    if (typeof this.templates[name] != 'undefined')
        return this.templates[name];
    else {
        this.DiscoverTemplate(name);
        return this.templates[name] || false;
    }
};
ATMFEngine.prototype.DiscoverTemplate = function (name) {

    for (const ext of this._templateDiscoveryExt) {
        var filePath = this._templateDiscoveryPath + '/' + name + '.' + ext;
        if (fs.existsSync(filePath)) {
            this.SetTemplate(name, fs.readFileSync(filePath, 'utf8'));
            return true;
        }
        else console.warn("ATMF warning: Template " + filePath + ' does not exists!');
    }

    return false;
};

ATMFEngine.prototype.ResolveCultureResource = function (keyname) {

    const keynameNS = keyname.split('/');
    var path = this.GetCultureDiscoveryPath() + '/' + this.GetCulture();

    var keypath = '';
    var divider = '';
    for (const namespace of keynameNS) {
        if (namespace.indexOf('.') >= 0) {
            const nsParts = namespace.split('.');
            keypath += divider + nsParts[0];
        }
        else keypath += divider + namespace;
        divider = '/';
    }
    path += '/' + keypath + '.json';

    // Every missing translation looks for its file, e.g. {@page.note ?? "-"} in a long list, but only a new or changed file is read
    var file = null;
    try {
        file = fs.statSync(path, { throwIfNoEntry: false });
    }
    catch (error) { } // No file can have such a name, e.g. for a very long culture from the address of the page
    const version = path + ' ' + file?.mtimeMs + ' ' + file?.size;
    if (!file || this._resolvedCultureNS.includes(version)) return {};

    this._resolvedCultureNS.push(version);

    var translations = {};
    try {
        translations = JSON.parse(fs.readFileSync(path, 'utf8').replace(/^\uFEFF/, '')); // Some editors write this mark at the start
    }
    catch (error) {
        console.warn("ATMF warning: Can't read " + path + '. ' + error.message);
    }

    var cultureResources = {};
    for (var key in translations)
    {
        var translation = translations[key];
        cultureResources[keypath + '.' + key] = ATMFPlurals.SetCulture(translation, this.GetCulture());
    }

    return cultureResources;
};

// Renders the given markup or the master template, if there is no markup
const RendMarkup = ATMFEngine.prototype.Rend;
ATMFEngine.prototype.Rend = function (src) {
    if (typeof src == 'undefined') {
        src = this.GetTemplate('master') || this.GetTemplate('page');
        if (!src) {
            console.warn('ATMF master or page template must be set!');
            return '';
        }
    }

    // The files in {#use} are for one page. The next one may be for another visitor.
    const { _aliases } = this;
    const isPage = this._scopes.length == 0; // Extensions may call Rend() too
    if (isPage) this._aliases = new Map(_aliases);
    try {
        return RendMarkup.call(this, src);
    }
    finally {
        if (isPage) this._aliases = _aliases;
    }
};


var ATMF = new ATMFEngine();
ATMF._globals = global;

global.ATMFEngine = ATMFEngine;
if (typeof global.ATMF == 'undefined') {
    global.ATMF = ATMF;
}
else console.warn('Global name "ATMF" is already occupied. You need to initialize it manually via ATMFEngine class.');

if (typeof global.__ == 'undefined') {
    global.__ = function (key, val) {
        if (global.ATMFEngine.latestInstance != null) {
            return global.ATMFEngine.latestInstance.__(key, val);
        }
        else console.error('No ATMF instances found.');
    };
}
else console.warn('Global name "__" for ATMF selector is already occupied. You might want to set that manually.');

if (typeof global.__escape == 'undefined') {
    global.__escape = function (str) {
        if (global.ATMFEngine.latestInstance != null)
            return global.ATMFEngine.latestInstance.__escape(str);
        else console.error('No ATMF instances found.');
    };
}
else console.warn('Global name "__escape" for ATMF escape function is already occupied. You might want to set that manually.');

// Remove All
/*var RemoveFromArr = function (arr, val) {
    var i = arr.indexOf(val);
    while (i >= 0) {
        arr.splice(i, 1);
        i = arr.indexOf(val);
    }
    return arr;
};*/

// Not used any more, but the sites may use them
String.prototype.substr_count = function (search) {
    return this.split(search).length - 1;
};
String.prototype.trimChars = function (charlist) {
    if (typeof charlist != 'string') return this.trim();
    return this.replace(new RegExp('^[' + charlist + ']+'), '').replace(new RegExp('[' + charlist + ']+$'), '');
};

export { ATMFEngine, ATMF as default };