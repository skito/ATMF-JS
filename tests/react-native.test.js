import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import { JSDOM } from 'jsdom';

// React Native itself works only on a device. These are the same components for the browser, which Expo uses too.
registerHooks({ resolve: (name, context, next) => next(name == 'react-native' ? 'react-native-web' : name, context) });

const { window } = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
Object.assign(globalThis, { window, document: window.document, Element: window.Element, HTMLElement: window.HTMLElement, ShadowRoot: window.ShadowRoot, IS_REACT_ACT_ENVIRONMENT: true });
globalThis.ResizeObserver = window.ResizeObserver = class { observe() { } unobserve() { } disconnect() { } };

const { act, createElement: h, StrictMode } = await import('react');
const { createRoot } = await import('react-dom/client');
const { Linking, Platform, Switch, Text, TextInput, View } = await import('react-native');
const { ATMFEngine, ATMFProvider, Template, trustedHTML, useATMF } = await import('../src/atmf/react-native/index.js');
const { ParseHTML } = await import('../src/atmf/react-native/html.js');
const { ATMF: webATMF } = await import('../src/atmf/react/index.js');
const { ATMF } = await import('../src/atmf/react-native/index.js');

const roots = [];
const render = async (element, options) => {
    const engine = options instanceof ATMFEngine ? options : new ATMFEngine(options);
    const container = document.body.appendChild(document.createElement('main'));
    const root = createRoot(container);
    roots.push(root);
    await act(() => root.render(h(StrictMode, null, h(ATMFProvider, { engine }, element))));
    return { engine, container, find: selector => container.querySelector(selector) };
};
const type = (input, value) => act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
});
const click = element => act(() => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })));

// Only the texts and the structure, e.g. [View [Text One [Text two]]]. The styles are after the name.
const read = (element, styles = []) => {
    if (element.nodeType == 3) return element.data;
    const name = element.tagName == 'IMG' ? 'Image' : getComputedStyle(element).display == 'flex' ? 'View' : 'Text';
    const style = styles.map(style => element.style[style]).filter(Boolean).map(value => ' ' + value).join('');
    return `[${name}${style} ${[...element.childNodes].map(node => read(node, styles)).join('')}]`;
};
const { getComputedStyle } = window;

/* Every message in the console has to be expected */

const messages = [];
for (const level of ['warn', 'error'])
    console[level] = (...args) => messages.push(args.join(' '));

const expectMessages = (...patterns) => {
    const received = messages.splice(0);
    assert.equal(received.length, patterns.length, received.join('\n'));
    patterns.forEach((pattern, index) => assert.match(received[index], pattern));
};

afterEach(async () => {
    await act(() => roots.splice(0).forEach(root => root.unmount()));
    expectMessages();
});

// The parts which are different on a device
const onDevice = async callback => {
    const { OS } = Platform;
    const { openURL } = Linking;
    const opened = [];
    Platform.OS = 'ios';
    Linking.openURL = async url => { opened.push(url); };
    try { await callback(opened); }
    finally {
        Platform.OS = OS;
        Linking.openURL = openURL;
    }
};

