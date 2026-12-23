import { ATMFTag, ATMFExtensions } from './core/tag.js';
import ATMFVariables from './core/variables.js'
import ATMFCulture from './core/culture.js';

const GetRandomLetters = () => {
    const letters = new Uint8Array(16).map(() => Math.random() * 256);
    try { globalThis.crypto.getRandomValues(letters); } // Better ones, but they aren't available everywhere
    catch (error) { }

    return String.fromCharCode(...letters.map(letter => 97 + letter % 26));
};

class ATMFEngine {

    static latestInstance = null;
    static extensions = ATMFExtensions;

    constructor(linkGlobalSelectors = true) {

        if (linkGlobalSelectors)
            ATMFEngine.latestInstance = this;

        this.vars = {};
        this.eVars = [];
        this.redundancyLimit = 32;
        this.nestingLimit = 500;
        this.allowGlobals = false;
        this.templates = {};

        this._globals = {};
        this._marks = this._CreateMarks();
        this._scopes = [];         // The same for every template on the page
        this._scope = null;        // The template of the current tag
        this._conditions = [];     // For every open {#if} - is it still waiting for {#elseif} or {#else}
        this._nestingLevel = 0;
        this._isTooDeep = false;
        this._tooDeepCount = 0;
        this._waitingCount = 0;    // It grows when something is still loading, see ATMFTag.BuildFirst()
        this._templateDiscoveryExt = ['html', 'tpl'];
        this._templateDiscoveryPath = '.';
        this._cultureDiscoveryPath = 'culture';
        this._currentCulture = 'en-US';
        ATMFCulture.ResetTranslations(this, { folder: 'culture', culture: 'en-US' });
    }

    Rend(src='') {

        var output = String(src ?? ''); // It may be a Buffer, e.g. from fs.readFileSync()
        var redundancy = 0;

        const { _scope, _conditions } = this;
        const scopesCount = this._scopes.length;
        const isPage = scopesCount == 0; // Extensions may call Rend() too
        if (isPage) {
            this._tooDeepCount = 0;
            this._marks = this._CreateMarks();
        }

        this._scope = this._scopes.push({ aliases: new Map(), parent: _scope }) - 1;
        this._conditions = [];
        try {
            while (this._HasMarkup(output)) {

                if (redundancy > this.redundancyLimit) {
                    console.error('ATMF redundancy limit reached!');
                    break;
                }

                const parsed = this.ParseMarkup(output);

                // Nothing else can be resolved, e.g. "{$" in plain text
                if (parsed === output) break;

                output = parsed;
                redundancy++;
            }

            output = this._RemoveScopes(output);
        }
        finally {
            this._scopes.length = scopesCount;
            this._scope = _scope;
            this._conditions = _conditions;
        }

        // Marks without their other part are only a text, e.g. from an {#end} without {#if}
        if (isPage) output = output.replaceAll(this._marks.prefix, '<%:');

        // Replace escaped tags
        output = output.replaceAll('\\{$', '{$');
        output = output.replaceAll('\\{@', '{@');
        output = output.replaceAll('\\{#', '{#');
        output = output.replaceAll('\\{/', '{/');

        return output;
    }

