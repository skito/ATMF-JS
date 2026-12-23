class ATMFExtensions {

    static #extensions = Object.create(null);

    static Register(name, handler) {
        if (name.trim() == '') {
            console.error('ATMF extension handler must have a name!');
            return;
        }

        // A function is enough for the extensions without settings
        if (typeof handler == 'function')
            handler = { Get: handler, Set: () => false };

        if (typeof handler == 'object' &&
            typeof handler.Set == 'function' &&
            typeof handler.Get == 'function') {
            ATMFExtensions.#extensions[name.trim()] = handler;
        }
        else {
            console.error('ATMF extension handler must inherit the Extension interface!');
            return;
        }
    }

    static GetAll() {
        return ATMFExtensions.#extensions;
    }

    static GetByName(name) {

        if (typeof ATMFExtensions.#extensions[name] == 'object')
            return ATMFExtensions.#extensions[name];
        else return null;
    }

    
    static ProcessTag(sender, tagName, args) {

        var extname = tagName.substr(1);
        var handler = sender.GetExtension(extname);
        if (handler == null) return '';

        sender._TrackUsage(tagName);
        return handler.Get(ATMFExtensions.PrepareArgs(sender, args), sender);
    }

    static SetTag(sender, tagName, args, value) {
        var extname = tagName.substr(1);
        var handler = sender.GetExtension(extname);
        if (handler == null) return false;

        return handler.Set(ATMFExtensions.PrepareArgs(sender, args), value, sender);
    }

    // The extensions work with the final text, e.g. {/upper {@page.title}} where the title has other tags.
    // A variable or a translation without a value is an empty text for them.
    static PrepareArgs(sender, args) {
        return args.map(arg => typeof arg == 'string' ? sender._ParseNestedMarkup(arg) : arg ?? '');
    }

}

export { ATMFExtensions as default };