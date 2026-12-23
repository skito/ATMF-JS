import { test, describe, before, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const demos = new URL('../demos/common', import.meta.url).pathname;
const requests = [];

// Serves these and the demo files instead of a web server
const files = {
    '/templates/outer.html': '<b>{$name}</b>{#template inner}{#each $rows as $row}{#template row}{#end}',
    '/templates/inner.html': '({$name} {@shop.title})',
    '/templates/row.html': '<i>{$row}</i>',
    '/templates/home.html': 'Home',
    '/culture/en-US/shop.json': '{ "title": "Shop", "welcome": "Welcome, {@people.guest}" }',
    '/culture/en-US/people.json': '{ "guest": "guest" }',
    '/culture/bg-BG/shop.json': '{ "title": "Магазин" }',
    '/culture/en-US/broken.json': '<!doctype html><title>My app</title>'
};
const readFile = url => files[url.split('?')[0]] ?? (existsSync(demos + url) ? readFileSync(demos + url, 'utf8') : null);
const readJSON = content => { try { return JSON.parse(content); } catch { return null; } };
const delays = {}; // The files which arrive later
const statuses = {}; // 0 is a lost connection, 'abort' is a stopped request, e.g. with the Stop button
let isConnected = true;
const pageErrors = []; // The browser only reports the errors in the listeners

class XMLHttpRequest {
    #listeners = {};
    addEventListener(name, callback) { this.#listeners[name] = callback; }
    open(method, url) { this.url = url; }
    send() {
        requests.push(this.url);
        setTimeout(() => {
            const isLost = !isConnected || statuses[this.url] === 0;
            const content = readFile(this.url);
            this.status = statuses[this.url] ?? (content !== null ? 200 : 404);
            this.responseText = content ?? '<h1>404 Not Found</h1>';
            if (this.responseType == 'json') this.response = readJSON(content);
            try {
                this.#listeners[this.status == 'abort' ? 'abort' : isLost ? 'error' : 'load']();
            }
            catch (error) {
                pageErrors.push(error.message);
            }
        }, delays[this.url]);
    }
}

const wait = (time = 20) => new Promise(resolve => setTimeout(resolve, time));
const countRequests = url => requests.filter(request => request == url).length;

describe('Browser', () => {
    let window, document, warnings = [];

    // Puts the HTML in the page and waits for the files in it
    const show = async html => {
        document.querySelector('main').innerHTML = html;
        await wait();
        return document.querySelector('main');
    };
    const paragraphs = (...markups) => markups.map(markup => `<p data-atmf='${markup}'></p>`).join('');

    before(async () => {
        ({ window } = new JSDOM(`<title data-atmf="{$title}"></title><h1 data-atmf="{@page.books}"></h1><input data-atmf="{$name}"><main></main>
            <div data-atmf="{#template #inline}"><textarea><h2>{@shop.title}</h2><ul><li>1</li><li>2</li><li>3</li></ul></textarea></div>
            <p data-atmf="<b>{$title}</b><i>1</i><i>2</i>"></p><footer data-atmf="{$title}"></footer>`));
        ({ document } = window);
        window.XMLHttpRequest = XMLHttpRequest;
        Object.assign(globalThis, { window, document, XMLHttpRequest, MutationObserver: window.MutationObserver });
        console.warn = message => warnings.push(message);

        await import('../src/atmf/browser/browser.js');
        globalThis.ATMF = window.ATMF;
        window.ATMF.SetCultureDiscoveryPath('/culture');
        window.ATMF.SetTemplateDiscoveryPath('/templates');
        if (document.readyState != 'complete') await new Promise(resolve => window.addEventListener('load', resolve));
        await wait();
    });

    afterEach(() => assert.deepEqual(pageErrors.splice(0), []));

    test('language resources are discovered', () => {
        assert.equal(document.querySelector('h1').innerHTML, 'Books');
        assert.equal(document.querySelector('h2').innerHTML, 'Shop');
    });

    test('elements follow the variables', () => {
        window.__('$name', 'John');
        window.__('$title', 'Hello "' + window.__('$name') + '"');
        assert.equal(document.querySelector('input').value, 'John');
        assert.equal(document.title, 'Hello "John"');
        assert.equal(document.querySelector('p').textContent, 'Hello "John"12');
        assert.equal(document.querySelector('footer').innerHTML, 'Hello "John"');
        window.__('$name', 0);
        assert.equal(document.querySelector('input').value, '0');
    });

    test('not assigned variables are empty', () => {
        window.__('$name', null);
        assert.equal(document.querySelector('input').value, '');
        assert.equal(window.__('$name'), null);
    });

    test('tags next to other text', async () => {
        const markups = ['Hi {$user}!', '({$user})', '{$greeting}{$user}', '<b>{$user}</b>', '{$greeting "$user"}', '{/upper {$user}}', '{#if !$user}Log in{#end}'];
        const elements = markups.map(markup => Object.assign(document.createElement('p'), { textContent: 'old' }));
        elements.forEach((element, index) => { element.dataset.atmf = markups[index]; });
        document.querySelector('main').replaceChildren(...elements);
        await wait();
        const read = () => elements.map(element => element.innerHTML);
        assert.deepEqual(read(), ['Hi !', '()', '', '<b></b>', '', '', 'Log in']);
        window.__('$greeting', 'Dear ');
        window.__('$user', 'Ann');
        assert.deepEqual(read(), ['Hi Ann!', '(Ann)', 'Dear Ann', '<b>Ann</b>', 'Dear Ann', 'ANN', '']);
    });

    test('elements follow the variables in their templates and translations', async () => {
        Object.assign(files, {
            '/templates/total.html': '{$cart.total} lv.',
            '/templates/basket.html': 'Basket: {#template total}',
            '/culture/en-US/cart.json': '{ "total": "To pay: {$cart.total}", "for": "For {@cart.total}" }'
        });
        window.__('$cart', { total: 5 });
        window.__('$block', 'basket');
        const main = await show('<p data-atmf="{#template basket}"></p><p data-atmf="{#template $block}"></p><p data-atmf="{@cart.for}"></p><p data-atmf="{/upper {@cart.total}}"></p>');
        for (let i = 0; i < 3; i++) await wait();
        const read = () => [...main.children].map(element => element.innerHTML);
        assert.deepEqual(read(), ['Basket: 5 lv.', 'Basket: 5 lv.', 'For To pay: 5', 'TO PAY: 5']);
        window.__('$cart.total', 7);
        assert.deepEqual(read(), ['Basket: 7 lv.', 'Basket: 7 lv.', 'For To pay: 7', 'TO PAY: 7']);
        window.__('$cart', { total: 9 });
        assert.deepEqual(read(), ['Basket: 9 lv.', 'Basket: 9 lv.', 'For To pay: 9', 'TO PAY: 9']);
        window.__('$block', 'total');
        assert.equal(read()[1], '9 lv.');
    });

    test('only the elements which use the variable are updated', async () => {
        window.__('$contact', { name: 'Ann', email: 'ann@example.com' });
        window.__('$person', { name: 'Bob' });
        const main = await show('<input data-atmf="{$contact.name}">');
        main.firstChild.value = 'typed';
        window.__('$person.name', 'Eve');
        window.__('$contact.email', 'new@example.com');
        assert.equal(main.firstChild.value, 'typed');
        window.__('$contact.name', 'Eve');
        assert.equal(main.firstChild.value, 'Eve');

        // The ones which aren't shown any more don't count
        window.__('#template contact-name', '{$contact.name}');
        window.__('#template contact-none', '-');
        window.__('$contactView', 'contact-name');
        await show('<input data-atmf="{#template $contactView}">');
        assert.equal(main.firstChild.value, 'Eve');
        window.__('$contactView', 'contact-none');
        assert.equal(main.firstChild.value, '-');
        main.firstChild.value = 'typed';
        window.__('$contact.name', 'Ann');
        assert.equal(main.firstChild.value, 'typed');
    });

    test('inputs have a value, the other elements have a content', async () => {
        const main = await show(['button', 'li', 'option value="7"', 'textarea', 'input', 'b'].map(tag => `<${tag} data-atmf="{@shop.title}"></${tag}>`).join(''));
        assert.deepEqual([...main.children].map(element => element.innerHTML), ['Shop', 'Shop', 'Shop', '', '', 'Shop']);
        assert.deepEqual([...main.children].slice(2, 5).map(element => element.value), ['7', 'Shop', 'Shop']);
        main.lastChild.innerHTML = 'Changed by the site';
        window.ATMF.SetContents(main.lastChild);
        assert.equal(main.lastChild.innerHTML, 'Shop');
    });

    test('escaped values stay escaped in the elements of a template', async () => {
        const typed = '<img src="x"> & {$secret} \\{$secret}';
        const escaped = [...typed].map(char => /[&<>"'{}\\]/.test(char) ? '&#' + char.charCodeAt(0) + ';' : char).join('');
        window.__('$secret', 'SECRET');
        window.__('$comment', escaped);
        window.__('$old', window.__escape('Tom &amp; Jerry &lt;b&gt; {$secret}'));
        files['/templates/comment.html'] = '<p data-atmf="{$comment}"></p><div><p title="1 > 0" data-atmf=\'{$comment}\'></p></div><p data-atmf="<i data-atmf=\'{$comment}\'></i>"></p><p title="{$comment}"></p>';
        files['/templates/form.html'] = '<input data-atmf="{$old}"><p data-atmf="{$old}"></p><code>&lt;p data-atmf="&lt;b&gt;"&gt;</code>';
        let main = await show('<div data-atmf="{#template comment}"></div><div data-atmf="{#template form}"></div>');
        for (let i = 0; i < 3; i++) await wait();
        for (let i = 0; i < 2; i++) {
            const [comment, form] = main.children;
            assert.deepEqual([...comment.querySelectorAll('p')].map(element => element.textContent || element.title), [typed, typed, typed, typed]);
            assert.equal(main.querySelectorAll('img').length, 0);
            assert.ok(form.querySelector('input').value.startsWith('Tom & Jerry <b> '));
            assert.equal(form.querySelector('p').textContent, 'Tom & Jerry <b> {$secret}');
            assert.equal(form.querySelector('code').textContent, '<p data-atmf="<b>">');
            assert.ok(!main.textContent.includes('SECRET') && !form.querySelector('input').value.includes('SECRET'));
            window.ATMF.Rebuild();
            await wait();
        }
    });

    test('typed texts can not change the escaping of the other attributes', async () => {
        const escapeHTML = text => text.replace(/[&<>"'{}\\]|^[$@#\/]/g, char => '&#' + char.charCodeAt(0) + ';');
        const text = '<img src=x>{$secret}';
        const comments = [
            ['Ann data-atmf=', ''],
            ["Ann' data-atmf='", ''],
            ['Ann', '<p title="data-atmf=">data-atmf="</p>'],
            ['Ann', "1 &lt; 2 data-atmf='"],
            ['Ann', '<textarea><p title="</textarea><!-- <p title=" --><template><b data-atmf="{$secret.no}"></b></template>']
        ].map(([name, article]) => ({ name: escapeHTML(name), article: article, text: escapeHTML(text) }));

        files['/templates/comments.html'] = '{#each $comments as $c}<li title="{$c.name}">{$c.article}<p data-atmf="{$c.text}"></p></li>{#end}';
        window.__('$comments', comments);
        const main = await show('<ul data-atmf="{#template comments}"></ul>');
        assert.deepEqual([...main.querySelectorAll('li > p:last-child')].map(element => element.textContent), comments.map(() => text));

        // A prepared article doesn't stop the page
        const start = performance.now();
        window.__('$comments', [{ name: 'Ann', article: '&lt;'.repeat(10000) + '"' + ' data-atmf="x"'.repeat(700), text: 'Hi' }]);
        assert.ok(performance.now() - start < 1000);
    });

    test('entities in a template stay as they are written', async () => {
        files['/templates/entities.html'] = '<input data-atmf="{$name} &raquo;"><img data-atmf="{$photo}"><code class="html">&lt;b class="x" data-atmf="&lcub;$name&rcub;"&gt;</code>';
        window.__('$name', 'Next');
        window.__('$photo', '&#47;photo.png?a=1&#38;b=2');
        const main = await show('<div data-atmf="{#template entities}"></div>');
        assert.equal(main.querySelector('input').value, 'Next »');
        assert.equal(main.querySelector('img').getAttribute('src'), '/photo.png?a=1&b=2');
        assert.equal(main.querySelector('code').textContent, '<b class="x" data-atmf="{$name}">');
    });

    test('templates are discovered', async () => {
        await show('<header data-atmf="{#template header}"></header>');
        await wait();
        assert.ok(requests.includes('/templates/header.html'));
        assert.match(document.querySelector('header').innerHTML, /This is a demonstration of the power of ATMF/);
        assert.match(document.querySelector('header').innerHTML, /shorthand with <code>{#use @keypath as ...}/);
    });

    test('files used inside a template or a translation are discovered too', async () => {
        window.__('$name', 'Ann');
        window.__('$rows', [1, 2]);
        window.__('$page', 'home');
        const main = await show('<p data-atmf="{#template outer}"></p><p data-atmf="{#template outer}"></p><p data-atmf="{@shop.welcome}"></p><p data-atmf="{#template $page}"></p>');
        for (let i = 0; i < 3; i++) await wait();
        assert.deepEqual([...main.children].map(element => element.innerHTML), [
            '<b>Ann</b>(Ann Shop)<i>1</i><i>2</i>', '<b>Ann</b>(Ann Shop)<i>1</i><i>2</i>', 'Welcome, guest', 'Home'
        ]);
        for (const name of ['outer', 'inner', 'row', 'home']) assert.equal(countRequests(`/templates/${name}.html`), 1);
    });

    test('a template is requested when its name is known', async () => {
        const count = requests.length;
        files['/culture/en-US/views.json'] = '{ "main": "home" }';
        const main = await show('<p data-atmf="[{#template $view}]"></p><p data-atmf="[{#template {@views.main ?? home}}]"></p>');
        await wait();
        assert.deepEqual([...main.children].map(element => element.textContent), ['[]', '[Home]']);
        assert.deepEqual(requests.slice(count), ['/culture/en-US/views.json']);
        window.__('$view', 'home');
        assert.equal(main.firstChild.textContent, '[Home]');
    });

    test('templates which are assigned while the file is loading are kept', async () => {
        for (const name of ['own1', 'own2']) files[`/templates/${name}.html`] = 'File';
        delays['/templates/own2.html'] = 40;
        const main = await show('');
        main.innerHTML = '<p data-atmf="{#template own1}"></p><p data-atmf="{#template own2}"></p>';
        await Promise.resolve(); // Requested by the elements
        await window.ATMF.DiscoverTemplate('own1');
        window.__('#template own1', window.ATMF.templates.own1 + ' changed');
        window.ATMF.SetTemplate('own2', 'Assigned');
        window.ATMF.Rebuild();
        await wait(60);
        const read = () => [...main.children].map(element => element.textContent);
        assert.deepEqual(read(), ['File changed', 'Assigned']);

        // Requested by code, so the file is needed
        await window.ATMF.DiscoverTemplate('own2');
        window.ATMF.Rebuild();
        assert.deepEqual(read(), ['File changed', 'File']);
    });

    test('missing templates are empty', async () => {
        warnings = [];
        const main = await show('<p data-atmf="[{#template nothing}]"></p><p data-atmf="{#template nothing}"></p>');
        window.ATMF.Rebuild();
        await wait();
        assert.deepEqual([...main.children].map(element => element.innerHTML), ['[]', '']);
        assert.equal(countRequests('/templates/nothing.html'), 1);
        assert.deepEqual(warnings, ['ATMF warning. Can\'t discover template at /templates/nothing.html']);
    });

    test('the index page is not a template', async () => {
        warnings = [];
        files['/templates/mistake.html'] = '\n<!DOCTYPE html><html><body>My app</body></html>';
        files['/templates/mistake2.html'] = '<html lang="en"><body>My app</body></html>';
        files['/templates/heading.html'] = '<h1>My app</h1>';
        const main = await show('<p data-atmf="[{#template mistake}]"></p><p data-atmf="[{#template mistake2}]"></p><p data-atmf="[{#template heading}]"></p>');
        assert.deepEqual([...main.children].map(element => element.innerHTML), ['[]', '[]', '[<h1>My app</h1>]']);
        assert.deepEqual(warnings, ['mistake', 'mistake2'].map(name => `ATMF warning. Can't discover template at /templates/${name}.html`));
    });

    test('templates are requested again after a lost connection', async () => {
        warnings = [];
        isConnected = false;
        files['/templates/late.html'] = 'Late';
        const main = await show('<p data-atmf="{#template late}"></p>');
        assert.equal(main.textContent, '');
        assert.deepEqual(warnings, ['ATMF warning. Can\'t discover template late']);

        isConnected = true;
        window.ATMF.Rebuild();
        await wait();
        assert.equal(main.textContent, 'Late');

        // It isn't there
        statuses['/templates/late-none.html'] = 0;
        await show('<p data-atmf="{#template late-none}"></p>');
        delete statuses['/templates/late-none.html'];
        for (let i = 0; i < 3; i++) {
            window.ATMF.Rebuild();
            await wait();
        }
        assert.equal(countRequests('/templates/late-none.html'), 2);
    });

    test('templates are requested from the new place', async () => {
        files['/other/moved.html'] = 'Moved';
        const main = await show('<p></p>');
        main.innerHTML = '<p data-atmf="{#template moved}"></p>';
        await Promise.resolve(); // Requested from the old place
        window.ATMF.SetTemplateDiscoveryPath('/other/');
        window.ATMF.Rebuild();
        await wait();
        assert.equal(main.textContent, 'Moved');
        window.ATMF.SetTemplateDiscoveryPath('/templates');
    });

    test('templates which are missing at the old place are requested from the new one', async () => {
        Object.assign(files, { '/other/only-new1.html': 'Only', '/other/only-new2.html': 'new', '/templates/empty-file.html': '', '/other/empty-file.html': 'Another' });
        const main = await show('<p data-atmf="{#template only-new1} {#template only-new2}{#template empty-file}"></p>');
        assert.equal(main.textContent, ' ');
        window.ATMF.SetTemplateDiscoveryPath('/other');
        window.ATMF.Rebuild();
        await wait();
        assert.equal(main.textContent, 'Only new', 'an empty file is not a missing one');
        window.ATMF.SetTemplateDiscoveryPath('/templates');
    });

    test('late answers from the old place do not replace the templates from the new one', async () => {
        Object.assign(files, { '/templates/theme.html': 'Old', '/other/theme.html': 'New', '/other/theme-menu.html': 'New menu' });
        Object.assign(delays, { '/templates/theme.html': 40, '/templates/theme-menu.html': 40 });
        Object.assign(delays, { '/templates/theme-none.html': 40, '/templates/theme-late.html': 40, '/templates/theme-old.html': 40 });
        const main = await show('');
        main.innerHTML = '<p data-atmf="{#template theme}"></p><p data-atmf="{#template theme-menu}"></p><form data-atmf="<input>{#template theme-none}"></form>';
        await Promise.resolve(); // Requested from the old place
        const request = window.ATMF.DiscoverTemplate('theme-late');
        const input = main.querySelector('input');
        input.value = 'typed';
        window.ATMF.SetTemplateDiscoveryPath('/other');
        window.ATMF.Rebuild('{#template theme}');
        const read = () => [...main.children].map(element => element.textContent);
        await wait();
        assert.deepEqual(read(), ['New', '', '']);
        await wait(60);
        assert.deepEqual(read(), ['New', 'New menu', ''], 'the missing one is requested from the new place');
        assert.equal(main.querySelector('input'), input);
        assert.equal(input.value, 'typed');
        assert.equal(await request, 'theme-late');
        window.ATMF.Rebuild();
        assert.deepEqual(read(), ['New', 'New menu', '']);
        for (const url of ['/templates/theme.html', '/templates/theme-menu.html', '/other/theme.html', '/other/theme-menu.html']) assert.equal(countRequests(url), 1, url);

        // The new place doesn't have it
        window.ATMF.SetTemplateDiscoveryPath('/templates');
        files['/templates/theme-old.html'] = 'Only old';
        main.innerHTML = '<p data-atmf="{#template theme-old}"></p>';
        await Promise.resolve();
        window.ATMF.SetTemplateDiscoveryPath('/other');
        window.ATMF.Rebuild();
        await wait(80);
        assert.equal(main.textContent, 'Only old');

        // There and back again
        window.ATMF.SetTemplateDiscoveryPath('/templates');
        Object.assign(files, { '/templates/theme-back.html': 'Old', '/other/theme-back.html': 'New' });
        delays['/templates/theme-back.html'] = 40;
        main.innerHTML = '<p data-atmf="{#template theme-back}"></p>';
        await Promise.resolve();
        for (const folder of ['/other', '/templates']) {
            window.ATMF.SetTemplateDiscoveryPath(folder);
            window.ATMF.Rebuild();
        }
        await wait(80);
        assert.equal(main.textContent, 'Old');
    });

    test('an empty template which is assigned by code is kept', async () => {
        for (const name of ['banner-a', 'banner-b']) {
            files[`/templates/${name}.html`] = 'Old banner';
            delays[`/templates/${name}.html`] = 40;
        }
        const main = await show('<p data-atmf="[{#template banner-a}]"></p><p data-atmf="[{#template banner-b}]"></p>');
        window.ATMF.SetTemplate('banner-a', '');
        window.ATMF.SetTemplateDiscoveryPath('/other');
        window.ATMF.SetTemplate('banner-b', '');
        await wait(60);
        window.ATMF.Rebuild();
        assert.equal(main.textContent, '[][]');

        // Also if its file is missing. The new place has it.
        for (const name of ['banner-c', 'banner-d', 'banner-e']) files[`/templates/${name}.html`] = 'Banner';
        main.innerHTML = '<p data-atmf="[{#template banner-c}]"></p><p data-atmf="[{#template banner-d}]"></p>';
        await wait();
        window.__('#template banner-c', '');
        main.innerHTML += '<p data-atmf="[{#template banner-e}]"></p>';
        await Promise.resolve();
        window.__('#template banner-e', ''); // Before the answer
        await wait();
        window.ATMF.SetTemplateDiscoveryPath('/templates');
        window.ATMF.Rebuild();
        window.__('#template banner-d', ''); // Before the answer from the new place
        await wait();
        assert.equal(main.textContent, '[][][]');
    });

    test('every place is asked for a missing template only once', async () => {
        delays['/templates/no-place.html'] = 40;
        const main = await show('<p data-atmf="[{#template no-place}]"></p>');
        const request = window.ATMF.DiscoverTemplate('no-place');
        window.ATMF.SetTemplateDiscoveryPath('/other');
        assert.equal(await Promise.race([request.then(() => 'ready'), wait(200)]), 'ready');
        const count = requests.length;
        for (const folder of ['/templates', '/other', '/templates', '/other']) {
            window.ATMF.SetTemplateDiscoveryPath(folder);
            window.ATMF.Rebuild();
            await wait(5);
        }
        assert.equal(requests.length, count);
        assert.equal('no-place' in window.ATMF.templates, false);
        assert.equal(window.ATMF.GetTemplate('no-place'), false);
        for (let i = 0; i < 12; i++) {
            window.ATMF.SetTemplateDiscoveryPath(`/tenant-${i}`);
            window.ATMF.Rebuild();
            await wait(5);
        }
        assert.equal(requests.length, count + 12);

        // The last one has it
        files['/third/no-place.html'] = 'Found';
        window.ATMF.SetTemplateDiscoveryPath('/third');
        window.ATMF.Rebuild();
        await wait();
        assert.equal(main.textContent, '[Found]');
        window.ATMF.SetTemplateDiscoveryPath('/templates');
    });

    test('own template discovery', async () => {
        const discover = window.ATMF.DiscoverTemplate;
        warnings = [];
        window.ATMF.DiscoverTemplate = name => {
            if (name == 'own-broken') throw new Error('Broken');
            if (name != 'own-missing') window.ATMF.SetTemplate(name, 'Own {$name}');
        };
        window.__('$name', 'Ann');
        const main = await show('<p data-atmf="{#template own}"></p><p data-atmf="{#template own-missing}"></p><p data-atmf="{#template own-broken}"></p>');
        window.ATMF.DiscoverTemplate = discover;
        assert.deepEqual([...main.children].map(element => element.innerHTML), ['Own Ann', '', '']);
        assert.deepEqual(warnings, ['ATMF warning. Can\'t discover template own-broken']);
    });

    test('own template discovery without a result is not repeated', async () => {
        const discover = window.ATMF.DiscoverTemplate;
        const names = [];
        window.ATMF.DiscoverTemplate = name => {
            names.push(name);
            if (names.length > 20) return window.ATMF.SetTemplate(name, '');
            return new Promise(resolve => setTimeout(resolve, name == 'unknown1' ? 1 : 5));
        };
        const main = await show('<p data-atmf="[{#template unknown1}{#template unknown2}]"></p>');
        await wait();
        window.ATMF.DiscoverTemplate = discover;
        assert.equal(main.textContent, '[]');
        assert.deepEqual(names, ['unknown1', 'unknown2']);
    });

    test('own template discovery in two folders after a lost connection', async () => {
        const discover = window.ATMF.DiscoverTemplate;
        const urls = ['/templates/usual-a.html', '/templates/usual-b.html', '/theme/usual-c.html'];
        for (const url of urls) {
            files[url] = url;
            statuses[url] = 0;
        }
        window.ATMF.DiscoverTemplate = async function (name) {
            for (const folder of ['/theme', '/templates']) {
                this.SetTemplateDiscoveryPath(folder);
                await discover.call(this, name).catch(error => { if (name == 'usual-a') throw error; });
                if (this.templates[name]) return;
            }
        };
        const main = await show(['a', 'b', 'c'].map(name => `<p data-atmf="{#template usual-${name}}"></p>`).join(''));
        await wait(40);
        assert.equal(main.textContent, '');
        assert.deepEqual(urls.map(countRequests), [1, 1, 1], 'not again and again');
        for (const url of urls) delete statuses[url];
        window.ATMF.Rebuild();
        await wait(40);
        window.ATMF.DiscoverTemplate = discover;
        window.ATMF.SetTemplateDiscoveryPath('/templates');
        assert.equal(main.textContent, urls.join(''));
    });

    test('own template discovery which requests two folders at once', async () => {
        const discover = window.ATMF.DiscoverTemplate;
        window.ATMF.DiscoverTemplate = function (name) {
            return Promise.all(['/templates', '/theme'].map(folder => {
                this.SetTemplateDiscoveryPath(folder);
                return discover.call(this, name);
            }));
        };
        for (const lateFolder of ['/templates', '/theme']) {
            const name = `both${lateFolder.replace('/', '-')}`;
            Object.assign(files, { [`/templates/${name}.html`]: 'Usual', [`/theme/${name}.html`]: 'Theme' });
            delays[`${lateFolder}/${name}.html`] = 20;
            const main = await show(`<p data-atmf="{#template ${name}}"></p>`);
            await wait(20);
            assert.equal(main.textContent, 'Theme', `${lateFolder} is late`);
        }
        window.ATMF.DiscoverTemplate = discover;
        window.ATMF.SetTemplateDiscoveryPath('/templates');
    });

    test('own template discovery which leaves another folder set', async () => {
        const discover = window.ATMF.DiscoverTemplate;
        let folder = '/templates';
        window.ATMF.DiscoverTemplate = function (name) {
            this.SetTemplateDiscoveryPath(name.startsWith('shop-') ? '/shop' : folder);
            return discover.call(this, name);
        };
        const main = await show('<p data-atmf="{#template shop-left}"></p><p data-atmf="{#template left-page}"></p>');
        await wait(40);
        assert.equal(main.textContent, '');

        // The site changes its folder and loads everything again
        files['/new/left-page.html'] = 'New page';
        folder = '/new';
        window.ATMF.SetTemplateDiscoveryPath(folder);
        window.ATMF.templates = {};
        window.ATMF.Rebuild();
        await wait(40);
        window.ATMF.DiscoverTemplate = discover;
        window.ATMF.SetTemplateDiscoveryPath('/templates');
        assert.equal(main.textContent, 'New page');
    });

    test('own template discovery which fills the page by itself', async () => {
        const discover = window.ATMF.DiscoverTemplate;
        files['/templates/self-c.html'] = 'C';
        window.ATMF.DiscoverTemplate = function (name) {
            this.SetTemplateDiscoveryPath('/theme');
            discover.call(this, name).then(() => {
                if (this.templates[name]) return this.Rebuild();
                this.SetTemplateDiscoveryPath('/templates');
                discover.call(this, name).then(() => this.Rebuild());
            });
        };
        const count = requests.length;
        const main = await show(['a', 'b', 'c'].map(name => `<p data-atmf="[{#template self-${name}}]"></p>`).join(''));
        await wait(100);
        window.ATMF.DiscoverTemplate = discover;
        window.ATMF.SetTemplateDiscoveryPath('/templates');
        assert.equal(main.textContent, '[][][C]');
        assert.equal(requests.length - count, 2 * 3);
    });

    test('own template discovery which chooses the folder for every template', async () => {
        const discover = window.ATMF.DiscoverTemplate;
        for (const name of ['a', 'b', 'c', 'd']) {
            files[`/shop/shop-${name}.html`] = `Shop ${name}, `;
            files[`/templates/plain-${name}.html`] = `Plain ${name}, `;
        }
        const getNames = none => ['shop-a', 'plain-a', 'shop-b', 'plain-b', `shop-${none}`, `plain-${none}`, 'shop-c', 'plain-c', 'shop-d', 'plain-d'];
        const text = 'Shop a, Plain a, Shop b, Plain b, Shop c, Plain c, Shop d, Plain d, ';
        const read = async names => {
            const count = requests.length;
            const main = await show(`<p data-atmf="${names.map(name => `{#template ${name}}`).join('')}"></p>${names.map(name => `<i data-atmf="{#template ${name}}"></i>`).join('')}`);
            await wait(60);
            assert.equal(main.querySelector('p').textContent, text);
            assert.equal([...main.querySelectorAll('i')].map(element => element.textContent).join(''), text);
            for (const name of names) delete window.ATMF.templates[name];
            return requests.slice(count);
        };

        // By the name
        window.ATMF.DiscoverTemplate = function (name) {
            this.SetTemplateDiscoveryPath(name.startsWith('shop-') ? '/shop' : '/templates');
            return discover.call(this, name);
        };
        const urls = await read(getNames('none'));
        assert.equal(urls.length, 10);
        assert.equal(new Set(urls).size, 10);

        // The folders one after another
        window.ATMF.DiscoverTemplate = async function (name) {
            for (const folder of ['/theme', '/shop', '/templates']) {
                this.SetTemplateDiscoveryPath(folder);
                await discover.call(this, name);
                if (this.templates[name]) return;
            }
        };
        const allUrls = await read(getNames('nowhere'));
        assert.equal(new Set(allUrls).size, 4 + 4 * 2 + 6 * 3 - 4, 'only until it is found');
        assert.ok(allUrls.length <= 3 * new Set(allUrls).size, `${allUrls.length} requests`);

        // The missing ones aren't requested again with the next one
        await show('<p data-atmf="{#template shop-nowhere}"></p>');
        await wait();
        files['/shop/shop-later.html'] = 'Later';
        const count = requests.length;
        const later = await show('<p data-atmf="{#template shop-nowhere}{#template shop-later}"></p>');
        await wait(40);
        assert.equal(later.textContent, 'Later');
        assert.deepEqual(requests.slice(count), ['/theme/shop-later.html', '/shop/shop-later.html']);

        // The site itself can load the missing ones again from another folder
        window.ATMF.DiscoverTemplate = function (name) { return discover.call(this, name); };
        window.ATMF.SetTemplateDiscoveryPath('/templates');
        const main = await show('<p data-atmf="{#template own-theme}"></p>');
        assert.equal(main.textContent, '');
        files['/other/own-theme.html'] = 'Other theme';
        window.ATMF.SetTemplateDiscoveryPath('/other');
        window.ATMF.templates = {};
        window.ATMF.Rebuild();
        await wait();
        assert.equal(main.textContent, 'Other theme');
        window.ATMF.DiscoverTemplate = discover;
        window.ATMF.SetTemplateDiscoveryPath('/templates');
    });

    test('an extension which chooses the folder of the templates', async () => {
        const extensions = window.ATMFEngine.extensions;
        window.ATMF.SetTemplateDiscoveryPath('/templates');
        files['/shop/shop-e.html'] = 'Shop e';
        const count = requests.length;
        extensions.Register('folder', (args) => { window.ATMF.SetTemplateDiscoveryPath(args[0]); return ''; });
        const main = await show(`<p data-atmf='{/folder "/shop"}{#template shop-e}{#template shop-f}'></p><p data-atmf='{/folder "/templates"}{#template plain-e}{#template plain-f}'></p>`);
        await wait(60);
        assert.deepEqual([...main.children].map(element => element.textContent), ['Shop e', '']);
        assert.ok(requests.length - count <= 8, `${requests.length - count} requests`);

        // In an element of its own
        files['/dark/banner.html'] = 'Dark';
        window.__('$folder', '/light');
        await show('<i data-atmf="{/folder $folder}"></i><p data-atmf="[{#template banner}]"></p>');
        assert.equal(main.textContent, '[]');
        window.__('$folder', '/dark');
        window.ATMF.Rebuild();
        await wait();
        assert.equal(main.textContent, '[Dark]');
        assert.equal(countRequests('/light/banner.html'), 1);
        await show('');
        window.ATMF.SetTemplateDiscoveryPath('/templates');
    });

    test('__() with the name of a template in quotes or in a variable', async () => {
        files['/templates/named-card.html'] = 'From the file';
        window.__('$view', 'named-card');
        const main = await show(paragraphs('{#template named-card}', '{#template $view}'));
        for (const [i, key] of ['#template "named-card"', '#template $view', '{#template named-card}'].entries()) {
            window.__(key.replace(/[{}]/g, ''), `Assigned ${i}`);
            assert.deepEqual([...main.children].map(element => element.innerHTML), [`Assigned ${i}`, `Assigned ${i}`], key);
        }
    });

    test('the folder is changed and the same template is requested by the site too', async () => {
        Object.assign(files, { '/light/preloaded.html': 'Light', '/dark/preloaded.html': 'Dark' });
        for (const slow of ['light', 'dark']) {
            delays[`/${slow}/preloaded.html`] = 20;
            delays[`/${slow == 'light' ? 'dark' : 'light'}/preloaded.html`] = 0;
            window.ATMF.SetTemplateDiscoveryPath('/light');
            window.ATMF.templates = {};
            const main = document.querySelector('main');
            main.innerHTML = paragraphs('{#template preloaded}');
            await wait(0);
            window.ATMF.SetTemplateDiscoveryPath('/dark');
            window.ATMF.Rebuild();
            window.ATMF.DiscoverTemplate('preloaded');
            await wait(60);
            assert.equal(main.textContent, 'Dark', `${slow} is slow`);
            window.ATMF.Rebuild();
            assert.equal(main.textContent, 'Dark', `${slow} is slow`);
        }
        window.ATMF.SetTemplateDiscoveryPath('/templates');
    });

    test('a list which waits for the template of every row', async () => {
        files['/templates/row-known.html'] = 'Known';
        const rows = [];
        for (const name of ['row-known', 'row-none', 'row-none', 'row-known']) {
            await window.ATMF.DiscoverTemplate(name);
            rows.push(window.ATMF.Rend(`{#template ${name}}`));
        }
        assert.deepEqual(rows, ['Known', '', '', 'Known']);
    });

    test('an extension which assigns a variable for the other elements', async () => {
        window.ATMFEngine.extensions.Register('summed', args => { window.__('$sum', args[0].reduce((sum, price) => sum + price, 0)); return ''; });
        window.__('$prices', [1, 2]);
        const main = await show(paragraphs('Total: {$sum}', '{/summed $prices}{#each $prices as $price}{$price} {#end}', 'Total: {$sum}'));
        assert.deepEqual([...main.children].map(element => element.textContent), ['Total: 3', '1 2 ', 'Total: 3']);
        window.__('$prices', [1, 2, 3]);
        assert.deepEqual([...main.children].map(element => element.textContent), ['Total: 6', '1 2 3 ', 'Total: 6']);
    });

    test('an extension which calls Rebuild() with a name', async () => {
        let count = 0;
        window.ATMFEngine.extensions.Register('again', () => { count++; window.ATMF.Rebuild('$again'); return ''; });
        window.ATMF.templates.again = '{$again}{/again}';
        window.ATMF.vars.again = 'Text';
        for (const markup of ['{#template again}', '{$again}{/again}']) {
            count = 0;
            const main = await show(paragraphs(...Array(9).fill(markup)));
            assert.deepEqual([...main.children].map(element => element.textContent), Array(9).fill('Text'));
            assert.ok(count <= 18, `${markup}: ${count} calls`);
        }
    });

    test('an extension which fills an element with a loading file', async () => {
        files['/culture/en-US/items.json'] = '{ "title": "items" }';
        window.ATMFEngine.extensions.Register('countItems', () => { window.__('$itemsCount', 5); return ''; });
        const main = await show(paragraphs('{$itemsCount} {@items.title}', '{/countItems ?? "none"}'));
        assert.deepEqual([...main.children].map(element => element.textContent), ['5 items', 'none']);
    });

    test('a permanent content callback which assigns a variable', async () => {
        files['/culture/en-US/changed.json'] = '{ "time": "Last change: {$changedAt}", "title": "Title" }';
        const callback = () => window.__('$changedAt', '12:00');
        window.ATMF.ContentCallback(callback, {}, true);
        const main = await show(paragraphs('{@changed.time}', '{@changed.title}', '{$changedAt}'));
        window.ATMF.RemoveContentCallback(callback);
        assert.deepEqual([...main.children].map(element => element.textContent), ['Last change: 12:00', 'Title', '12:00']);
    });

    test('a content callback which changes a variable of the same element once', async () => {
        window.ATMF.vars.step = 'first';
        window.ATMF.ContentCallback(() => window.__('$step', 'second'));
        const main = await show(paragraphs('{$step}'));
        assert.equal(main.textContent, 'second');
    });

    test('a content callback which loads something for the page', async () => {
        let count = 0;
        const callback = async element => {
            if (element.id != 'loaded-page') return;
            await wait(0);
            window.ATMF.vars.loaded = ++count;
            window.ATMF.Rebuild('$loaded');
        };
        window.ATMF.templates['loaded-page'] = 'Loaded: {$loaded}';
        window.ATMF.ContentCallback(callback, {}, true);
        await show('<p id="loaded-page" data-atmf="{#template loaded-page}"></p>');
        await wait(60);
        window.ATMF.RemoveContentCallback(callback);
        assert.equal(count, 1);
    });

    test('an extension which calls Rebuild()', async () => {
        let count = 0;
        window.ATMFEngine.extensions.Register('numbered', () => {
            window.ATMF.vars.number = ++count;
            window.ATMF.Rebuild('$number');
            return '';
        });
        const main = await show(paragraphs('{/numbered}{$number}, {/numbered}{$number}'));
        assert.match(main.textContent, /^\d+, \d+$/);
        assert.ok(count <= 10, `${count} calls`);
    });

    // The guide shows how to replace some of the functions. Other sites extend them or copy them from an older version.
    describe('Own functions', () => {
        const callOriginal = (name, ...args) => window.ATMFEngine.prototype[name].apply(window.ATMF, args);
        const discover = name => callOriginal('DiscoverTemplate', name);
        const setFolder = (...args) => window.ATMF.SetTemplateDiscoveryPath(...args);
        const readHTML = main => [...main.children].map(element => element.innerHTML);

        afterEach(() => {
            for (const name of ['DiscoverTemplate', 'GetTemplate', 'SetContents', 'Rebuild']) delete window.ATMF[name];
            setFolder('/templates');
            window.ATMF.SetCulture('en-US');
        });

        test('SetContents()', async () => {
            const own = {
                // Without the original one
                copied(element) { element.innerHTML = this.Rend(element.dataset.atmf || ''); },
                // Only for some of the elements
                some(element) {
                    if (element.tagName == 'B') element.innerHTML = this.Rend(element.dataset.atmf);
                    else callOriginal('SetContents', element);
                },
                // Something more
                around(element) {
                    callOriginal('SetContents', element);
                    element.title = this.Rend('{$hint}');
                }
            };
            for (const [kind, SetContents] of Object.entries(own)) {
                files[`/culture/en-US/contents-${kind}.json`] = '{ "title": "Title", "text": "Text" }';
                files[`/templates/contents-${kind}.html`] = '{$guest}!';
                window.__('$guest', 'Ann');
                window.__('$hint', 'Hint');
                window.ATMF.SetContents = SetContents;
                const main = await show(`${paragraphs('{$guest}', `{@contents-${kind}.title}`, `{#template contents-${kind}}`)}<b data-atmf="{$guest}"></b>`);
                assert.deepEqual(readHTML(main), ['Ann', 'Title', 'Ann!', 'Ann'], kind);
                window.__('$hint', 'New hint'); // It's not a part of the element, so it's shown with the next change
                window.__('$guest', 'Bob');
                window.__(`@contents-${kind}.title`, 'Assigned');
                assert.deepEqual(readHTML(main), ['Bob', 'Assigned', 'Bob!', 'Bob'], kind);
                assert.equal(main.firstChild.title, kind == 'around' ? 'New hint' : '');
                main.firstChild.dataset.atmf = `{@contents-${kind}.text}`;
                await wait();
                assert.deepEqual(readHTML(main), ['Text', 'Assigned', 'Bob!', 'Bob'], kind);
            }
        });

        test('Rebuild()', async () => {
            Object.assign(files, { '/culture/en-US/own-page.json': '{ "title": "Title" }', '/templates/own-menu.html': 'Menu', '/templates/own-app.html': '<b>{@own-page.title}</b>{$guest}' });
            const main = document.querySelector('main');
            const calls = [];
            window.__('$guest', 'Ann');
            window.ATMF.Rebuild = name => {
                callOriginal('Rebuild', name);
                calls.push([name, ...readHTML(main)]);
            };
            await show(paragraphs('{@own-page.title}', '{#template own-menu}', '{$guest}'));
            assert.deepEqual(calls.map(([name]) => name).sort(), ['#template own-menu', '@own-page.title']);
            assert.deepEqual(calls.at(-1).slice(1), ['Title', 'Menu', 'Ann'], 'after the elements are filled');
            window.__('$guest', 'Bob');
            assert.deepEqual(calls.at(-1), ['$guest', 'Title', 'Menu', 'Bob']);

            // An application which renders by itself
            await show('');
            window.ATMF.Rebuild = () => { main.innerHTML = window.ATMF.Rend('{#template own-app}'); };
            window.ATMF.Rebuild();
            await wait();
            assert.equal(main.innerHTML, '<b>Title</b>Bob');
            window.__('$guest', 'Ann');
            assert.equal(main.innerHTML, '<b>Title</b>Ann');
        });

        test('GetTemplate()', async () => {
            window.ATMF.GetTemplate = function (name) {
                if (typeof this.templates[name] != 'undefined') return this.templates[name];
                this.DiscoverTemplate(name).then(name => this.Rebuild(`#template ${name}`));
                return false;
            };
            files['/templates/guide-card.html'] = '<b>{$guest}</b>';
            const count = requests.length;
            const main = await show(paragraphs('{#template guide-card}', '[{#template guide-none}]', '{#template guide-none}'));
            window.__('$guest', 'Bob');
            await wait(60);
            assert.deepEqual(readHTML(main), ['<b>Bob</b>', '[]', '']);
            assert.deepEqual(requests.slice(count).sort(), ['card', 'none', 'none'].map(name => `/templates/guide-${name}.html`));
            window.__('#template guide-card', '<u>{$guest}</u>');
            window.__('#template guide-none', 'Assigned');
            assert.deepEqual(readHTML(main), ['<u>Bob</u>', '[Assigned]', 'Assigned']);

            // Before the answer
            const other = await show(paragraphs('{#template guide-late}'));
            window.__('#template guide-late', 'Assigned');
            assert.deepEqual(readHTML(other), ['Assigned']);
        });

        test('GetTemplate() and DiscoverTemplate()', async () => {
            window.ATMF.GetTemplate = function (name) {
                if (typeof this.templates[name] != 'undefined') return this.templates[name];
                this.DiscoverTemplate(name).then(() => this.Rebuild(`#template ${name}`));
                return false;
            };
            window.ATMF.DiscoverTemplate = name => Promise.all(['/templates', '/theme'].map(folder => {
                setFolder(folder);
                return discover(name);
            }));
            for (const [folder, late] of [['/templates', '/theme'], ['/templates', '/templates'], ['/theme', '/theme'], ['/theme', '/templates']]) {
                const name = `guide${folder}${late}`.replaceAll('/', '-');
                files[`${folder}/${name}.html`] = folder;
                delays[`${late}/${name}.html`] = 20;
                const main = await show(paragraphs(`{#template ${name}}`));
                await wait(40);
                assert.deepEqual(readHTML(main), [folder], name);
            }
        });

        test('a missing template inside another one', async () => {
            files['/templates/outer.html'] = 'Page {#template nowhere}{@nowhere.title}';
            const load = async function (name) {
                const response = files[`/templates/${name}.html`];
                requests.push(name);
                await wait(0);
                return response;
            };
            const own = {
                GetTemplate(name) {
                    if (typeof this.templates[name] != 'undefined') return this.templates[name];
                    this.DiscoverTemplate(name).then(() => this.Rebuild(`#template ${name}`));
                    return false;
                },
                async DiscoverTemplate(name) {
                    const content = await load(name);
                    if (content) this.SetTemplate(name, content);
                },
                ResolveCultureResource(name) {
                    load(name).then(() => this.Rebuild(`@${name}`));
                    return {};
                }
            };
            const newList = {
                async DiscoverTemplate(name) { this.templates = { ...this.templates, [name]: await load(name) }; }
            };
            for (const functions of [own, newList]) {
                const count = requests.length;
                Object.assign(window.ATMF, { templates: {} }, functions);
                const main = await show(paragraphs('{#template outer}'));
                await wait(60);
                assert.deepEqual(readHTML(main), ['Page ']);
                assert.ok(requests.length - count <= 6, `${requests.length - count} requests`);
                for (const name in functions) delete window.ATMF[name];
            }
        });

        test('DiscoverTemplate() which waits and tries again', async () => {
            let isActive = true;
            window.ATMF.DiscoverTemplate = async function (name) {
                while (isActive && typeof this.templates[name] == 'undefined') {
                    try { await discover(name); }
                    catch { await wait(0); }
                }
            };
            await show(paragraphs('{#template never-there}'));
            await wait(600);
            const count = countRequests('/templates/never-there.html');
            await wait(60);
            isActive = false;
            assert.equal(count, 100);
            assert.equal(countRequests('/templates/never-there.html'), count);
        });

        test('GetTemplate() with a missing template which is assigned while it is requested again', async () => {
            window.ATMF.GetTemplate = function (name) { return this.templates[name] || (this.DiscoverTemplate(name), false); };
            const main = await show(paragraphs('{#template guide-again}'));
            files['/templates/guide-again.html'] = 'From the file';
            window.ATMF.Rebuild();
            window.__('#template guide-again', 'Assigned');
            await wait();
            assert.deepEqual(readHTML(main), ['Assigned']);
        });

        test('DiscoverTemplate() with another address or folder every time', async () => {
            let version = 0;
            const setAddress = () => setFolder('/templates', `html?v=${++version}`);
            const own = {
                usual(name) { setAddress(); return discover(name); },
                async later(name) { await null; setAddress(); return discover(name); },
                async restored(name) {
                    await null;
                    setFolder('/theme');
                    const request = discover(name);
                    setFolder('/templates');
                    return request;
                }
            };
            for (const [kind, DiscoverTemplate] of Object.entries(own)) {
                window.ATMF.DiscoverTemplate = DiscoverTemplate;
                setFolder('/templates');
                files[`${kind == 'restored' ? '/theme' : '/templates'}/fresh-${kind}.html`] = 'Fresh';
                const count = requests.length;
                const main = await show(paragraphs(`{#template fresh-${kind}-a}`, `{#template fresh-${kind}}`, `{#template fresh-${kind}-b}`));
                await wait(200);
                window.ATMF.Rebuild();
                await wait(60);
                assert.deepEqual(readHTML(main), ['', 'Fresh', ''], kind);
                assert.ok(requests.length - count <= (kind == 'later' ? 25 : 3), `${kind}: ${requests.length - count} requests`);
                const { length } = requests;
                window.ATMF.Rebuild();
                await wait(60);
                assert.equal(requests.length, length, kind);
            }
        });

        test('DiscoverTemplate() with two folders at once', async () => {
            const own = {
                // The usual folder is set again
                restored(name) {
                    const usual = discover(name);
                    setFolder('/theme');
                    const theme = discover(name);
                    setFolder('/templates');
                    return Promise.all([usual, theme]);
                },
                // The other folder depends on the template
                grouped(name) {
                    return Promise.all(['/templates', `/theme/${name.split('-')[0]}`].map(folder => {
                        setFolder(folder);
                        return discover(name);
                    }));
                }
            };
            for (const [kind, DiscoverTemplate] of Object.entries(own)) {
                window.ATMF.DiscoverTemplate = DiscoverTemplate;
                for (const late of ['usual', 'theme']) {
                    const names = ['shop', 'blog'].map(group => `${group}-${kind}-${late}`);
                    const themeFolder = name => kind == 'grouped' ? `/theme/${name.split('-')[0]}` : '/theme';
                    for (const name of names) {
                        files[`/templates/${name}.html`] = 'Usual';
                        files[`${themeFolder(name)}/${name}.html`] = `Theme ${name}`;
                        delays[`${late == 'usual' ? '/templates' : themeFolder(name)}/${name}.html`] = 20;
                    }
                    setFolder('/templates');
                    const count = requests.length;
                    const main = await show(paragraphs(...names.map(name => `{#template ${name}}`)));
                    await wait(40);
                    assert.deepEqual(readHTML(main), names.map(name => `Theme ${name}`), late);
                    assert.equal(requests.length - count, 4, late);
                }
            }
        });

        test('DiscoverTemplate() and the folder of the site', async () => {
            window.ATMF.DiscoverTemplate = name => {
                if (name.startsWith('shop-')) setFolder('/shop');
                return discover(name);
            };
            Object.assign(files, { '/shop/shop-site.html': 'Shop', '/shop/site.html': 'Now in the shop' });
            const main = await show(paragraphs('{#template site}'));
            main.insertAdjacentHTML('beforeend', paragraphs('{#template shop-site}'));
            await wait();
            window.ATMF.Rebuild();
            await wait();
            assert.deepEqual(readHTML(main), ['', 'Shop']);
            assert.equal(countRequests('/shop/site.html'), 0, 'the folder is only for the other template');

            // The site chooses the same folder and loads everything again
            setFolder('/shop');
            window.ATMF.templates = {};
            window.ATMF.Rebuild();
            await wait();
            assert.deepEqual(readHTML(main), ['Now in the shop', 'Shop']);
        });

        test('DiscoverTemplate() with a second folder when all templates are requested again', async () => {
            window.ATMF.DiscoverTemplate = async function (name) {
                for (const folder of ['/theme', '/templates']) {
                    setFolder(folder);
                    await discover(name);
                    if (this.templates[name]) return;
                }
            };
            files['/templates/reset.html'] = 'First';
            const main = await show(paragraphs('{#template reset}'));
            await wait();
            assert.deepEqual(readHTML(main), ['First']);
            files['/templates/reset.html'] = 'Second';
            delete window.ATMF.templates.reset;
            window.ATMF.Rebuild();
            await wait(40);
            assert.deepEqual(readHTML(main), ['Second']);
        });

        test('DiscoverTemplate() with a folder for every language', async () => {
            Object.assign(files, {
                '/lang/en-US/lang-menu.html': 'Menu', '/lang/en-US/lang-promo.html': 'Promo', '/lang/bg-BG/lang-menu.html': 'Меню'
            });
            window.ATMF.DiscoverTemplate = function (name) {
                setFolder(`/lang/${this.GetCulture()}`);
                return discover(name);
            };
            const main = await show(paragraphs('{#template lang-menu}', '{#template lang-promo}'));
            const change = culture => {
                window.ATMF.SetCulture(culture);
                window.ATMF.templates = {};
                window.ATMF.Rebuild();
            };
            for (const [culture, texts] of [['bg-BG', ['Меню', '']], ['en-US', ['Menu', 'Promo']]]) {
                change(culture);
                await wait();
                assert.deepEqual(readHTML(main), texts, culture);
            }

            // The language is changed while the templates are loading
            delays['/lang/en-US/lang-menu.html'] = 20;
            change('en-US');
            change('bg-BG');
            await wait(60);
            assert.equal(readHTML(main)[0], 'Меню');
            change('en-US');
            await wait(60);
            assert.deepEqual(readHTML(main), ['Menu', 'Promo']);
        });

        test('DiscoverTemplate() with an optional file or a default text', async () => {
            files['/templates/chosen-optional.html'] = 'Usual';
            const own = {
                async optional(name) {
                    await Promise.all([name, `mobile-${name}`].map(discover));
                    this.templates[name] = this.templates[`mobile-${name}`] || this.templates[name];
                },
                async text(name) {
                    await discover(name);
                    if (!this.templates[name]) this.SetTemplate(name, 'Not available');
                }
            };
            for (const [kind, text] of [['optional', 'Usual'], ['text', 'Not available']]) {
                window.ATMF.DiscoverTemplate = own[kind];
                const main = await show(paragraphs(`{#template chosen-${kind}}`));
                assert.deepEqual(readHTML(main), [text]);
                window.ATMF.templates = {};
                window.ATMF.Rebuild();
                await wait();
                assert.deepEqual(readHTML(main), [text], 'loaded again');
            }
        });

        test('DiscoverTemplate() for a missing template which is deleted from the list', async () => {
            window.ATMF.DiscoverTemplate = name => discover(name);
            const main = await show(paragraphs('{#template deleted-none}'));
            window.ATMF.Rebuild();
            await wait();
            assert.equal(countRequests('/templates/deleted-none.html'), 1);
            files['/templates/deleted-none.html'] = 'Now it is there';
            for (const name in window.ATMF.templates) delete window.ATMF.templates[name];
            window.ATMF.Rebuild();
            await wait();
            assert.deepEqual(readHTML(main), ['Now it is there']);
        });

        test('DiscoverTemplate() which is set later', async () => {
            const main = await show(paragraphs('{#template set-later}'));
            assert.deepEqual(readHTML(main), ['']);
            window.ATMF.DiscoverTemplate = async function (name) { this.SetTemplate(name, 'From the API'); };
            window.ATMF.Rebuild();
            await wait();
            assert.deepEqual(readHTML(main), ['From the API']);
        });

        test('SetContents() and what is typed in the element', async () => {
            const counts = new Set();
            window.ATMF.SetContents = function (...args) {
                counts.add(args.length);
                callOriginal('SetContents', ...args);
                args[0].classList.toggle('dark', window.__('$theme') == 'dark'); // The element doesn't use it
            };
            window.__('$guest', 'Ann');
            statuses['/culture/en-US/typed-page.json'] = 0;
            const main = await show('<section><div data-atmf="{$guest}<input>{@typed-page.title}"></div></section>');
            main.querySelector('input').value = 'Typed';
            window.__('$theme', 'dark');
            window.__('@typed-page.other', 'Other');
            const dialog = main.firstChild;
            dialog.remove();
            await wait();
            main.append(dialog);
            await wait();
            assert.equal(main.querySelector('input').value, 'Typed');
            window.__('$guest', 'Bob');
            assert.equal(main.textContent, 'Bob');
            assert.deepEqual([...counts], [1], 'it gets only the element');

            // The connection is back
            delete statuses['/culture/en-US/typed-page.json'];
            window.ATMF.Rebuild();
            await wait();
        });

        test('Rebuild() and what is typed in the element', async () => {
            window.ATMF.Rebuild = name => callOriginal('Rebuild', name);
            window.__('$guest', 'Ann');
            const main = await show('<div data-atmf="{$guest}<input>{@typed-missing.title}"></div>');
            main.querySelector('input').value = 'Typed';
            window.__('@typed-missing.other', 'Other');
            assert.equal(main.querySelector('input').value, 'Typed');
            window.__('@typed-missing.title', 'Title');
            assert.equal(main.textContent, 'AnnTitle');
        });

        test('Rebuild() from an older version, which knows only what is written in the elements', async () => {
            files['/templates/older-card.html'] = '<b>{$guest}</b>';
            window.__('$guest', 'Ann');
            window.ATMF.Rebuild = function (name) {
                for (const element of this._observations)
                    if (!name || name.split(' ').some(word => element.dataset.atmf.split(/[\s{}]+/).includes(word) && word != '#template')) this.SetContents(element);
            };
            const main = await show(paragraphs('{#template older-card}', '{$guest}'));
            window.__('$guest', 'Bob');
            assert.deepEqual(readHTML(main), ['<b>Bob</b>', 'Bob']);
        });

        test('SetContents() which fills the element later', async () => {
            files['/culture/en-US/filled-later.json'] = '{ "title": "Title" }';
            window.ATMF.SetContents = element => { setTimeout(() => callOriginal('SetContents', element)); };
            const main = await show(paragraphs('{@filled-later.title}', '{$guest}'));
            window.__('$guest', 'Eve');
            await wait();
            assert.deepEqual(readHTML(main), ['Title', 'Eve']);
        });

        test('SetContents() and a variable in a translation', async () => {
            files['/culture/en-US/greeted.json'] = '{ "hello": "Hello, {$guest}" }';
            window.__('$guest', 'Ann');
            window.ATMF.SetContents = element => callOriginal('SetContents', element);
            const main = await show(paragraphs('{@greeted.hello}'));
            window.__('$guest', 'Bob');
            assert.deepEqual(readHTML(main), ['Hello, Bob']);
        });

        test('an extension which assigns a variable', async () => {
            let count = 0;
            window.ATMFEngine.extensions.Register('counted', () => { window.__('$counted', ++count); return ''; });
            const own = {
                Rebuild: name => callOriginal('Rebuild', name),
                SetContents: element => { element.innerHTML = window.ATMF.Rend(element.dataset.atmf); }
            };
            for (const [name, ownFunction] of Object.entries(own)) {
                count = 0;
                window.ATMF[name] = ownFunction;
                const main = await show(paragraphs('{/counted}{$counted}, {/counted}{$counted}'));
                assert.match(main.textContent, /^\d+, \d+$/, name);
                assert.ok(count <= 10, `${name}: ${count} calls`);
                delete window.ATMF[name];
            }
        });

        test('DiscoverTemplate() with a temporary content', async () => {
            const own = {
                before(name) {
                    this.templates[name] = 'Loading';
                    return discover(name);
                },
                after(name) {
                    const isLoaded = discover(name);
                    this.templates[name] = 'Loading';
                    return isLoaded;
                },
                // E.g. the one from the last visit
                stored(name) {
                    discover(name).then(() => this.Rebuild());
                    this.SetTemplate(name, 'Stored');
                }
            };
            for (const [kind, DiscoverTemplate] of Object.entries(own)) {
                window.ATMF.DiscoverTemplate = DiscoverTemplate;
                files[`/templates/temporary-${kind}.html`] = 'Content';
                delays[`/templates/temporary-${kind}.html`] = 40;
                const main = await show(paragraphs(`{#template temporary-${kind}}`));
                if (kind == 'stored') assert.deepEqual(readHTML(main), ['Stored']);
                await wait(40);
                assert.deepEqual(readHTML(main), ['Content'], kind);
            }
        });

        test('DiscoverTemplate() for a template which is assigned in the meantime', async () => {
            const own = {
                usual: name => discover(name),
                temporary(name) {
                    this.templates[name] = 'Loading';
                    return discover(name);
                },
                folders: name => Promise.all(['/templates', '/theme'].map(folder => {
                    setFolder(folder);
                    return discover(name);
                }))
            };
            for (const [kind, DiscoverTemplate] of Object.entries(own)) {
                window.ATMF.DiscoverTemplate = DiscoverTemplate;
                const name = `meantime-${kind}`;
                for (const folder of ['/templates', '/theme']) files[`${folder}/${name}.html`] = 'Content';
                delays[`/theme/${name}.html`] = 30;
                setFolder('/templates');
                const main = await show(paragraphs(`{#template ${name}}`));
                assert.equal(window.ATMF.templates[name], 'Content', kind);
                if (kind != 'folders') {
                    delete window.ATMF.templates[name]; // It's requested again
                    window.ATMF.Rebuild();
                }
                window.__(`#template ${name}`, 'Assigned');
                await wait(40);
                assert.deepEqual(readHTML(main), ['Assigned'], kind);
            }
        });

        test('DiscoverTemplate() with another name', async () => {
            window.ATMF.DiscoverTemplate = function (name) {
                return discover(`mobile-${name}`).then(() => { this.templates[name] = this.templates[`mobile-${name}`]; });
            };
            files['/templates/mobile-named.html'] = 'Mobile';
            const urls = ['named', 'named-none', 'named-lost'].map(name => `/templates/mobile-${name}.html`);
            files[urls[2]] = 'Found';
            statuses[urls[2]] = 0;
            const main = await show(paragraphs('{#template named}', '{$time}{#template named-none}', '{#template named-lost}'));
            for (const time of [1, 2, 3]) {
                window.__('$time', time);
                await wait();
            }
            assert.deepEqual(readHTML(main), ['Mobile', '3', '']);
            assert.deepEqual(urls.map(countRequests), [1, 1, 1]);
            delete statuses[urls[2]];
            window.ATMF.Rebuild();
            await wait();
            assert.deepEqual(readHTML(main), ['Mobile', '3', 'Found']);
            assert.deepEqual(urls.map(countRequests), [1, 1, 2]);

            // A missing template which is requested by the site itself doesn't change the ones in the elements
            await window.ATMF.DiscoverTemplate('named-other');
            delete window.ATMF.templates['named-lost'];
            window.ATMF.Rebuild();
            await wait();
            assert.deepEqual(readHTML(main), ['Mobile', '3', 'Found']);
            assert.deepEqual(urls.map(countRequests), [1, 1, 3]);
        });

        test('DiscoverTemplate() which changes what is in the file', async () => {
            window.ATMF.DiscoverTemplate = function (name) {
                if (name.startsWith('shop-')) setFolder('/shop');
                return discover(name).then(() => { this.templates[name] = `<i>${this.templates[name]}</i>`; });
            };
            Object.assign(files, { '/shop/shop-changed.html': 'Shop', '/templates/changed.html': 'Usual', '/theme/changed.html': 'Theme' });
            let main = await show(paragraphs('{#template shop-changed}', '{#template shop-changed}'));
            assert.deepEqual(readHTML(main), ['<i>Shop</i>', '<i>Shop</i>']);

            // The folder is changed while the template is loading
            setFolder('/templates');
            delays['/templates/changed.html'] = 10;
            delays['/theme/changed.html'] = 30;
            main = await show('');
            main.innerHTML = paragraphs('{#template changed}');
            await wait(0);
            setFolder('/theme');
            window.ATMF.Rebuild();
            await wait(80);
            assert.deepEqual(readHTML(main), ['<i>Theme</i>']);
        });

        test('a function which waits for the template and tries again', async () => {
            files['/templates/again.html'] = 'Again';
            const find = name => window.ATMF.templates[name] ?? window.ATMF.DiscoverTemplate(name).then(() => find(name));
            const count = requests.length;
            assert.equal(await find('again'), 'Again');
            await assert.rejects(find('again-none'), name => name == 'again-none');
            assert.equal(requests.length - count, 2);

            // It may be there later
            files['/templates/again-none.html'] = 'Later';
            const other = window.ATMF.DiscoverTemplate('again');
            assert.equal(await find('again-none'), 'Later');
            await other;
            await assert.rejects(find('again-never'));
            await wait();
            files['/templates/again-never.html'] = 'There';
            assert.equal(await find('again-never'), 'There');
        });
    });

    test('own discovery of the language resources which chooses the folder or the culture for every file', async () => {
        const { ResolveCultureResource: resolve } = window.ATMF;
        Object.assign(files, {
            '/store/en-US/store/cart.json': '{ "title": "Cart" }', '/store/en-US/store/list.json': '{ "title": "List" }',
            '/culture/en-US/office.json': '{ "title": "Office", "only": "Only English" }', '/culture/en-US/office-menu.json': '{ "home": "Home" }',
            '/culture/bg-BG/office.json': '{ "title": "Офис" }'
        });
        const markups = ['{@office.title} {@store/cart.title} {@store/list.title} {@office-menu.home}', '{#use @office as o}{@store/list.title} {@o.title}', '{@office.only ?? \'-\'} {@office.phone}'];
        const html = markups.map(markup => `<p data-atmf="${markup.replaceAll("\'", '&quot;')}"></p>`).join('');
        const read = async () => {
            const count = requests.length;
            const main = await show(html);
            await wait(60);
            return [[...main.children].map(element => element.textContent), requests.slice(count).sort()];
        };
        const reset = async () => {
            window.ATMF.SetCultureDiscoveryPath('/nowhere');
            window.ATMF.SetCultureDiscoveryPath('/culture');
            window.ATMF.Rebuild();
            await wait();
        };

        // The folder by the name
        await reset();
        window.__('@office.phone', '0888');
        window.ATMF.ResolveCultureResource = function (keyname) {
            this.SetCultureDiscoveryPath(keyname.startsWith('store/') ? '/store' : '/culture');
            return resolve.call(this, keyname);
        };
        assert.deepEqual(await read(), [
            ['Office Cart List Home', 'List Office', 'Only English 0888'],
            ['/culture/en-US/office-menu.json', '/culture/en-US/office.json', '/store/en-US/store/cart.json', '/store/en-US/store/list.json']
        ]);

        // Another culture for the missing keys. It arrives first.
        await reset();
        delays['/culture/bg-BG/office.json'] = 40;
        window.ATMF.SetCulture('bg-BG');
        window.ATMF.ResolveCultureResource = function (keyname) {
            const culture = this.GetCulture();
            for (const name of [culture, 'en-US']) {
                this.SetCulture(name);
                resolve.call(this, keyname);
            }
            this.SetCulture(culture);
            return {};
        };
        const [texts, urls] = await read();
        assert.deepEqual(texts, ['Офис   Home', ' Офис', 'Only English ']);
        assert.equal(new Set(urls).size, urls.length, 'every file is requested once');

        window.ATMF.ResolveCultureResource = resolve;
        window.ATMF.SetCulture('en-US');
        await reset();
    });

    describe('Own discovery of the language resources', () => {
        const resolve = keyname => window.ATMFEngine.prototype.ResolveCultureResource.call(window.ATMF, keyname);
        const read = main => [...main.children].map(element => element.textContent);

        afterEach(() => {
            delete window.ATMF.ResolveCultureResource;
            window.ATMF.SetCultureDiscoveryPath('/culture');
            window.ATMF.SetCulture('en-US');
        });

        // The last request is the most important, in any order of the answers
        const orders = [[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]];
        test('several cultures', async () => {
            for (const order of orders) {
                const name = `cultures-${order.join('')}`;
                const cultures = ['en', 'de', 'de-AT'];
                files[`/culture/en/${name}.json`] = '{ "a": "en", "b": "en", "c": "en" }';
                files[`/culture/de/${name}.json`] = '{ "b": "de", "c": "de" }';
                files[`/culture/de-AT/${name}.json`] = '{ "c": "de-AT" }';
                cultures.forEach((culture, i) => { delays[`/culture/${culture}/${name}.json`] = 8 * order[i]; });
                window.ATMF.SetCulture('de-AT');
                window.ATMF.ResolveCultureResource = function (keyname) {
                    for (const culture of cultures) {
                        this.SetCulture(culture);
                        resolve(keyname);
                    }
                };
                const main = await show(paragraphs(`{@${name}.a} {@${name}.b} {@${name}.c}`));
                await wait(30);
                assert.deepEqual(read(main), ['en de de-AT'], name);
            }
        });

        test('plurals use the rules of the language in which they are written', async () => {
            files['/culture/en-US/plurals.json'] = '{ "files": { "one": "a file", "other": "$0 files" }, "days": { "one": "a day", "other": "$0 days" }, "old": ["$0 many", "one"] }';
            files['/culture/pl-PL/plurals.json'] = '{ "files": { "one": "$0 plik", "few": "$0 pliki", "many": "$0 plików" } }';
            window.ATMF.ResolveCultureResource = function (keyname) {
                const culture = this.GetCulture();
                for (const name of new Set(['en-US', culture])) {
                    this.SetCulture(name);
                    resolve(keyname);
                }
            };
            window.ATMF.SetCulture('pl-PL');
            window.__('$count', 1);
            const main = await show(paragraphs('{@plurals.files $count}', '{@plurals.days $count}', '{@plurals.old $count}'));
            assert.deepEqual(read(main), ['1 plik', 'a day', 'one']);
            window.__('$count', 22);
            assert.deepEqual(read(main), ['22 pliki', '22 days', '22 many']);
            window.__('$count', 5);
            assert.deepEqual(read(main), ['5 plików', '5 days', '5 many']);
            window.ATMF.SetCulture('ja-JP');
            window.__('$count', 1);
            window.ATMF.Rebuild();
            await wait();
            assert.deepEqual(read(main), ['a file', 'a day', 'one']);
        });

        test('several folders', async () => {
            for (const order of orders.slice(1, 3)) {
                const name = `folders-${order.join('')}`;
                files[`/culture/en-US/${name}.json`] = '{ "a": "Usual", "b": "Usual" }';
                files[`/theme/en-US/${name}.json`] = '{ "b": "Theme" }';
                ['/culture', '/theme'].forEach((folder, i) => { delays[`${folder}/en-US/${name}.json`] = 8 * order[i]; });
                window.ATMF.ResolveCultureResource = function (keyname) {
                    for (const folder of ['/culture', '/theme']) {
                        this.SetCultureDiscoveryPath(folder);
                        resolve(keyname);
                    }
                    this.SetCultureDiscoveryPath('/culture');
                };
                const main = await show(paragraphs(`{@${name}.a} {@${name}.b}`));
                await wait(30);
                assert.deepEqual(read(main), ['Usual Theme'], name);
            }
        });

        test('the folder is set at the first call', async () => {
            Object.assign(files, { '/lazy/en-US/lazy-a.json': '{ "title": "A" }', '/lazy/en-US/lazy-b.json': '{ "title": "B" }' });
            var isReady = false;
            window.ATMF.ResolveCultureResource = function (keyname) {
                if (!isReady) this.SetCultureDiscoveryPath('/lazy');
                isReady = true;
                return resolve(keyname);
            };
            const main = await show(paragraphs('{@lazy-a.title}', '{@lazy-b.title}'));
            assert.deepEqual(read(main), ['A', 'B']);
        });

        test('the culture is set only for some of the files', async () => {
            Object.assign(files, {
                '/culture/fr-FR/terms-page.json': '{ "title": "Pages" }', '/culture/en-US/terms-page.json': '{ "title": "Page" }',
                '/culture/en-US/terms.json': '{ "text": "Terms" }'
            });
            window.ATMF.SetCulture('fr-FR');
            window.ATMF.ResolveCultureResource = function (keyname) {
                if (keyname.startsWith('terms.')) this.SetCulture('en-US');
                return resolve(keyname);
            };
            const main = await show(paragraphs('{@terms-page.title}', '{@terms.text}'));
            assert.deepEqual(read(main), ['Pages', 'Terms']);
            window.ATMF.Rebuild();
            assert.deepEqual(read(main), ['Pages', 'Terms']);

            // A real change
            const count = requests.length;
            window.ATMF.SetCulture('en-US');
            window.ATMF.Rebuild();
            await wait();
            assert.deepEqual(read(main), ['Page', 'Terms']);
            assert.deepEqual(requests.slice(count), ['/culture/en-US/terms-page.json']);
        });

        test('the folder is chosen by the name, and the culture only for some of the files', async () => {
            Object.assign(files, {
                '/culture/en-US/parts-page.json': '{ "title": "Page" }', '/culture/es-ES/parts-page.json': '{ "title": "Página" }',
                '/store/en-US/store-parts.json': '{ "title": "Store" }'
            });
            window.ATMF.ResolveCultureResource = function (keyname) {
                const isStore = keyname.startsWith('store-');
                this.SetCultureDiscoveryPath(isStore ? '/store' : '/culture');
                if (isStore) this.SetCulture('en-US');
                return resolve(keyname);
            };
            const main = await show(paragraphs('{@parts-page.title}', '{@store-parts.title}'));
            const change = async culture => {
                window.ATMF.SetCulture(culture);
                window.ATMF.Rebuild();
                await wait();
                return read(main);
            };
            assert.deepEqual(read(main), ['Page', 'Store']);
            assert.deepEqual(await change('es-ES'), ['Página', 'Store']);
            assert.deepEqual(await change('en-US'), ['Page', 'Store']);

            // What is assigned stays with its language, whatever the function leaves set
            window.__('@parts-page.title', 'Assigned');
            assert.deepEqual(await change('es-ES'), ['Página', 'Store']);
            assert.deepEqual(await change('en-US'), ['Assigned', 'Store']);
        });

        test('the requests are stopped', async () => {
        const urls = ['/templates/stopped.html', '/culture/en-US/stopped.json'];
        Object.assign(files, { [urls[0]]: 'Template', [urls[1]]: '{ "title": "Title" }' });
        for (const url of urls) statuses[url] = 'abort';
        const main = await show(paragraphs('{#template stopped}', '{@stopped.title ?? "Default"}'));
        assert.deepEqual([...main.children].map(element => element.textContent), ['', 'Default']);
        for (const url of urls) delete statuses[url];
        window.ATMF.Rebuild();
        await wait();
        assert.deepEqual([...main.children].map(element => element.textContent), ['Template', 'Title']);
        assert.deepEqual(urls.map(countRequests), [2, 2]);
    });

    test('some of the files are lost with the connection', async () => {
            const places = [['/culture', 'en-US'], ['/theme', 'en-US'], ['/culture', 'pt-PT']];
            const urls = places.map(([folder, culture]) => `${folder}/${culture}/lost.json`);
            urls.forEach((url, i) => { files[url] = `{ "title": "${i}", "text${i}": "Text ${i}" }`; });
            statuses[urls[1]] = 0;
            window.ATMF.ResolveCultureResource = function (keyname) {
                const culture = this.GetCulture();
                for (const [folder, name] of places) {
                    this.SetCultureDiscoveryPath(folder);
                    this.SetCulture(name);
                    resolve(keyname);
                }
                this.SetCultureDiscoveryPath('/culture');
                this.SetCulture(culture);
            };
            const main = await show(paragraphs('{@lost.title} {@lost.text1 ?? "Default"}'));
            await wait(40);
            assert.deepEqual(read(main), ['0 Default']);
            assert.deepEqual(urls.map(countRequests), [1, 1, 1], 'not again and again');

            // The text which is there isn't the right one
            delete statuses[urls[1]];
            window.__('@lost.text1', 'Assigned');
            window.ATMF.Rebuild();
            await wait();
            assert.deepEqual(read(main), ['1 Assigned']);
            window.ATMF.Rebuild();
            await wait();
            assert.deepEqual(urls.map(countRequests), [1, 2, 1]);
        });

        test('the culture is changed for a moment also later', async () => {
            Object.assign(files, {
                '/culture/it-IT/late-page.json': '{ "title": "Pagina" }', '/culture/it-IT/late-menu.json': '{ "home": "Inizio" }',
                '/culture/en-US/late-terms.json': '{ "text": "Terms" }'
            });
            statuses['/culture/it-IT/late-menu.json'] = 0;
            window.ATMF.SetCulture('it-IT');
            let calls = 0;
            window.ATMF.ResolveCultureResource = async function (keyname) {
                calls++;
                const isFound = await Promise.resolve(!keyname.startsWith('late-terms'));
                const culture = this.GetCulture();
                if (!isFound) this.SetCulture('en-US');
                resolve(keyname);
                this.SetCulture(culture);
            };
            const main = await show(paragraphs('{@late-page.title}', '{@late-terms.text}', '{@late-page.none}', '{@late-menu.home}', '{@late-none.title}'));
            await wait(40);
            assert.deepEqual(read(main), ['Pagina', 'Terms', '', '', '']);
            for (const url of ['/culture/it-IT/late-page.json', '/culture/en-US/late-terms.json', '/culture/it-IT/late-menu.json']) assert.equal(countRequests(url), 1, url);
            assert.ok(calls <= 10, `${calls} calls`);

            // After a lost connection
            delete statuses['/culture/it-IT/late-menu.json'];
            window.ATMF.Rebuild();
            await wait(40);
            assert.deepEqual(read(main), ['Pagina', 'Terms', '', 'Inizio', '']);

            // A file which is already there for another culture
            window.ATMF.SetCulture('en-US');
            window.ATMF.Rebuild();
            await wait(40);
            assert.deepEqual(read(main), ['', 'Terms', '', '', '']);
            assert.equal(countRequests('/culture/en-US/late-terms.json'), 1);
        });

        test('some of the texts are there at once', async () => {
            files['/culture/en-US/instant.json'] = '{ "title": "From the file", "text": "Text" }';
            delays['/culture/en-US/instant.json'] = 40;
            window.ATMF.ResolveCultureResource = function (keyname) {
                resolve(keyname);
                return { 'instant.title': 'At once', 'instant.note': 'Note' };
            };
            const main = await show(paragraphs('{@instant.title}', '{@instant.text}', '{@instant.note}'));
            assert.deepEqual(read(main), ['At once', '', 'Note']);
            await wait(40);
            assert.deepEqual(read(main), ['From the file', 'Text', 'Note']);
        });

        test('the texts are written by the site itself', async () => {
            window.ATMF.ResolveCultureResource = () => { };
            const change = (culture, texts) => {
                window.ATMF.SetCulture(culture);
                for (const key in texts) window.ATMF._cachedTranslations[key] ??= texts[key];
                window.ATMF.Rebuild();
            };
            const main = await show(paragraphs('{@site.title}', '{@site.none}'));
            const texts = { 'en-US': { site: true, 'site.title': 'Site' }, 'bg-BG': { site: true, 'site.title': 'Сайт' } };
            for (const culture of ['en-US', 'bg-BG', 'en-US']) {
                change(culture, texts[culture]);
                assert.deepEqual(read(main), [texts[culture]['site.title'], '']);
            }
            change('bg-BG', {});
            assert.deepEqual(read(main), ['Сайт', '']);
        });

        test('the culture is changed before the request', async () => {
            Object.assign(files, { '/culture/en-US/wait-page.json': '{ "title": "Page" }', '/culture/bg-BG/wait-page.json': '{ "title": "Страница", "only": "Само тук" }' });
            let start;
            const isReady = new Promise(resolve => { start = resolve; });
            window.ATMF.ResolveCultureResource = keyname => { isReady.then(() => resolve(keyname)); };
            const main = await show(paragraphs('{@wait-page.title} {@wait-page.only ?? "-"}'));
            const change = async culture => {
                window.ATMF.SetCulture(culture);
                window.ATMF.Rebuild();
                await wait();
                return read(main);
            };
            window.ATMF.SetCulture('bg-BG');
            start();
            await wait();
            assert.deepEqual(read(main), ['Страница Само тук']);
            assert.deepEqual(await change('en-US'), ['Page -']);

            // The files of the next culture are requested first
            for (const name of ['wait-page', 'wait-menu']) {
                files[`/culture/hr-HR/${name}.json`] = '{ "title": "Naslov" }';
                window.ATMF.SetCulture('hr-HR');
                window.ATMF.ResolveCultureResource(name);
            }
            assert.deepEqual(await change('hr-HR'), ['Naslov -']);
            assert.deepEqual(await change('en-US'), ['Page -']);
        });

        test('the site empties the lists to load the texts again', async () => {
            const url = '/culture/en-US/fresh-page.json';
            const urlPath = url.replace('.json', '');
            const own = [
                atmf => { atmf._cachedTranslations = {}; atmf._resolvedCultureNS = []; },
                atmf => { atmf._cachedTranslations = {}; atmf._resolvedCultureNS.length = 0; },
                atmf => {
                    atmf._resolvedCultureNS = atmf._resolvedCultureNS.filter(path => path != urlPath);
                    for (const key in atmf._cachedTranslations) if (key.startsWith('fresh-page.')) delete atmf._cachedTranslations[key];
                },
                // The old texts are shown until the new ones are there
                atmf => { atmf._resolvedCultureNS = []; atmf.ResolveCultureResource('fresh-page.title'); }
            ];
            files[url] = '{ "title": "0", "text": "Text" }';
            const main = await show(paragraphs('{@fresh-page.title} {@fresh-page.text}'));
            window.__('@fresh-page.text', 'Assigned');
            assert.deepEqual(read(main), ['0 Assigned']);
            for (const [i, empty] of own.entries()) {
                files[url] = `{ "title": "${i + 1}", "text": "Text" }`;
                empty(window.ATMF);
                window.ATMF.Rebuild();
                await wait();
                window.ATMF.Rebuild();
                assert.deepEqual(read(main), [`${i + 1} Text`]);
                assert.equal(countRequests(url), i + 2);
            }
        });

        test('the site empties the lists to load the files from {#use} again', async () => {
            files['/culture/en-US/used-again.json'] = '{ "title": "Title" }';
            files['/culture/bg-BG/used-again.json'] = '{ "title": "Заглавие" }';
            const main = await show(paragraphs('{#use @used-again as p}{@p.title}'));
            const change = async (culture, own) => {
                Object.assign(window.ATMF, { _cachedTranslations: {}, _resolvedCultureNS: [] }, own);
                window.ATMF.SetCulture(culture);
                window.ATMF.Rebuild();
                await wait();
                return read(main)[0];
            };
            assert.deepEqual([await change('bg-BG'), await change('en-US'), await change('bg-BG')], ['Заглавие', 'Title', 'Заглавие']);
            files['/culture/bg-BG/used-again.json'] = '{ "title": "Ново" }';
            assert.equal(await change('bg-BG', { _aliases: {} }), 'Ново');
        });

        test('texts which the site has for another language', async () => {
            files['/culture/bg-BG/listed.json'] = '{ "title": "От файла" }';
            window.ATMF._resolvedCultureNS.push('/culture/bg-BG/listed');
            window.ATMF.SetCulture('bg-BG');
            window.ATMF._cachedTranslations['listed.title'] = 'Собствено';
            assert.deepEqual(read(await show(paragraphs('{@listed.title}{@listed.none}'))), ['Собствено']);
            assert.equal(countRequests('/culture/bg-BG/listed.json'), 0);
        });

        test('an object with texts of the site stays as it is', async () => {
            files['/culture/en-US/beside.json'] = '{ "title": "Beside" }';
            window.ATMF._cachedTranslations = Object.freeze({ 'site.title': 'Site' });
            assert.deepEqual(read(await show(paragraphs('{@site.title}, {@beside.title}'))), ['Site, Beside']);
        });

        test('the site empties the lists while a file from {#use} is loading', async () => {
            files['/culture/en-US/used-page.json'] = '{ "title": "Title" }';
            const main = document.querySelector('main');
            main.innerHTML = paragraphs('{#use @used-page as p}{@p.title}');
            await wait(0);
            window.ATMF._resolvedCultureNS = [];
            await wait(40);
            assert.deepEqual(read(main), ['Title']);
        });

        test('several folders one after another with "await"', async () => {
            files['/culture/en-US/awaited.json'] = '{ "a": "Usual", "b": "Usual" }';
            files['/theme/en-US/awaited.json'] = '{ "b": "Theme" }';
            for (const slow of ['/culture', '/theme']) {
                delays['/culture/en-US/awaited.json'] = delays['/theme/en-US/awaited.json'] = 0;
                delays[`${slow}/en-US/awaited.json`] = 20;
                window.ATMF.ResolveCultureResource = async function (keyname) {
                    for (const folder of ['/culture', '/theme']) {
                        await null;
                        this.SetCultureDiscoveryPath(folder);
                        resolve(keyname);
                    }
                    this.SetCultureDiscoveryPath('/culture');
                };
                const main = await show(paragraphs('{@awaited.a} {@awaited.b}'));
                await wait(40);
                assert.deepEqual(read(main), ['Usual Theme'], `${slow} is slow`);
            }
        });

        test('another language for the missing texts with "await"', async () => {
            Object.assign(files, {
                '/culture/en-US/fallback-page.json': '{ "title": "Title", "more": "More" }', '/culture/bg-BG/fallback-page.json': '{ "title": "Заглавие" }'
            });
            window.ATMF.ResolveCultureResource = async function (keyname) {
                const culture = this.GetCulture();
                for (const name of new Set(['en-US', culture])) {
                    await null;
                    this.SetCulture(name);
                    resolve(keyname);
                }
            };
            const main = await show(paragraphs('{@fallback-page.title} {@fallback-page.more}'));
            assert.deepEqual(read(main), ['Title More']);
            window.ATMF.SetCulture('bg-BG');
            window.ATMF.Rebuild();
            await wait();
            assert.deepEqual(read(main), ['Заглавие More']);
        });

        test('the texts are already in the page', async () => {
            window.ATMF._cachedTranslations['embedded.title'] = 'Embedded';
            window.ATMF._resolvedCultureNS.push('/culture/en-US/embedded');
            assert.equal(window.ATMF._cachedTranslations.hasOwnProperty('embedded.title'), true);
            assert.equal(window.ATMF._cachedTranslations.hasOwnProperty('embedded.none'), false);
            const main = await show(paragraphs('{@embedded.title} {@embedded.none ?? "-"}', '{@embedded.hasOwnProperty}'));
            assert.deepEqual(window.ATMF.ResolveCultureResource('embedded.title'), {});
            window.ATMF.Rebuild();
            await wait();
            assert.deepEqual(read(main), ['Embedded -', '']);
            assert.equal(countRequests('/culture/en-US/embedded.json'), 0);

            // One of them is changed, and then the files of another culture are requested
            Object.assign(files, { '/culture/en-US/offer.json': '{ "title": "Offer" }', '/culture/sl-SI/offer.json': '{ "title": "Ponudba" }' });
            await show(paragraphs('{@offer.title}'));
            window.ATMF._cachedTranslations['offer.title'] = 'Special offer';
            window.ATMF.SetCulture('sl-SI');
            window.ATMF.ResolveCultureResource('offer');
            window.ATMF.SetCulture('en-US');
            window.ATMF.Rebuild();
            await wait();
            assert.deepEqual(read(main), ['Special offer']);
        });
    });

    test('default values wait for the file', async () => {
        warnings = [];
        Object.assign(files, { '/culture/en-US/slow.json': '{ "title": "Title" }', '/culture/en-US/slow-menu.json': '{ "home": "Home" }' });
        for (const name of ['slow', 'slow-menu', 'slow-missing']) delays[`/culture/en-US/${name}.json`] = 40;
        const markups = ['{@slow.title ?? "Default"}', '{@slow.other ?? "Default"}', '{@slow-missing.title ?? "Default"}', '{$nothing ?? @slow.other ?? "Default"}',
            '{#use @slow-menu}{@home ?? "Default"}', '{#use @slow-menu}{@other ?? "Default"}', '{/upper {@slow.other ?? "Default"}}', '{$nothing ?? "Default"}', '{@slow.title}'];
        const main = await show(markups.map(markup => `<p data-atmf='${markup}'></p>`).join(''));
        const read = () => [...main.children].map(element => element.textContent);
        assert.deepEqual(read(), ['', '', '', '', '', '', '', 'Default', '']);
        assert.equal(window.__('@slow.other ?? "Default"'), null);
        await new Promise(resolve => setTimeout(resolve, 60));
        assert.deepEqual(read(), ['Title', 'Default', 'Default', 'Default', 'Home', 'Default', 'DEFAULT', 'Default', 'Title']);
        assert.equal(window.__('@slow.other ?? "Default"'), 'Default');
        for (const name of ['slow', 'slow-menu', 'slow-missing']) assert.equal(countRequests(`/culture/en-US/${name}.json`), 1);
        assert.deepEqual(warnings, ['ATMF warning. Can\'t discover namespace at /culture/en-US/slow-missing']);
    });

    test('conditions wait for the file', async () => {
        Object.assign(files, { '/culture/en-US/wait.json': '{ "title": "Title" }' });
        for (const name of ['wait', 'wait-missing', 'wait-assigned']) delays[`/culture/en-US/${name}.json`] = 40;
        window.__('$yes', true);
        const conditions = ['@wait.title', '@wait.other', '@wait-missing.title', '@wait.title == Title', '{@wait.other ?? "x"} == x', '!@wait.title', '@wait.title || $yes', '$no && @wait.title', '@wait-assigned.title'];
        const main = await show(conditions.map(condition => `<p data-atmf='{#if ${condition}}A{#else}B{#end}'></p>`).join('') + '<p data-atmf="{#if @wait.title}A{#elseif $yes}B{#end}"></p>');
        const read = () => [...main.children].map(element => element.textContent).join();
        assert.equal(read(), ',,,,,,A,B,,');
        window.__('@wait-assigned.title', 'Assigned');
        assert.equal(read(), ',,,,,,A,B,A,');
        await wait(60);
        assert.equal(read(), 'A,B,B,A,A,B,A,B,A,A');
    });

    test('a key with the name of a file in {#use} waits for the right file', async () => {
        Object.assign(files, { '/culture/en-US/nav.json': '{ "welcome": "Our home", "about": "Who we are" }', '/culture/en-US/about.json': '{ "title": "About" }' });
        delays['/culture/en-US/nav.json'] = 60;
        const main = await show(`<nav data-atmf='{#use @nav}{@welcome ?? "Home"}, {@about ?? "About"}'></nav><h1 data-atmf="{#use @about}{@title}"></h1><a data-atmf='{@about ?? "About"}'></a>`);
        await wait();
        const read = () => [...main.children].map(element => element.textContent);
        assert.deepEqual(read(), [', ', 'About', '']);
        await wait(60);
        assert.deepEqual(read(), ['Our home, Who we are', 'About', 'Who we are']);
    });

    test('default values without a connection', async () => {
        warnings = [];
        isConnected = false;
        const main = await show('<p data-atmf=\'{@offline.title ?? "Default"}\'></p>');
        isConnected = true;
        assert.equal(main.textContent, 'Default');
        assert.deepEqual(warnings, ['ATMF warning. Can\'t discover namespace at /culture/en-US/offline']);
    });

    test('default values when the culture is changed in the meantime', async () => {
        Object.assign(files, { '/culture/en-US/both.json': '{ "title": "Title" }', '/culture/bg-BG/both.json': '{ "other": "Друго" }' });
        delays['/culture/en-US/both.json'] = 20;
        delays['/culture/bg-BG/both.json'] = 60;
        const main = await show('<p data-atmf=\'{@both.title ?? "Default"}\'></p>');
        const texts = [main.textContent];
        window.ATMF.SetCulture('bg-BG');
        window.ATMF.Rebuild();
        for (let i = 0; i < 5; i++) {
            await wait();
            texts.push(main.textContent);
        }
        window.ATMF.SetCulture('en-US');
        window.ATMF.Rebuild();
        await wait();
        await wait();
        assert.deepEqual([...new Set(texts)], ['', 'Default']);
        assert.equal(main.textContent, 'Title');
    });

    test('default values never flash when the culture is changed while the file is loading', async () => {
        files['/culture/en-US/flash.json'] = '{ "title": "Title" }';
        files['/culture/bg-BG/flash.json'] = '{ "title": "Заглавие" }';
        delays['/culture/en-US/flash.json'] = 40;
        delays['/culture/bg-BG/flash.json'] = 80;
        const main = await show('<p data-atmf=\'{@flash.title ?? "Default"}\'></p>');
        const texts = [main.textContent];
        window.ATMF.SetCulture('bg-BG');
        window.ATMF.Rebuild();
        for (var i = 0; i < 10; i++) {
            await wait(10);
            texts.push(main.textContent);
        }
        window.ATMF.SetCulture('en-US');
        window.ATMF.Rebuild();
        await wait(60);
        assert.deepEqual([...new Set(texts)], ['', 'Заглавие']);
        assert.equal(main.textContent, 'Title');
    });

    test('translations are requested again after a lost connection', async () => {
        const urls = ['/culture/en-US/back.json', '/culture/en-US/back-menu.json'];
        for (const url of urls) {
            files[url] = '{ "title": "Title" }';
            statuses[url] = 0;
        }
        delays[urls[1]] = 10;
        const main = await show('<p data-atmf=\'{@back.title ?? "Default"} {@back-menu.title ?? "Default"}\'></p>');
        assert.equal(main.textContent, 'Default Default');
        assert.deepEqual(urls.map(countRequests), [1, 1], 'not again and again');

        // With the next change of the page. The default values are already there, so they don't wait.
        delete statuses[urls[0]];
        for (const culture of ['bg-BG', 'en-US']) {
            window.ATMF.SetCulture(culture);
            window.ATMF.Rebuild();
        }
        assert.equal(main.textContent, 'Default Default');
        await wait(40);
        assert.equal(main.textContent, 'Title Default');
        delete statuses[urls[1]];
        window.ATMF.Rebuild();
        await wait(40);
        window.ATMF.Rebuild();
        assert.equal(main.textContent, 'Title Title');
        assert.deepEqual(urls.map(countRequests), [2, 3]);

        // With the next assigned variable, also with a name from {#use}
        files['/culture/en-US/back-use.json'] = '{ "title": "Title" }';
        statuses['/culture/en-US/back-use.json'] = 0;
        await show('<p data-atmf="{$time}{#use @back-use}{@title}"></p>');
        delete statuses['/culture/en-US/back-use.json'];
        window.__('$time', 1);
        await wait();
        assert.equal(main.textContent, '1Title');

        // Also with a new element
        files['/culture/en-US/back-new.json'] = '{ "title": "New" }';
        statuses['/culture/en-US/back-new.json'] = 0;
        await show('<p data-atmf="{@back-new.title}"></p>');
        assert.equal(main.textContent, '');
        delete statuses['/culture/en-US/back-new.json'];
        main.insertAdjacentHTML('beforeend', '<p data-atmf="{@back-new.title}"></p>');
        await wait(40);
        assert.equal(main.textContent, 'NewNew');
    });

    test('default values do not wait for the other files', async () => {
        files['/culture/en-US/late.json'] = '{ "home": "Home" }';
        delays['/culture/en-US/late.json'] = 80;
        const main = await show('<p data-atmf=\'{#use @late}{@shop.none ?? "Default"}\'></p>');
        assert.equal(main.textContent, 'Default');
        await wait(80);
    });

    test('an error in JSON is not a translation', async () => {
        warnings = [];
        files['/culture/en-US/error.json'] = '{ "title": "Not found" }';
        statuses['/culture/en-US/error.json'] = 404;
        const main = await show('<p data-atmf=\'{@error.title ?? "Default"}\'></p>');
        assert.equal(main.textContent, 'Default');
        assert.deepEqual(warnings, ["ATMF warning. Can't discover namespace at /culture/en-US/error"]);
    });

    test('translations which are assigned before the file is loaded are kept', async () => {
        files['/culture/en-US/assigned.json'] = '{ "title": "Title", "text": "Text" }';
        const main = await show('');
        window.__('@assigned.title', 'Assigned');
        main.innerHTML = '<p data-atmf="{@assigned.text} {@assigned.title}"></p>';
        await wait();
        await wait();
        assert.equal(main.textContent, 'Text Assigned');
    });

    test('assigned translations and templates are shown everywhere', async () => {
        Object.assign(files, {
            '/culture/en-US/store.json': '{ "title": "Title", "email": "E-mail" }',
            '/templates/store-title.html': '{#use @store}{@title}',
            '/templates/store-outer.html': '({#template store-inner})',
            '/templates/store-inner.html': '{@store.title}'
        });
        window.__('$part', 'store-inner');
        const main = await show(`<p data-atmf="{#template store-title}"></p><p data-atmf="{#template store-outer}"></p><p data-atmf="{@store.title}"></p><p data-atmf="{#template $part}"></p>
            <form data-atmf='<label>{@store.mail ?? "E-mail"}</label><input>'></form>`);
        for (let i = 0; i < 3; i++) await wait();
        const read = () => [...main.querySelectorAll('p')].map(element => element.textContent);
        assert.deepEqual(read(), ['Title', '(Title)', 'Title', 'Title']);

        const input = main.querySelector('input');
        window.__('@store.title', 'Assigned');
        assert.deepEqual(read(), ['Assigned', '(Assigned)', 'Assigned', 'Assigned']);
        window.__('#template store-inner', '[{@store.title}]');
        assert.deepEqual(read(), ['Assigned', '([Assigned])', 'Assigned', '[Assigned]']);
        assert.equal(main.querySelector('input'), input, 'nothing is changed in the form');
        window.__('@store.mail', 'Your e-mail');
        assert.equal(main.querySelector('label').textContent, 'Your e-mail');
    });

    test('translations are assigned with the names from {#use} too', async () => {
        files['/culture/en-US/label.json'] = '{ "caption": "Caption", "hint": "Hint" }';
        files['/templates/label.html'] = '{#use @label as lbl}{@lbl.caption} {@lbl.more ?? "none"}';
        const main = await show('<p data-atmf="{#use @label}{@caption}"></p><p data-atmf="{#template label}"></p><p data-atmf="{@label.hint}"></p>');
        await wait();
        const read = () => [...main.children].map(element => element.textContent);
        assert.deepEqual(read(), ['Caption', 'Caption none', 'Hint']);
        assert.equal(window.__('@lbl.caption'), 'Caption');
        window.__('@caption', 'Assigned');
        assert.deepEqual(read(), ['Assigned', 'Caption none', 'Hint']);
        window.__('@lbl.caption', 'Named');
        window.__('@lbl.more', 'more');
        assert.deepEqual(read(), ['Assigned', 'Named more', 'Hint']);
    });

    test('assigned settings of an extension are shown everywhere', async () => {
        var currency = 'EUR';
        window.ATMFEngine.extensions.Register('test-currency', { Get: () => currency, Set: (args, value) => { currency = value; } });
        files['/templates/price.html'] = '5 {/test-currency}';
        const main = await show('<p data-atmf="{#template price}"></p><p data-atmf="{/lower {/test-currency}}"></p>');
        window.__('/test-currency', 'USD');
        assert.deepEqual([...main.children].map(element => element.textContent), ['5 USD', 'usd']);
    });

    test('conditions and default values follow the variables', async () => {
        const markups = ['{$total ?? 0}', '{$total??$limit}', '{#if $total>100}big{#elseif $total == $limit}limit{#elseif $total}small{#else}none{#end}', '{#if !$total}none{#end}'];
        window.__('$limit', 50);
        const main = await show(markups.map(markup => `<p data-atmf="${markup}"></p>`).join(''));
        const read = () => [...main.children].map(element => element.textContent).join(' ');
        assert.equal(read(), '0 50 none none');
        window.__('$total', 50);
        assert.equal(read(), '50 50 limit ');
        window.__('$total ?? 0', '101');
        assert.equal(read(), '101 101 big ');
        window.__('$limit', 200);
        window.__('$total', 5);
        assert.equal(read(), '5 5 small ');

        // The older way
        window.ATMF.vars.total = 7;
        window.ATMF.Rebuild('$total');
        assert.equal(read(), '7 7 small ');
    });

    test('Rebuild() with a name finds it next to an operator', async () => {
        Object.assign(window.ATMF.vars, { amount: 0, off: 0 });
        const main = await show('<p data-atmf="{#if $amount==5}five{#end}"></p><p data-atmf="{#if 4<$amount}more{#end}"></p><p data-atmf="{#if $off||$amount}some{#end}"></p><p data-atmf="{#if $amount&&!$off}on{#end}"></p><p data-atmf="{$amount??none}"></p>');
        const read = () => [...main.children].map(element => element.textContent).join();
        assert.equal(read(), ',,,,0');
        window.ATMF.vars.amount = 5;
        window.ATMF.Rebuild('$amount');
        assert.equal(read(), 'five,more,some,on,5');
        window.__('$amount??none', 6);
        assert.equal(read(), ',more,some,on,6');

        // Not the ones which have it only in a template, so what is typed there stays
        window.ATMF.templates.amount = '{$amount}<input>';
        await show('<p data-atmf="{#template amount}"></p><p data-atmf="{$user.amount ?? $amount}"></p>');
        main.querySelector('input').value = 'typed';
        window.ATMF.vars.amount = 7;
        window.ATMF.Rebuild('$amount');
        assert.equal(read(), '6,7');
        assert.equal(main.querySelector('input').value, 'typed');
        window.ATMF.Rebuild('#template amount');
        assert.equal(read(), '7,7');
        window.ATMF.vars.amount = 6;

        // The values are set again, also if they are the same
        await show('<input data-atmf="{$amount}">');
        main.firstChild.value = 'typed';
        window.ATMF.Rebuild('$amount');
        assert.equal(main.firstChild.value, '6');
    });

    test('nested elements of an inserted subtree are observed', async () => {
        window.__('$status', 'ready');
        document.querySelector('main').innerHTML = '<div><p><b id="nested" data-atmf="{$status}"></b></p></div>';
        await wait();
        const nested = document.getElementById('nested');
        assert.equal(nested.innerHTML, 'ready');
        window.__('$status', 'changed');
        assert.equal(nested.innerHTML, 'changed');

        document.querySelector('main').innerHTML = '';
        await wait();
        assert.ok(!window.ATMF._observations.includes(nested), 'removed elements are released');
    });

    test('moved elements stay as they are', async () => {
        window.__('$status', 'ready');
        files['/templates/dialog.html'] = '<input data-atmf="{$status}"><button data-atmf="{$status}"></button>';
        const main = await show('<ul><li data-atmf="<b>{$status}</b>"></li><li data-atmf="<i>{$status}</i>"></li></ul><dialog><div data-atmf="{#template dialog}"></div></dialog>');
        for (let i = 0; i < 2; i++) await wait();
        const [list, dialog] = main.children;
        const [bold, input] = [list.querySelector('b'), dialog.querySelector('input')];
        input.value = 'typed';

        list.append(list.firstChild); // Sorting
        dialog.remove();
        await wait();
        assert.ok(!window.ATMF._observations.includes(input));
        main.append(dialog); // Opened again
        await wait();
        assert.equal(list.querySelector('b'), bold);
        assert.equal(dialog.querySelector('input'), input);
        assert.equal(input.value, 'typed');

        window.__('$status', 'changed');
        await wait();
        assert.equal(list.textContent, 'changedchanged');
        assert.equal(dialog.querySelector('input').value, 'changed');
        assert.equal(dialog.querySelector('button').textContent, 'changed');
    });

    test('a dialog which is opened again', async () => {
        window.__('$person', { name: 'Ann', note: '' });
        const main = await show('<form><input data-atmf="{$person.name}"><input data-atmf="{$person.note}"></form>');
        const form = main.firstChild;
        const read = () => [...form.children].map(input => input.value);
        const reopen = async change => {
            form.remove();
            await wait();
            change();
            main.append(form);
            await wait();
        };
        form.lastChild.value = 'typed';
        await reopen(() => window.__('$status', 'closed'));
        assert.deepEqual(read(), ['Ann', 'typed']);

        // The note of the next person is empty too
        await reopen(() => window.__('$person', { name: 'Bob', note: '' }));
        assert.deepEqual(read(), ['Bob', '']);

        form.lastChild.value = 'typed';
        await reopen(() => { window.ATMF.vars.person = { name: 'Eve', note: '' }; window.ATMF.Rebuild(); });
        assert.deepEqual(read(), ['Eve', '']);
    });

    test('new elements are filled only once', async () => {
        const clicks = [];
        const main = await show('');
        for (const isObserved of [true, false]) {
            const box = document.createElement('div');
            if (isObserved) main.append(box);
            box.dataset.atmf = '{#template #inline}';
            box.innerHTML = '<template></template><button>Click</button>';
            box.firstChild.textContent = '<button>Click</button>';
            if (isObserved) window.ATMF.ObserveElement(box);
            else {
                main.append(box);
                await Promise.resolve();
            }
            box.querySelector('button').addEventListener('click', () => clicks.push(isObserved));
            await wait();
            box.querySelector('button').click();
        }
        assert.deepEqual(clicks, [true, false]);
    });

    test('inline templates are used as they are', async () => {
        const main = await show(`<div data-atmf="[{#template #inline}]"><textarea>$& $' $$ {$missing ?? "$&"}</textarea></div>`);
        assert.equal(main.textContent, "[$& $' $$ $&]");
    });

    test('removed elements are not observed any more', async () => {
        const main = await show('<section data-atmf="{$box}"></section>');
        window.__('$box', '<b data-atmf="{$status}"></b>');
        await wait();
        const section = main.firstChild;
        const bold = section.firstChild;
        assert.ok(window.ATMF._observations.includes(bold));

        section.dataset.atmf = '{$status}';
        section.remove();
        await wait();
        assert.ok(!window.ATMF._observations.includes(section));
        assert.ok(!window.ATMF._observations.includes(bold));
    });

    test('files which arrive later do not clear what is typed', async () => {
        files['/templates/profile.html'] = '<input>{@people.guest}{#template slow}{#template slow-missing}';
        files['/templates/slow.html'] = '';
        delays['/templates/slow.html'] = delays['/templates/slow-missing.html'] = 60;
        const main = await show('<p data-atmf="{#template profile}"></p>');
        await wait();
        main.querySelector('input').value = 'typed';
        await new Promise(resolve => setTimeout(resolve, 80));
        assert.equal(countRequests('/templates/slow.html'), 1);
        assert.equal(main.querySelector('input').value, 'typed');
        assert.equal(main.textContent, 'guest');
    });

    test('a file which changes nothing does not clear what is typed', async () => {
        delays['/culture/en-US/notes.json'] = 40;
        files['/culture/en-US/notes.json'] = '{ "title": "Title" }';
        window.__('$email', 'ann@');
        const main = await show(`<form><div data-atmf='<b>{@notes.text ?? $note}</b><input>'></div><div data-atmf='{#if @notes.flag && $note}!{#end}<input>'></div><input data-atmf="{$email}{#if @notes.text}!{#end}"><p data-atmf="{@notes.title}"></p></form>`);
        const form = main.firstChild;
        window.__('$note', '');
        for (const input of main.querySelectorAll('input')) input.value = 'typed';
        await wait(60);
        assert.equal(main.querySelector('p').textContent, 'Title');
        const getTyped = () => [...main.querySelectorAll('input')].map(input => input.value);
        assert.deepEqual(getTyped(), ['typed', 'typed', 'typed']);

        // Also when the form is closed and opened again
        form.remove();
        await wait();
        main.append(form);
        await wait();
        assert.deepEqual(getTyped(), ['typed', 'typed', 'typed']);
        window.__('$note', 'Note');
        assert.equal(main.querySelector('b').textContent, 'Note');
    });

    test('content callbacks may change variables and remove themselves', async () => {
        window.__('$n', 0);
        window.__('$isReady', false);
        const main = await show('<p data-atmf="{$n}"></p><p data-atmf="{#if $isReady}ready{#else}waiting{#end}"></p>');
        const calls = [];
        const once = element => {
            calls.push(element.textContent);
            window.__('$isReady', true);
        };
        const permanent = (element, output) => {
            calls.push(output);
            window.ATMF.RemoveContentCallback(permanent);
            window.ATMF.ContentCallback(next);
        };
        const next = element => calls.push('next ' + element.textContent);
        window.ATMF.ContentCallback(once);
        window.__('$n', 1);
        assert.equal(main.textContent, '1ready');
        window.ATMF.ContentCallback(permanent, {}, true);
        window.ATMF.ContentCallback(null);
        for (const n of [2, 3, 4]) window.__('$n', n);
        assert.deepEqual(calls, ['1', '2', 'next 3']);
    });

    test('the attribute may be added later', async () => {
        window.__('$status', 'ready');
        const main = await show('<p>old</p><section><p data-atmf="">old</p></section>');
        for (const element of main.querySelectorAll('p')) element.dataset.atmf = 'It is {$status}';
        await wait();
        assert.deepEqual([...main.querySelectorAll('p')].map(element => element.innerHTML), ['It is ready', 'It is ready']);
        window.__('$status', 'changed');
        assert.deepEqual([...main.querySelectorAll('p')].map(element => element.innerHTML), ['It is changed', 'It is changed']);
    });

    test('default texts', async () => {
        files['/templates/error.html'] = '<div><p data-atmf="{$error}">Error message</p></div>';
        window.__('$error', '');
        const main = await show('<div data-atmf="{#template error}"></div><p data-atmf="">Own text</p>');
        for (const text of ['', 'Wrong password', '']) {
            window.__('$error', text);
            await wait();
            assert.equal(main.textContent, text + 'Own text');
        }
    });

    test('elements without the attribute are skipped', async () => {
        const main = await show('<p data-atmf="{$status}"></p><p data-atmf="{$status}"></p>');
        delete main.firstChild.dataset.atmf;
        window.__('$status', 'ready');
        assert.equal(main.lastChild.innerHTML, 'ready');
    });

    test('extensions which assign a variable', async () => {
        const fills = [];
        window.ATMFEngine.extensions.Register('test-number', () => {
            window.__('$number', window.__('$number') + 1);
            fills.push(window.__('$number'));
            return window.__('$number');
        });
        window.__('$number', 0);
        const main = await show('<h4 data-atmf="{/test-number}"></h4>'.repeat(20) + '<i data-atmf=" of {$number}"></i>');
        assert.equal(main.textContent, '1234567891011121314151617181920 of 20');
        assert.equal(fills.length, 20);
    });

    test('another instance has translations of its own', async () => {
        files['culture/en-US/letter.json'] = '{ "title": "Title" }';
        const letters = [new window.ATMFEngine(false), new window.ATMFEngine(false)];
        assert.deepEqual(letters.map(letter => letter.Rend('{@letter.title}')), ['', '']);
        await wait();
        assert.deepEqual(letters.map(letter => letter.Rend('{@letter.title}')), ['Title', 'Title']);

        // They stay with their culture
        letters[0].__('@letter.title', 'Assigned');
        letters[0].SetCulture('bg-BG');
        assert.deepEqual(letters.map(letter => letter.Rend('{@letter.title}')), ['', 'Title']);
        letters[0].SetCulture('en-US');
        assert.deepEqual(letters.map(letter => letter.Rend('{@letter.title}')), ['Assigned', 'Title']);
        await wait();
    });

    test('another instance with an own discovery of the language resources', async () => {
        const { ResolveCultureResource: resolve } = window.ATMFEngine.prototype;
        files['culture/en-US/letter-late.json'] = '{ "title": "Late" }';
        const late = new window.ATMFEngine(false);
        late.ResolveCultureResource = async function (keyname) {
            await null;
            resolve.call(this, keyname);
        };
        assert.equal(late.Rend('{@letter-late.title}'), '');
        await wait();
        assert.equal(late.Rend('{@letter-late.title}'), 'Late');

        // It makes the requests by itself
        Object.assign(files, { '/api/letter-own.json': '{ "title": "Own" }', 'culture/en-US/letter-other.json': '{ "title": "Other" }' });
        const own = new window.ATMFEngine(false);
        own.ResolveCultureResource = function (keyname) {
            const name = keyname.split('.')[0];
            if (name != 'letter-own') return resolve.call(this, keyname);
            if (this._resolvedCultureNS.includes(name)) return {};

            this._resolvedCultureNS.push(name);
            const request = new XMLHttpRequest();
            request.addEventListener('load', () => {
                this._cachedTranslations = { ...this._cachedTranslations, [`${name}.title`]: request.response.title };
                this.Rebuild(`@${keyname}`);
            });
            request.responseType = 'json';
            request.open('GET', `/api/${name}.json`);
            request.send();
            return {};
        };
        assert.equal(own.Rend('{@letter-own.title ?? "Default"}'), 'Default');
        own.Rebuild();
        assert.equal(own.Rend('{@letter-other.title}'), '');
        await wait();
        own.Rebuild();
        assert.equal(own.Rend('{@letter-own.title ?? "Default"} {@letter-other.title}'), 'Own Other');
        assert.equal(countRequests('/api/letter-own.json'), 1);
    });

    test('the folder of another instance with an own template discovery', async () => {
        const atmf = new window.ATMFEngine(false);
        atmf.DiscoverTemplate = name => atmf.SetTemplate(name, `Own ${name}`);
        atmf.SetTemplateDiscoveryPath('/own');
        assert.equal(atmf.Rend('{#template card}'), '');
        await wait();
        assert.equal(atmf.Rend('{#template card}'), 'Own card');
    });

    test('templates of another instance which has no folder', async () => {
        const atmf = new window.ATMFEngine(false);
        atmf.SetTemplate('card', 'Card');
        warnings = [];
        assert.equal(atmf.Rend('{#template card}{#template nowhere}'), 'Card');
        await wait();
        assert.equal(atmf.Rend('{#template card}{#template nowhere}'), 'Card');
        assert.deepEqual(warnings, ['ATMF warning. Can\'t discover template at ./nowhere.html']);

        // Without a connection
        statuses['./lost.html'] = 0;
        await assert.rejects(new window.ATMFEngine(false).DiscoverTemplate('lost'), name => name == 'lost');
    });

    test('another instance does not change the page', async () => {
        window.__('$name', 'Ann');
        const main = await show('<b data-atmf="{$name} {@shop.title}"></b>');
        const letter = new window.ATMFEngine();
        letter.SetCultureDiscoveryPath('/culture');
        letter.SetCulture('bg-BG');
        window.__('$name', 'Bob');
        letter.Rend('{@shop.title}');
        await wait();
        window.ATMFEngine.latestInstance = window.ATMF;
        assert.equal(letter.Rend('{$name} {@shop.title}'), 'Bob Магазин');
        assert.equal(main.textContent, 'Ann Shop');
    });

    test('missing and broken language resources', async () => {
        warnings = [];
        const main = await show('<p data-atmf="[{@broken.title}{@missing.title}]"></p>');
        assert.equal(main.textContent, '[]');
        assert.deepEqual(warnings, ['broken', 'missing'].map(name => `ATMF warning. Can't discover namespace at /culture/en-US/${name}`));
    });

    test('the culture can be changed at any time', async () => {
        const main = await show('<p data-atmf="{@shop.title}"></p>');
        const change = async culture => { window.ATMF.SetCulture(culture); window.ATMF.Rebuild(); await wait(); };
        assert.equal(main.textContent, 'Shop');
        await change('bg-BG');
        assert.equal(main.textContent, 'Магазин');

        // Every file is requested only once
        const count = requests.length;
        for (const [culture, text] of [['en-US', 'Shop'], ['bg-BG', 'Магазин'], ['en-US', 'Shop']]) {
            window.ATMF.SetCulture(culture);
            window.ATMF.Rebuild();
            assert.equal(main.textContent, text);
        }
        await wait();
        assert.equal(requests.length, count);

        // A translation which is assigned by code belongs only to its culture
        await change('de-DE');
        window.__('@shop.title', 'Laden');
        assert.equal(main.textContent, 'Laden');
        await change('en-US');
        assert.equal(main.textContent, 'Shop');
        await change('de-DE');
        assert.equal(main.textContent, 'Laden');

        // The answer for the previous culture comes last
        Object.assign(files, { '/culture/en-US/last.json': '{ "title": "Last" }', '/culture/bg-BG/last.json': '{ "title": "Последен" }' });
        delays['/culture/en-US/last.json'] = 40;
        window.ATMF.SetCulture('en-US');
        main.innerHTML = '<p data-atmf="{@last.title}"></p>';
        await wait(5);
        await change('bg-BG');
        assert.equal(main.textContent, 'Последен');
        await wait(60);
        assert.equal(main.textContent, 'Последен');
        await change('en-US');
        assert.equal(main.textContent, 'Last');

        // Also if it's the current one again
        delays['/culture/en-US/twice.json'] = 40;
        files['/culture/en-US/twice.json'] = '{ "title": "Twice" }';
        main.innerHTML = '<p data-atmf=\'{@twice.title ?? "Default"}\'></p>';
        await wait(5);
        await change('bg-BG');
        assert.equal(main.textContent, 'Default');
        window.ATMF.SetCulture('en-US');
        window.ATMF.Rebuild();
        assert.equal(main.textContent, '');
        await wait(60);
        assert.equal(main.textContent, 'Twice');
        assert.equal(countRequests('/culture/en-US/twice.json'), 1);
    });

    test('the folder of the translations can be changed at any time', async () => {
        Object.assign(files, { '/culture/en-US/place.json': '{ "title": "Usual", "text": "Text" }', '/new/en-US/place.json': '{ "title": "New" }' });
        const main = await show('<p data-atmf=\'{@place.title} {@place.text ?? "-"}\'></p>');
        assert.equal(main.textContent, 'Usual Text');
        for (const [folder, text] of [['/new/', 'New -'], ['/culture', 'Usual Text'], ['/new', 'New -'], ['/culture', 'Usual Text']]) {
            window.ATMF.SetCultureDiscoveryPath(folder);
            window.ATMF.Rebuild();
            await wait();
            assert.equal(main.textContent, text);
        }
        for (const folder of ['/culture', '/new']) assert.equal(countRequests(`${folder}/en-US/place.json`), 1);
    });

    test('an extension which chooses the culture for a part of the page', async () => {
        const { extensions } = window.ATMFEngine;
        extensions.Register('culture', ([culture], atmf) => { (atmf ?? window.ATMF).SetCulture(culture); return ''; });
        Object.assign(files, { '/culture/en-US/part.json': '{ "title": "Part", "only": "Only English" }', '/culture/bg-BG/part.json': '{ "title": "Част" }' });
        const count = requests.length;
        const main = await show(`<p data-atmf='{/culture "bg-BG"}{@part.title} {/culture "en-US"}{@part.title}'></p>
            <p data-atmf='{/culture "bg-BG"}{@part.title}{@part.only ?? "-"}'></p><p data-atmf='{/culture "en-US"}{@part.title}, {@part.only}'></p>`);
        await wait(60);
        const texts = ['Част Part', 'Част-', 'Part, Only English'];
        const read = () => [...main.children].map(element => element.textContent);
        assert.deepEqual(read(), texts);
        window.ATMF.Rebuild();
        assert.deepEqual(read(), texts);
        await wait();
        assert.deepEqual(requests.slice(count), ['/culture/bg-BG/part.json', '/culture/en-US/part.json']);
        await show('');
        window.ATMF.SetCulture('en-US');
    });

    test('the culture can be changed while a file is loading', async () => {
        Object.assign(files, { '/culture/en-US/early.json': '{ "title": "Title" }', '/culture/bg-BG/early.json': '{ "title": "Заглавие" }' });
        delays['/culture/en-US/early.json'] = 20;
        const main = await show('');
        main.innerHTML = '<p data-atmf="{@early.title}"></p>';
        await wait(5);
        window.ATMF.SetCulture('bg-BG'); // Without Rebuild()
        await wait(60);
        const text = main.textContent;
        window.ATMF.SetCulture('en-US');
        window.ATMF.Rebuild();
        await wait(40);
        assert.deepEqual([text, main.textContent], ['Заглавие', 'Title']);
    });

    test('the culture can not lead to another place', async () => {
        const main = await show('<p data-atmf="[{@shop.title}]"></p>');
        for (const culture of ['../../api/users/7#', '..', '/evil.example', '\\\\evil.example', 'en-US/shop.json?', '%2e%2e/api', '.\t./api']) {
            const count = requests.length;
            warnings = [];
            window.ATMF.SetCulture(culture);
            window.ATMF.Rebuild();
            await wait();
            assert.equal(requests.length, count, culture);
            assert.deepEqual(warnings.slice(0, 1), [`ATMF warning. "${culture}" is not a culture`]);
            assert.equal(main.textContent, '[]');
        }
        window.ATMF.SetCulture('en-US');
        window.ATMF.Rebuild();
        await wait();
        assert.equal(main.textContent, '[Shop]');
    });

    test('math extensions are available', () => assert.equal(window.ATMF.Rend('{/sum 1 2}'), '3'));

    test('functions for texts from the first version', () => {
        assert.equal('a-b-c'.substr_count('-'), 2);
        assert.equal('--a-b--'.trimChars('-'), 'a-b');
        assert.equal(' a '.trimChars(), 'a');
    });
});