    ParseMarkup(str='') {

        // ATMF Tags
        const parts = [];
        const tags = [];
        const indexEach = [];
        var copiedPos = 0;
        var openBlocks = 0;
        var disableParsing = 0;

        for (var startPos = str.indexOf('{'); startPos >= 0; startPos = str.indexOf('{', startPos + 1)) {

            // Skip escaping with backslash
            if (startPos > 0 && str.charAt(startPos - 1) == '\\')
                continue;

            const endPos = ATMFTag.FindClosingBracket(str, startPos);
            if (endPos < 0) {
                // Lone bracket in plain text (e.g. inline script) is not a tag
                if (['#', '@', '$', '/'].includes(str.charAt(startPos + 1)))
                    console.error('ATMF Error: Closing curly bracket expected!');
                continue;
            }

            // strip off top level brackets
            const blockStr = str.substring(startPos + 1, endPos);

            // Parse special functions
            if (blockStr.indexOf('#each') == 0 || blockStr.indexOf('#if') == 0)
                openBlocks++;

            if (blockStr.indexOf('#end') == 0 && blockStr.indexOf('#endlabel') !== 0) {
                if (indexEach[openBlocks]) {
                    disableParsing--;
                    delete indexEach[openBlocks];
                }
                openBlocks--;
            }

            // Parse markup
            // The content of #each is parsed later for every row, when the loop variables are known.
            // Only the templates with a fixed name are inserted at once.
            if (disableParsing == 0 || /^#template(\s+[\w.][\w.\/-]*)+\s*$/.test(blockStr)) {
                const tag = ATMFTag.ParseStr(blockStr);
                if (tag != null) {
                    // Tags are built after the scan, in order of appearance
                    parts.push(str.substring(copiedPos, startPos), '');
                    tags.push({ tag: tag, index: parts.length - 1, pos: startPos });
                    copiedPos = endPos + 1;
                    startPos = endPos;
                }
            }
            else if (['#', '@', '$', '/'].includes(blockStr.charAt(0)))
                startPos = endPos; // The tags in its arguments belong to the row too

            // Until the end of the last #each
            if (blockStr.indexOf('#each') == 0) {
                disableParsing++;
                indexEach[openBlocks] = true;
            }
        }

        if (tags.length > 0) {
            const { _scope } = this;
            const marks = [...str.matchAll(this._marks.scopes)].reverse();
            for (const { tag, index, pos } of tags) {
                while (marks.length > 0 && marks.at(-1).index < pos) {
                    const scope = Number(marks.pop()[1]);
                    if (scope < this._scopes.length) this._scope = scope; // Something else may look like a mark
                }
                parts[index] = this._CloseValue(this._BuildOutput(tag));
            }

            this._scope = _scope;
            str = parts.join('') + str.substr(copiedPos);
        }

        // IF blocks, resulted by ATMF operations
        return this._ResolveBlocks(str);
    }

    ParseBlocks(blockStr) {
        const { show, each, end } = this._marks;
        if (blockStr.startsWith(show)) {
            return blockStr.slice(show.length, -end.length);
        }
        else if (blockStr.startsWith(each)) {
            var resultStr = '';
            var str = blockStr.slice(each.length, -end.length);
            
            var endTagPos = str.indexOf('%>');
            var eachTag = str.substr(3, endTagPos - 3);
            str = str.substr(endTagPos + 2);
            
            var eachArgs = eachTag.split(':');
            if (eachArgs.length == 2) {
                var collection = ATMFTag.UnescapeWord(eachArgs[0].trim());
                var item = ATMFTag.UnescapeWord(eachArgs[1]).trim();
                
                // Without the empty positions, e.g. in a list filled by id
                var collectionArr = Object.values(ATMFVariables.GetList(ATMFVariables.Select(this, collection)) ?? {});
                for (const row of collectionArr) {
                    var eVar = {};
                    eVar[item] = row;

                    this.eVars.push(eVar);
                    try {
                        resultStr += this._ParseNestedMarkup(str, 1);
                    }
                    finally {
                        this.eVars.pop();
                    }
                }
            }
            else resultStr = '';

            return this._CloseValue(resultStr);
        }

        return '';
    }

    // Until the output is ready, the marks show in the text where the blocks and the templates start and end. The values are
    // in the same text and may look like a mark, so every page has other random letters in its marks, e.g. <%:qhzkxw...:block_end%>.
    _CreateMarks(prefix = `<%:${GetRandomLetters()}:`) {
        const start = prefix + 'block_start%>';
        return {
            prefix: prefix,
            start: start,
            show: start + prefix + 'show%>',
            hide: start + prefix + 'hide%>',
            each: start + prefix + 'each%>',
            end: prefix + 'block_end%>',
            scopes: new RegExp(prefix + 'scope:(\\d+)%>', 'g'),
            GetScope: scope => prefix + 'scope:' + scope + '%>'
        };
    }

