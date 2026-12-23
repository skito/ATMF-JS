'use client';
import { createContext, createElement, forwardRef, memo, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import ATMFEngine from './engine.js'

const ATMF = new ATMFEngine();
const ATMFContext = createContext(null);

function ATMFProvider({ engine, children, ...options }) {
    const { culture, translations } = options;
    const [ownEngine] = useState(() => engine ?? new ATMFEngine(options));
    const currentEngine = engine ?? ownEngine;
    currentEngine._GetInitial(); // Before anything has changed

    // The server may send another culture later
    const lastCulture = useRef(culture);
    useEffect(() => {
        if (lastCulture.current == culture) return;
        lastCulture.current = culture;
        ownEngine._SetTranslations(culture, translations);
        ownEngine.SetCulture(culture);
    }, [ownEngine, culture, translations]);

    return createElement(ATMFContext.Provider, { value: currentEngine }, children);
}

function useATMF(...files) {
    const engine = useContext(ATMFContext) ?? GetDefaultEngine();
    const store = useMemo(() => CreateStore(engine, files), [engine, files.join()]);
    return useSyncExternalStore(store.Subscribe, store.GetView, store.GetServerView);
}

function GetDefaultEngine() {
    if (typeof window == 'undefined')
        throw new Error('ATMF Error: The app must be inside <ATMFProvider>. On a server every visitor needs an instance of their own.');

    return ATMF;
}

// The view is everything a component gets from useATMF(). It's replaced only when something read by the component
// has changed. This is how React (and its compiler) knows when to call the functions again.
function CreateStore(engine, files) {
    const { Set: set, SetCulture: setCulture } = engine;
    var usage, view, version;
    var source = engine; // While the component is hydrated it's the initial state

    // The same handler every time, so memoized inputs are not rendered without a reason.
    // Only the ones from the last two views are kept, because the rows of a list come and go.
    var handlers = new Map(), oldHandlers = new Map();
    const getHandler = (name, option) => {
        if (!handlers.has(name)) handlers.set(name, new Map());
        const options = handlers.get(name);
        if (!options.has(option)) {
            const oldHandler = oldHandlers.get(name)?.get(option);
            options.set(option, oldHandler ?? (event => HandleChange(event, name, option, set)));
        }
        return options.get(option);
    };

    const createView = (usage, isHydrated) => {
        const follow = callback => (...args) => source._Follow(usage, () => callback(...args));
        const names = files.map(key => engine._GetFile(key)).filter(Boolean);
        const followFiles = follow(() => names.forEach(file => source._TrackUsage(file)));
        const isLoading = follow(() => names.filter(file => {
            source._Load(file);
            return source._IsLoading(file);
        }).length > 0)();

        // The texts are followed when they are read, and the files because of the texts which are read directly with the instance.
        // A hydrated view follows only what it really needs. It must stay, e.g. when the fallback culture is loaded a moment later.
        if (!isHydrated || isLoading) followFiles();

        return {
            get ATMF() {
                followFiles();
                return engine;
            },
            __: follow((...args) => source.__(...args)),
            set: set,
            bind: follow((name, option) => Bind(source.__(name), name, option, getHandler)),
            culture: source.GetCulture(),
            setCulture: setCulture,
            get loading() {
                if (files.length == 0) engine._Report('warn', '"loading" is only about the files in the brackets of useATMF(), e.g. useATMF(\'@page\')');
                return isLoading;
            },
            _RendContent: follow(content => source._RendContent(content))
        };
    };
    const GetView = isHydrated => {
        // Checked only once after every change, because a getter may return a new list every time
        const hasChanged = view == null || version != engine._version && engine._HasChanged(usage);
        version = engine._version;
        if (hasChanged) {
            [oldHandlers, handlers] = [handlers, new Map()];
            source = engine;
            view = createView(usage = new Map(), isHydrated);
        }
        return view;
    };

    return {
        Subscribe: listener => {
            source = engine; // The component is on the page, so its functions read the current values
            return engine.Subscribe(listener);
        },
        GetView: GetView,
        GetServerView: () => {
            // Only a provider can be hydrated. Without it this is renderToString() in the browser, e.g. for the popup of a map.
            const initial = engine._initial;
            if (typeof window == 'undefined' || !initial) return GetView();
            if (initial._version == engine._version) return GetView(true);

            // This view stays after the hydration, unless something in it has changed. Otherwise React would
            // throw away the parts of the component which are still waiting, e.g. in another <Suspense>.
            if (source == engine) {
                source = initial;
                version = initial._version;
                view = createView(usage = new Map(), true);
            }
            return view;
        }
    };
}

function Bind(value, name, option, getHandler) {
    const props = { name: name.substr(1), onChange: getHandler(name, option) };
    if (typeof option != 'undefined')
        return { ...props, value: option, checked: Array.isArray(value) ? value.includes(option) : value === option };

    if (typeof value == 'boolean') return { ...props, checked: value };
    if (value === null || typeof value == 'undefined') return { ...props, value: '', checked: false };

    // Checkboxes may have a number instead, e.g. when the data comes from PHP
    return ['0', '1'].includes(String(value)) ? { ...props, value: value, checked: value == 1 } : { ...props, value: value };
}

function HandleChange(event, name, option, set) {
    const input = typeof event?.target == 'object' ? event.target : null;
    const write = value => set(name, typeof value == 'function' ? value : () => value); // The same value is not a change
    if (typeof option == 'undefined') write(input ? ReadInput(input) : event);
    else if (input?.type == 'checkbox') set(name, current => {
        const others = (Array.isArray(current) ? current : []).filter(item => item !== option);
        return input.checked ? [...others, option] : others;
    });
    else write(option);
}

function ReadInput(input) {
    switch (input.type) {
        case 'checkbox': return input.checked;
        case 'number':
        case 'range': return input.value === '' ? null : Number(input.value);
        case 'select-multiple': return Array.from(input.selectedOptions, option => option.value);
        default: return input.value;
    }
}

const Template = memo(forwardRef(function Template({ name, label, markup, vars, as = name != null ? 'div' : 'span', fallback = null, ...props }, ref) {
    const { _RendContent } = useATMF();
    const html = _RendContent({ name, label, markup, vars });

    // While something is loading the previous content stays on the screen
    const previous = useRef(null);
    const visible = html ?? previous.current;
    useEffect(() => { previous.current = visible; });

    // React writes the same HTML again when the object is different
    const content = useMemo(() => ({ __html: visible }), [visible]);

    return visible !== null
        ? createElement(as, { ...props, ref: ref, dangerouslySetInnerHTML: content })
        : createElement(as, { ...props, ref: ref }, fallback);
}), HasSameProps);

// The local variables are usually a new object with the same values
function HasSameProps(previous, next) {
    const isSame = (a, b, compare) => Object.keys({ ...a, ...b }).every(key => key in (a ?? {}) == key in (b ?? {}) && compare(a?.[key], b?.[key], key));
    return isSame(previous, next, (a, b, key) => Object.is(a, b) || key == 'vars' && isSame(a, b, Object.is));
}

export { ATMF, ATMFProvider, useATMF, Template };
