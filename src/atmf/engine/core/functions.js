import ATMFCulture from "./culture.js";
import ATMFVariables from "./variables.js";
import { ATMFTag, ATMFOperand } from "./tag.js";

const comparisonOperators = ['==', '!=', '>=', '<=', '>', '<'];

class ATMFFunctions {

    constructor() {}
    static ProcessTag(sender, tagName, args) {
        switch (tagName) {
            case '#template':
                const [name, label] = [args[0], args[1]].map(arg => sender._RemoveScopes(String(arg || '')));
                if (name === '') return ''; // E.g. it's a translation which is still loading

                const template = String(sender.GetTemplate(name) || ''); // It may be a Buffer
                sender._TrackUsage('#template ' + name); // Also with an own GetTemplate()
                if (template != '' && label != '')
                {
                    var labels = template.match(/\{\#label(.*?)\}(.*?)\{\#endlabel\}/gims) || [];
                    for (const match of labels)
                    {
                        const lblparts = match.match(/\{\#label(.*?)\}(.*?)\{\#endlabel\}/ims);
                        const lblatts = (lblparts[1] || '').trim().split(' ');
                        const lblname = lblatts[0] || '';
                        const snippet = lblparts[2] || '';

                        if (lblname == label) 
                            return sender._AddScope(snippet);
                    }
                    return '';
                }
                return sender._AddScope(template);
            case '#label':
                var hidden = args[1] || '';
                return hidden != 'hidden' ? '<%:block_start%><%:show%>' : '<%:block_start%><%:hide%>';
            case '#endlabel':
                return '<%:block_end%>';
            case '#use':
                const path = args[0] || '';
                const operator = args[1] || 'as';
                if (path != '' && operator == 'as') {
                    const keypath = path.length > 1 ? path.substr(1).trim() : '';
                    const alias = args[2] || keypath;
                    if (keypath != '') {
                        ATMFCulture.AddAlias(sender, alias, keypath);
                    }
                }
                return '';
            case '#if':
                const result = ATMFFunctions.#EvaluateCondition(sender, args);
                sender._conditions.push(result === false);
                return result ? '<%:block_start%><%:show%>' : '<%:block_start%><%:hide%>';
            case '#elseif':
                // Shown only if none of the previous ones is shown and its own condition is true
                const { _conditions } = sender;
                const isShown = _conditions.at(-1) === true && ATMFFunctions.#EvaluateCondition(sender, args);
                if (isShown !== false) _conditions[_conditions.length - 1] = false;
                return isShown ? '<%:block_end%><%:block_start%><%:show%>' : '<%:block_end%><%:block_start%><%:hide%>';
            case '#endif':
            case '#end':
                sender._conditions.pop();
                return '<%:block_end%>';
            case '#else':
                // The condition doesn't matter there
                if (args[0] === 'if') console.error('ATMF Error: Wrong #else syntax! Use {#elseif} for another condition');

                return sender._conditions.at(-1) === true ? '<%:block_end%><%:block_start%><%:show%>' : '<%:block_end%><%:block_start%><%:hide%>';
            case '#each':
                sender._conditions.push(false); // Hollow push, it will be removed at #end match
                const names = args.map(arg => ATMFVariables.ToString(arg));
                if (names.length == 3 && ['as', 'in'].includes(names[1])) {
                    const operator = names[1];
                    const collection = operator == 'as' ? names[0] : names[2];
                    const item = operator == 'as' ? names[2] : names[0];
                    if (collection.length < 2 || item.length < 2) {
                        console.error('ATMF Error: Wrong #each syntax!');
                        return '<%:block_start%><%:hide%>';
                    }

                    // The rows are parsed after the other tags, but they still belong to the same template
                    const scope = sender._scope > 0 ? '<%:scope:' + sender._scope + '%>' : '';
                    return '<%:block_start%><%:each%><%:' + ATMFTag.EscapeWord(collection.substr(1)) + ':' + ATMFTag.EscapeWord(item.substr(1)) + '%>' + scope;
                }
                else {
                    console.error('ATMF Error: Wrong #each syntax!');
                    return '<%:block_start%><%:hide%>'; // Until {#end}
                }
        }
        return '';
    }

    static SetTag(sender, tagName, args, value) {
        switch (tagName) {
            case '#template':
                const name = args[0] || '';
                if (name != '') {
                    sender.SetTemplate(name, value);
                    return true;
                }
                else return false;
        }

        return false;
    }

    // Conditions of #if and #elseif, e.g. $total >= 10 && !$isDisabled || $isAdmin. The result is null while a file
    // in it is still loading. Until then nothing is shown, also not the content after {#else}.
    static #EvaluateCondition(sender, args) {
        // && takes precedence over ||
        var result = false;
        var part = [];
        for (const arg of [...args, '||']) {
            if (arg !== '||') {
                part.push(arg);
                continue;
            }

            const partResult = ATMFFunctions.#EvaluatePart(sender, part);
            if (partResult) return true;
            if (partResult === null) result = null;
            part = [];
        }

        return result;
    }

    // The values and the comparisons between two ||
    static #EvaluatePart(sender, args) {
        const tokens = args.reverse(); // The next one is always the last, so reading is fast
        var result = false;
        var isWaiting = false;
        while (tokens.length > 0) {
            // The operands without && between them are joined with it too
            if (tokens.at(-1) === '&&') {
                tokens.pop();
                continue;
            }

            const left = ATMFFunctions.#ReadOperand(tokens);
            const operator = comparisonOperators.includes(tokens.at(-1)) ? tokens.pop() : null;
            const right = operator != null ? ATMFFunctions.#ReadOperand(tokens) : left;
            if (left == null || right == null) {
                console.error('ATMF Error: Wrong condition! There must be a value on both sides of ' + comparisonOperators.join(' '));
                return false;
            }

            const { _waitingCount } = sender;
            result = operator != null
                ? ATMFFunctions.#Compare(ATMFFunctions.#OperandValue(sender, left, true), operator, ATMFFunctions.#OperandValue(sender, right, true))
                : ATMFFunctions.#OperandValue(sender, left, false);
            if (sender._waitingCount != _waitingCount) isWaiting = true;
            else if (!result) return false; // The rest doesn't matter
        }

        return isWaiting ? null : result;
    }

    static #ReadOperand(tokens) {
        var isNegated = false;
        for (; tokens.at(-1) === '!'; tokens.pop()) isNegated = !isNegated;

        const arg = tokens.pop();
        return typeof arg != 'undefined' && !['&&', ...comparisonOperators].includes(arg) ? { arg: arg, isNegated: isNegated } : null;
    }

    static #OperandValue(sender, { arg, isNegated }, isCompared) {
        const isName = arg instanceof ATMFTag; // $name, @page.name or /name
        var value = null;
        if (arg instanceof ATMFOperand) value = sender._BuildValue(arg.value);
        else if (!isName) value = ATMFFunctions.#WordValue(arg, isCompared);
        else value = isCompared ? sender._BuildValue(arg) : arg.Build(sender); // The tags inside the text matter only for a comparison

        if (isCompared && !isNegated) return value;

        // {#if $name} is the same as in JavaScript. For "..." and {...} the text "0" and the empty lists are false too, as in the PHP version.
        return (isName ? Boolean(value) : ATMFFunctions.#IsTrue(value)) != isNegated;
    }

    // Zero, an empty text and an empty list are false, the same as in the PHP version
    static #IsTrue(value) {
        const isZero = ATMFVariables.Count(value, 0) === null && ATMFVariables.ToString(value) === '0';
        return !isZero && !ATMFVariables.IsEmpty(value);
    }

