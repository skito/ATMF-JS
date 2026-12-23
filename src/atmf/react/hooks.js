'use client';
import { createContext, createElement, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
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

    // While you are working on the app, the files are new after every change in them
    const { culture: cultureFiles, templates: templateFiles } = options.files ?? {};
    const lastFiles = useRef([cultureFiles, templateFiles]);
    useEffect(() => {
        if (lastFiles.current[0] == cultureFiles && lastFiles.current[1] == templateFiles) return;
        lastFiles.current = [cultureFiles, templateFiles];
        ownEngine.SetFiles({ culture: cultureFiles, templates: templateFiles });
    }, [ownEngine, cultureFiles, templateFiles]);

    return createElement(ATMFContext.Provider, { value: currentEngine }, children);
}

function useEngine() {
    return useContext(ATMFContext) ?? GetDefaultEngine();
}

// The inputs are different in the browser and in React Native, so both of them have their own bind()
function useView(files, inputs) {
    const engine = useEngine();
    const store = useMemo(() => CreateStore(engine, files, inputs), [engine, files.join(), inputs]);
    return useSyncExternalStore(store.Subscribe, store.GetView, store.GetServerView);
}

function GetDefaultEngine() {
    if (typeof window == 'undefined')
        throw new Error('ATMF Error: The app must be inside <ATMFProvider>. On a server every visitor needs an instance of their own.');

    return ATMF;
}

// The view is everything a component gets from useATMF(). It's replaced only when something read by the component
// has changed. This is how React (and its compiler) knows when to call the functions again.
function CreateStore(engine, files, inputs) {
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
            options.set(option, oldHandler ?? (event => inputs.HandleChange(event, name, option, set)));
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
            bind: follow((name, option) => inputs.Bind(source.__(name), name, option, getHandler)),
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

// The finished HTML of a template. While something is loading the previous content stays on the screen.
function useContent({ name, label, markup, vars }) {
    const html = useView([])._RendContent({ name, label, markup, vars });
    const previous = useRef(null);
    const visible = html ?? previous.current;
    useEffect(() => { previous.current = visible; });
    return visible;
}

// Some properties are usually written inside the brackets, so they are new objects with the same values.
// The depth says how many levels of them are compared, e.g. { vars: 1 }.
const CreateComparison = depths => {
    const isSame = (a, b, depth) => Object.is(a, b) || depth > 0 && a !== null && b !== null && typeof a == 'object' && typeof b == 'object'
        && Object.keys({ ...a, ...b }).every(key => key in a == key in b && isSame(a[key], b[key], depth - 1));

    return (previous, next) => Object.keys({ ...previous, ...next })
        .every(key => key in previous == key in next && isSame(previous[key], next[key], depths[key] ?? 0));
};

export { ATMF, ATMFProvider, useEngine, useView, useContent, CreateComparison };
