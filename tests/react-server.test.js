import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act, createElement as h, Suspense, useEffect } from 'react';
import { renderToString } from 'react-dom/server';
import { ATMF, ATMFEngine, ATMFProvider, Template, useATMF } from '../src/atmf/react/index.js';

const requests = [];
const files = {
    '/culture/en-US/page.json': { title: 'Title', hello: 'Hello, $0!', items: ['$0 items', '$0 item'] },
    '/culture/en-US/late.json': { title: 'Late' },
    '/culture/bg-BG/page.json': { title: 'Заглавие', hello: 'Здравей, $0!', items: ['$0 продукта', '$0 продукт'] },
    '/culture/bg-BG/late.json': { title: 'Късно' },
    '/templates/card.html': '<b>{$user.name}</b>'
};
globalThis.fetch = async url => {
    requests.push(url);
    const file = files[url];
    return new Response(typeof file == 'object' ? JSON.stringify(file) : file, { status: file ? 200 : 404 });
};

/* Every message in the console has to be expected */

const messages = [];
for (const level of ['warn', 'error'])
    console[level] = (...args) => messages.push(args.join(' '));

const expectMessages = (...patterns) => {
    const received = messages.splice(0);
    assert.equal(received.length, patterns.length, received.join('\n'));
    patterns.forEach((pattern, index) => assert.match(received[index], pattern));
};
afterEach(() => {
    requests.length = 0;
    expectMessages();
});

const nextTask = () => new Promise(resolve => setTimeout(resolve, 5));

/* A page with a part which is hydrated later, when its gate opens */

const gates = {};
const closeGate = (name = 'late') => {
    const promise = new Promise(resolve => {
        gates[name] = { open: () => { delete gates[name]; resolve(); } };
    });
    gates[name].promise = promise;
};
const openGate = (name = 'late') => act(async () => {
    gates[name].open();
    await nextTask();
});
const Gate = ({ name = 'late', children }) => {
    if (gates[name]) throw gates[name].promise;
    return children;
};

const Title = () => {
    const { __, culture } = useATMF();
    return h('h1', null, `${culture} ${__('@page.title')} ${__('@page.hello', __('$user.name'))}`);
};
const Late = () => {
    const { __, set, bind, ATMF } = useATMF();
    useEffect(() => {
        ATMF.vars.a = 1;
        set('$b', 2);
        bind('$c').onChange(3);
    }, []);
    return h('p', null, `${__('@late.title')} ${__('$user.name')}`);
};
const latePart = h(Suspense, { fallback: 'wait' }, h(Gate, null, h(Late)));
const page = (props, ...content) => h(ATMFProvider, props, h('main', null, ...(content.length > 0 ? content : [
    h(Title),
    h(Template, { name: 'card', fallback: '...' }),
    latePart
])));
const data = () => ({
    vars: { user: { name: 'Ann' } },
    translations: { page: files['/culture/en-US/page.json'], late: files['/culture/en-US/late.json'] },
    templates: { card: files['/templates/card.html'] }
});