    // Words without quotes, e.g. 10, true or admin. The last one is only for comparisons.
    static #WordValue(arg, isCompared) {
        const word = ATMFTag.UnescapeWord(arg);
        switch (word.toLowerCase()) {
            case 'true': return true;
            case 'false': return false;
            case 'null': return null;
        }

        const number = ATMFFunctions.#ToNumber(word);
        if (number !== null || isCompared) return number ?? word;

        console.error(`ATMF Error: Wrong condition! Unexpected ${word}`);
        return false;
    }

    static #Compare(left, operator, right) {
        const order = ATMFFunctions.#CompareValues(left, right);
        switch (operator) {
            case '==': return order === 0;
            case '!=': return order !== 0;
            case '>': return order > 0;
            case '<': return order < 0;
            case '>=': return order >= 0;
            case '<=': return order <= 0;
        }
    }

    // Returns -1, 0 or 1, the same as in the PHP version. NaN is for values which can't be compared, e.g. a list and a text.
    static #CompareValues(left, right, comparedLists = new Map()) {
        const values = [left, right].map(value => ATMFFunctions.#ToComparable(value));
        const numbers = values.map(value => ATMFFunctions.#ToNumber(value));
        const getOrder = ([left, right]) => left < right ? -1 : left > right ? 1 : 0;

        // Lists are compared to numbers by the count of their items, e.g. {#if $items > 3}
        if (numbers[1] !== null) numbers[0] ??= ATMFVariables.Count(values[0], numbers[1]);
        else if (numbers[0] !== null) numbers[1] = ATMFVariables.Count(values[1], numbers[0]);
        if (!numbers.includes(null)) return getOrder(numbers);

        if (values.some(value => typeof value == 'boolean'))
            return getOrder(values.map(value => ATMFFunctions.#IsTrue(value)));

        if (values.every(value => value === null || typeof value != 'object'))
            return getOrder(values.map(value => ATMFVariables.ToString(value)));

        // Lists are the same when their items are. They may lead back to each other, e.g. $item.parent.items, so every two are compared once.
        const [leftList, rightList] = values.map(value => value instanceof Map ? Object.fromEntries(value) : ATMFVariables.GetList(value));
        const compared = comparedLists.get(left) ?? new Set();
        if (left === right || compared.has(right)) return 0;
        if (leftList === null || rightList === null) return NaN;
        comparedLists.set(left, compared.add(right));

        const keys = Object.keys(leftList);
        const isSame = keys.length == Object.keys(rightList).length
            && keys.every(key => key in rightList && ATMFFunctions.#CompareValues(leftList[key], rightList[key], comparedLists) === 0);
        return isSame ? 0 : NaN;
    }

    // Dates are compared by time, also the ones of the date libraries, and the other objects by their text, if they have one
    static #ToComparable(value) {
        if (value === null || typeof value != 'object') return value;

        try {
            const primitive = value.valueOf();
            if (typeof primitive != 'object') return primitive;
        }
        catch (error) { } // Not allowed for some objects, e.g. Temporal.PlainDate

        const isList = typeof value[Symbol.iterator] == 'function' && !globalThis.Buffer?.isBuffer(value);
        const text = isList ? '' : ATMFVariables.ToString(value);
        return isList || text.startsWith('[object ') ? value : text;
    }

    // Texts may be numbers too, e.g. from a form. Returns null for everything else.
    static #ToNumber(value) {
        if (typeof value == 'bigint' || typeof value == 'number' && !Number.isNaN(value)) return value;
        if (typeof value != 'string' || !/^\s*[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?\s*$/i.test(value)) return null;

        // Long ids would lose their last digits
        return /^\s*[+-]?\d{16,}\s*$/.test(value) ? BigInt(value) : Number(value);
    }

}

export default ATMFFunctions;