    // Resolve the blocks resulted by #if, #else, #each and #label functions
    _ResolveBlocks(str) {
        const { start, show, end } = this._marks;
        var startPos = str.indexOf(start);
        if (startPos < 0) return str;

        var resultStr = '';
        var copiedPos = 0;
        while (startPos >= 0) {
            const endPos = this._FindBlockEnd(str, startPos);
            resultStr += str.substring(copiedPos, startPos);

            if (endPos < 0) {
                console.error('ATMF Error: Closing function block expected!');
                return resultStr;
            }

            // Visible blocks may contain nested blocks
            const blockStr = str.substring(startPos, endPos + end.length);
            const output = this.ParseBlocks(blockStr);
            resultStr += blockStr.startsWith(show) ? this._ResolveBlocks(output) : output;

            copiedPos = endPos + end.length;
            startPos = str.indexOf(start, copiedPos);
        }

        return resultStr + str.substr(copiedPos);
    }

    // Position of the mark for the end of the block, including the nested blocks. Returns -1 if not found.
    _FindBlockEnd(str, startPos) {
        const { start, end } = this._marks;
        var depth = 1;
        var nextStart = str.indexOf(start, startPos + start.length);
        var nextEnd = str.indexOf(end, startPos + start.length);
        while (nextEnd >= 0) {
            if (nextStart >= 0 && nextStart < nextEnd) {
                depth++;
                nextStart = str.indexOf(start, nextStart + start.length);
            }
            else {
                if (--depth == 0) return nextEnd;
                nextEnd = str.indexOf(end, nextEnd + end.length);
            }
        }

        return -1;
    }

    // Parse the markup which can't wait for the next pass. For example, the templates inside #each need
    // the loop variables and the extensions need the final text of their arguments.
    _ParseNestedMarkup(str, levels = 5) {
        if (!this._HasMarkup(str)) return this._RemoveScopes(str);

        // Trees may be deep. One without an end is cut at the limit, e.g. when a template includes itself with a wrong
        // loop variable. Every next one on the page stops earlier, so even many of them can't block the page.
        // A row is one level. A value counts for more, because the tags around it need a part of the stack too.
        if (this._isTooDeep) return '';
        if (this._nestingLevel > this.nestingLimit / (this._tooDeepCount + 1)) {
            if (this._tooDeepCount++ == 0) console.error('ATMF redundancy limit reached!');
            this._isTooDeep = true;
            return '';
        }

        this._nestingLevel += levels;
        try {
            str = this.ParseMarkup(str);
            for (var i = 0; i < this.redundancyLimit && this._HasMarkup(str); i++) {
                const parsed = this.ParseMarkup(str);
                if (parsed === str) break;
                str = parsed;
            }
        }
        finally {
            this._nestingLevel -= levels;
            if (this._nestingLevel == 0) this._isTooDeep = false;
        }

        return this._RemoveScopes(str);
    }

    // Every template has its own {#use} tags. Until the output is ready, the marks show where it starts and where it ends.
    _AddScope(template) {
        if (this._scopes.length == 0 || !template.includes('{#use')) return template;

        const scope = this._scopes.push({ aliases: new Map(), parent: this._scope }) - 1;
        return this._marks.GetScope(scope) + template + this._marks.GetScope(this._scope);
    }

    _RemoveScopes(str) {
        return str.includes(this._marks.prefix) ? str.replace(this._marks.scopes, '') : str;
    }

    // A value which ends with a backslash, e.g. a folder, must not escape the tag after it. That's why there's a mark between them.
    _CloseValue(value) {
        const isOpen = typeof value == 'string' && value.endsWith('\\') && this._scope !== null;
        return isOpen ? value + this._marks.GetScope(this._scope) : value;
    }

