class MathSum {

    constructor() {}

    Get(args) {
        return args.reduce((a, b) => a + Number(b), 0);
    }

    Set(args, value) {
        return false;
    }

    static Register(ATMFEngine) {
        ATMFEngine.extensions.Register('sum', new MathSum());
    }
}

class MathSub {

    constructor() {}

    Get(args) {
        return args.map((arg, index) => index > 0 ? -Number(arg) : Number(arg))
                   .reduce((a, b) => a + b, 0);
    }

    Set(args, value) {
        return false;
    }

    static Register(ATMFEngine) {
        ATMFEngine.extensions.Register('sub', new MathSub());
    }
}

class MathMultiply {

    constructor() {}

    Get(args) {
        return args.reduce((a, b, index) => index === 0 ? Number(b) : a * Number(b), 1);
    }

    Set(args, value) {
        return false;
    }

    static Register(ATMFEngine) {
        ATMFEngine.extensions.Register('multiply', new MathMultiply());
    }
}

class MathDivide {

    constructor() {}

    Get(args) {
        return args.reduce((a, b, index) => index === 0 ? Number(b) : a / Number(b), 0);
    }

    Set(args, value) {
        return false;
    }

    static Register(ATMFEngine) {
        ATMFEngine.extensions.Register('divide', new MathDivide());
    }
}

class MathOperations {
    static Register(ATMFEngine) {
        MathSum.Register(ATMFEngine);
        MathSub.Register(ATMFEngine);
        MathMultiply.Register(ATMFEngine);
        MathDivide.Register(ATMFEngine);
    }
}

export {
    MathSum,
    MathSub,
    MathMultiply,
    MathDivide,
    MathOperations as default
};
