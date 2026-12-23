import ATMFVariables from "./variables.js";
import ATMFPlurals from "./plurals.js";
import { ATMFTag } from "./tag.js";

class ATMFCulture {

    constructor() { }

    static ProcessTag(sender, tagName, args) {
        ATMFCulture.#CheckAliases(sender);
        const keypath = tagName.substr(1);
        var realKeypath = keypath;

        var cultureResources = sender._cachedTranslations;
        if (typeof cultureResources[keypath] == 'undefined') {
            var hasAnAlias = false;
            for (const [alias, path] of ATMFCulture.GetAliases(sender)) {
                if (keypath.indexOf('.') >= 0) {
                    var parts = keypath.split('.');
                    if (parts[0] == alias) {
                        parts.splice(0,1);
                        realKeypath = path + '.' + parts.join('.');
                        hasAnAlias = true;
                    }
                }
                else if (alias == path && typeof cultureResources[path + '.' + keypath] != 'undefined') {
                    realKeypath = path + '.' + keypath;
                    hasAnAlias = true;
                }

                if (hasAnAlias) break;
            }

            // Keys without a namespace belong to the files in {#use @file}. The ones with a name, {#use @file as name}, don't matter.
            const hasUse = [...sender._aliases].some(([alias, path]) => alias == path || alias == keypath);
            if (!hasAnAlias && (keypath.indexOf('.') >= 0 || !hasUse)) {
                cultureResources = ATMFCulture.#LoadResources(sender, keypath);
            }
        }

        sender._TrackUsage('@' + realKeypath, false, tagName);
        if (typeof cultureResources[realKeypath] == 'undefined') return null;

        const resource = cultureResources[realKeypath];
        var translation = '';
        if (Array.isArray(resource)) {
            const plural = typeof args[0] != 'undefined' && IsNumeric(args[0]) && args[0] != 1;
            translation = !plural && typeof resource[1] != 'undefined' ? resource[1] : resource[0];
        }
        else if (ATMFPlurals.IsPlural(resource)) {
            const number = IsNumeric(args[0]) ? Number(args[0]) : null;
            translation = ATMFPlurals.Select(resource, number, sender.GetCulture());
        }
        else translation = resource;

        // $0, $1, $2...
        const text = ATMFVariables.ToString(translation);
        if (args.length == 0 && !text.includes('$0')) return translation;

        // The next numbers are for arguments which aren't given. A higher one is a price, e.g. $50 or $1.50.
        const indexes = text.match(/\$\d+(?!\d|[.,]\d)/g);
        var count = args.length;
        while (indexes?.includes('$' + count)) count++;

        const openTags = [];
        return text.replace(/(\{(?=[$@#\/]))|[{}"]|\?\?|\$(\d+)/g, (match, isTag, index, pos) => {
            var openTag = openTags.at(-1);
            if (match == '{' && isTag) {
                const isEscaped = text.charAt(pos - 1) == '\\'; // Only a text
                openTags.push(isEscaped ? null : { pos: pos, isQuoted: false, isCondition: /^\{#(else)?if\s/.test(text.substr(pos, 9)) });
            }
            else if (match == '{') openTags.push(openTag);
            else if (match == '}') openTags.pop();
            else if (match == '"' && openTag) openTag.isQuoted = !openTag.isQuoted;
            else if (match == '??' && openTag && !openTag.isQuoted) openTag.hasDefault = true;
            if (typeof index == 'undefined') return match;

            // The longest index has priority, so $10 is not mistaken for $1
            var value = null;
            for (var length = index.length; length > 0 && value === null; length--) {
                const arg = args[index.substr(0, length)];
                if (typeof arg != 'undefined') value = ATMFVariables.ToString(arg) + index.substr(length);
            }
            const [textBefore, textAfter] = [text.substring(pos - 2, pos), text.substr(pos + match.length, 3)];
            if (value === null) {
                // An argument which isn't given is empty, also in quotes after a variable, e.g. {$name "$1"}. Its number is hidden from
                // the parser, which takes $1 for a price after a text in quotes, e.g. {@page.pair "In total" $1}.
                const isArgument = openTag && !openTag.isQuoted && !openTag.isCondition && /\s$/.test(textBefore) && /^[\s}]/.test(textAfter);
                const isQuoted = openTag?.isQuoted && !openTag.hasDefault && text.charAt(openTag.pos + 1) == '$' && textBefore.endsWith('"') && textAfter.charAt(0) == '"';
                if (!isArgument && !isQuoted || index >= count) return match;

                return isQuoted ? '' : '$' + ATMFTag.EscapeWord(index, /\d/g);
            }

            // The braces of {$0} are only a text, unless the value is a name, e.g. "$price"
            const isInCondition = openTags.some(tag => tag?.isCondition);
            if (openTag?.pos == pos - 1 && !isInCondition && !/^[$@#\/]/.test(value)) openTag = openTags[openTags.length - 1] = null;

            // The next argument may begin with a tag too, e.g. "$0$1"
            if (!openTag) return /^(\{|\$\d)/.test(textAfter) ? sender._CloseValue(value) : value;
            if (openTag.isQuoted) {
                const quotedValue = ATMFTag.EscapeQuotes(value);
                return /^(\{[$@#\/][^"]|\$\d)/.test(textAfter) ? sender._CloseValue(quotedValue) : quotedValue;
            }

            // In the other tags the value has to stay a single argument, e.g. {@page.nick $0} or {#if $0 == "admin"}
            const isArgument = openTag.isCondition
                ? /[\s!=<>&|]$/.test(textBefore) && /^[\s!=<>&|}]/.test(textAfter)
                : /(\s|\?\?)$/.test(textBefore) && /^(\s|\}|\?\?)/.test(textAfter);
            if (isArgument) return ATMFTag.QuoteText(value, openTag.isCondition);

            // Or a part of a word, e.g. {$prices.$0}, {#if $rights.$0} or {#if {$rights.$0}}
            return sender._ProtectWord(sender._RemoveScopes(value), openTag.isCondition, isInCondition);
        });
    }

    static SetTag(sender, tagName, args, value) {
        const keypath = tagName.substr(1);
        sender._cachedTranslations[keypath] = value;
        sender._assignedTranslations.add(keypath);
        return true;
    }

    // The files in {#use}: first the ones of the template itself, then of the templates around it and then all others
    static *GetAliases(sender) {
        for (var scope = sender._scopes[sender._scope]; scope; scope = sender._scopes[scope.parent])
            yield* scope.aliases;

        yield* sender._aliases;
    }

    // A site may empty it with a plain object, as in the older versions
    static #CheckAliases(sender) {
        if (!(sender._aliases instanceof Map)) sender._aliases = new Map(Object.entries(sender._aliases || {}));
    }

    static AddAlias(sender, alias, path) {
        ATMFCulture.#CheckAliases(sender);
        const isNew = sender._aliases.get(alias) != path;
        sender._aliases.set(alias, path);
        sender._scopes[sender._scope]?.aliases.set(alias, path);

        if (isNew) {
            ATMFCulture.#LoadResources(sender, path);
        }
        sender._TrackUsage('@' + path, true);
    }

    // The ones which are already assigned are kept, e.g. by __('@page.title', 'Welcome')
    static AddResources(sender, resources) {
        const translations = sender._cachedTranslations;
        for (const key in resources)
            if (typeof translations[key] == 'undefined') translations[key] = resources[key];

        return translations;
    }

    static #LoadResources(sender, keypath) {
        const { _isResolving } = sender;
        sender._isResolving = true; // See _SetPlace()
        try {
            return ATMFCulture.AddResources(sender, sender.ResolveCultureResource(keypath));
        }
        finally {
            sender._isResolving = _isResolving;
        }
    }

    static ResetTranslations(sender, place) {
        sender._place = place;
        // Without "constructor" and the other names which every object has, except the one which the sites may use
        sender._cachedTranslations = Object.create(null, { hasOwnProperty: { value: Object.prototype.hasOwnProperty } });
        sender._assignedTranslations = new Set(); // By code, e.g. __('@page.title', 'Welcome')
        sender._resolvedCultureNS = [];           // The files which are already read or requested
        sender._aliases = new Map();              // The files of all {#use} tags by alias, in order of appearance
    }

};

function IsNumeric(n) {
    return !isNaN(parseFloat(n)) && isFinite(Number(n)); // It may be a BigInt
}

export { ATMFCulture as default } ;