class ATMFVariables {

    constructor() {
    }

    static ProcessTag(sender, tagName, args) {
        var varname = tagName.substr(1);
        var str = ATMFVariables.Select(sender, varname);
        if (args.length == 0) return str;

        // Append the arguments, e.g. {$firstName " " $lastName}
        return ATMFVariables.Join(sender, [str, ...args]);
    }

    static SetTag(sender, tagName, args, value) {
        var varname = tagName.substr(1);

        // The new object replaces the old one completely, including __('$user.name', 'John')
        if (typeof value == 'object') {
            for (const key of Object.keys(sender.vars))
                if (key.startsWith(varname + '.')) delete sender.vars[key];
        }

        sender.vars[varname] = value;
        return true;
    }

    static Select(sender, varname) {
        var varRef = { value: null};
        for (var i = sender.eVars.length; i > 0; i--) {
            var eVars = sender.eVars[i - 1];
            if (ATMFVariables.SelectQuery(eVars, varname, varRef)) return varRef.value;

            // The loop variables hide the others with the same name, even if they don't have this property
            if (varname.split('.')[0] in eVars) return null;
        }

        sender._TrackUsage('$' + varname);
        if (ATMFVariables.SelectQuery(sender.vars, varname, varRef)) { }
        else if (sender.allowGlobals && ATMFVariables.SelectQuery(sender._globals, varname, varRef)) { }

        return varRef.value;
    }

    static SelectQuery(collection, selector, varRef, isNested = false) {
        if (typeof selector == 'string')
            selector = selector.split('.');

        // The keys may contain dots, e.g. __('$user.address', { city: 'Sofia' }). The longest one is the last assigned.
        for (var length = selector.length; length > 0; length--) {
            const key = selector.slice(0, length).join('.');
            const value = collection[key];

            // Every object has a "constructor" and every list a method "sort". PHP sends an empty object as a list too.
            const isInherited = key in (Array.isArray(collection) ? Array : Object).prototype && !Object.hasOwn(collection, key);
            if (typeof value == 'undefined' || isInherited) continue;

            if (length < selector.length) {
                if (typeof value != 'object' || value === null) return false;

                // The dots may also be a part of the key, e.g. 'Acme Inc.'
                const rest = selector.slice(length);
                return ATMFVariables.SelectQuery(value, rest, varRef, true)
                    || !isNested && rest.includes('') && ATMFVariables.SelectQuery(value, rest.filter(Boolean), varRef, true);
            }

            varRef.value = value;
            return true;
        }

        return false;
    }

    // All values as one text. One which ends with a backslash must not escape the tag after it, e.g. {$folder "{$name}.txt"}
    static Join(sender, values) {
        return values.map(value => ATMFVariables.ToString(value))
            .reduce((text, value) => (/^\{[$@#\/]/.test(value) ? sender._CloseValue(text) : text) + value, '');
    }

    // Value as text for the output - null, false, NaN and not assigned values are printed as empty text
    static ToString(value) {
        if (value === null || value === false || typeof value == 'undefined' || Number.isNaN(value)) return '';

        try {
            return String(value);
        }
        catch (error) {
            return Object.prototype.toString.call(value); // Objects without toString()
        }
    }

    // Everything which is printed as an empty text, and the empty lists. Zero is a value.
    static IsEmpty(value) {
        const count = ATMFVariables.Count(value, 0);
        return count !== null ? count == 0 : ATMFVariables.ToString(value) === '';
    }

    // The count of the items in a list, or null for everything else. Long lists are counted only until they are over the limit,
    // because this may be a condition in every row, e.g. {#if $items > 1}
    static Count(value, limit) {
        if (value instanceof Set || value instanceof Map) return value.size;

        const list = ATMFVariables.GetList(value);
        if (list === null) return null;

        // The empty positions don't count, e.g. in a list filled by id
        if (Array.isArray(list)) {
            var count = 0;
            for (var i = 0; i < list.length && i <= limit; i++)
                if (i in list) count++;

            if (count > limit || i == list.length) return count;
        }

        return Object.keys(list).length;
    }

    // Arrays, objects such as { "7": {...}, "12": {...} }, Set and Map. Returns null for everything else.
    static GetList(value) {
        if (value === null || typeof value != 'object') return null;
        if (Array.isArray(value)) return value;

        // Every window has its own Object.prototype, but there's never another prototype after it
        const prototype = Object.getPrototypeOf(value);
        if (prototype === null || Object.getPrototypeOf(prototype) === null) return value;

        // An iterator can be read only once, so it isn't a list. A Buffer in NodeJS is a text.
        if (typeof value[Symbol.iterator] != 'function' || typeof value.next == 'function' || globalThis.Buffer?.isBuffer(value)) return null;
        return [...(typeof value.values == 'function' ? value.values() : value)];
    }
}

export default ATMFVariables;