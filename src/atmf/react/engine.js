import Engine from '../engine/engine.js'
import ATMFCulture from '../engine/core/culture.js'
import ATMFPlurals from '../engine/core/plurals.js'
import ATMFVariables from '../engine/core/variables.js'
import { ATMFTag } from '../engine/core/tag.js'
import DateExtension from '../engine/ext/date.js'
import Strings, { StrUppercase, StrLowercase, StrUcfirst, StrLcfirst } from '../engine/ext/strings.js'
import MathOperations from '../engine/ext/math.js'

DateExtension.Register(Engine);
Strings.Register(Engine);
MathOperations.Register(Engine);

const LOADING = Symbol('loading');
const CHANGED = Symbol('changed');

// The values are data, never markup. Until the output is ready, their special characters are replaced
// with Unicode noncharacters (U+FDD0 - U+FDDE), so neither the engine nor the browser can take them for tags.
const specialChars = ['&', '<', '>', '"', "'", '{', '}', '\\', '%', '$', '@', '#', '/', ':', '='];
const htmlChars = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '=': '&#61;' };
const HideChars = (text, chars) => text.replace(chars, char => String.fromCharCode(0xFDD0 + specialChars.indexOf(char)));
const ShowChars = (text, isHTML = false) => text.replace(/[\uFDD0-\uFDDE]/g, hiddenChar => {
    const char = specialChars[hiddenChar.charCodeAt(0) - 0xFDD0];
    return isHTML ? htmlChars[char] ?? char : char;
});

// A value can't turn a link into a "javascript:" one, the same as in React. \uFDDD is the hidden colon.
const linkAttributes = '(?:href|src|action|formaction|data|to|from|by|values|url)';
const script = `(${[...'javascript'].join('[\\t\\r\\n]*')}[\\t\\r\\n]*\\uFDDD)`;
const scriptLinks = new RegExp(`(\\b${linkAttributes}\\s*=[\\0-\\x20]*(?:["'][\\0-\\x20]*)?)${script}`, 'gi');

// SVG animations may have several links, e.g. values="#;{$link}"
const linkLists = /\bvalues\s*=\s*(?:"[^"]*"|'[^']*')/gi;
const scriptsInLists = new RegExp(`(;[\\0-\\x20]*)${script}`, 'gi');
const StopScripts = html => html
    .replace(scriptLinks, '$1unsafe:$2')
    .replace(linkLists, list => list.replace(scriptsInLists, '$1unsafe:$2'));