describe('Inputs', () => {
    let bound;
    const Field = ({ as = TextInput, name, option }) => h(as, bound = useATMF().bind(name, option));

    test('<TextInput>', async () => {
        const { engine, find } = await render(h(Field, { name: '$user.name' }), { vars: { user: { name: 'Ann' } } });
        assert.equal(find('input').value, 'Ann');
        await type(find('input'), 'Bob "B" {$x}');
        assert.equal(engine.__('$user.name'), 'Bob "B" {$x}');
        await act(() => engine.Set('$user.name', 'Eve'));
        assert.equal(find('input').value, 'Eve');
    });

    test('<TextInput> always gets a text, because it shows nothing for a number', async () => {
        const { engine, find } = await render(h(Field, { name: '$age' }));
        assert.equal(bound.value, '');
        await act(() => engine.Set('$age', 30));
        assert.equal(bound.value, '30');
        await type(find('input'), '31.');
        assert.equal(engine.__('$age'), '31.');
        assert.equal(engine.Rend('{#if $age > 30}Yes{#end}'), 'Yes');
    });

    test('<Switch>', async () => {
        const { engine, find } = await render(h(Field, { as: Switch, name: '$isMember' }));
        assert.equal(find('input').checked, false);
        await click(find('input'));
        assert.equal(engine.__('$isMember'), true);
        await act(() => engine.Set('$isMember', false));
        assert.equal(find('input').checked, false);
    });

    test('several switches for a list', async () => {
        const { engine, find } = await render(h(Field, { as: Switch, name: '$colors', option: 'red' }), { vars: { colors: ['blue'] } });
        assert.equal(find('input').checked, false);
        await click(find('input'));
        assert.deepEqual(engine.__('$colors'), ['blue', 'red']);
        assert.equal(find('input').checked, true);
        await click(find('input'));
        assert.deepEqual(engine.__('$colors'), ['blue']);
    });

    test('one of several', async () => {
        const { engine } = await render(h(Field, { as: Switch, name: '$plan', option: 'free' }), { vars: { plan: 'paid' } });
        assert.equal(bound.value, false);
        await act(() => bound.onValueChange(true));
        assert.equal(engine.__('$plan'), 'free');
        await act(() => bound.onValueChange(false));
        assert.equal(engine.__('$plan'), 'free', 'only another one can change it');
        assert.equal(bound.value, true);
    });

    test('functions are values too', async () => {
        const { engine } = await render(h(Field, { as: () => null, name: '$value' }));
        const value = () => 1;
        await act(() => bound.onValueChange(value));
        assert.equal(engine.__('$value'), value);
    });
});

