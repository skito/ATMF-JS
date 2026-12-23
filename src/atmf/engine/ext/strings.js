import ATMFVariables from '../core/variables.js'

// All arguments as a single text. There may be conditions between them, e.g. {/upper Tea {#if $isNew} new {#end}}
const JoinText = (args, sender) => {
    const text = args.map(arg => ATMFVariables.ToString(arg)).join('');
    return sender?._ResolveBlocks(text) ?? text;
};

class StrUppercase {

    constructor() {}

    Get(args, sender) {
        const str = JoinText(args, sender);
        return str.toUpperCase();
    }

    Set(args, value) {
        return false;
    }

    static Register(ATMFEngine) {
        ATMFEngine.extensions.Register('upper', new StrUppercase());
    }
}

class StrLowercase {

    constructor() { }

    Get(args, sender) {
        const str = JoinText(args, sender);
        return str.toLowerCase();
    }

    Set(args, value) {
        return false;
    }

    static Register(ATMFEngine) {
        ATMFEngine.extensions.Register('lower', new StrLowercase());
    }
}


class StrUcfirst {

    constructor() { }

    Get(args, sender) {
        const str = JoinText(args, sender);

        if (str != '') {
            const firstChar = str.substr(0, 1);
            const then = str.substr(1);
            return firstChar.toUpperCase() + then;
        }
        else return '';
    }

    Set(args, value) {
        return false;
    }

    static Register(ATMFEngine) {
        ATMFEngine.extensions.Register('ucfirst', new StrUcfirst());
    }
}

class StrLcfirst {

    constructor() { }

    Get(args, sender) {
        const str = JoinText(args, sender);

        if (str != '') {
            const firstChar = str.substr(0, 1);
            const then = str.substr(1);
            return firstChar.toLowerCase() + then;
        }
        else return '';
    }

    Set(args, value) {
        return false;
    }

    static Register(ATMFEngine) {
        ATMFEngine.extensions.Register('lcfirst', new StrLcfirst());
    }
}

class Strings {
    static Register(ATMFEngine) {
        StrUppercase.Register(ATMFEngine);
        StrLowercase.Register(ATMFEngine);
        StrUcfirst.Register(ATMFEngine);
        StrLcfirst.Register(ATMFEngine);
    }
}

export {
    StrUppercase,
    StrLowercase,
    StrUcfirst,
    StrLcfirst,
    Strings as default
};