    // A value inside a word of a translation, e.g. {$prices.$0}. It can't bring operators or other values into a condition,
    // e.g. {#if $rights.$0} or {#if {$rights.$0}}. Libraries can override it, e.g. to protect the other tags too.
    _ProtectWord(value, isCondition, isInCondition) {
        return ATMFTag.EscapeWord(value, isInCondition ? /[^\w.$@#\/\-]/g : /\uFDDF/g);
    }

    // Output of a tag, as it goes into the markup. Libraries can override it, e.g. to escape the values.
    _BuildOutput(tag) {
        return ATMFVariables.ToString(tag.Build(this));
    }

    // Final value of a part of a condition. The texts may have tags too, e.g. {#if @page.title == "Hello, {$name}"}
    _BuildValue(arg) {
        const value = arg instanceof ATMFTag ? arg.Build(this) : arg;
        return typeof value == 'string' ? this._ParseNestedMarkup(value) : value;
    }

    // Called for every template, variable, language resource and extension in use, and for the files in {#use}. A resource
    // may be written with another name, e.g. '@title' for '@page.title'. Libraries can override it, e.g. to follow the changes.
    _TrackUsage(tagName, isFile = false, writtenName = tagName) { }

    // Check for ATMF tags which are not escaped
    _HasMarkup(str) {
        return /(^|[^\\])\{[$@#\/]/.test(str);
    }

    GetTemplate(name) {
        if (typeof this.templates[name] != 'undefined') {
            return this.templates[name];
        }
        else return false;
    }

    SetTemplate(name, src) {
        this.templates[name] = src;
    }

    GetExtension(name) {
        return ATMFExtensions.GetByName(name);
    }

    SetTemplateDiscoveryPath(path, ext = ['html', 'tpl']) {
        path = path.replace(/\/$/, "").replace(/\\$/, "");
        this._templateDiscoveryPath = path;
        this._templateDiscoveryExt = Array.isArray(ext) ? ext : [ext];
    }

    DiscoverTemplate(name) {
        console.error('ATMF Error: DiscoverTemplate prototype not defined!');
        return true;
    }

    SetCultureDiscoveryPath(path) {
        this._cultureDiscoveryPath = path.replace(/\/$/, "").replace(/\\$/, "");
        this._SetPlace(this._cultureDiscoveryPath, this._place.culture);
    }

    GetCultureDiscoveryPath() {
        return this._cultureDiscoveryPath;
    }

    SetCulture(culture='') {
        if (culture == '') return;

        this._currentCulture = culture;
        this._SetPlace(this._place.folder, culture);
    }

    // The translations are for one folder and culture. An own ResolveCultureResource() may choose others for a single file with
    // SetCultureDiscoveryPath() and SetCulture(). This doesn't change the rest, so what is already loaded stays.
    _SetPlace(folder, culture) {
        const isSame = this._place.folder == folder && this._place.culture == culture;
        if (!isSame && !this._isResolving) ATMFCulture.ResetTranslations(this, { folder, culture });
    }

    GetCulture() {
        return this._currentCulture;
    }

    ResolveCultureResource(keyname) {
        console.error('ATMF Error: ResolveCultureResource prototype not defined!');
        return true;
    }

    __(key, val) {
        var tag = ATMFTag.ParseStr(key);
        if (tag == null) return;

        if (typeof val != 'undefined') tag.Set(this, val);
        else return tag.Build(this);
    }

    __escape(str) {
        str = ATMFVariables.ToString(str).replaceAll('{', '&lcub;');
        str = str.replaceAll('}', '&rcub;');

        // The marks of the blocks in the PHP version, which may show the same text
        str = str.replaceAll('<%:', '&lt;%:');
        return str;
    }
};

export {ATMFExtensions, ATMFEngine as default};