describe('Templates', () => {
    const show = async (markup, props = {}, options = {}) => (await render(h(Template, { markup, ...props }), options)).container;

    test('texts are a single <Text>, so they can be inside another one', async () => {
        const vars = { name: 'Ann & <b>Bob</b>' };
        const element = h(Text, null, 'Hi, ', h(Template, { markup: '<b>{$name}</b>!<br>\n  Bye', vars }));
        const { container } = await render(element);
        assert.equal(read(container.firstChild, ['font-weight']), '[Text Hi, [Text [Text bold Ann & <b>Bob</b>]!\nBye]]');
    });

    test('blocks are views with a <Text> inside', async () => {
        const container = await show('\n<div>\n  <h2>Title</h2> One <b>two</b>\n three <p>Four</p> </div>\n');
        assert.equal(read(container.firstChild), '[View [View [View [Text Title]][Text One [Text two] three][View [Text Four]]]]');
    });

    test('variables, conditions, translations and labels', async () => {
        const options = { translations: { page: { items: ['$0 items', 'One item'], terms: 'Read our <a href="/terms">terms</a>, $0' } }, vars: { count: 1 } };
        const templates = { cart: '<h1>{@page.items $count}</h1>{#label total}{#if $count > 1}<p>Total</p>{#elseif $count}<i>One</i>{#end}{#endlabel}' };
        const { engine, container } = await render(h(Template, { name: 'cart' }), { ...options, templates });
        assert.equal(read(container.firstChild), '[View [View [Text One item]][Text [Text One]]]');
        await act(() => engine.Set('$count', 2));
        assert.equal(read(container.firstChild), '[View [View [Text 2 items]][View [Text Total]]]');

        const label = await render(h(Template, { name: 'cart', label: 'total' }), { ...options, templates });
        assert.equal(read(label.container.firstChild), '[Text [Text One]]');
        const terms = await show('{@page.terms $name}', { vars: { name: '<Ann>' } }, options);
        assert.equal(read(terms.firstChild), '[Text Read our [Text terms], <Ann>]');
    });

    test('lists', async () => {
        const list = '<ul><li>One<li><b>Two</b><ol><li>A</li><li>B</li></ol></li></ul>';
        const container = await show(list);
        const nested = '[View [View [Text 1.][View [Text A]]][View [Text 2.][View [Text B]]]]';
        assert.equal(read(container.firstChild), `[View [View [View [Text •][View [Text One]]][View [Text •][View [Text [Text Two]]${nested}]]]]`);
        assert.equal(container.querySelectorAll('ul > li, ol > li').length, 4, 'they are lists for the screen readers');

        const numbers = await show('<ol start="3"><li><p>One<li><p>Two</ol>');
        assert.equal(read(numbers.firstChild), '[View [View [View [Text 3.][View [View [Text One]]]][View [Text 4.][View [View [Text Two]]]]]]');

        const plain = await show('<ul class="menu"><li>One</li></ul>', { styles: { '.menu': { listStyleType: 'none' } } });
        assert.equal(read(plain.firstChild), '[View [View [View [View [Text One]]]]]');
    });

    test('styles by tag and by class, the text styles are inherited', async () => {
        const styles = { p: { color: 'red', padding: 5 }, '.big': { fontSize: 20, color: 'blue' }, b: { fontWeight: '900' } };
        const container = await show('<p>One</p><p class="other big">Two <b class="big">three</b></p>', { style: { textAlign: 'center', margin: 1 }, styles });
        const get = (element, ...names) => names.map(name => getComputedStyle(element)[name]).join(' ');
        const [root, one, two] = [container.firstChild, ...container.firstChild.children];
        assert.equal(get(root, 'marginTop'), '1px');
        assert.equal(get(one, 'paddingTop'), '5px');
        assert.equal(get(one.firstChild, 'color', 'textAlign'), 'rgb(255, 0, 0) center');
        assert.equal(get(two.firstChild, 'color', 'fontSize', 'textAlign'), 'rgb(0, 0, 255) 20px center');
        assert.equal(get(two.querySelector('span'), 'fontWeight'), '900');
    });

    test('headings are headings for the screen readers', async () => {
        const container = await show('<h3>Title</h3>');
        assert.equal(container.querySelector('h3, [role=heading]').textContent, 'Title');
    });

    test('spaces', async () => {
        const lines = {
            ' a <b> b </b> c ': 'a b c', 'a<br> b <br/>c<br>': 'a\nb\nc', '<br>': ' ', 'a&nbsp; b&#8364;&#x41;&hellip;&unknown;&#0;': 'a\xA0 b€A…&unknown;&#0;',
            'a <!-- <b> --> b': 'a b', '1 < 2': '1 < 2', '<style>b > i { }</style>a<script>"<p>"</script>': 'a'
        };
        for (const markup in lines) assert.equal((await show(markup)).textContent, lines[markup], markup);
        const letters = '&eacute;&Eacute;&uuml;&szlig;&nbsp;&frac12;&deg;&yuml;&alpha;&Omega;&sigmaf;&lcub;&quot;';
        assert.equal((await show(letters)).textContent, 'éÉüß\xA0½°ÿαΩς{"');
        for (const markup of ['Hello <b>{#if $x}y{#end}</b> world', '<a name="top"></a> Hello world'])
            assert.equal((await show(markup)).textContent, 'Hello world', markup);
        const code = await show('<pre>\n a\n  <b>b</b>\n</pre>');
        assert.equal(code.textContent, ' a\n  b');
        assert.equal(read((await show('<p>One</p><br><p>Two</p>')).firstChild), '[View [View [Text One]][Text  ][View [Text Two]]]');
    });

    test('nothing to show', async () => {
        for (const markup of ['', ' ', '{#if $no}a{#end}', '<!-- a -->'])
            assert.equal((await show(markup)).textContent, '', markup);
    });

    test('images', async () => {
        const src = 'https://example.com/a.png?a=1&amp;b=2';
        const container = await show(`<div><img src="${src}" width="40" height="30" alt="Logo"></div>text <img src="${src}" class="icon">`, { styles: { '.icon': { width: 9, height: 9 } } });
        const [first, second] = container.querySelectorAll('[role=img], img, [aria-label=Logo]');
        assert.ok(first);
        assert.match(container.innerHTML, /https:\/\/example\.com\/a\.png\?a=1&amp;b=2/);
        await show(`<img src="${src}">`);
        expectMessages(/needs a width and a height/);
        await onDevice(async () => { assert.equal((await show('<img src="/a.png" width="1" height="1">')).textContent, ''); });
        expectMessages(/The image "\/a\.png" can't be found/);
    });

    test('links on a device', () => onDevice(async opened => {
        const markup = '<a href="https://example.com/?a=1&amp;b=2">One</a> <a href="/two">Two</a> <a href="{$link}">Three</a> <a>Four</a>';
        const container = await show(markup, { vars: { link: 'javascript:alert(1)' } });
        const [one, two, three, four] = [...container.querySelectorAll('a')];
        assert.equal(four, undefined, 'without an address it is only a text');
        container.addEventListener('click', event => event.preventDefault());
        for (const link of [one, two, three]) await click(link);
        assert.deepEqual(opened, ['https://example.com/?a=1&b=2']);
        expectMessages(/The link "\/two" can't be opened/, /"unsafe:javascript:alert\(1\)" can't be opened/);
    }));

    test('own links', async () => {
        const pressed = [];
        const markup = '<p><a href="/one">One</a></p><a href="/two"><p>Two</p></a>';
        const container = await show(markup, { onLink: href => pressed.push(href) });
        for (const link of container.querySelectorAll('a')) {
            const event = new window.MouseEvent('click', { bubbles: true, cancelable: true });
            await act(() => link.dispatchEvent(event));
            assert.equal(event.defaultPrevented, true, 'the browser stays on the same page');
        }
        assert.deepEqual(pressed, ['/one', '/two']);
    });

    test('own components', async () => {
        const Bold = ({ children }) => h(Text, null, '*', children, '*');
        const components = { price: ({ children, currency }) => h(View, null, h(Text, null, currency), children), b: Bold, input: () => h(TextInput) };
        const container = await show('Now <b>only</b> <price currency="$">{$price}</price><input name="a">', { components, vars: { price: 5 } });
        assert.equal(read(container.firstChild).replace(/\[Text \]$/, ''), '[View [Text Now [Text *only*]][View [Text $][Text 5]][Text ]]');
        assert.equal(container.querySelectorAll('input').length, 1);

        const logo = { logo: ({ id }) => h(Text, null, `[${id}]`) };
        assert.equal((await show('<p>Hi <logo id="1"/> there</p><logo id=2 /><h2>Title</h2><logo id="3"></logo>', { components: logo })).textContent, 'Hi[1]there[2]Title[3]');
        const names = await show('<constructor class="constructor">One</constructor> <tostring>two</tostring>', { components: {}, styles: {} });
        assert.equal(names.textContent, 'One two');
    });

    test('text properties and presses', async () => {
        for (const markup of ['Text', '<p>Text</p>']) {
            let count = 0;
            const container = await show(markup, { selectable: true, onPress: () => count++, testID: 'root' });
            const texts = [...container.querySelectorAll('*')].filter(element => element.firstChild?.nodeType == 3);
            assert.equal(texts[0].style.userSelect || getComputedStyle(texts[0]).userSelect, 'text', markup);
            assert.equal(container.firstChild.dataset.testid, 'root');
            await click(texts[0]);
            assert.equal(count, 1, markup);
        }
    });

    test('broken HTML is not slow', () => {
        const start = performance.now();
        for (const html of ['<a'.repeat(4000), '<' + 'a'.repeat(50000), 'if x <y and so on. '.repeat(4000), '<a "'.repeat(4000) + '>', '<!-- '.repeat(4000) + '>'])
            ParseHTML(html);
        assert.ok(performance.now() - start < 2000);
        assert.deepEqual(ParseHTML('a <b'), ['a <b']);
        assert.deepEqual(ParseHTML('a<!-- <b>c</b> d'), ['a']);
    });

    test('what can not be shown is reported', async () => {
        const container = await show('<p>One</p><video src="a"></video><select><option>1</option></select><p hidden>Two</p>');
        assert.equal(container.textContent, 'One');
        expectMessages(/<video> can't be shown/, /<select> can't be shown/);
    });

    test('values are never markup', async () => {
        const vars = { a: '<b>1</b> &amp; {$b} "', b: 'secret', html: trustedHTML('<b>1</b>') };
        assert.equal((await show('<p class="{$a}">{$a}</p>', { vars })).textContent, vars.a);
        assert.equal((await show('{$html}', { vars })).textContent, '1');
    });

    test('fallback', async () => {
        const engine = new ATMFEngine();
        let answer;
        engine.DiscoverTemplate = () => new Promise(resolve => { answer = resolve; });
        const { container } = await render(h(Template, { name: 'late', fallback: 'Loading...' }), engine);
        assert.equal(read(container.firstChild), '[Text Loading...]');
        await act(async () => answer('<p>Ready</p>'));
        assert.equal(read(container.firstChild), '[View [View [Text Ready]]]');
    });

    test('are rendered again only after a change', async () => {
        let count = 0;
        const Counter = () => { count++; return null; };
        const Page = () => h(View, null, h(Text, null, useATMF().__('$title')),
            h(Template, { markup: '<counter></counter>{$name}', vars: { a: 1 }, style: { margin: 1 }, styles: { p: { margin: 1 } }, components: { counter: Counter } }));
        const { engine, container } = await render(h(Page));
        const first = count;
        await act(() => engine.Set('$title', 'New'));
        assert.equal(count, first);
        await act(() => engine.Set('$name', 'Ann'));
        assert.equal(container.textContent, 'NewAnn');
        assert.ok(count > first);
    });
});

describe('Files', () => {
    // The same as require.context() of Metro
    const folder = files => Object.assign(path => files[path], { keys: () => Object.keys(files) });

    test('from the app', async () => {
        const files = {
            culture: folder({ './en-US/page.json': { title: 'Title' }, './bg-BG/page.json': { title: 'Заглавие' } }),
            templates: folder({ './title.html': '<h1>{@page.title}</h1>' })
        };
        const engine = new ATMFEngine({ files });
        const Title = () => h(Text, null, useATMF().__('@page.title'));
        const { container } = await render(h(View, null, h(Title), h(Template, { name: 'title' })), engine);
        assert.equal(container.textContent, 'TitleTitle', 'there is nothing to wait for');
        await act(() => engine.SetCulture('bg-BG'));
        assert.equal(container.textContent, 'ЗаглавиеЗаглавие');
        await act(() => engine.SetCulture('de-DE'));
        assert.equal(container.textContent, '');
        expectMessages(/@page \(de-DE\) is not loaded\. There is no such file/);
    });

    test('from the app, changed while you are working on it', async () => {
        const Title = () => h(Text, null, useATMF().__('@page.title'), useATMF().__('@own.text'), h(Template, { markup: '{#template title}' }), h(Template, { name: 'own' }));
        const getFiles = (title, template) => ({ culture: folder({ './en-US/page.json': { title } }), templates: folder(template ? { './title.html': template } : {}) });
        const engine = new ATMFEngine({ files: getFiles('One', '1'), translations: { own: { text: '-' } }, templates: { own: '+' } });
        const { container } = await render(h(Title), engine);
        assert.equal(container.textContent, 'One-1+');
        await act(() => engine.SetFiles(getFiles('Two', '2')));
        assert.equal(container.textContent, 'Two-2+', 'what is given by the app itself stays');
        await act(() => engine.SetFiles(getFiles('Three')));
        assert.equal(container.textContent, 'Three-+');
        expectMessages(/#template title is not loaded/);

        const root = createRoot(document.createElement('main'));
        roots.push(root);
        const show = files => act(() => root.render(h(ATMFProvider, { files, translations: { own: { text: '-' } }, templates: { own: '+' } }, h(View, { ref: view => { page = view ?? page; } }, h(Title)))));
        let page;
        await show(getFiles('One', '1'));
        assert.equal(page.textContent, 'One-1+');
        await show(getFiles('Two', '2'));
        assert.equal(page.textContent, 'Two-2+');
    });

    test('hints', async () => {
        const engine = new ATMFEngine();
        engine.SetFiles({ templates: folder({ './one.html': 5, './two.html': '/assets/two.8711da.html' }) }); // Without withATMF()
        await render(h(Template, { markup: '{#template one}{#template two}' }), engine);
        expectMessages(/add withATMF\(\) in metro\.config\.js/, /add withATMF\(\) in metro\.config\.js/);

        const navigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
        const { fetch } = globalThis;
        Object.defineProperty(globalThis, 'navigator', { value: { product: 'ReactNative' }, configurable: true });
        globalThis.fetch = async () => { throw new TypeError('Network request failed'); };
        try {
            await new ATMFEngine().Preload('@page');
            expectMessages(/Network request failed\. A mobile app needs the full address/);
            const other = new ATMFEngine();
            other.SetCultureDiscoveryPath('https://example.com/culture');
            await other.Preload('@page');
            expectMessages(/Network request failed$/);
        }
        finally {
            Object.defineProperty(globalThis, 'navigator', navigator);
            globalThis.fetch = fetch;
        }
    });

    test('from a server', async () => {
        const { fetch } = globalThis;
        globalThis.fetch = async url => ({ ok: true, status: 200, url: url, text: async () => url.endsWith('.json') ? '\uFEFF{ "title": "Title" }' : '\uFEFF<p>{@page.title}</p>' });
        try {
            const engine = new ATMFEngine();
            engine.SetCultureDiscoveryPath('https://example.com/culture');
            engine.SetTemplateDiscoveryPath('https://example.com/templates');
            await engine.Preload('@page', '#template page');
            const { container } = await render(h(Template, { name: 'page' }), engine);
            assert.equal(read(container.firstChild), '[View [View [Text Title]]]');
        }
        finally { globalThis.fetch = fetch; }
    });

    test('both React versions use the same instance', () => assert.equal(ATMF, webATMF));
});

describe('Metro', () => {
    const require = createRequire(import.meta.url);
    const upstream = require.resolve('./helpers/metro-transformer.cjs');

    test('templates are imported as a text', () => {
        const { withATMF } = require('../src/atmf/react-native/metro.cjs');
        const config = { projectRoot: '/app', resolver: { assetExts: ['png', 'html'], sourceExts: ['js'] }, transformer: { babelTransformerPath: upstream, other: 1 } };
        const result = withATMF(withATMF(config));
        assert.deepEqual(result.resolver, { assetExts: ['png'], sourceExts: ['js', 'html'] });
        assert.equal(result.transformer.other, 1);
        assert.equal(config.resolver.assetExts.length, 2, 'the config of the project is not changed');

        const { transform, getCacheKey } = require(result.transformer.babelTransformerPath);
        assert.equal(transform({ filename: 'a.html', src: '\uFEFF<p>"\n`${a}`</p>' }).src, 'module.exports = "<p>\\"\\n`${a}`</p>";');
        assert.equal(transform({ filename: 'a.js', src: 'a' }).src, 'a');
        assert.match(getCacheKey({ projectRoot: '/app' }), /^\w{40}$/);
        assert.notEqual(getCacheKey({ projectRoot: '/app' }), getCacheKey({ projectRoot: '/other' }));
        assert.throws(() => withATMF({ resolver: {} }), /needs the whole configuration/);
    });
});