describe('Server', () => {
    test('uses the data of the provider', () => {
        assert.equal(renderToString(page(data())),
            '<main><h1>en-US Title Hello, Ann!</h1><div><b>Ann</b></div><!--$--><p>Late Ann</p><!--/$--></main>');
    });

    test('the values are escaped', () => {
        const props = { ...data(), vars: { user: { name: '</script><img>{$x}' } } };
        assert.match(renderToString(page(props)), /<b>&lt;\/script&gt;&lt;img&gt;\{\$x\}<\/b>/);
    });

    test('leaves the files it does not have to the browser', () => {
        assert.equal(renderToString(page({ vars: data().vars })),
            '<main><h1>en-US  </h1><div>...</div><!--$--><p> Ann</p><!--/$--></main>');
        assert.deepEqual(requests, []);
        expectMessages(/@page \(en-US\) is not loaded\. On the server pass it to <ATMFProvider>/, /#template card is not loaded/, /@late \(en-US\) is not loaded/);
    });

    test('files can be loaded before the page is rendered', async () => {
        const engine = new ATMFEngine({ culture: 'bg-BG', vars: data().vars });
        engine.SetCultureDiscoveryPath('https://example.com/culture');
        engine.SetTemplateDiscoveryPath('https://example.com/templates');
        for (const file in files) files['https://example.com' + file] = files[file];
        await engine.Preload('@page', '@late', '#template card');
        assert.equal(renderToString(page({ engine })),
            '<main><h1>bg-BG Заглавие Здравей, Ann!</h1><div><b>Ann</b></div><!--$--><p>Късно Ann</p><!--/$--></main>');
    });

    test('the fallback culture is only for what is missing', async () => {
        const Page = () => {
            const { __, loading } = useATMF('@page');
            return h('p', null, [loading, __('@page.title'), __('@page.new'), __('@page.hello', 'Ann')].join('|'), h(Template, { markup: '{@page.title}' }));
        };
        const props = { culture: 'bg-BG', fallbackCulture: 'en-US', translations: { page: files['/culture/bg-BG/page.json'] } };
        assert.equal(renderToString(page(props, h(Page))), '<main><p>false|Заглавие||Здравей, Ann!<span>Заглавие</span></p></main>');
        expectMessages(/@page \(en-US\) is not loaded\. On the server pass it/);

        // E.g. for an e-mail. There's no bg-BG/shop.json.
        const engine = new ATMFEngine({ culture: 'bg-BG', fallbackCulture: 'en-US' });
        engine.DiscoverCulture = (culture, namespace) => ({ 'bg-BGpage': { title: 'Заглавие' }, 'en-USpage': { title: 'Title', more: 'More' }, 'en-USshop': { title: 'Shop' } })[culture + namespace];
        await engine.Preload('@page', '@shop');
        assert.equal(engine.Rend('{@page.title} {@page.more} {@shop.title}'), 'Заглавие More Shop');
        expectMessages(/@shop \(bg-BG\) is not loaded/);
    });

    test('default values', async () => {
        const markup = '{@page.title ?? "Default"}|{@page.other ?? "Default"}|{@shop.title ?? "Default"}|{$nothing ?? "Default"}';
        const props = { translations: { page: files['/culture/en-US/page.json'] } };

        // Another file may be loaded in the browser
        assert.equal(renderToString(page(props, h(Template, { markup, fallback: '...' }))), '<main><span>...</span></main>');
        expectMessages(/@shop \(en-US\) is not loaded/);

        // E.g. for an e-mail. There's no browser after it.
        const engine = new ATMFEngine(props);
        await engine.Preload('@shop');
        assert.equal(engine.Rend(markup), 'Title|Default|Default|Default');
        assert.equal(engine.__('@shop.title') ?? 'Default', 'Default');
        expectMessages(/@shop \(en-US\) is not loaded/);
    });

    test('the texts can be edited in the memory of the server', () => {
        const Items = () => h('p', null, useATMF().__('@page.items', 5));
        const translations = { page: { items: ['$0 items', '$0 item'] } };
        const read = () => renderToString(page({ translations }, h(Items)));
        assert.equal(read(), '<main><p>5 items</p></main>');
        translations.page.items[0] = '$0 products';
        assert.equal(read(), '<main><p>5 products</p></main>');
    });

    test('the visitors never share an instance', () => {
        ATMF.vars.user = { name: 'Ann' };
        assert.throws(() => renderToString(h(Title)), /The app must be inside <ATMFProvider>/);
        assert.throws(() => renderToString(h(Template, { markup: 'x' })), /The app must be inside <ATMFProvider>/);
        assert.match(renderToString(page({ ...data(), vars: {} })), /<p>Late null<\/p>/);
    });
});

describe('Browser', () => {
    const html = renderToString(page(data()));
    const emptyHTML = renderToString(page({ vars: data().vars }));
    messages.length = 0;

    const renderOnServer = async element => {
        const { window } = globalThis;
        delete globalThis.window;
        const html = renderToString(element);
        await nextTask();
        if (window) globalThis.window = window;
        messages.length = 0;
        return html;
    };

    let hydrateRoot;
    const hydrate = async (html, element) => {
        if (!hydrateRoot) {
            const { window } = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
            Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
            ({ hydrateRoot } = await import('react-dom/client'));
        }

        const container = document.body.appendChild(document.createElement('div'));
        container.innerHTML = html;
        await act(async () => {
            hydrateRoot(container, element, { onRecoverableError: error => messages.push(error.message) });
            await nextTask();
        });
        return container;
    };

    test('continues from the page of the server', async () => {
        const engine = new ATMFEngine(data());
        const container = await hydrate(html, page({ engine }));
        assert.equal(container.textContent, 'en-US Title Hello, Ann!AnnLate Ann');
        assert.deepEqual(requests, []);
        await act(() => engine.Set('$user.name', 'Bob'));
        assert.equal(container.textContent, 'en-US Title Hello, Bob!BobLate Bob');
    });

    test('loads the files which the server did not have', async () => {
        const container = await hydrate(emptyHTML, page({ vars: data().vars }));
        assert.equal(container.textContent, 'en-US Title Hello, Ann!AnnLate Ann');
        assert.deepEqual(requests.sort(), ['/culture/en-US/late.json', '/culture/en-US/page.json', '/templates/card.html']);
    });

    for (const [name, serverHTML, options] of [['with', html, data()], ['without', emptyHTML, { vars: data().vars }]])
        test(`a part of the page can be hydrated after changes, ${name} the data`, async () => {
            closeGate();
            const engine = new ATMFEngine(options);
            const container = await hydrate(serverHTML, page({ engine }));
            const late = container.querySelector('p');
            const text = late.textContent;
            await act(async () => {
                engine.Set('$user.name', 'Bob');
                await engine.SetCulture('bg-BG');
            });
            assert.equal(container.querySelector('h1').textContent, 'bg-BG Заглавие Здравей, Bob!');
            assert.equal(late.textContent, text, 'it is not hydrated yet');

            await openGate();
            assert.equal(container.querySelector('p'), late, 'the same element');
            assert.equal(late.textContent, 'Късно Bob');
            assert.deepEqual({ ...engine.vars }, { user: { name: 'Bob' }, a: 1, b: 2, c: 3 }, 'nothing written in effects is lost');
        });

    // E.g. from an object with all translations, or with require(), which throws an error for the missing ones
    const missing = { 'nothing for the missing ones': () => undefined, 'an error for the missing ones': () => { throw new Error('Cannot find module'); } };
    const createWithFiles = (options, getMissing) => {
        const engine = new ATMFEngine(options);
        engine.DiscoverCulture = (culture, namespace) => files[`/culture/${culture}/${namespace}.json`] ?? getMissing();
        engine.DiscoverTemplate = name => files[`/templates/${name}.html`] ?? getMissing();
        return engine;
    };
    for (const [name, getMissing] of Object.entries(missing)) {
        test(`files which are loaded at once on both sides, ${name}`, async () => {
            const Texts = () => {
                const { __ } = useATMF();
                return h('p', null, `${__('@page.title')} ${__('@late.title')} ${__('@nofile.title') ?? 'Default'}`);
            };
            const create = () => page({ engine: createWithFiles(data(), getMissing) },
                h(Title), h(Texts), h(Texts), h(Template, { name: 'card' }), h(Template, { name: 'nofile', fallback: '...' }));
            const html = await renderOnServer(create());
            const container = await hydrate(html, create());
            assert.equal(container.textContent, 'en-US Title Hello, Ann!Title Late DefaultTitle Late DefaultAnn');
            expectMessages(/@nofile \(en-US\) is not loaded/, /#template nofile is not loaded/);
        });

        test(`the fallback culture is used at once on both sides, ${name}`, async () => {
            const create = () => page({ engine: createWithFiles({ culture: 'de-DE', fallbackCulture: 'en-US', vars: data().vars }, getMissing) }, h(Title), h(Template, { markup: '{@late.title}' }), h('input'));
            const html = await renderOnServer(create());
            const container = await hydrate(html, create());
            assert.equal(container.textContent, 'de-DE Title Hello, Ann!Late');
            expectMessages(/@page \(de-DE\) is not loaded/, /@late \(de-DE\) is not loaded/);
        });

        test(`a part with such files can be hydrated after a change, ${name}`, async () => {
            const Text = () => h('p', null, useATMF().__('@nofile.title') ?? 'Default');
            const create = engine => page({ engine }, h(Suspense, null, h(Gate, null, h(Late), h(Template, { name: 'card' }), h(Text))));
            const html = await renderOnServer(create(createWithFiles({ vars: data().vars }, getMissing)));
            closeGate();
            const engine = createWithFiles({ vars: data().vars }, getMissing);
            const container = await hydrate(html, create(engine));
            const elements = [...container.querySelectorAll('p, div')];
            assert.equal(container.textContent, 'Late AnnAnn');
            await act(() => engine.Set('$other', 1));
            await openGate();
            assert.ok(elements.every(element => container.contains(element)), 'the same elements');
            assert.equal(container.textContent, 'Late AnnAnnDefault');
            expectMessages(/@nofile \(en-US\) is not loaded/);
        });
    }

    test('names which are not valid give the same page on both sides', async () => {
        const Text = () => h('p', null, useATMF().__('@https:page.title') ?? 'Default');
        const create = () => page({}, h(Text), h(Template, { name: '../card', fallback: '...' }));
        const html = await renderOnServer(create());
        const container = await hydrate(html, create());
        assert.equal(container.textContent, 'Default');
        assert.deepEqual(requests, []);
        expectMessages(/@https:page \(en-US\) is not loaded\. The name is not valid/, /#template \.\.\/card is not loaded\. The name is not valid/);
    });

    test('the waiting parts of a component stay when it is hydrated after a change', async () => {
        let readName;
        const Product = () => {
            const { __, loading } = useATMF('@page');
            useEffect(() => { readName = () => __('$user.name'); }, []);
            return h('section', null, `${loading} ${__('@page.title')} ${__('@page.items', 5)}`, h(Suspense, { fallback: 'Loading...' }, h(Gate, { name: 'reviews' }, h('input'))));
        };
        const content = h(Suspense, null, h(Gate, null, h(Product)));
        const html = await renderOnServer(page(data(), content));
        closeGate();
        closeGate('reviews');
        const { page: texts } = data().translations;
        const engine = new ATMFEngine({ ...data(), translations: { page: texts } });
        const container = await hydrate(html, page({ engine }, content));
        const input = container.querySelector('input');
        input.value = 'Great tea';
        await act(() => engine.Set('$other', 1));
        await act(() => engine.Preload('@late')); // Another file

        for (const name of ['late', 'reviews']) {
            await openGate(name);
            assert.equal(container.querySelector('input'), input, 'the same element');
            assert.equal(container.textContent, 'false Title 5 items');
        }
        assert.equal(input.value, 'Great tea');

        // The functions which are kept by an effect read the current values
        await act(() => engine.Set('$user.name', 'Bob'));
        assert.equal(readName(), 'Bob');
    });

    const SetFallback = () => {
        const { ATMF } = useATMF();
        useEffect(() => ATMF.SetFallbackCulture('en-US'), [ATMF]);
    };
    for (const [name, getMissing] of Object.entries(missing))
        test(`a part can be hydrated after a fallback culture is set, ${name}`, async () => {
            const Text = () => h('p', null, useATMF().__('@late.title') ?? 'Default');
            const create = () => page({ engine: createWithFiles({ culture: 'de-DE' }, getMissing) }, h(SetFallback), h(Suspense, null, h(Gate, null, h(Text))));
            const html = await renderOnServer(create());
            closeGate();
            const container = await hydrate(html, create());
            const text = container.querySelector('p');
            await openGate();
            assert.equal(container.querySelector('p'), text, 'the same element');
            assert.equal(text.textContent, 'Late');
            expectMessages(/@late \(de-DE\) is not loaded/);
        });

    test('a part of the page can be hydrated after a fallback culture is set', async () => {
        const Texts = () => {
            const { __, loading } = useATMF('@page');
            return h('p', null, `${loading} ${__('@page.title')} ${__('@page.new') ?? 'Default'}`);
        };
        const create = () => page({ culture: 'bg-BG', translations: { page: files['/culture/bg-BG/page.json'] } }, h(SetFallback), h(Suspense, null, h(Gate, null, h(Texts))));
        const html = await renderOnServer(create());
        closeGate();
        const container = await hydrate(html, create());
        const text = container.querySelector('p');
        await openGate();
        assert.equal(container.querySelector('p'), text, 'the same element');
        assert.equal(text.textContent, 'false Заглавие Default');
        expectMessages(/@page\.new is not translated/);
    });

    test('texts which are read with the instance are followed after the hydration', async () => {
        const Text = () => {
            const { ATMF } = useATMF('@page');
            return h('p', null, ATMF.__('@page.title') ?? 'Default');
        };
        const create = () => page({ culture: 'bg-BG', translations: { page: {} } }, h(SetFallback), h(Text));
        const html = await renderOnServer(create());
        assert.match(html, /Default/);
        const container = await hydrate(html, create());
        assert.equal(container.textContent, 'Title');
        expectMessages(/@page\.title is not translated/);
    });

    test('default values are left to the browser, also when they are read with the instance', async () => {
        const Text = () => {
            const { ATMF, __ } = useATMF('@page');
            return h('p', null, [__('@page.title'), ATMF.__('@page.title'), ATMF.Rend('{@page.title ?? "Default"}')].map(text => `[${text ?? 'Default'}]`).join(''));
        };
        const html = await renderOnServer(page({}, h(Text)));
        assert.equal(html, '<main><p>[][][]</p></main>');
        const container = await hydrate(html, page({}, h(Text)));
        assert.equal(container.textContent, '[Title][Title][Title]');
    });

    test('conditions are left to the browser too', async () => {
        const Text = () => h('p', null, useATMF().__('@page.state'));
        const create = () => page({ translations: { page: { state: '{#if @late.title == "Late"}late{#else}in time{#end}' } } }, h(Text));
        const html = await renderOnServer(create());
        assert.equal(html, '<main><p></p></main>');
        const container = await hydrate(html, create());
        assert.equal(container.textContent, 'late');
    });

    test('all parts of the page can be hydrated after a change', async () => {
        const html = renderToString(page(data(), latePart));
        const engine = new ATMFEngine(data());
        closeGate();
        const container = await hydrate(html, page({ engine }, latePart));
        await act(() => engine.Set('$user.name', 'Bob'));
        assert.equal(container.textContent, 'Late Ann');

        await openGate();
        assert.equal(container.textContent, 'Late Bob');
    });
});
