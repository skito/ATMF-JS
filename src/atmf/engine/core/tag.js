import ATMFFunctions from './functions.js'
import ATMFCulture from './culture.js'
import ATMFVariables from './variables.js'
import ATMFExtensions from './extensions.js'

const conditionTags = ['#if', '#elseif'];

// \uFDDF is for the characters hidden by EscapeWord()
const words = /([a-z0-9.$@#\/_\-!|&\uFDDF]+)(\s*)/iy;
const conditionWords = /([$@\/](?:[\w.$@#\/\-\uFDDF]|!(?!=))*|(?:[\w.$@#\/\-\uFDDF]|!(?!=))+(?:[|&](?:[\w.$@#\/\-\uFDDF]|!(?!=))+)*)(\s*)/iy; // A single | or & only in a text, e.g. AT&T
const conditionOperators = /&&|\|\||[=!]==?|[<>]=?|!/y;

// Text in quotes or a nested tag inside a condition, e.g. {#if $role == "admin"} or {#if {$count ?? 0} > 5}
class ATMFOperand {
    constructor(value) {
        this.value = value;
    }
}

class ATMFTag {

    constructor(name = '', args = []) {
        this.name = name;
        this.args = args;
        this.defaults = []; // The arguments after every ??
    }

    BuildArgValues(sender, args = this.args) {
        return args.map(arg => arg instanceof ATMFTag ? arg.Build(sender) : arg);
    }

    Build(sender) {
        if (this.defaults.length == 0) return this.BuildWithoutDefaults(sender);
        return this.BuildFirst(sender, () => this.BuildWithoutDefaults(sender), args => this.BuildArgValues(sender, args));
    }

    // The first value which isn't empty, e.g. {$nickname ?? $firstName ?? "Guest"}
    BuildFirst(sender, buildValue, buildArgs) {
        const { _waitingCount } = sender;
        var value = buildValue();
        for (const args of this.defaults) {
            // A translation isn't missing while its file is still loading
            if (!ATMFVariables.IsEmpty(value) || sender._waitingCount != _waitingCount) break;

            // A single default keeps its type, e.g. a list for an extension
            const values = buildArgs(args);
            value = values.length == 1 ? values[0] : ATMFVariables.Join(sender, values);
        }

        return value;
    }

    BuildWithoutDefaults(sender) {
        // The values in a condition are read one by one, until the result is known
        const argValues = conditionTags.includes(this.name) ? this.args : this.BuildArgValues(sender);

        switch (this.name.substr(0, 1)) {
            case '#':
                return ATMFFunctions.ProcessTag(sender, this.name, argValues);
            case '@':
                return ATMFCulture.ProcessTag(sender, this.name, argValues);
            case '$':
                return ATMFVariables.ProcessTag(sender, this.name, argValues);
            case '/':
                return ATMFExtensions.ProcessTag(sender, this.name, argValues);
            default:
                return '';
        }
    }

    Set(sender, value) {
        var argValues = this.BuildArgValues(sender);
        switch (this.name.substr(0, 1)) {
            case '#':
                return ATMFFunctions.SetTag(sender, this.name, argValues, value);
            case '@':
                return ATMFCulture.SetTag(sender, this.name, argValues, value);
            case '$':
                return ATMFVariables.SetTag(sender, this.name, argValues, value);
            case '/':
                return ATMFExtensions.SetTag(sender, this.name, argValues, value);
            default:
                return '';
        }
    }

    static ParseStr(str = '') {
        if (typeof str != 'string' || str.length < 2 || !['#', '@', '$', '/'].includes(str.substr(0, 1)))
            return null;

        // The name ends with the first whitespace or ??
        const name = str.match(/^\S(?:\?(?!\?)|[^\s?])*/)[0];
        const tag = new ATMFTag(ATMFTag.UnescapeWord(name));
        const type = tag.name.charAt(0);
        const isCondition = conditionTags.includes(tag.name);
        const resolve = !['#use', '#each'].includes(tag.name);
        const word = isCondition ? conditionWords : words;
        const readOperator = pos => {
            if (!isCondition) return type != '#' && str.startsWith('??', pos) ? '??' : '';
            conditionOperators.lastIndex = pos;
            return conditionOperators.exec(str)?.[0] ?? '';
        };

        var args = tag.args;
        var pos = name.length;
        var isAfterBlock = false; // The previous argument is a nested tag or a quoted text
        while (pos < str.length) {
            const char = str.charAt(pos);
            if (char == ' ') {
                pos++;
                continue;
            }

            // Nested tag, e.g. {@page.hello {$name}}
            if (char == '{') {
                const endPos = ATMFTag.FindClosingBracket(str, pos);
                if (endPos > 0) {
                    const nestedTag = ATMFTag.ParseStr(str.substring(pos + 1, endPos)) ?? '';
                    args.push(isCondition ? new ATMFOperand(nestedTag) : nestedTag);
                    pos = endPos + 1;
                    isAfterBlock = true;
                    continue;
                }
            }

            // Quoted text, e.g. {@page.hello "John Smith"}
            if (char == '"') {
                const endPos = ATMFTag.FindClosingQuote(str, pos);
                if (endPos > 0) {
                    const text = ATMFTag.#UnescapeQuotes(str.substring(pos + 1, endPos));
                    // Quoted variable, e.g. {$firstName "$lastName"}, but not a price, e.g. {$label "$50"}
                    const isVariable = type == '$' && args == tag.args && /^\$\D/.test(text);
                    if (isCondition) args.push(new ATMFOperand(text));
                    else args.push(isVariable ? new ATMFTag(text) : text);
                    pos = endPos + 1;
                    isAfterBlock = true;
                    continue;
                }
            }

            // Default value, e.g. {$name ?? "Guest"}, or an operator in a condition
            const operator = readOperator(pos);
            if (operator != '') {
                if (isCondition) args.push(operator.substr(0, 2)); // === is the same as ==
                else tag.defaults.push(args = []);
                pos += operator.length;
                isAfterBlock = false;
                continue;
            }

            // Word, e.g. {@page.hello John} or {@page.hello $name}
            word.lastIndex = pos;
            const match = word.exec(str);
            if (match != null) {
                pos = word.lastIndex;
                if (match[2] == '' && pos < str.length && !isCondition && readOperator(pos) == '') continue; // Only a part of a word, e.g. "a" in "a,b"

                // There these are only texts, e.g. {@page.terms "Terms of use" /terms} or {@page.total "In total" $50}
                const isText = isAfterBlock && !isCondition && {
                    '#': true,
                    '$': type != '$' && /^\$\d/.test(match[1]),
                    '/': ATMFExtensions.GetByName(match[1].substr(1)) == null
                }[match[1].charAt(0)];
                isAfterBlock = false;

                const isTag = resolve && !isText && (isCondition ? ['@', '$', '/'] : ['#', '@', '$', '/']).includes(match[1].charAt(0));
                const nestedTag = isTag ? ATMFTag.ParseStr(match[1]) : null;
                args.push(nestedTag ?? (isCondition ? match[1] : ATMFTag.UnescapeWord(match[1]))); // In a condition it could become an operator
                continue;
            }

            // Without this part the condition would have another meaning, e.g. {#if $role == 'admin'}. It's better to be false.
            if (isCondition && !/\s/.test(char)) {
                console.error(`ATMF Error: Wrong condition! Unexpected ${char} in {${str}}`);
                return new ATMFTag(tag.name);
            }

            pos++;
        }

        return tag;
    }

    // Position of the matching curly bracket, including the nested ones. Returns -1 if not found.
    static FindClosingBracket(str, startPos) {
        var depth = 0;
        for (var pos = startPos; pos < str.length; pos++) {
            const char = str.charAt(pos);
            if (char == '{') depth++;
            else if (char == '}' && --depth == 0) return pos;
        }

        return -1;
    }

    // Position of the matching quote. The tags inside may have quotes too, e.g. "Dear {$name "!"}"
    static FindClosingQuote(str, startPos) {
        for (var pos = startPos + 1; pos < str.length; pos++) {
            const char = str.charAt(pos);
            if (char == '"') return pos;
            if (char == '{' && ['#', '@', '$', '/'].includes(str.charAt(pos + 1)))
                pos = Math.max(pos, ATMFTag.FindClosingBracket(str, pos));
        }

        return -1;
    }

    // Text as a single argument of a tag. The quotes are also for what only looks like a tag, e.g. "#1234", "@ann" or "$50",
    // and for all words in a condition, because of "||", "true" or "0".
    static QuoteText(text, isCondition = false) {
        const isWord = !isCondition && /^[a-z0-9._\-!|&][a-z0-9.$@#\/_\-!|&]*$/i.test(text);
        const isTag = /^\{[$@#\/]/.test(text) && ATMFTag.FindClosingBracket(text, 0) == text.length - 1;
        return isWord || isTag ? text : `"${ATMFTag.EscapeQuotes(text)}"`;
    }

    // Text inside the quotes of a tag, e.g. <a href={/"}/terms{/"}> for <a href="/terms">. The tags in it keep their own quotes.
    static EscapeQuotes(text) {
        if (!text.includes('"')) return text;
        return ATMFTag.#SplitText(text).map((part, index) => index % 2 == 0 ? part.replaceAll('"', '{/"}') : part).join('');
    }

    static #UnescapeQuotes(text) {
        if (!text.includes('{/"}')) return text;
        return ATMFTag.#SplitText(text).map(part => part == '{/"}' ? '"' : part).join('');
    }

    // A value inside a word stays a part of it, e.g. "Green tea" in {$prices.$0}. Until the tag is parsed, the characters
    // which could end the word are replaced with their codes between two Unicode noncharacters.
    static EscapeWord(text, chars = /[^\w.\-]/g) {
        return text.replace(chars, char => `\uFDDF${char.charCodeAt(0).toString(16)}\uFDDF`);
    }

    static UnescapeWord(text) {
        if (!text.includes('\uFDDF')) return text;
        return text.replace(/\uFDDF([\da-f]+)\uFDDF/g, (match, code) => String.fromCharCode(parseInt(code, 16)));
    }

    // Text, tag, text, tag, text...
    static #SplitText(text) {
        const parts = [''];
        for (var pos = 0; pos < text.length; pos++) {
            const isTag = text.charAt(pos) == '{' && ['#', '@', '$', '/'].includes(text.charAt(pos + 1));
            const endPos = isTag ? ATMFTag.FindClosingBracket(text, pos) : -1;
            if (endPos > 0) parts.push(text.substring(pos, endPos + 1), '');
            else parts[parts.length - 1] += text.charAt(pos);
            pos = Math.max(pos, endPos);
        }

        return parts;
    }

}

export {ATMFExtensions, ATMFTag, ATMFOperand};