// The colon may also be right after a value, e.g. {$type}:{$link} or "$0:$1" in a translation
const HideColons = text => {
    if (Array.isArray(text)) return text.map(HideColons);
    if (ATMFPlurals.IsPlural(text)) return Object.fromEntries(Object.entries(text).map(([form, text]) => [form, HideColons(text)]));
    return typeof text == 'string' ? text.replace(/(["}]|\$\d+):/g, '$1\uFDDD') : text;
};

// These only change the case of the text, so the markup in it is still trusted
const ChangesCase = extension => [StrUppercase, StrLowercase, StrUcfirst, StrLcfirst].some(type => extension instanceof type);

// HTML which is printed as it is. An object from JSON can't be mistaken for it.
class TrustedHTML {
    constructor(html) { this.html = String(html); }
    toString() { return this.html; }
}
const trustedHTML = html => new TrustedHTML(html);

class ATMFEngine extends Engine {

    constructor({ culture, fallbackCulture = '', translations = {}, templates = {}, vars = {}, files } = {}) {
        super(false);

        // For const { __ } = new ATMFEngine(). The components always get the same Set() and SetCulture().
        this.__ = this.__.bind(this);
        this.Set = this.Set.bind(this);
        this.SetCulture = this.SetCulture.bind(this);

        this._cultureDiscoveryPath = '/culture';
        this._templateDiscoveryPath = '/templates';
        this._templateDiscoveryExt = ['html'];
        this._currentCulture = culture || this._currentCulture;
        this._fallbackCulture = fallbackCulture;

        this._listeners = new Set();    // Mounted components
        this._usage = null;             // Everything read by the current component
        this._version = 0;              // Another one after every change
        this._fileVersion = 0;          // Loading a file at once is not a change
        this._files = new Map();        // 'en-US@page' or '#template header' => { content, version, promise, failed, isUnreachable }
        this._namespaces = new Set();   // Used so far, e.g. '@page', '@header/master'
        this._cultureChanges = 0;
        this._messages = new Set();

        this.vars = vars;
        this.templates = Object.create(null);
        for (const name in templates) this.SetTemplate(name, templates[name]);
        this._SetTranslations(this._currentCulture, translations);
        if (files) this.SetFiles(files);
    }

    get vars() {
        return this._vars;
    }

    // Assigning to ATMF.vars updates the components too
    set vars(vars) {
        this._vars = new Proxy(Object.assign(Object.create(null), vars), {
            set: (vars, name, value) => {
                vars[name] = value;
                this._Notify();
                return true;
            },
            deleteProperty: (vars, name) => {
                delete vars[name];
                this._Notify();
                return true;
            }
        });
        this._Notify();
    }

    // Reads a variable, a translation or the output of an extension, e.g. __('@page.hello', 'Ann').
    // The name is never parsed as markup, so nothing typed by a visitor can be executed.
    __(name, ...args) {
        const type = /^[$@\/](?!.*\?\?)[^\s{}"]+$/.test(name) ? name.charAt(0) : null;
        switch (type) {
            case '$':
                if (args.length > 0) this._Report('error', `__() only reads, use set("${name}", value)`);
                return ATMFVariables.Select(this, name.substr(1));
            case '/':
                return this._CallExtension(name.substr(1), args);
            case '@':
                var translation = null;
                const text = this._Render(() => {
                    translation = this._Translate(name, args.map(arg => this._Protect(arg)));
                    return translation ?? '';
                });
                return translation !== null ? text : null;
            default:
                this._Report('error', `"${name}" is not a variable ($user.name), a translation (@page.title) or an extension (/date). The values and the default text are not a part of it, e.g. __('@page.hello', name) ?? 'Hello'`);
                return null;
        }
    }

    // Changes a variable, e.g. Set('$count', 5) or Set('$count', count => count + 1)
    Set(name, value) {
        if (!/^\$[^\s{}"]+$/.test(name)) {
            this._Report('error', `"${name}" can't be changed, only the variables can, e.g. set('$user.name', 'Ann')`);
            return;
        }

        if (typeof value == 'function') {
            const current = this._Read(name) ?? null;
            value = value(current);
            if (Object.is(value, current)) return; // Nothing to change, the same as in React
        }

        const [root, ...path] = FindKey(this.vars, name.substr(1).split('.'));
        const newValue = AssignPath(this.vars[root], path, value);
        if (path.length > 0) this.vars[root] = newValue;
        else ATMFVariables.SetTag(this, '$' + root, [], newValue); // A new object replaces the keys with dots too, e.g. 'user.name'
    }

    // Finished HTML, the values are escaped
    Rend(src, vars = null) {
        return this._Render(() => String(src ?? ''), vars, true);
    }

    // The content of <Template>. It's null until everything in it is loaded.
    _RendContent({ name, label, markup, vars }) {
        const { _waitingCount } = this;
        const output = name != null
            ? this._Render(() => this._BuildOutput(new ATMFTag('#template', [this._Protect(name), this._Protect(label)])), vars, true)
            : this.Rend(markup, vars);

        return this._waitingCount == _waitingCount ? output : null;
    }

    _Render(getMarkup, vars = null, isHTML = false) {
        const { _aliases, eVars } = this;
        this._aliases = new Map(_aliases); // #use is valid until the end of the markup
        this.eVars = vars != null ? [...eVars, vars] : eVars;
        try {
            const output = super.Rend(getMarkup());
            return ShowChars(isHTML ? StopScripts(output) : output, isHTML);
        }
        finally {
            this._aliases = _aliases;
            this.eVars = eVars;
        }
    }

    ParseMarkup(str) {
        return super.ParseMarkup(HideColons(str));
    }

    // Always the same, because Next.js doesn't allow random values in every page. No value can look like a mark here, see _Protect().
    _CreateMarks() {
        return this._marks ?? super._CreateMarks('<%:');
    }

    // A missing translation is reported, unless there's a default after it
    _BuildOutput(tag, hasDefault = false) {
        if (tag.defaults.length == 0) return this._BuildMarkup(tag, hasDefault);

        const { value, isMarkup } = this._BuildFirst(tag, hasDefault);
        return isMarkup ? value : this._Protect(value);
    }

    _BuildArgs(args, hasDefault) {
        const canBeEmpty = args.every(arg => arg instanceof ATMFTag || arg === ''); // The default after "Dear " @page.guest is never used
        return args.map(arg => arg instanceof ATMFTag ? this._BuildOutput(arg, hasDefault && canBeEmpty) ?? '' : arg);
    }

    // The values are only data in all tags. Names can be given only by the author, e.g. {@page.card "$user"} for {$0.name}.
    // A condition isn't printed, so it needs the real characters, e.g. for {#if $rights.$0}.
    _ProtectWord(value, isCondition) {
        return value.replace(/[^\w.$@#\/\-]/g, char => ATMFTag.EscapeWord(isCondition ? ShowChars(char) : char));
    }

    // The markup is trusted, the values are not
    _BuildMarkup(tag, hasDefault) {
        const name = ShowChars(tag.name.substr(1)); // A part of it may be a value, e.g. {$prices.$0} in a translation
        const getArgs = hasDefault => this._BuildArgs(tag.args, hasDefault);
        const getValues = () => tag.args.map(arg => this._BuildValue(arg));
        switch (tag.name.charAt(0)) {
            case '$':
                return ATMFVariables.Join(this, [this._Protect(ATMFVariables.Select(this, name)), ...getArgs(hasDefault)]);
            case '@':
                return this._Translate('@' + name, getArgs(), hasDefault);
            case '/':
                // A harmless link may become a "javascript:" one, because the upper case of the letters \u017F and \u0131 is S and I
                return ChangesCase(this.GetExtension(name))
                    ? HideChars(new ATMFTag('/' + name, getArgs(hasDefault)).Build(this), /:/g)
                    : this._Protect(this._CallExtension(name, getValues()));
            default:
                // The names of the lists and the files may be values too, e.g. {#each $lists.$0 as $item} in a translation
                const getNames = () => getArgs().map(arg => ShowChars(arg));
                const getFinalArgs = { '#template': getValues, '#each': getNames, '#use': getNames }[tag.name];
                return super._BuildOutput(getFinalArgs ? new ATMFTag(tag.name, getFinalArgs()) : tag);
        }
    }

    // Returns null for the missing translations
    _Translate(tagName, args, hasDefault = false) {
        const translation = ATMFCulture.ProcessTag(this, tagName, args);
        if (translation !== null) return ATMFVariables.ToString(translation);

        // Keys without a namespace may be in any of the files in {#use}
        const [namespace, ...key] = tagName.substr(1).split('.');
        const aliases = [...ATMFCulture.GetAliases(this)];
        const paths = key.length > 0
            ? [aliases.find(([alias]) => alias == namespace)?.[1] ?? namespace]
            : aliases.map(([alias, path]) => path);
        const files = paths.map(path => '@' + path.split('.')[0]);
        if (files.some(file => this._IsLoading(file, true))) {
            this._waitingCount++;
            return '';
        }
        if (!hasDefault && !files.some(file => this._files.get(this._currentCulture + file)?.failed))
            this._Report('warn', `${tagName} is not translated (${this._currentCulture})`);

        return null;
    }

    // The first value which isn't empty. It's either the real value or markup, which still has to be rendered.
    _BuildFirst(tag, hasDefault = false) {
        const name = ShowChars(tag.name.substr(1));
        const type = tag.name.charAt(0);
        var isMarkup = false;
        const getValue = () => {
            if (type == '$' && tag.args.length == 0) return ATMFVariables.Select(this, name);
            if (type == '/' && !ChangesCase(this.GetExtension(name)))
                return this._CallExtension(name, tag.args.map(arg => this._BuildValue(arg)));

            isMarkup = true;
            return this._BuildMarkup(tag, hasDefault || tag.defaults.length > 0);
        };
        const getDefault = args => {
            isMarkup = true;
            const [arg] = args;
            const hasNext = hasDefault || args != tag.defaults.at(-1);
            if (args.length > 1 || !(arg instanceof ATMFTag)) return this._BuildArgs(args, hasNext);

            const first = this._BuildFirst(arg, hasNext);
            isMarkup = first.isMarkup;
            return [first.value];
        };

        const value = tag.BuildFirst(this, getValue, getDefault);
        return { value: value, isMarkup: isMarkup };
    }

    // The real value of an argument. The extensions, the comparisons and the template names need it.
    _BuildValue(arg) {
        const { value, isMarkup } = arg instanceof ATMFTag ? this._BuildFirst(arg) : { value: arg, isMarkup: true };
        return isMarkup ? ShowChars(super.Rend(this._ParseNestedMarkup(String(value ?? '')))) : value;
    }

    // Whatever is missing is an empty text for the extensions
    _CallExtension(name, args) {
        return this.GetExtension(name)?.Get(args.map(arg => arg ?? ''), this) ?? '';
    }

    GetExtension(name) {
        const extension = super.GetExtension(name);
        if (extension == null) this._Report('warn', `There is no extension with name "${name}"`);
        return extension;
    }

    _Protect(value) {
        return value instanceof TrustedHTML
            ? HideChars(value.html, /[{}\\%$@#\/]/g)
            : HideChars(ATMFVariables.ToString(value), /[&<>"'{}\\$@#\/:=]/g);
    }

    /* Discovery */

    // Override these two for another source. Return the content, a response or a promise.
    DiscoverCulture(culture, namespace) {
        return Request(`${this._cultureDiscoveryPath}/${EncodePath(culture)}/${EncodePath(namespace)}.json`);
    }

    DiscoverTemplate(name) {
        const ext = this._templateDiscoveryExt[0] || '';
        return Request(`${this._templateDiscoveryPath}/${EncodePath(name)}${ext != '' ? '.' + ext : ''}`);
    }

    // Loads language resources and templates before they are needed, e.g. Preload('@page', '#template header')
    async Preload(...keys) {
        const files = keys.map(key => this._GetFile(key)).filter(Boolean);
        this._Retry(files.flatMap(file => this._GetFileIds(file)));
        await Promise.all(files.map(file => this._Load(file)));
    }

    // The files in use are loaded first, then everything is switched at once
    async SetCulture(culture = '') {
        if (culture == '') return;

        // There's nothing to wait for at startup. If it's called again in the meantime, the last call wins.
        const change = ++this._cultureChanges;
        const getFileIds = () => this._GetNamespaces().map(file => culture + file);
        const load = () => this._GetNamespaces().map(file => this._Load(file, culture)).filter(Boolean);

        this._Retry(getFileIds());
        for (var loading = load(); loading.length > 0; loading = load()) {
            await Promise.all(loading);
            if (change != this._cultureChanges) return;
        }

        // Files which don't exist are only not translated yet
        if (getFileIds().some(id => this._files.get(id).isUnreachable)) {
            this._Report('warn', `${culture} can't be loaded, so the culture is still ${this._currentCulture}`);
            return;
        }

        this._currentCulture = culture;
        this._MergeTranslations();
        this._Notify();
    }

    // Used for the missing files and keys
    SetFallbackCulture(culture) {
        this._fallbackCulture = culture;
        for (const file of this._GetNamespaces()) this._Load(file);
        this._MergeTranslations();
        this._Notify();
    }

    SetCultureDiscoveryPath(path) {
        this._cultureDiscoveryPath = path.replace(/[\\\/]$/, '');
        this._Rediscover(id => id.charAt(0) != '#', this.DiscoverCulture != DiscoverCulture);
    }

    SetTemplateDiscoveryPath(path, ext) {
        super.SetTemplateDiscoveryPath(path, ext);
        this._Rediscover(id => id.charAt(0) == '#', this.DiscoverTemplate != DiscoverTemplate);
    }

    // Files which are a part of the app, e.g. SetFiles({ culture: require.context('./culture', true, /\.json$/) })
    SetFiles({ culture: cultures, templates }) {
        const read = (files, path) => files.keys().includes(path) ? files(path) : null;
        if (cultures) this.DiscoverCulture = (culture, name) => read(cultures, `./${culture}/${name}.json`);
        if (templates) this.DiscoverTemplate = name => read(templates, `./${name}.${this._templateDiscoveryExt[0]}`);

        // While you are working on the app, this is called again after every change in a file
        for (const [id, file] of [...this._files]) {
            const isTemplate = id.charAt(0) == '#';
            if (!('failed' in file) || !(isTemplate ? templates : cultures)) continue;
            if (isTemplate) delete this.templates[id.substr(10)];
            this._files.delete(id);
            this._Discover(id);
        }
        this._MergeTranslations();
        this._Notify();
    }

    // What is already loaded stays, the other files are requested from the new place
    _Rediscover(filter, isOwn) {
        const files = [...this._files].filter(([id, file]) => filter(id) && (file.promise || file.failed));

        // An own DiscoverCulture() or DiscoverTemplate() may choose the place for the file which it loads now
        if (isOwn && files.some(([id, file]) => file.promise)) return;

        for (const [id] of files) {
            this._files.delete(id);
            this._Discover(id);
        }

        this._MergeTranslations();
        this._Notify();
    }

    SetTemplate(name, src) {
        super.SetTemplate(name, src);
        this._files.set('#template ' + name, {});
        this._Notify();
    }

    GetTemplate(name) {
        if (name === '') return false;
        this._Load('#template ' + name);
        this._TrackUsage('#template ' + name);
        return this.templates[name] ?? false;
    }

    ResolveCultureResource(keypath) {
        // A key without a namespace is not a file
        const isUse = [...this._aliases.values()].includes(keypath);
        if (!keypath.includes('.') && !isUse) return {};

        const file = '@' + keypath.split('.')[0];
        this._Load(file);
        if (isUse) this._TrackUsage(file, true); // The other keys are followed by themselves
        return {};
    }

    // Every file is requested only once. Returns a promise while it's loading.
    _Load(file, culture = this._currentCulture) {
        if (file.charAt(0) == '@') this._namespaces.add(file);
        const loading = this._GetFileIds(file, culture).map(id => {
            if (!this._files.has(id)) this._Discover(id);
            const state = this._files.get(id);
            state.isUsed ||= this._usage != null; // By a component
            return state.promise;
        }).filter(Boolean);

        return loading.length > 0 ? Promise.all(loading) : undefined;
    }

    _Retry(ids) {
        for (const id of ids) {
            const { failed, promise } = this._files.get(id) ?? {};
            if (failed && !promise) this._Discover(id);
        }
    }

    // '@page' for '@page.title', '#template cards' for '#template cards product'
    _GetFile(key) {
        const file = /^(@[^.\s]+|#template \S+)/.exec(key)?.[1];
        if (!file) this._Report('error', `"${key}" is not a file, use "@namespace" or "#template name"`);
        return file;
    }

    // Everything used so far with the current culture
    _GetNamespaces() {
        return [...this._namespaces].filter(file => this._files.has(this._currentCulture + file));
    }

    _GetFileIds(file, culture = this._currentCulture) {
        if (file.charAt(0) == '#') return [file];
        return [...new Set([culture, this._fallbackCulture || culture])].map(culture => culture + file);
    }

    _Discover(id) {
        // At the second try it's missing until it's found. After a lost connection only if it's already used on the page.
        const { failed, isUnreachable, isUsed } = this._files.get(id) ?? {};
        const file = { failed: failed && (!isUnreachable || isUsed), isUsed: isUsed, promise: true }; // See _Rediscover()
        this._files.set(id, file);

        const isTemplate = id.charAt(0) == '#';
        const [culture, name] = isTemplate ? ['', id.substr(10)] : [id.substr(0, id.indexOf('@')), id.substr(id.indexOf('@') + 1)];
        const label = isTemplate ? id : `@${name} (${culture})`;
        const isReplaced = () => this._files.get(id) !== file; // E.g. by SetTemplate() in the meantime
        const save = content => {
            delete file.promise;
            if (isReplaced()) return;
            if (content == null) throw new Error('There is no such file');

            content = isTemplate ? ReadTemplate(content) : ReadTranslations(content);
            file.failed = false;
            if (isTemplate) this.templates[name] = content;
            else {
                Object.assign(file, { content: content, version: ++this._fileVersion });
                this._MergeTranslations();
            }
        };
        const fail = error => {
            delete file.promise;
            if (isReplaced()) return;

            // Without a connection fetch() and import() throw TypeError, and import() with webpack or Next.js ChunkLoadError
            const isUnreachable = ['TypeError', 'ChunkLoadError', 'TimeoutError', 'AbortError'].includes(error?.name)
                || [408, 429].includes(error?.status) || error?.status >= 500;
            Object.assign(file, { failed: true, isUnreachable: isUnreachable });
            this._MergeTranslations();
            this._Report('warn', `${label} is not loaded. ${error?.message ?? error}`);
        };

        try {
            // The names may come from the address bar, so they must not lead to another place
            if (!IsPath(name) || !isTemplate && !IsPath(culture)) throw new Error('The name is not valid');

            const content = isTemplate ? this.DiscoverTemplate(name) : this.DiscoverCulture(culture, name);
            const isReady = content != null && typeof content.then != 'function' && typeof content.text != 'function';
            if (isReady && !failed) {
                save(content);
                file.isAtOnce = true;
            }
            else file.promise = Promise.resolve(content).then(ReadResponse).then(save).catch(fail).then(() => this._Notify());
        }
        catch (error) {
            // The server leaves it to the browser. There it fails a moment later, so the first output is the same.
            // If there's still a fallback culture to try, both of them continue with it at once.
            const isLast = isTemplate || culture == (this._fallbackCulture || culture);
            if (isLast && typeof window != 'undefined') file.promise = Promise.reject(error).catch(fail).then(() => this._Notify());
            else {
                fail(error);
                file.isAtOnce = true;
            }
        }
    }

    _SetTranslations(culture, translations) {
        for (const name in translations) {
            this._namespaces.add('@' + name);
            this._files.set(culture + '@' + name, { content: translations[name], version: ++this._fileVersion });
        }

        this._MergeTranslations();
    }

    _MergeTranslations() {
        this._cachedTranslations = Object.create(null);
        for (const culture of new Set([this._fallbackCulture, this._currentCulture]))
            for (const [id, file] of this._files) {
                if (!id.startsWith(culture + '@') || file.content == null) continue;
                const name = id.substr(culture.length);
                if (this._IsLoading(name)) continue; // Don't show the fallback until it's really needed

                for (const key in file.content) {
                    const text = HideColons(file.content[key]);
                    this._cachedTranslations[name.substr(1) + '.' + key] = ATMFPlurals.SetCulture(text, culture);
                    if (IsData(text) && !Array.isArray(text) && !ATMFPlurals.IsPlural(text))
                        this._Report('warn', `"${key}" in ${name} (${culture}) must be a text. Nested keys are written as "${key}.${Object.keys(text)[0]}". `
                            + 'Plurals have only the forms zero, one, two, few, many and other, and always "other" or "many"');
                }
            }
    }

    // Only the missing files and keys wait for the fallback culture.
    // The server doesn't wait at all, so what a page (with a provider) doesn't find there is left to the browser.
    _IsLoading(file, isMissing = false) {
        const files = this._GetFileIds(file).map(id => this._files.get(id) ?? {});
        if (files[0].content != null && !isMissing) return false;

        const isServer = typeof window == 'undefined' ? this._initial != null : this == this._initial;
        return files.some(({ promise, failed }) => promise != null && !failed) || files.at(-1).failed == true && isServer;
    }

    /* Changes */

    Subscribe(listener) {
        this._listeners.add(listener);
        return () => this._listeners.delete(listener);
    }

    _Notify() {
        this._version++;
        for (const listener of [...this._listeners ?? []]) listener();
    }

    // Collects everything read by the callback
    _Follow(usage, callback) {
        const { _usage } = this;
        this._usage = usage;
        try {
            this._TrackUsage('@');
            return callback();
        }
        finally {
            this._usage = _usage;
        }
    }

    _TrackUsage(tagName, isFile = false) {
        if (isFile) tagName = tagName.split('.')[0]; // E.g. {#use @page.section}
        const value = this._Read(tagName);

        // A key without a namespace which isn't found yet may be in any of the files in {#use}
        const isInUse = !isFile && /^@[^.]+$/.test(tagName);
        const files = isInUse ? Array.from(ATMFCulture.GetAliases(this), ([alias, path]) => '@' + path.split('.')[0]) : [];
        if (value === LOADING || files.some(file => this._IsLoading(file, true))) this._waitingCount++;
        if (this._usage == null) return;

        // Parts of the page may already show another value
        const isSame = !this._usage.has(tagName) || Object.is(this._usage.get(tagName), value);
        this._usage.set(tagName, isSame ? value : CHANGED);
    }

    _HasChanged(usage) {
        for (const [tagName, value] of usage)
            if (!Object.is(this._Read(tagName), value)) return true;

        return false;
    }

    // The current state of a tag. It's another one after every change.
    _Read(tagName) {
        const name = tagName.substr(1);
        switch (tagName.charAt(0)) {
            case '$':
                const varRef = {};
                return ATMFVariables.SelectQuery(this.vars, name, varRef) ? varRef.value : undefined;
            case '@':
                if (name == '') return this._currentCulture;
                if (name.includes('.')) {
                    const text = this._cachedTranslations[name] ?? (this._IsLoading('@' + name.split('.')[0], true) ? LOADING : undefined);
                    const isPlural = Array.isArray(text) || ATMFPlurals.IsPlural(text);
                    return isPlural ? [ATMFPlurals.GetCulture(text), ...Object.entries(text)].join('\n') : text; // It's a new list after every loaded file
                }
                if (this._IsLoading(tagName)) return LOADING;
                return this._GetFileIds(tagName).map(id => this._files.get(id)).map(file => file?.version ?? file?.failed).join();
            case '#':
                return this._IsLoading(tagName) ? LOADING : this.templates[tagName.substr(10)];
        }
    }

    // The state rendered by the server. The parts of the page which are hydrated later still need it.
    _GetInitial() {
        if (this._initial) return this._initial;
        const initial = Object.create(this);
        return this._initial = Object.assign(initial, {
            __: ATMFEngine.prototype.__.bind(initial),
            templates: Copy(this.templates),
            _vars: Copy(this.vars),
            _currentCulture: this._currentCulture,
            _fallbackCulture: this._fallbackCulture,
            _cachedTranslations: this._cachedTranslations,
            _files: new Map([...this._files].map(([id, file]) => [id, { ...file }])),
            _Discover: id => {
                this._Load(id.substr(id.search(/[@#]/)));
                if (!this._files.has(id)) this._Discover(id); // The culture may be another one now

                // The server had it only if it's loaded at once, e.g. from an object with all translations
                const file = this._files.get(id);
                initial._files.set(id, file.isAtOnce ? { ...file } : { promise: true });
                if (!file.isAtOnce) return;

                if (id.charAt(0) == '#') initial.templates[id.substr(10)] = this.templates[id.substr(10)];
                else initial._MergeTranslations();
            },
            _version: this._version
        });
    }

    // Every message is shown only once
    _Report(level, message) {
        if (this._messages.has(message)) return;
        this._messages.add(message);
        console[level](`ATMF ${level == 'error' ? 'Error' : 'warning'}: ${message}`);
    }
}

// They may be replaced, see _Rediscover()
const { DiscoverCulture, DiscoverTemplate } = ATMFEngine.prototype;

// The discovery functions may return a response, a text, an object or a module, e.g. import('./page.json')
const ReadResponse = async content => {
    if (typeof content?.text != 'function') return content;
    if (!content.ok) throw Object.assign(new Error(`${content.url} responded with status ${content.status}`), { status: content.status });

    // Development servers respond with the index page instead of "404 Not Found"
    const text = (await content.text())?.replace(/^\uFEFF/, ''); // The browsers remove it, but React Native doesn't
    if (/^\s*<(!doctype|html)\b/i.test(text)) throw new Error(`${content.url} doesn't exist, the server responded with a web page`);
    return text;
};
const ReadTranslations = content => {
    if (typeof content == 'string') content = JSON.parse(content);

    // A module repeats the keys of its "default", but in a file this may also be the name of a plural
    const isPlural = ATMFPlurals.IsPlural(content?.default)
        && Object.keys(content).some(key => !['default', '__esModule'].includes(key) && !(key in content.default));
    if (IsData(content?.default) && !Array.isArray(content.default) && !isPlural) content = content.default;
    if (typeof content != 'object') throw new Error('It must be a JSON object');
    return content;
};
const ReadTemplate = content => {
    if (typeof content?.default == 'string') content = content.default;
    if (typeof content == 'number' || /^\S+\.html(\?\S*)?$/.test(content))
        throw new Error('This is the address of the file, not its content. For React Native add withATMF() in metro.config.js');
    if (typeof content != 'string') throw new Error('It must be a text');
    return content;
};

const IsPath = path => !/[\\?#%:\0-\x1F]/.test(path) && path.split('/').every(part => !['', '.', '..'].includes(part.trim()));
const EncodePath = path => path.split('/').map(encodeURIComponent).join('/');
const Request = url => {
    if (typeof window == 'undefined' && !/^https?:/i.test(url)) throw new Error('On the server pass it to <ATMFProvider>');

    // Without a server a mobile app has no folders. Expo Router can still load them from its own one.
    const isFolder = typeof navigator != 'undefined' && navigator.product == 'ReactNative' && !/^\w+:/.test(url);
    return !isFolder ? fetch(url) : fetch(url).catch(error => {
        throw new TypeError(`${error.message}. A mobile app needs the full address or files which are a part of it, see "React Native and Expo" in the guide`);
    });
};

// The keys may have dots, e.g. vars={{ 'user.name': 'Ann' }}. The longest one is used, the same as in ATMFVariables.SelectQuery().
const FindKey = (target, path) => {
    for (var length = path.length; length > 1; length--) {
        const key = path.slice(0, length).join('.');
        if (typeof target[key] != 'undefined') return [key, ...path.slice(length)];
    }
    return path;
};

// The objects on the way are copied, so React can see the change
const AssignPath = (target, path, value) => {
    if (path.length == 0) return value === target && IsData(value) ? Copy(value) : value; // Changed in place and assigned again

    const copy = target !== null && typeof target == 'object' ? Copy(target) : {};
    const [name, ...rest] = FindKey(copy, path);
    copy[name] = AssignPath(copy[name], rest, value);
    return copy;
};
const IsData = value => Array.isArray(value) || value !== null && typeof value == 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const Copy = value => Array.isArray(value) ? value.slice() : Object.setPrototypeOf({ ...value }, Object.getPrototypeOf(value));

export { ATMFEngine as default, trustedHTML };
