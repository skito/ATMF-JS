import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { JSDOM } from 'jsdom';

const { window } = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' });
Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });

const { act, createElement: h, Fragment, memo, StrictMode, useEffect } = await import('react');
const { createRoot } = await import('react-dom/client');
const { ATMF, ATMFEngine, ATMFProvider, Template, trustedHTML, useATMF } = await import('../src/atmf/react/index.js');

/* Files on the server. They arrive when the test calls respond(). An error means no connection, a number is a status. */

const files = {};
const requests = [];
const waiting = [];

globalThis.fetch = url => new Promise((resolve, reject) => {
    requests.push(url);
    waiting.push(() => {
        const file = files[url] ?? 404;
        if (file instanceof Error) return reject(file);

        const status = typeof file == 'number' ? file : 200;
        const text = typeof file == 'object' ? JSON.stringify(file) : String(file);
        resolve({ ok: status == 200, status: status, url: url, text: async () => text });
    });
});

const nextTask = () => new Promise(resolve => setTimeout(resolve));
const respond = async () => {
    while (waiting.length > 0)
        await act(async () => {
            for (const answer of waiting.splice(0)) answer();
            await nextTask();
        });
};

/* Page */

const roots = [];
const render = async (element, options, Wrapper = StrictMode) => {
    const engine = options instanceof ATMFEngine ? options : new ATMFEngine(options);
    const container = document.body.appendChild(document.createElement('main'));
    const root = createRoot(container);
    roots.push(root);
    await act(() => root.render(h(Wrapper, null, h(ATMFProvider, { engine }, element))));
    return { engine, container, root, find: selector => container.querySelector(selector) };
};

const type = (input, value) => act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value);
    input.dispatchEvent(new window.Event(input.tagName == 'SELECT' ? 'change' : 'input', { bubbles: true }));
});
const click = element => act(() => element.click());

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
    requests.length = waiting.length = 0;
    for (const url in files) delete files[url];
    expectMessages();
});

describe('Quick start', () => {
    function App() {
        const { __, set, bind, culture, setCulture } = useATMF();
        return h(Fragment, null,
            h('h1', null, __('@page.title')),
            h('input', bind('$user.name')),
            h('p', null, __('@page.hello', __('$user.name'))),
            h('button', { onClick: () => set('$count', count => count + 1) }, '+'),
            h('b', null, __('@page.items', __('$count'))),
            h(Template, { name: 'product', vars: { product: { name: 'Tea & <Coffee>' } } }),
            h('select', { value: culture, onChange: event => setCulture(event.target.value) },
                h('option', null, 'en-US'),
                h('option', null, 'bg-BG')));
    }

    test('everything follows the variables and the culture', async () => {
        files['/culture/en-US/page.json'] = { title: 'My shop', hello: 'Hello, $0!', items: ['$0 items', 'One item'] };
        files['/culture/bg-BG/page.json'] = { title: 'Моят магазин', hello: 'Здравей, $0!', items: ['$0 продукта', 'Един продукт'] };
        files['/templates/product.html'] = '<h3>{$product.name}</h3> {@page.hello $user.name}';

        const { find } = await render(h(App), { vars: { user: { name: 'Ann' }, count: 1 } });
        assert.equal(find('h1').textContent, '');
        await respond();
        assert.deepEqual(requests.sort(), ['/culture/en-US/page.json', '/templates/product.html']);
        assert.equal(find('h1').textContent, 'My shop');
        assert.equal(find('p').textContent, 'Hello, Ann!');
        assert.equal(find('b').textContent, 'One item');
        assert.equal(find('div').innerHTML, '<h3>Tea &amp; &lt;Coffee&gt;</h3> Hello, Ann!');

        await type(find('input'), 'Мария "M"');
        await click(find('button'));
        assert.equal(find('p').textContent, 'Hello, Мария "M"!');
        assert.equal(find('b').textContent, '2 items');
        assert.equal(find('div').textContent, 'Tea & <Coffee> Hello, Мария "M"!');

        await type(find('select'), 'bg-BG');
        assert.equal(find('h1').textContent, 'My shop', 'the old culture stays until the new one is loaded');
        await respond();
        assert.equal(find('h1').textContent, 'Моят магазин');
        assert.equal(find('b').textContent, '2 продукта');
        assert.equal(find('div').textContent, 'Tea & <Coffee> Здравей, Мария "M"!');
        assert.equal(find('select').value, 'bg-BG');
    });

    test('without a provider', async () => {
        files['/culture/bg-BG/page.json'] = { hello: 'Здравей, $0!' };
        ATMF.SetCulture('bg-BG');
        ATMF.vars.name = 'Иван';

        const container = document.createElement('div');
        const root = createRoot(container);
        roots.push(root);
        await act(() => root.render(h(() => {
            const { __ } = useATMF();
            return __('@page.hello', __('$name'));
        })));
        await respond();
        assert.equal(container.textContent, 'Здравей, Иван!');
        await act(() => { ATMF.vars.name = 'Мария'; });
        assert.equal(container.textContent, 'Здравей, Мария!');
    });
});

describe('Variables', () => {
    const Print = ({ name }) => JSON.stringify(useATMF().__(name)) ?? '';

    test('can be changed from everywhere', async () => {
        const { engine, container } = await render(h(Print, { name: '$user.name' }), { vars: { user: { name: 'Ann' } } });
        const expect = async (name, change) => {
            await act(change);
            assert.equal(container.textContent, JSON.stringify(name));
        };

        await expect('Ann', () => { });
        await expect('Bob', () => engine.Set('$user.name', 'Bob'));
        await expect('Bobby', () => engine.Set('$user.name', name => name + 'by'));
        await expect('Kim', () => engine.Set('$user', { name: 'Kim' }));
        await expect('Lee', () => { engine.vars.user = { name: 'Lee' }; });
        await expect('Max', () => { engine.vars = { user: { name: 'Max' } }; });
        await expect(null, () => { delete engine.vars.user; });
        await expect('Zoe', () => engine.Set('$user.name', 'Zoe'));
    });

    test('are replaced, not changed in place', () => {
        const user = { name: 'Ann', tags: ['a', 'b'] };
        const engine = new ATMFEngine({ vars: { user } });
        engine.Set('$user.tags.1', 'c');
        engine.Set('$user.address.city', 'Sofia');
        assert.deepEqual(engine.vars.user, { name: 'Ann', tags: ['a', 'c'], address: { city: 'Sofia' } });
        assert.deepEqual(user, { name: 'Ann', tags: ['a', 'b'] });
    });

    test('changed in place and assigned again', async () => {
        const list = [1];
        const { engine, container } = await render(h(Print, { name: '$list' }), { vars: { list } });
        list.push(2);
        await act(() => engine.Set('$list', list));
        assert.equal(container.textContent, '[1,2]');
    });

    test('the same value is not a change', async () => {
        const App = () => {
            const { __, set } = useATMF();
            const [items, user] = [__('$items'), __('$user')];
            useEffect(() => {
                set('$items', items => items.length > 5 ? items.slice(0, 5) : items);
                set('$user', () => user);
            });
            return `${items.length} ${user.name}`;
        };
        const { engine, container } = await render(h(App), { vars: { items: [1, 2], user: { name: 'Ann' } } });
        assert.equal(container.textContent, '2 Ann');
        await act(() => engine.Set('$items', [1, 2, 3, 4, 5, 6, 7]));
        assert.equal(container.textContent, '5 Ann');
    });

    test('are null until they have a value', async () => {
        const { engine, container } = await render(h(Print, { name: '$count' }));
        const received = [];
        await act(() => engine.Set('$count', count => {
            received.push(count);
            return count + 1;
        }));
        assert.deepEqual(received, [null]);
        assert.equal(container.textContent, '1');
    });

    test('getters which return a new list every time', async () => {
        class Cart {
            list = [{ name: 'Tea', count: 1 }, { name: 'Coffee', count: 0 }];
            get items() { return this.list.filter(item => item.count > 0); }
        }
        const App = () => h('p', null, useATMF().__('$cart.items').map(item => item.name).join(), h(Template, { markup: '{#each $cart.items as $item}-{$item.name}{#end}' }));
        const { engine, container } = await render(h(App), { vars: { cart: new Cart() } });
        assert.equal(container.textContent, 'Tea-Tea');
        await act(() => engine.Set('$cart.list', [{ name: 'Milk', count: 2 }]));
        assert.equal(container.textContent, 'Milk-Milk');
    });

    test('a change of one field never changes the others', () => {
        const engine = new ATMFEngine({ vars: { user: JSON.parse('{ "name": "Ann", "__proto__": { "isAdmin": true } }') } });
        engine.Set('$user.name', 'Bob');
        assert.equal(engine.Rend('{$user.name}{#if $user.isAdmin} is an admin{#end}'), 'Bob');
    });

    test('lists which are filled by number', async () => {
        const Answers = () => {
            const { __ } = useATMF();
            return __('$answers').map((answer, index) => `${index}=${answer.text} `);
        };
        const { engine, container } = await render(h(Fragment, null, h(Answers), h(Template, { markup: '{#each $answers as $answer}[{$answer.text}]{#end}' })), { vars: { answers: [] } });
        await act(() => engine.Set('$answers.2.text', 'a'));
        assert.equal(container.textContent, '2=a [a]');
        await act(() => engine.Set('$answers.4.text', 'b'));
        assert.equal(container.textContent, '2=a 4=b [a][b]', 'the empty positions are still empty');
    });

    test('keys with dots are written where they are read', () => {
        const engine = new ATMFEngine({ vars: { 'user.name': 'Ann', 'user.address': { city: 'Sofia', street: 'Main' }, form: { 'a.b': 1, c: { d: 2 } } } });
        engine.Set('$user.name', 'Bob');
        engine.Set('$user.address.city', 'Varna');
        engine.Set('$form.a.b', 5);
        engine.Set('$form.c.d', 6);
        assert.deepEqual({ ...engine.vars }, { 'user.name': 'Bob', 'user.address': { city: 'Varna', street: 'Main' }, form: { 'a.b': 5, c: { d: 6 } } });

        // A new object replaces all of them
        engine.Set('$user', { name: 'Eve' });
        assert.equal(engine.Rend('{$user.name}{$user.address.city}'), 'Eve');
    });

    test('only the components which use them are rendered', async () => {
        const renders = { a: 0, b: 0 };
        const Counter = ({ name }) => {
            const { __ } = useATMF();
            renders[name]++;
            return __('$' + name);
        };
        const { engine, container } = await render(h(Fragment, null, h(Counter, { name: 'a' }), h(Counter, { name: 'b' })), { vars: { a: 1, b: 1 } }, Fragment);
        await act(() => engine.Set('$a', 2));
        await act(() => engine.Set('$a', 2));
        await act(() => engine.Set('$other', 1));
        assert.equal(container.textContent, '21');
        assert.deepEqual(renders, { a: 2, b: 1 });
    });

    test('the functions change only when their output does', async () => {
        const views = [];
        const View = ({ label }) => {
            const view = useATMF();
            views.push(view);
            return `${label}${view.__('$a')}`;
        };
        const engine = new ATMFEngine({ vars: { a: 1 } });
        const { root } = await render(h(View, { label: 'x' }), engine, Fragment);
        await act(() => root.render(h(Fragment, null, h(ATMFProvider, { engine }, h(View, { label: 'y' })))));
        assert.equal(views.length, 2);
        assert.equal(views[1], views[0]);

        await act(() => engine.Set('$a', 2));
        assert.equal(views.length, 3);
        assert.notEqual(views[2].__, views[0].__);
        assert.notEqual(views[2].bind, views[0].bind);
        assert.equal(views[2].set, views[0].set);
        assert.equal(views[2].setCulture, views[0].setCulture);
        assert.equal(views[2].bind('$a').onChange, views[0].bind('$a').onChange);
    });

    test('random changes never leave an old text on the page', async () => {
        // The same "random" numbers every time
        let seed = 7;
        const random = max => (seed = seed * 16807 % 2147483647) % max;
        const markup = '{$a "-" $b.x}{@p.x $a}';
        const readers = [
            __ => __('$a'), __ => __('$b.x'), __ => __('$b.y'), __ => JSON.stringify(__('$b')),
            __ => __('@p.x', __('$a')), __ => __('@p.y', __('$b.x'), __('$a'))
        ];
        const read = (__, index) => {
            const reader = readers[(__('$b.y') % 2 ? index : index * 3 + 1) % (readers.length + 1)];
            return reader ? String(reader(__)) : null;
        };
        const Reader = ({ index }) => {
            const { __ } = useATMF();
            return h('i', null, read(__, index) ?? h(Template, { markup }));
        };
        const { engine, container } = await render(Array.from({ length: 21 }, (_, index) => h(Reader, { key: index, index })), {
            vars: { a: 0, b: { x: 0, y: 0 } },
            translations: { p: { x: 'x $0', y: 'y $0 $1' } }
        });

        for (let round = 0; round < 150; round++) {
            await act(() => {
                const key = ['$a', '$b.x', '$b.y', '$b'][random(4)];
                engine.Set(key, key == '$b' ? { x: random(5), y: random(5) } : random(5));
            });
            const texts = [...container.querySelectorAll('i')].map(element => element.textContent);
            assert.deepEqual(texts, texts.map((_, index) => read(engine.__, index) ?? engine.Rend(markup)));
        }
    });
});

describe('Inputs', () => {
    const Form = () => {
        const { bind } = useATMF();
        return h('form', null,
            h('input', { id: 'name', ...bind('$user.name') }),
            h('textarea', { id: 'note', ...bind('$note') }),
            h('input', { id: 'age', type: 'number', ...bind('$age') }),
            h('input', { id: 'volume', type: 'range', ...bind('$volume') }),
            h('input', { id: 'agree', type: 'checkbox', ...bind('$agree') }),
            h('input', { id: 'free', type: 'radio', ...bind('$plan', 'free') }),
            h('input', { id: 'pro', type: 'radio', ...bind('$plan', 'pro') }),
            h('input', { id: 'tea', type: 'checkbox', ...bind('$drinks', 'tea') }),
            h('input', { id: 'coffee', type: 'checkbox', ...bind('$drinks', 'coffee') }),
            h('select', { id: 'size', ...bind('$size') }, h('option', null, 'S'), h('option', null, 'L')),
            h('select', { id: 'colors', multiple: true, ...bind('$colors') }, h('option', null, 'red'), h('option', null, 'blue')));
    };

    test('the variables follow the inputs', async () => {
        const { engine, find } = await render(h(Form), { vars: { plan: 'free', colors: [] } });
        await type(find('#name'), 'Ann');
        await type(find('#note'), 'a\nb');
        await type(find('#age'), '42');
        await type(find('#volume'), '7');
        await click(find('#agree'));
        await click(find('#pro'));
        await click(find('#coffee'));
        await click(find('#tea'));
        await type(find('#size'), 'L');
        await act(() => {
            for (const option of find('#colors').options) option.selected = true;
            find('#colors').dispatchEvent(new window.Event('change', { bubbles: true }));
        });
        assert.deepEqual({ ...engine.vars }, {
            user: { name: 'Ann' }, note: 'a\nb', age: 42, volume: 7, agree: true, plan: 'pro', drinks: ['coffee', 'tea'], size: 'L', colors: ['red', 'blue']
        });

        await type(find('#age'), '');
        await click(find('#agree'));
        await click(find('#coffee'));
        assert.deepEqual([engine.vars.age, engine.vars.agree, engine.vars.drinks], [null, false, ['tea']]);
    });

    test('the inputs follow the variables', async () => {
        const { engine, find } = await render(h(Form), { vars: { colors: [] } });
        const read = () => [find('#name').value, find('#age').value, find('#agree').checked, find('#free').checked, find('#pro').checked,
            find('#tea').checked, find('#size').value, [...find('#colors').selectedOptions].map(option => option.value)];

        assert.deepEqual(read(), ['', '', false, false, false, false, 'S', []]);
        await act(() => { engine.vars = { user: { name: 'Ann' }, age: 5, agree: true, plan: 'free', drinks: ['tea'], size: 'L', colors: ['blue'] }; });
        assert.deepEqual(read(), ['Ann', '5', true, true, false, true, 'L', ['blue']]);
        await act(() => { engine.vars = { plan: 'pro', colors: ['red'] }; });
        assert.deepEqual(read(), ['', '', false, false, true, false, 'S', ['red']]);
    });

    test('checkboxes with a number, as in the data from PHP', async () => {
        const names = ['one', 'zero', 'textOne', 'textZero'];
        const { engine, container } = await render(h(() => {
            const { bind } = useATMF();
            return names.map(name => h('input', { key: name, type: 'checkbox', ...bind('$' + name) }));
        }), { vars: { one: 1, zero: 0, textOne: '1', textZero: '0' } });

        const inputs = [...container.querySelectorAll('input')];
        assert.deepEqual(inputs.map(input => input.checked), [true, false, true, false]);
        for (const input of inputs) await click(input);
        assert.deepEqual(inputs.map(input => input.checked), [false, true, false, true]);
        assert.deepEqual({ ...engine.vars }, { one: false, zero: true, textOne: false, textZero: true });
    });

    test('other inputs with the same numbers', async () => {
        const { find } = await render(h(() => {
            const { bind } = useATMF();
            return h('form', null,
                h('input', { id: 'text', ...bind('$count') }),
                h('input', { id: 'number', type: 'number', ...bind('$count') }),
                h('textarea', { id: 'note', ...bind('$count') }),
                h('select', { id: 'size', ...bind('$count') }, h('option', null, '0'), h('option', null, '1')));
        }), { vars: { count: 1 } });
        assert.deepEqual(['text', 'number', 'note', 'size'].map(id => find('#' + id).value), ['1', '1', '1', '1']);
    });

    test('options can be objects', async () => {
        const plans = [{ name: 'free' }, { name: 'pro' }];
        const Plans = () => {
            const { bind } = useATMF();
            return plans.map(plan => h('input', { key: plan.name, id: plan.name, type: 'radio', ...bind('$plan', plan) }));
        };
        const { engine, find } = await render(h(Plans), { vars: { plan: plans[0] } });
        await click(find('#pro'));
        assert.equal(engine.vars.plan, plans[1]);
        assert.deepEqual([find('#free').checked, find('#pro').checked], [false, true]);

        // Some components report the chosen one again
        let atmf;
        await render(h(() => { atmf = useATMF(); }), engine);
        await act(() => atmf.bind('$plan').onChange(plans[1]));
        await act(() => atmf.bind('$plan', plans[1]).onChange());
        assert.equal(engine.vars.plan, plans[1]);
    });

    test('components from other libraries', async () => {
        let atmf;
        const { engine } = await render(h(() => { atmf = useATMF(); }));
        await act(() => atmf.bind('$date').onChange('2026-12-24', { reason: 'click' }));
        await act(() => atmf.bind('$tags').onChange({ target: { name: 'tags', value: ['a'] } }));
        await act(() => atmf.bind('$tags').onChange(tags => [...tags, 'b']));
        await act(() => atmf.bind('$link').onChange({ url: '/x', target: '_blank' }));
        assert.deepEqual({ ...engine.vars }, { date: '2026-12-24', tags: ['a', 'b'], link: { url: '/x', target: '_blank' } });
    });

    test('memoized inputs are not rendered without a reason', async () => {
        const renders = [];
        const Input = memo(({ name, value, onChange }) => {
            renders.push(name);
            return h('input', { name, value, onChange });
        });
        const Rows = () => {
            const { __, bind } = useATMF();
            return __('$rows').map((row, index) => h(Input, { key: index, ...bind(`$rows.${index}.name`) }));
        };
        const { find } = await render(h(Rows), { vars: { rows: [{ name: 'a' }, { name: 'b' }] } }, Fragment);
        for (const text of ['x', 'xy', 'xyz']) await type(find('input'), text);
        assert.deepEqual(renders, ['rows.0.name', 'rows.1.name', 'rows.0.name', 'rows.0.name', 'rows.0.name']);
    });
});

describe('Translations', () => {
    const translations = {
        page: {
            hello: 'Hello, $0! It is $1.',
            items: ['$0 items', 'One item'],
            link: 'Read <b>$0</b>',
            default: 'Default'
        },
        'shop/cart': { title: 'Cart' }
    };

    test('values', () => {
        const { __ } = new ATMFEngine({ translations });
        assert.equal(__('@page.hello', 'Ann', 5), 'Hello, Ann! It is 5.');
        assert.equal(__('@page.hello', null), 'Hello, ! It is $1.');
        assert.equal(__('@page.link', 'terms'), 'Read <b>terms</b>');
        assert.deepEqual([0, 1, 2].map(count => __('@page.items', count)), ['0 items', 'One item', '2 items']);
        assert.equal(__('@shop/cart.title'), 'Cart');
        assert.equal(__('@page.default'), 'Default');
    });

    test('empty while loading, null when missing', async () => {
        files['/culture/en-US/page.json'] = { title: 'Title' };
        const { container } = await render(h(() => {
            const { __ } = useATMF();
            return JSON.stringify([__('@page.title'), __('@page.missing'), __('@page.missing') ?? 'Default', __('@nofile.title')]);
        }));
        assert.equal(container.textContent, '["","","",""]');
        await respond();
        assert.equal(container.textContent, '["Title",null,"Default",null]');
        expectMessages(/@nofile \(en-US\) is not loaded. .*404/, /@page\.missing is not translated \(en-US\)/);
    });

    test('fallback culture', async () => {
        files['/culture/bg-BG/page.json'] = { title: 'Заглавие' };
        files['/culture/en-US/page.json'] = { title: 'Title', more: 'More' };
        files['/culture/en-US/other.json'] = { title: 'Other' };
        const App = () => {
            const { __ } = useATMF();
            return [__('@page.title'), __('@page.more'), __('@other.title')].join();
        };

        const { container } = await render(h(App), { culture: 'bg-BG', fallbackCulture: 'en-US' });
        await respond();
        assert.equal(container.textContent, 'Заглавие,More,Other');
        expectMessages(/@other \(bg-BG\) is not loaded/);

        // The same, but it's set later
        const later = await render(h(App), { culture: 'bg-BG' });
        await respond();
        assert.equal(later.container.textContent, 'Заглавие,,');
        expectMessages(/@other \(bg-BG\) is not loaded/, /@page\.more is not translated/);
        await act(() => later.engine.SetFallbackCulture('en-US'));
        await respond();
        assert.equal(later.container.textContent, 'Заглавие,More,Other');
    });

    test('nothing disappears while the fallback culture is loading', async () => {
        files['/culture/bg-BG/page.json'] = { title: 'Заглавие' };
        files['/culture/bg-BG/menu.json'] = { home: 'Начало' };
        files['/culture/en-US/page.json'] = { title: 'Title', more: 'More' };
        const App = () => {
            const { __, loading } = useATMF('@page');
            return h(Fragment, null, [loading, __('@page.title'), __('@page.more') ?? 'Default', __('@menu.home')].join('|'),
                h(Template, { markup: ' {@page.title}' }), h(Template, { markup: ' {@page.more}', fallback: ' ...' }));
        };
        const { container } = await render(h(App), { culture: 'bg-BG', fallbackCulture: 'en-US' });

        // One file after the other
        const texts = [container.textContent];
        const answer = async url => {
            const [respondToIt] = waiting.splice(requests.indexOf(url), 1);
            requests.splice(requests.indexOf(url), 1);
            await act(async () => {
                respondToIt();
                await nextTask();
            });
            texts.push(container.textContent);
        };
        await answer('/culture/bg-BG/page.json');
        await answer('/culture/bg-BG/menu.json');
        await answer('/culture/en-US/page.json');
        assert.deepEqual(texts, ['true||| ...', 'false|Заглавие|| Заглавие ...', 'false|Заглавие||Начало Заглавие ...', 'false|Заглавие|More|Начало Заглавие More']);
        await respond();
        expectMessages(/@menu \(en-US\) is not loaded/);
    });

    test('nested keys', () => {
        const engine = new ATMFEngine({ translations: { page: { form: { title: 'Form' }, 'menu.title': 'Menu' } } });
        assert.equal(engine.__('@page.menu.title'), 'Menu');
        expectMessages(/"form" in @page \(en-US\) must be a text\. Nested keys are written as "form\.title"/);

        new ATMFEngine({ translations: { page: { items: { one: 'a', fwe: 'b', other: 'c' }, days: { one: 'a', few: 'b' }, menu: { other: { title: 'c' } } } } });
        expectMessages(/"items" in @page .+ Plurals have only the forms zero, one, two, few, many and other/, /"days" in @page .+ and always "other" or "many"/,
            /"menu" in @page .+ Nested keys are written as "menu\.other"/);
    });

    describe('Plurals', () => {
        const english = { items: { one: '$0 item', other: '$0 items' }, days: { one: 'a day', other: '$0 days' }, old: ['$0 many', 'one'] };
        const polish = { items: { one: '$0 plik', few: '$0 pliki', many: '$0 plików' } };
        const App = () => {
            const { __, set } = useATMF();
            return h('button', { onClick: () => set('$count', count => count + 1) }, [__('@page.items', __('$count')), __('@page.days', __('$count')), __('@page.old', __('$count'))].join(),
                h(Template, { markup: ' <b>{@page.items $count}</b>' }));
        };

        test('follow the number and the culture', async () => {
            files['/culture/en-US/page.json'] = english;
            files['/culture/pl-PL/page.json'] = polish;
            const { engine, container, find } = await render(h(App), { culture: 'pl-PL', fallbackCulture: 'en-US', vars: { count: 1 } });
            await respond();
            assert.equal(container.textContent, '1 plik,a day,one 1 plik');
            await click(find('button'));
            assert.equal(container.textContent, '2 pliki,2 days,2 many 2 pliki');
            await act(() => engine.Set('$count', 25));
            assert.equal(container.textContent, '25 plików,25 days,25 many 25 plików');
            await act(() => { engine.SetCulture('en-US'); });
            await respond();
            assert.equal(container.textContent, '25 items,25 days,25 many 25 items');
        });

        test('a text of the fallback culture uses the rules of its own language', () => {
            for (const culture of ['ja-JP', 'ru-RU', 'fr-FR']) {
                const engine = new ATMFEngine({ culture, fallbackCulture: 'en-US', translations: { page: { title: '-' } } });
                engine._SetTranslations('en-US', { page: english });
                assert.equal([0, 1, 21].map(count => engine.__('@page.items', count)).join(), '0 items,1 item,21 items', culture);
            }
        });

        test('one object for several cultures', async () => {
            const engine = new ATMFEngine({ culture: 'fr-FR', fallbackCulture: 'en-US' });
            engine.DiscoverCulture = () => english;
            const { container } = await render(h(() => useATMF().__('@page.items', 0)), engine);
            assert.equal(container.textContent, '0 item');
            await act(() => engine.SetCulture('en-US'));
            assert.equal(container.textContent, '0 items');
            assert.deepEqual(english.items, { one: '$0 item', other: '$0 items' }, 'it is not changed');
        });

        test('the same forms replace the ones of a culture with other rules', async () => {
            let isLost = true;
            const engine = new ATMFEngine({ culture: 'pt-BR', fallbackCulture: 'pt-PT' });
            engine.DiscoverCulture = async culture => {
                if (isLost && culture == 'pt-BR') throw new TypeError('Failed to fetch');
                return { files: { one: '$0 arquivo', other: '$0 arquivos' } };
            };
            const { container } = await render(h(() => useATMF().__('@page.files', 0)), engine);
            await act(nextTask);
            assert.equal(container.textContent, '0 arquivos');
            expectMessages(/@page \(pt-BR\) is not loaded/);
            isLost = false;
            await act(() => engine.Preload('@page'));
            assert.equal(container.textContent, '0 arquivo');
        });

        test('with the name "default"', async () => {
            const plural = { one: '$0 error', other: '$0 errors' };
            const read = async content => {
                const engine = new ATMFEngine();
                engine.DiscoverCulture = async () => content;
                await engine.Preload('@page');
                return ['@page.default', '@page.title', '@page.one'].map(name => engine.__(name, 2) ?? '-').join();
            };
            assert.equal(await read({ title: 'Title', default: plural }), '2 errors,Title,-');
            assert.equal(await read(JSON.stringify({ title: 'Title', default: plural })), '2 errors,Title,-');
            assert.equal(await read({ ...plural, default: plural }), '-,-,2 error', 'a module');
            assert.equal(await read({ __esModule: true, default: plural }), '-,-,2 error', 'a module');
            messages.length = 0; // The missing ones
        });

        test('a new file does not render the others again', async () => {
            files['/culture/en-US/page.json'] = english;
            files['/culture/en-US/late.json'] = { title: 'Late' };
            let count = 0;
            const Items = memo(() => { count++; return useATMF().__('@page.items', 2); });
            const { engine, container } = await render(h(Items), {}, Fragment);
            await respond();
            assert.equal(container.textContent, '2 items');
            const before = count;
            engine.__('@late.title');
            await respond();
            assert.equal(engine.__('@late.title'), 'Late');
            assert.equal(count, before);
        });

        test('the values are only data', async () => {
            const translations = { page: { items: { one: '<a href="$1:$2">$0</a>', other: '<i title="$1">$0 {$secret}</i> $1' } } };
            const { find, container } = await render(h(Template, { markup: '{@page.items $a $b $c}' }), { translations, vars: { a: 1, b: 'javascript', c: 'alert(1)', secret: 'S' } });
            assert.match(find('a').getAttribute('href'), /^unsafe:/);
            const other = await render(h(Template, { markup: '{@page.items $a $b}' }), { translations, vars: { a: 2, b: '"><b>{$secret}</b>', secret: 'S' } });
            assert.equal(other.container.textContent, '2 S "><b>{$secret}</b>');
            assert.equal(other.find('b'), null);
        });
    });
});

describe('Wrong names', () => {
    test('are never parsed and change nothing', () => {
        const engine = new ATMFEngine({ translations: { page: { hello: 'Hello, $0!' } }, vars: { name: 'Ann' } });
        for (const name of ['page.hello', '@page.hello $name', '{$name}', '$name "x"', '$name ?? x', '$name??x', '#template x', '', null])
            assert.equal(engine.__(name), null);
        expectMessages(...Array.from({ length: 9 }, () => /is not a variable \(\$user\.name\), a translation/));

        assert.equal(engine.__('$name', 'Bob'), 'Ann');
        for (const name of ['name', '@page.hello', '/date "format"']) engine.Set(name, 'x');
        assert.deepEqual({ ...engine.vars }, { name: 'Ann' });
        expectMessages(/__\(\) only reads, use set\("\$name", value\)/, /"name" can't be changed/, /"@page\.hello" can't be changed/, /can't be changed/);
    });

    test('every message is shown only once', () => {
        const engine = new ATMFEngine();
        for (let i = 0; i < 5; i++) engine.Set('name', i);
        expectMessages(/"name" can't be changed/);
    });
});

describe('Culture', () => {
    const Title = () => {
        const { __, culture } = useATMF();
        return `${culture} ${__('@page.title')} ${__('@menu.home')}`;
    };
    const addCulture = (culture, name) => {
        files[`/culture/${culture}/page.json`] = { title: name };
        files[`/culture/${culture}/menu.json`] = { home: name };
    };

    test('is changed at once, the last call wins', async () => {
        for (const culture of ['en-US', 'bg-BG', 'de-DE']) addCulture(culture, culture.substr(0, 2));
        const { engine, container } = await render(h(Title));
        await respond();
        assert.equal(container.textContent, 'en-US en en');

        const texts = new Set();
        const observer = new window.MutationObserver(() => texts.add(container.textContent));
        observer.observe(container, { childList: true, characterData: true, subtree: true });
        engine.SetCulture('bg-BG');
        engine.SetCulture('de-DE');
        await respond();
        await nextTask();
        observer.disconnect();
        assert.deepEqual([...texts], ['de-DE de de']);
        assert.equal(document.documentElement.lang, '', 'the page itself is not touched');
    });

    test('stays the same without a connection', async () => {
        addCulture('en-US', 'en');
        addCulture('bg-BG', 'bg');
        const { engine, container } = await render(h(Title));
        await respond();

        const tryAgain = async problem => {
            files['/culture/bg-BG/menu.json'] = problem;
            await act(() => { engine.SetCulture('bg-BG'); });
            await respond();
            assert.equal(container.textContent, 'en-US en en', 'not even the loaded part is shown');
        };
        await tryAgain(new TypeError('Failed to fetch'));
        expectMessages(/@menu \(bg-BG\) is not loaded\. Failed to fetch/, /bg-BG can't be loaded, so the culture is still en-US/);
        for (const problem of [503, 429, 408, 'ChunkLoadError', 'TimeoutError', 'AbortError']) {
            await tryAgain(typeof problem == 'number' ? problem : Object.assign(new Error(problem), { name: problem }));
            expectMessages(new RegExp(`@menu \\(bg-BG\\) is not loaded\\. .*${problem}`));
        }

        // The next try is successful
        addCulture('bg-BG', 'bg');
        await act(() => { engine.SetCulture('bg-BG'); });
        await respond();
        assert.equal(container.textContent, 'bg-BG bg bg');
    });

    test('is changed even if some files are not translated yet', async () => {
        addCulture('en-US', 'en');
        files['/culture/bg-BG/page.json'] = { title: 'bg' };
        for (const [fallbackCulture, expected] of [['en-US', 'bg-BG bg en'], ['', 'bg-BG bg null']]) {
            const { engine, container } = await render(h(Title), { fallbackCulture });
            await respond();
            await act(() => { engine.SetCulture('bg-BG'); });
            await respond();
            assert.equal(container.textContent, expected);
            expectMessages(/@menu \(bg-BG\) is not loaded\. .*404/);
        }
    });

    test('names with @ are only unknown cultures', async () => {
        const names = [];
        const engine = new ATMFEngine({ translations: { page: { title: 'Title' } } });
        engine.DiscoverCulture = async (culture, namespace) => {
            names.push(namespace);
            if (names.length > 10) throw new TypeError('Too many requests');
        };
        for (const culture of ['en-US@page', 'en-US', 'en-US@']) await engine.SetCulture(culture);
        assert.deepEqual(names, ['page@page', '@page']);
        assert.equal(engine.GetCulture(), 'en-US@');
        expectMessages(/@page@page \(en-US\) is not loaded/, /@@page \(en-US\) is not loaded/);
    });

    test('names of files may contain @', async () => {
        const App = () => {
            const { __ } = useATMF();
            return [__('@@acme/ui.save'), __('@mail@2x.title')].join();
        };
        const engine = new ATMFEngine();
        engine.DiscoverCulture = async (culture, namespace) => ({ 'en-US': { '@acme/ui': { save: 'Save' }, 'mail@2x': { title: 'Mail' } }, 'bg-BG': { '@acme/ui': { save: 'Запази' }, 'mail@2x': { title: 'Поща' } } })[culture][namespace];
        const { container } = await render(h(App), engine);
        await act(nextTask);
        assert.equal(container.textContent, 'Save,Mail');

        const loading = engine.SetCulture('bg-BG');
        assert.equal(engine.GetCulture(), 'en-US', 'the files are loaded first');
        await act(() => loading);
        assert.equal(container.textContent, 'Запази,Поща');
    });

    test('loaded files are not requested again', async () => {
        addCulture('en-US', 'en');
        addCulture('bg-BG', 'bg');
        const { engine, container } = await render(h(Title));
        for (const culture of ['bg-BG', 'en-US', 'bg-BG']) {
            await respond();
            await act(() => { engine.SetCulture(culture); });
        }
        await respond();
        assert.equal(container.textContent, 'bg-BG bg bg');
        assert.equal(requests.length, 4);
    });
});

describe('Templates', () => {
    test('variables, labels and attributes', async () => {
        const templates = {
            card: '<h3>{$product.name}</h3>{#if $product.isNew}<i>{$new}</i>{#end}{#label price}<b>{$product.price}</b>{#endlabel}',
            page: '{#each $products as $product}{#template card price}{#end}'
        };
        const ref = { current: null };
        const { engine, container } = await render(h(Fragment, null,
            h(Template, { name: 'card', vars: { product: { name: 'Tea', isNew: true, price: 5 } }, as: 'article', className: 'card', id: 'x', ref }),
            h(Template, { name: 'card', label: 'price', vars: { product: { price: 7 } } }),
            h(Template, { name: 'page' }),
            h(Template, { markup: '{$new "!"}', as: 'p' }),
            h(Template, { markup: '{@page.title}' }),
            h(Template, null)
        ), { templates, translations: { page: { title: '<b>Title</b>' } }, vars: { new: 'New', products: [{ price: 1 }, { price: 2 }], product: { name: 'Hidden' } } });

        const rest = '<span><b>Title</b></span><span></span>';
        assert.equal(container.innerHTML, '<article class="card" id="x"><h3>Tea</h3><i>New</i><b>5</b></article><div><b>7</b></div><div><b>1</b><b>2</b></div><p>New!</p>' + rest);
        assert.equal(ref.current, container.firstChild);

        await act(() => engine.SetTemplate('card', 'changed {$new}'));
        await act(() => engine.Set('$new', 'x'));
        assert.equal(container.innerHTML, '<article class="card" id="x">changed x</article><div></div><div></div><p>x!</p>' + rest);
    });

    test('are shown when everything in them is loaded', async () => {
        files['/templates/page.html'] = '<h1>{@page.title}</h1>{#template footer}';
        files['/templates/footer.html'] = '<i>{@footer.text}</i>';
        files['/culture/en-US/page.json'] = { title: 'Title' };
        files['/culture/en-US/footer.json'] = { text: 'Footer' };
        const { container } = await render(h(Template, { name: 'page', fallback: h('u', null, 'Loading...') }));

        const outputs = [container.innerHTML];
        while (waiting.length > 0) {
            await act(async () => {
                waiting.shift()();
                await nextTask();
            });
            if (outputs.at(-1) != container.innerHTML) outputs.push(container.innerHTML);
        }
        assert.deepEqual(outputs, ['<div><u>Loading...</u></div>', '<div><h1>Title</h1><i>Footer</i></div>']);
        assert.equal(requests.length, 4);
    });

    test('the previous content stays while the next one is loading', async () => {
        files['/templates/a.html'] = 'A';
        files['/templates/b.html'] = 'B';
        const { engine, container } = await render(h(() => h(Template, { name: useATMF().__('$name'), fallback: 'Loading...' })), { vars: { name: 'a' } });
        await respond();
        await act(() => engine.Set('$name', 'b'));
        assert.equal(container.textContent, 'A');
        await respond();
        assert.equal(container.textContent, 'B');
    });

    test('are not written again without a change', async () => {
        const Page = () => {
            const { __ } = useATMF();
            return h('div', { title: __('$other') }, h(Template, { markup: '<input>{$a}', vars: { a: 'x' } }));
        };
        const { engine, find } = await render(h(Page), { vars: { other: 1 } });
        const input = find('input');
        input.value = 'typed';
        await act(() => engine.Set('$other', 2));
        assert.equal(find('input'), input);
    });

    test('a local variable without a value hides the global one', async () => {
        const { engine, container, root } = await render(null, { vars: { note: 'global' } });
        for (const [vars, expected] of [[{ note: undefined }, '[]'], [{}, '[global]'], [{ note: undefined }, '[]'], [{ note: 'x' }, '[x]'], [undefined, '[global]']]) {
            await act(() => root.render(h(ATMFProvider, { engine }, h(Template, { markup: '[{$note}]', vars }))));
            assert.equal(container.textContent, expected);
        }
    });

    test('missing', async () => {
        const { container } = await render(h(Template, { name: 'missing', fallback: 'Loading...' }));
        assert.equal(container.textContent, 'Loading...');
        await respond();
        assert.equal(container.textContent, '');
        expectMessages(/#template missing is not loaded. .*404/);
    });
});

describe('Conditions and default values', () => {
    test('follow the variables', async () => {
        const markup = '{$nickname ?? $user.name ?? "guest"}: {#if $count > 10}many{#elseif $count == 1}one{#elseif $count}{$count}{#else}none{#end}';
        const { engine, container } = await render(h(Template, { markup }));
        const read = async (name, value) => {
            await act(() => engine.Set(name, value));
            return container.textContent;
        };
        assert.equal(container.textContent, 'guest: none');
        assert.equal(await read('$user.name', 'Ann'), 'Ann: none');
        assert.equal(await read('$nickname', 'Annie'), 'Annie: none');
        assert.equal(await read('$count', 1), 'Annie: one');
        assert.equal(await read('$count', '11'), 'Annie: many');
        assert.equal(await read('$count', 5), 'Annie: 5');
        assert.equal(await read('$nickname', ''), 'Ann: 5');
    });

    test('defaults wait for the file', async () => {
        files['/culture/en-US/page.json'] = { title: 'Title' };
        const show = markup => h(Template, { as: 'p', markup, fallback: '...' });
        const { container } = await render(h(Fragment, null,
            show('{@page.title ?? "Default"}'), show('{@page.other ?? "Default"}'), show('{@nofile.title ?? "Default"}'), show('{#use @page}{@other ?? "Default"}'),
            show('{$nothing ?? @page.title}'), show('{$nothing ?? "Default"}'), show('{#if @page.title == Title}yes{#else}no{#end}')));
        const read = () => [...container.children].map(element => element.textContent).join();
        assert.equal(read(), '...,...,...,...,...,Default,...');
        await respond();
        assert.equal(read(), 'Title,Default,Default,Default,Title,Default,yes');
        expectMessages(/@nofile \(en-US\) is not loaded/); // Nothing about the ones with a default
    });

    test('conditions wait for the file', async () => {
        files['/culture/en-US/page.json'] = {
            state: '{#if @shop.open == "yes"}Open{#else}Closed{#end}', none: '{#if @nofile.open}Open{#else}Closed{#end}', known: '{#if $yes || @shop.open}Known{#end}',
            used: '{#use @shop}{#if @open}Open{#else}Closed{#end}{#if !@open}Closed{#end}'
        };
        files['/culture/en-US/shop.json'] = { open: 'yes' };
        const texts = [];
        const { container } = await render(h(() => {
            const { __ } = useATMF('@page');
            const text = ['state', 'none', 'known', 'used'].map(key => __('@page.' + key)).join('|');
            if (texts.at(-1) !== text) texts.push(text);
            return text;
        }), { vars: { yes: true } });
        await respond();
        assert.deepEqual(texts, ['|||', '||Known|', 'Open|Closed|Known|Open']);
        assert.equal(container.textContent, 'Open|Closed|Known|Open');
        expectMessages(/@nofile \(en-US\) is not loaded/);
    });

    test('only the missing keys from {#use} wait for the fallback culture', async () => {
        const translations = { page: { title: 'Заглавие', sale: 'Разпродажба', 'menu.home': 'Начало' } };
        files['/culture/en-US/page.json'] = { title: 'Title', promo: 'Sale' };
        const show = markup => h(Template, { as: 'p', markup: '{#use @page}' + markup, fallback: '...' });
        const section = h(Template, { as: 'p', markup: '{#use @page.menu}{@home}', fallback: '...' });
        const { container } = await render(h(Fragment, null, section, show('{@title}'), show('{#if @sale}yes{#else}no{#end}'), show('{@title} {#if @promo}yes{#else}no{#end}'), show('{#if @nothing}yes{#else}no{#end}')),
            { culture: 'bg-BG', fallbackCulture: 'en-US', translations });
        const read = () => [...container.children].map(element => element.textContent);
        assert.deepEqual(read(), ['Начало', 'Заглавие', 'yes', '...', '...']);
        await respond();
        assert.deepEqual(read(), ['Начало', 'Заглавие', 'yes', 'Заглавие yes', 'no']);
    });

    test('defaults wait for the files in {#use} outside of the components too', async () => {
        files['/culture/en-US/page.json'] = { title: 'Title' };
        const engine = new ATMFEngine();
        const read = () => engine.Rend('{#use @page}{@title ?? "Default"}, {@page.title ?? "Default"}');
        assert.equal(read(), ', ');
        await respond();
        assert.equal(read(), 'Title, Title');
    });

    test('empty objects', () => {
        const engine = new ATMFEngine({ translations: { page: { hello: 'Hello, $0!' } } });
        for (const value of [[], {}, new Set(), new Map(), Object.create(null)]) {
            engine.vars.a = value;
            assert.equal(engine.Rend('{$a ?? "none"} {$b ?? $a ?? "none"} {/upper {$a ?? "none"}} {@page.hello {$a ?? "none"}}'), 'none none NONE Hello, none!');
        }
    });

    test('the same value is chosen in a text and in a comparison', () => {
        const engine = new ATMFEngine({ vars: { list: [''] }, translations: { page: { name: '{$first}{$last}' } } });
        for (const value of ['$no ?? "{$first}{$last}" ?? "Guest"', '$no ?? @page.name ?? "Guest"', '@page.name ?? "Guest"', '$list ?? "Guest"']) {
            assert.equal(engine.Rend(`[{${value}}]`), '[]', value);
            assert.equal(engine.Rend(`{#if {${value}} == "Guest"}yes{#else}no{#end}`), 'no', value);
        }
    });

    test('HTML with quotes as an argument', () => {
        const engine = new ATMFEngine({
            vars: { name: 'Ann', html: trustedHTML('<a href="/x">x</a>') },
            translations: { page: {
                link: '<a href="/users/$0">$0</a>', any: '{#if $0}See $0{#else}Nothing{#end}', more: '{$no ?? "$0"} {@page.any $0}',
                role: '{#if "$0" == admin || $0 == admin}admin{#else}visitor{#end}', same: '{#if $0 == $1 && "$0" == $1}same{#end}'
            } }
        });
        const link = '<a href="/users/Ann">Ann</a>';
        assert.equal(engine.Rend('{@page.any {@page.link $name}}'), 'See ' + link);
        assert.equal(engine.Rend('{@page.more {@page.link $name}}'), `${link} See ${link}`);
        assert.equal(engine.Rend('{@page.any $html}{@page.same $html $html}'), 'See <a href="/x">x</a>same');
        engine.vars.name = '1 || 1 ||';
        assert.equal(engine.Rend('{@page.role {@page.link $name}}'), 'visitor');

        engine.vars.html = trustedHTML('"');
        assert.equal(engine.Rend('{@page.any $html} {@page.more $html} {@page.same $html $html}'), 'See " " See " same');
    });

    test('missing translations without a default are reported', () => {
        const engine = new ATMFEngine({ translations: { page: { title: 'Title' } } });
        assert.equal(engine.Rend('{@page.title}{@page.other ?? "-"}{@page.a ?? @page.b ?? "-"}{$no ?? {@page.c} ?? "-"}{/upper {@page.d ?? @page.e} ?? "-"}'), 'Title----');
        expectMessages();
        assert.equal(engine.Rend('{@page.nothing}{$no ?? @page.last}{@page.a ?? "-" {@page.f}}'), '-');
        expectMessages(/@page\.nothing is not translated \(en-US\)/, /@page\.last is not/, /@page\.f is not/);
        assert.equal(engine.Rend('{/upper @page.g ?? "-"}{$no @page.g ?? "-"}{@page.g ?? {@page.h ?? "-"}}{@page.g ?? @page.h @page.i ?? "-"}{#if {$no ?? @page.g ?? "x"} == x}-{#end}'), '-----');
        expectMessages();
        assert.equal(engine.Rend('{@page.g ?? "Dear " @page.k ?? "-"}{$no "!" @page.l ?? "-"}{$no ?? {@page.g ?? "a" {@page.m}} ?? "-"}'), 'Dear !a');
        expectMessages(/@page\.k is not/, /@page\.l is not/, /@page\.m is not/);
        assert.equal(engine.Rend('{/upper @page.g}{#if @page.h == x}-{#end}{$no ?? "{@page.i ?? @page.j}"}'), '');
        expectMessages(/@page\.g is not/, /@page\.h is not/, /@page\.j is not/);
    });

    test('defaults wait for the fallback culture', async () => {
        files['/culture/bg-BG/page.json'] = { title: 'Заглавие' };
        files['/culture/en-US/page.json'] = { title: 'Title', more: 'More' };
        const { container } = await render(h(Template, { markup: '{@page.title ?? "x"} {@page.more ?? "x"} {@page.other ?? "x"}' }), { culture: 'bg-BG', fallbackCulture: 'en-US' });
        assert.equal(container.textContent, '');
        await respond();
        assert.equal(container.textContent, 'Заглавие More x');
    });

    test('the real values are compared', () => {
        ATMFEngine.extensions.Register('test-count', ([list]) => list.length);
        const engine = new ATMFEngine({
            vars: { list: [1, 2, 3], price: '$50', html: trustedHTML('<b>x</b>'), time: '10:30', name: 'Tom & "Jerry" {x}' },
            translations: { page: { title: 'Tom & "Jerry"', is: '{#if $0 == $1}same{#else}different{#end}', time: '{#if $0 == "10:30"}half past{#end}' } }
        });
        for (const condition of ['$list > 2', '{/test-count $list} == 3', '$price == "$50"', '$html == "<b>x</b>"', '$time == "10:30"', '"{/lower $price}:30" == "$50:30"',
            '{@page.nothing ?? $list} == 3', '{/upper $nothing ?? $list} == $list', '{/test-count {@page.nothing ?? $list}} == 3',
            '"{@page.title} {x}" == $name', '{$nothing ?? $list} == 3', '{$nothing ?? $list} == $list', '{/test-count {$nothing ?? $list}} == 3', '{/upper $time} >= $time'])
            assert.equal(engine.Rend(`{#if ${condition}}y{#else}n{#end}`), 'y', condition);

        for (const value of ['a "b" c', '|| true', '" || "" == "', '{$price}', '$50', ':30', 'x} {', '0', '05', ''])
            assert.equal(engine.__('@page.is', value, value) + engine.__('@page.is', value, value + 'x'), 'samedifferent', value);
        assert.equal(engine.__('@page.time', '10:30'), 'half past');
    });

    test('values are never operators or tags', () => {
        const engine = new ATMFEngine({
            vars: { secret: 'TOP-5' },
            translations: { page: { role: '{#if $0 == "admin"}all{#else}$0{#end}', nick: '{$nick ?? $0}', any: '{#if $0}$0{#else}nobody{#end}', right: '{#if {$rights.$0} || {$no ?? {$rights.$0}}}all{#else}none{#end}' } }
        });
        engine.vars.rights = { edit: true };
        assert.equal(engine.__('@page.right', 'edit'), 'all');
        for (const value of ['x" || "1', '|| $secret', '{$secret}', '" == "" || "admin', '!', '&&', '$secret', '@page.any', '" ?? $secret ?? "', '?? $secret',
            '<%:block_end%><%:block_start%><%:show%>', '<%:block_start%><%:each%><%:list:i%>{$secret}<%:block_end%>'])
        {
            assert.equal(engine.__('@page.role', value), value);
            assert.equal(engine.__('@page.nick', value), value);
            assert.equal(engine.__('@page.any', value), value);
            assert.equal(engine.__('@page.right', value), 'none');
            const rend = markup => engine.Rend(markup, { value, list: [1] });
            assert.equal(rend('{#if $value == admin || {/lower $value} == admin || {$value ?? "x"} == admin || "{$value}" == admin}all{#else}none{#end}'), 'none');
            assert.equal(rend('{#if {/upper {/lower $value}} == "TOP-5"}all{#else}none{#end}'), 'none');
            assert.ok(!rend('{$nothing ?? $value}|{$nothing ?? "- " $value}|{/upper {$nothing ?? $value}}').includes('TOP-5'));
        }
    });

    test('a default is markup, a value in it is not', async () => {
        const { container } = await render(h(Template, { markup: '{$text ?? "<i>{$name}</i>"}{$text ?? $name}', vars: { name: '<b>Ann</b>' } }));
        assert.equal(container.innerHTML, '<span><i>&lt;b&gt;Ann&lt;/b&gt;</i>&lt;b&gt;Ann&lt;/b&gt;</span>');
    });

    test('wrong syntax', () => {
        const engine = new ATMFEngine({ vars: { role: 'admin' } });
        assert.equal(engine.Rend("{#if $role == 'admin'}all{#else}none{#end}"), 'none');
        expectMessages(/Wrong condition! Unexpected ' in \{#if \$role == 'admin'\}/);
    });
});

describe('Loading', () => {
    test('the files of useATMF()', async () => {
        files['/culture/en-US/page.json'] = { title: 'Title' };
        files['/templates/card.html'] = 'Card';
        const { container } = await render(h(() => {
            const { __, loading } = useATMF('@page', '#template card');
            return loading ? 'Loading...' : h('main', null, __('@page.title'), h(Template, { name: 'card' }));
        }));
        assert.equal(container.textContent, 'Loading...');
        assert.deepEqual(requests, ['/culture/en-US/page.json', '/templates/card.html']);
        await respond();
        assert.equal(container.textContent, 'TitleCard');
    });

    test('the files of useATMF() are followed when they are read with the instance too', async () => {
        files['/culture/bg-BG/page.json'] = { title: 'Заглавие' };
        files['/culture/en-US/page.json'] = { title: 'Title', more: 'More' };
        const { engine, container } = await render(h(() => {
            const { ATMF, loading } = useATMF('@page', '#template card');
            return loading ? 'Loading...' : `${ATMF.__('@page.title')} ${ATMF.__('@page.more')} ${ATMF.Rend('{#template card}')}`;
        }), { culture: 'bg-BG', fallbackCulture: 'en-US', templates: { card: 'One' } });

        const texts = [container.textContent];
        for (const answer of waiting.splice(0)) {
            await act(async () => {
                answer();
                await nextTask();
            });
            texts.push(container.textContent);
        }
        await act(() => engine.SetTemplate('card', 'Two'));
        texts.push(container.textContent);
        assert.deepEqual(texts, ['Loading...', 'Заглавие  One', 'Заглавие More One', 'Заглавие More Two']);
    });

    test('hints for the files of useATMF()', async () => {
        await render(h(() => String(useATMF().loading)));
        expectMessages(/"loading" is only about the files in the brackets of useATMF\(\)/);
        await render(h(() => String(useATMF('page', '#card').loading)));
        expectMessages(/"page" is not a file/, /"#card" is not a file/);
    });

    test('the files can be different later', async () => {
        const functions = new Set();
        const App = ({ file }) => {
            const { set, setCulture, loading } = useATMF(file);
            functions.add(set).add(setCulture);
            return String(loading);
        };
        const { engine, container, root } = await render(h(App, { file: '@a' }), { translations: { a: {} } });
        assert.equal(container.textContent, 'false');
        await act(() => root.render(h(ATMFProvider, { engine }, h(App, { file: '@b' }))));
        assert.equal(container.textContent, 'true');
        assert.equal(functions.size, 2, 'always the same functions');
    });

    test('#use follows a file which is loaded later', async () => {
        const { engine, container } = await render(h(Fragment, null, h(Template, { markup: '{#use @header/menu}{@home} ' }), h(Template, { markup: '{#use @header/menu.user}{@profile}' })));
        await respond();
        expectMessages(/@header\/menu .*404/);
        files['/culture/en-US/header/menu.json'] = { home: 'Home', 'user.profile': 'Profile' };
        await act(() => { engine.Preload('@header/menu'); });
        await respond();
        assert.equal(container.textContent, 'Home Profile');
    });

    test('Preload() waits for the files and requests the failed ones again', async () => {
        const engine = new ATMFEngine();
        const load = async () => {
            const loading = engine.Preload('@page.title', '#template card');
            await respond();
            await loading;
        };

        await load();
        expectMessages(/@page \(en-US\) is not loaded/, /#template card is not loaded/);
        files['/culture/en-US/page.json'] = { title: 'Title' };
        files['/templates/card.html'] = 'Card';
        await load();
        await load();
        assert.equal(engine.Rend('{@page.title}{#template card}'), 'TitleCard');
        assert.equal(requests.length, 4);
    });

    for (const [name, problem] of [['which does not exist', 404], ['after an error', 503], ['after a lost connection', new TypeError('Failed to fetch')]])
        test(`nothing disappears while a file is requested again ${name}`, async () => {
            files['/culture/en-US/page.json'] = { title: 'Title' };
            for (const file of ['bg-BG/page', 'bg-BG/menu', 'en-US/menu']) files[`/culture/${file}.json`] = problem;
            const App = () => {
                const { __, loading } = useATMF('@page');
                return [loading, __('@page.title'), __('@menu.home') ?? 'Default', __('$name')].join('|');
            };
            const { engine, container } = await render(h(App), { culture: 'bg-BG', fallbackCulture: 'en-US', vars: { name: 'Ann' } });
            await respond();
            assert.equal(container.textContent, 'false|Title|Default|Ann');
            await act(() => { engine.Preload('@page', '@menu'); });
            await act(() => engine.Set('$name', 'Bob'));
            assert.equal(container.textContent, 'false|Title|Default|Bob');

            files['/culture/bg-BG/page.json'] = { title: 'Заглавие' };
            files['/culture/bg-BG/menu.json'] = { home: 'Начало' };
            await respond();
            assert.equal(container.textContent, 'false|Заглавие|Начало|Bob');
            expectMessages(/@page \(bg-BG\)/, /@menu \(bg-BG\)/, /@menu \(en-US\)/);
        });

    test('a component which is opened during the second try waits for it', async () => {
        const App = () => {
            const { __, loading } = useATMF('@page');
            return loading ? 'Loading...' : __('@page.title') ?? 'Default';
        };
        const engine = new ATMFEngine();
        files['/culture/en-US/page.json'] = new TypeError('Failed to fetch');
        engine.Preload('@page');
        await respond();
        expectMessages(/@page \(en-US\) is not loaded\. Failed to fetch/);

        files['/culture/en-US/page.json'] = { title: 'Title' };
        engine.Preload('@page');
        const { container } = await render(h(App), engine);
        assert.equal(container.textContent, 'Loading...');
        await respond();
        assert.equal(container.textContent, 'Title');
    });

    test('sources which answer at once', async () => {
        const sources = { page: { title: 'Title' } };
        const engine = new ATMFEngine();
        engine.DiscoverCulture = (culture, namespace) => sources[namespace];
        engine.DiscoverTemplate = name => `{@${name}.title}`;
        const App = () => {
            const { __ } = useATMF();
            return h('p', null, `${__('@page.title')} ${__('@menu.title') ?? 'Default'} `, h(Template, { name: 'menu', as: 'b' }));
        };
        const { container } = await render(h(App), engine);
        assert.equal(container.textContent, 'Title Default ');
        expectMessages(/@menu .* There is no such file/);

        // It's added later
        sources.menu = { title: 'Menu' };
        await act(() => engine.Preload('@menu'));
        assert.equal(container.textContent, 'Title Menu Menu');
    });

    test('other sources', async () => {
        const sources = {
            text: '{ "title": "text" }',
            object: { title: 'object' },
            module: { default: { title: 'module' }, title: 'named' },
            key: { default: ['$0 plural', 'singular'], title: 'key' },
            response: new Response('{ "title": "response" }'),
            nothing: undefined,
            number: 5,
            error: Promise.reject(new Error('Not today'))
        };
        const engine = new ATMFEngine();
        engine.DiscoverCulture = (culture, namespace) => sources[namespace];
        engine.DiscoverTemplate = async name => ({ default: 'Template ' + name });
        await engine.Preload('#template a/b', ...Object.keys(sources).map(name => '@' + name));
        expectMessages(/@number .* It must be a JSON object/, /@error .* Not today/, /@nothing .* There is no such file/);

        assert.deepEqual(Object.keys(sources).map(name => engine.__(`@${name}.title`)), ['text', 'object', 'module', 'key', 'response', null, null, null]);
        assert.equal(engine.__('@key.default', 5), '5 plural');
        assert.equal(engine.Rend('{#template a/b}'), 'Template a/b');
    });

    test('folders', async () => {
        const engine = new ATMFEngine();
        const load = async () => {
            const loading = engine.Preload('@shop/cart', '#template shop/card');
            await respond();
            await loading;
        };
        await load();
        expectMessages(/@shop\/cart/, /#template shop\/card/);
        engine.SetCultureDiscoveryPath('/files/languages/');
        engine.SetTemplateDiscoveryPath('https://example.com/parts', 'tpl');
        await respond();
        expectMessages(/@shop\/cart/, /#template shop\/card/);
        assert.deepEqual(requests, [
            '/culture/en-US/shop/cart.json', '/templates/shop/card.html',
            '/files/languages/en-US/shop/cart.json', 'https://example.com/parts/shop/card.tpl'
        ]);
    });

    test('own discovery which chooses the folder for every file', async () => {
        const names = ['shop-a', 'page-a', 'shop-b', 'page-b', 'shop-none', 'page-none', 'shop-c', 'page-c'];
        for (const name of names.filter(name => !name.includes('none'))) {
            const folder = name.startsWith('shop-') ? '/shop' : '/main';
            files[`${folder}/en-US/${name}.json`] = { title: `(${name})` };
            files[`${folder}/${name}.html`] = `[${name} {@${name}.title}]`;
        }
        const markup = '{#use @shop-a as shop}' + names.map(name => `{#template ${name}}{@${name}.title}`).join('') + '{@shop.title}';
        const text = names.filter(name => !name.includes('none')).map(name => `[${name} (${name})](${name})`).join('') + '(shop-a)';
        const load = async setup => {
            requests.length = 0;
            const engine = new ATMFEngine();
            setup(engine);
            const { container } = await render(h(Template, { markup }), engine);
            await respond();
            assert.equal(container.textContent, text);
            expectMessages(...names.filter(name => name.includes('none')).flatMap(name => [new RegExp(`#template ${name} `), new RegExp(`@${name} `)]));
            const urls = [...requests].sort();

            // The missing ones aren't requested again with the next one
            Object.assign(files, { '/shop/en-US/shop-later.json': { title: 'Later' }, '/shop/shop-later.html': '[{@shop-later.title}]' });
            const later = await render(h(Template, { markup: '{#template shop-none}{@shop-none.title}{#template shop-later}' }), engine);
            await respond();
            assert.equal(later.container.textContent, '[Later]');
            assert.deepEqual(requests.slice(urls.length).sort(), ['/shop/en-US/shop-later.json', '/shop/shop-later.html']);
            return urls;
        };

        // By the name
        const getFolder = name => name.startsWith('shop-') ? '/shop' : '/main';
        assert.deepEqual(await load(engine => {
            const { DiscoverCulture, DiscoverTemplate } = engine;
            engine.DiscoverCulture = (culture, name) => {
                engine.SetCultureDiscoveryPath(getFolder(name));
                return DiscoverCulture.call(engine, culture, name);
            };
            engine.DiscoverTemplate = name => {
                engine.SetTemplateDiscoveryPath(getFolder(name));
                return DiscoverTemplate.call(engine, name);
            };
        }), names.flatMap(name => [`${getFolder(name)}/${name}.html`, `${getFolder(name)}/en-US/${name}.json`]).sort());

        // The folders one after another
        const urls = await load(engine => {
            const { DiscoverCulture, DiscoverTemplate } = engine;
            engine.DiscoverCulture = async (culture, name) => {
                for (const folder of ['/shop', '/main']) {
                    engine.SetCultureDiscoveryPath(folder);
                    const response = await DiscoverCulture.call(engine, culture, name);
                    if (response.ok || folder == '/main') return response;
                }
            };
            engine.DiscoverTemplate = async name => {
                for (const folder of ['/shop', '/main']) {
                    engine.SetTemplateDiscoveryPath(folder);
                    const response = await DiscoverTemplate.call(engine, name);
                    if (response.ok || folder == '/main') return response;
                }
            };
        });
        assert.equal(new Set(urls).size, urls.length, 'every file is requested once');
        assert.equal(urls.length, 2 * (3 + 2 * 5));
    });

    test('the folder can be changed also with an own discovery', async () => {
        files['/new/en-US/page.json'] = { title: 'Title' };
        files['/new/card.html'] = '[{@page.title}]';
        const engine = new ATMFEngine();
        const { DiscoverCulture, DiscoverTemplate } = engine;
        const names = [];
        engine.DiscoverCulture = (culture, name) => { names.push(name); return DiscoverCulture.call(engine, culture, name); };
        engine.DiscoverTemplate = name => { names.push(name); return DiscoverTemplate.call(engine, name); };
        const { container } = await render(h(Template, { markup: '{#template card}{@page.title}' }), engine);
        await respond();
        assert.equal(container.textContent, '');
        expectMessages(/#template card /, /@page /);
        await act(() => {
            engine.SetCultureDiscoveryPath('/new');
            engine.SetTemplateDiscoveryPath('/new');
        });
        await respond();
        assert.equal(container.textContent, '[Title]Title');
        assert.deepEqual(names.sort(), ['card', 'card', 'page', 'page']);
    });

    test('a component is updated when the folder is set after its first render', async () => {
        files['/files/en-US/page.json'] = { title: 'Title' };
        const App = () => {
            const { __, ATMF } = useATMF();
            useEffect(() => ATMF.SetCultureDiscoveryPath('/files'), [ATMF]);
            return __('@page.title');
        };
        const { container } = await render(h(App));
        await respond();
        assert.equal(container.textContent, 'Title');
    });

    test('development servers respond with the index page instead of an error', async () => {
        files['/culture/en-US/page.json'] = '<!DOCTYPE html><html></html>';
        files['/templates/card.html'] = '\n<html><head></head></html>';
        const { container } = await render(h(Fragment, null, h(Template, { name: 'card' }), h(() => useATMF().__('@page.title') ?? 'missing')));
        await respond();
        assert.equal(container.innerHTML, '<div></div>missing');
        expectMessages(/#template card .* responded with a web page/, /@page .* responded with a web page/);
    });

    test('names can not lead to another folder', async () => {
        const engine = new ATMFEngine();
        for (const name of ['../secret', 'a/../../b', '//example.com/x', './a', 'https:x', 'a?b', 'a#b', 'a%2fb', 'a\\b', '.\t./secret', '.\n./.\r./secret', '.. ', ' ./a']) {
            engine.Rend('{#template $name}', { name });
            await engine.Preload();
            expectMessages(/is not loaded\. The name is not valid/);
        }
        engine.SetCulture('../../other');
        engine.__('@page.title');
        await engine.Preload();
        expectMessages(/@page \(\.\.\/\.\.\/other\) is not loaded\. The name is not valid/);
        assert.deepEqual(requests, []);

        engine.Rend('{#template $name}', { name: 'a b/ю' });
        assert.deepEqual(requests, ['/templates/a%20b/%D1%8E.html']);
    });
});

describe('Safe output', () => {
    const evil = '<img src=x onerror=alert(1)>{$secret}{@page.title}"\'<%:block_end%>\\';
    const options = {
        vars: { evil, secret: 'SECRET' },
        translations: { page: { title: 'TITLE', text: '<b>$0</b>', upper: '{/upper "$0"}', join: '{$secret "-$0"}', nested: '{@page.text $evil}' } }
    };

    test('values are never markup', async () => {
        const markup = '<p title="{$evil}" lang=\'{$evil}\'>{$evil}|{/upper $evil}|{@page.text $evil}|{@page.join $evil}|{#each $list as $item}{$item}{#end}</p>';
        const { container, find } = await render(h(Template, { markup, vars: { list: [evil, evil] } }), options);
        assert.equal(find('p').title, evil);
        assert.equal(find('p').lang, evil);
        assert.equal(find('p').textContent, [evil, evil.toUpperCase(), evil, 'SECRET-' + evil, evil + evil].join('|'));
        assert.equal(container.querySelectorAll('img').length, 0);
    });

    test('values in a text', () => {
        const { __ } = new ATMFEngine(options);
        assert.equal(__('@page.text', evil), `<b>${evil}</b>`);
        assert.equal(__('@page.upper', evil), evil.toUpperCase());
        assert.equal(__('@page.nested'), `<b>${evil}</b>`);
        assert.equal(__('$evil'), evil);
    });

    test('values passed from one translation to another', () => {
        ATMFEngine.extensions.Register('test-length', ([text]) => `${text}:${String(text).length}`);
        const { __ } = new ATMFEngine({
            vars: { secret: 'SECRET' },
            translations: { page: { hello: 'Hello, $0!', welcome: '{@page.hello $0} {@page.hello "$0"}', length: '{/test-length $0}|{/test-length "$0"}' } }
        });
        for (const name of ['Ann', 'Ann Lee', '$secret', '@page.hello', '/date', '{$secret}', 'a "b" c', '$0', '\\', '../x', '5']) {
            assert.equal(__('@page.welcome', name), `Hello, ${name}! Hello, ${name}!`);
            assert.equal(__('@page.length', name), `${name}:${name.length}|${name}:${name.length}`);
        }
    });

    test('values can not become links with a script', async () => {
        const markup = '<a href="{$url}">1</a><a href=\'{$url}\'>2</a><a href={$url}>3</a><a href="{/lower $url}">4</a><a href="{$start}{$end}">5</a>';
        for (const url of ['javascript:alert(1)', ' javascript:alert(1)', 'java\nscript:alert(1)', 'JaVaScRiPt:alert(1)', '\x01javascript:alert(1)', 'javascript\t:alert(1)']) {
            const { container } = await render(h(Template, { markup, vars: { url, start: url.slice(0, 6), end: url.slice(6) } }));
            assert.deepEqual([...container.querySelectorAll('a')].filter(link => link.protocol == 'javascript:'), []);
        }

        const engine = new ATMFEngine();
        assert.equal(engine.Rend('<a href="{$url}">{$text}</a>', { url: 'https://example.com/?a=1&b=/c#d', text: 'javascript: a book' }),
            '<a href="https://example.com/?a&#61;1&amp;b&#61;/c#d">javascript: a book</a>');
        assert.equal(engine.Rend('<a href="javascript:void(0)">x</a>'), '<a href="javascript:void(0)">x</a>', 'the markup itself is trusted');
    });

    test('the parts of a link can not become a script together', async () => {
        const translations = { page: { link: '$0:$1', links: ['<a href="$0:$1">x</a>'], script: '<a href="javascript:void(0)">x</a>' } };
        const markups = ['{$type}:{$value}', '{$type}://{$value}', '{$type ":" $value}', '{/lower $type}:{$value}', '{$a}{$b}:{$value}', '{@page.link $type $value}', '{$a}{$b ":"}{$value}'];
        const markup = markups.map(link => `<a href="${link}">x</a>`).join('') + '{@page.links $type $value}{#each $types as $type}<a href="{$type}:{$value}">x</a>{#end}';
        const vars = { type: 'javascript', types: ['JavaScript', 'java\nscript'], a: 'java', b: 'script', value: '%0aalert(1)' };
        const { container } = await render(h(Template, { markup, vars }), { translations });
        const links = [...container.querySelectorAll('a')];
        assert.equal(links.length, markups.length + 3);
        assert.deepEqual(links.filter(link => link.protocol == 'javascript:'), []);

        const engine = new ATMFEngine({ translations });
        assert.equal(engine.Rend('<a href="{$type}:{$value}">{$type}: {$value}</a>', { type: 'mailto', value: 'ann@example.com' }), '<a href="mailto:ann@example.com">mailto: ann@example.com</a>');
        assert.equal(engine.Rend('{@page.script}'), translations.page.script);
        assert.equal(engine.__('@page.link', 'a', 'b'), 'a:b');
    });

    test('links in a list and links in capitals', async () => {
        const vars = {
            url: 'javascript:alert(1)',
            article: trustedHTML('<a href="java\u017Fcript:alert(1)">at 10:30</a> <a href="javascr\u0131pt:alert(1)">x</a> <a href="https://example.com/a">x</a>')
        };
        const { find } = await render(h(Template, { markup: '<svg><a><animate attributeName="href" values="#;{$url}; {$url}"></animate></a></svg>', vars }));
        assert.equal(find('animate').getAttribute('values'), '#;unsafe:javascript:alert(1); unsafe:javascript:alert(1)');

        // The upper case of these letters is S and I
        const { container } = await render(h(Template, { markup: '{/upper $article}', vars }));
        assert.deepEqual([...container.querySelectorAll('a')].map(link => link.protocol), ['unsafe:', 'unsafe:', 'https:']);
        assert.equal(container.textContent, 'AT 10:30 X X');
    });

    test('texts about JavaScript are not links', async () => {
        const title = 'JavaScript: The Good Parts';
        const attributes = ['alt', 'title', 'placeholder', 'value', 'aria-label', 'data-title'];
        const { find } = await render(h(Template, { markup: `<input ${attributes.map(name => `${name}="{$title}"`).join(' ')}><a href="/search?q={$title}">title={$title}</a>`, vars: { title } }));
        assert.deepEqual(attributes.map(name => find('input').getAttribute(name)), attributes.map(() => title));
        assert.equal(find('a').getAttribute('href'), '/search?q=' + title);
        assert.equal(find('a').textContent, 'title=' + title);
    });

    test('long values are rendered fast', () => {
        const engine = new ATMFEngine();
        const start = performance.now();
        for (const text of [' ', '\t\n', 'j', '=', 'href=', '"', '$1'])
            engine.Rend('<a href="/search?q={$q}&page=1">я</a><a href={$q}>x</a> x = {$q}', { q: text.repeat(50000) + '&' });
        assert.ok(performance.now() - start < 1000);
    });

    test('the name of a list is not markup', () => {
        const engine = new ATMFEngine({ vars: { products: [{ name: 'Tea' }] } });
        const rend = list => engine.Rend('{#each {$list} as $item}[{$item.name}]{#end}', { list });
        assert.equal(rend('$products'), '[Tea]');
        assert.equal(rend('$x<%:block_end%><iframe onload=alert(1)></iframe>'), '');
        assert.equal(rend([{ name: 'Tea' }]), '');
        assert.equal(rend(null), '');
        expectMessages(/Wrong #each syntax/);
    });

    test('the name of a row is not markup', () => {
        const engine = new ATMFEngine({
            vars: { items: ['Tea'], secret: 'TOP-5' },
            translations: { page: { list: '{#each $items as $row_$0}[{$row_a}]{#end}' } }
        });
        const typed = 'x%><img src=x onerror=alert(1)>{$secret}<%:';
        assert.equal(engine.Rend('{@page.list $name}', { name: 'a' }), '[Tea]');
        assert.equal(engine.Rend('{@page.list $typed}', { typed }), '[]');
        assert.equal(engine.Rend('{#each $items as {$name}}[{$row}]{#end}', { name: '$row' }), '[Tea]');
        assert.equal(engine.Rend('{#each $items as {$typed}}[row]{#end}', { typed }), '[row]');
        assert.equal(engine.Rend('{#each {$typed} as $row}[row]{#end}', { typed }), '');
    });

    test('objects are texts too', async () => {
        const vars = { name: JSON.parse('{ "toString": "x" }'), user: { name: 'Ann' } };
        const { container } = await render(h(Template, { markup: '{$name} {$user} {/upper $name} {@page.text $name}', vars }), options);
        assert.equal(container.textContent, '[object Object] [object Object] [OBJECT OBJECT] [object Object]');
    });

    test('values can not add attributes, even without quotes', async () => {
        const { find } = await render(h(Template, { markup: '<b title={$title}>x</b>', vars: { title: 'a onclick=alert(1) id=x' } }));
        assert.deepEqual([find('b').onclick, find('b').id], [null, '']);
    });

    test('names of templates may contain dots', async () => {
        files['/templates/mail/card.v2.html'] = 'Card {$name}';
        const { container } = await render(h(Fragment, null, h(Template, { name: 'mail/card.v2' }), h(Template, { markup: '{#template mail/card.v2}' })), { vars: { name: 'Ann' } });
        await respond();
        assert.equal(container.innerHTML, '<div>Card Ann</div><span>Card Ann</span>');
    });

    test('names of templates are only names', async () => {
        const { container } = await render(h(Template, { name: '{$secret}', label: '{$secret}' }), options);
        assert.equal(container.innerHTML, '<div></div>');
        assert.deepEqual(requests.map(decodeURIComponent), ['/templates/{$secret}.html']);
        await respond();
        expectMessages(/#template \{\$secret\} is not loaded/);
    });

    test('trusted HTML', () => {
        const engine = new ATMFEngine({ vars: { ...options.vars, html: trustedHTML('<b>{$secret}</b>'), json: { html: '<b>x</b>' } } });
        assert.equal(engine.Rend('{$html}'), '<b>{$secret}</b>');
        assert.equal(engine.Rend('{$json}'), '[object Object]');
        assert.equal(engine.Rend('{$json.html}'), '&lt;b&gt;x&lt;/b&gt;');
    });

    test('local variables hide the global ones', () => {
        const engine = new ATMFEngine({ vars: { user: { phone: '0888' }, note: 'global' } });
        assert.equal(engine.Rend('[{$user.phone}{$note}]', { user: { name: 'Ann' }, note: undefined }), '[]');
    });
});

describe('Extensions', () => {
    test('receive the values and are updated with them', async () => {
        ATMFEngine.extensions.Register('test-price', ([amount, currency = 'EUR'], sender) => new Intl.NumberFormat(sender.GetCulture(), { style: 'currency', currency }).format(amount));
        ATMFEngine.extensions.Register('test-badge', { Get: ([text]) => trustedHTML(`<b>${text}</b>`), Set: () => false });

        const { engine, container } = await render(h(Fragment, null,
            h(() => {
                const { __ } = useATMF();
                return __('/test-price', __('$sum'), 'USD');
            }),
            h(Template, { as: 'p', markup: '{/test-price $sum}{/test-badge "new"}{/upper "a<i>b</i>"}{/sum $sum 1}' })
        ), { vars: { sum: 5 } });
        assert.equal(container.innerHTML, '$5.00<p>€5.00<b>new</b>A<i>B</i>6</p>');
        await act(() => engine.Set('$sum', 6));
        assert.equal(container.textContent, '$6.00€6.00newAB7');
    });

    test('a value may be a part of a name', () => {
        const names = ['tea', 'Чай', "it's", 'a:b', 'a/b', 'ann@mail', 'R&D', '50%', '#1', '$x', 'a\\b', 'a=b', '<b>'];
        const engine = new ATMFEngine({ vars: { prices: {} }, translations: { page: { price: '{$prices.$0} {/lower {$prices.$0}} {#if {$prices.$0} > 4}!{#end}', title: '{@$0.title}{#template $0}' }, 'shop/cart': { title: 'Cart' } }, templates: { 'shop/cart': '.' } });
        names.forEach((name, index) => { engine.vars.prices[name] = index + 5; });
        assert.deepEqual(names.map(name => engine.__('@page.price', name)), names.map((name, index) => `${index + 5} ${index + 5} !`));
        assert.equal(engine.__('@page.title', 'shop/cart'), 'Cart.');
    });

    test('a value in a word never becomes an operator or another argument', () => {
        ATMFEngine.extensions.Register('test-words', args => args.join('|'));
        const engine = new ATMFEngine({ vars: { secret: 'SECRET', prices: {} }, translations: { page: {
            price: '{$prices.$0} {/test-words $prices.$0 2} {$no ?? $prices.$0} {#if $prices.$0}!{#end}{#if $prices.$0 > 4 && 4 < {$prices.$0}}!{#end}', none: '{$prices.$0 ?? "none"}{#if $prices.$0}!{#end}{/test-words $prices.$0 2}', rows: '{#each $lists.$0 as $row}[{$row} {$prices.$0}]{#end}',
            hello: 'Hello, $0!', nick: '{@page.hello Mr.$0} {/test-words x$0-$0 y} {$no "" x$0} {$no ?? x$0}', type: '{#if $type == item-$0 && item-$0 == "item-$0"}!{#end}', brackets: 'Write {$0} or {$0 x$1}'
        } } });
        const names = ['Green tea', ' tea', 'a ?? $secret', 'a??b', '?', 'a || 1', '"q" ?? "q"', 'a, b; (c)', 'a} {b', 'new\nline\t', 'a\xA0b', 'Зелен чай', '🍵 + 🍰', '&&', '!x', '$secret', '/upper', '\uFDDF7b\uFDDF$secret\uFDDF7d\uFDDF', '<%:block_end%>', 'a/b', "O'Neil: 50%", 'Acme Inc.', '.net', 'a.b'];
        for (const name of names) {
            assert.equal(engine.__('@page.none', name), 'none|2', name);
            engine.vars.prices = { [name]: 5 };
            engine.vars.lists = { [name]: [1, 2] };
            assert.equal(engine.__('@page.rows', name), '[1 5][2 5]', name);
            engine.vars.type = 'item-' + name;
            assert.equal(engine.__('@page.price', name), '5 5|2 5 !!', name);
            assert.equal(engine.__('@page.nick', name), `Hello, Mr.${name}! x${name}-${name}|y x${name} x${name}`);
            assert.equal(engine.__('@page.type', name), '!', name);
            assert.equal(engine.__('@page.brackets', name, name), `Write {${name}} or {${name} x${name}}`);
        }
    });

    test('only the author can give the name of a variable', () => {
        const engine = new ATMFEngine({ vars: { user: { name: 'Ann', city: 'Sofia' }, label: 'L', text: '$user', html: trustedHTML('$user') }, translations: { page: {
            title: 'Title', hello: 'Hello, $0!', card: '{$0.name} ({$0.city}){#if $0.name == "Ann"}!{#end} {@page.hello $0.name}', brackets: '[{$0}]', label: '{$label $0}{$label "$0"}'
        } } });
        assert.equal(engine.Rend('{@page.card "$user"}'), 'Ann (Sofia)! Hello, Ann!');
        assert.equal(engine.Rend('{@page.brackets "$user.name"}{@page.brackets "@page.title"}{@page.brackets "$50"}'), '[Ann][Title][]');
        for (const name of ['$text', '$html']) {
            assert.equal(engine.Rend(`{@page.card ${name}}`), '{$user.name} ({$user.city}) Hello, $user.name!');
            assert.equal(engine.Rend(`{@page.brackets ${name}}{@page.label ${name}}`), '[{$user}]L$userL$user');
        }
    });

    test('a translation which ends with a backslash does not escape the next tag', () => {
        const engine = new ATMFEngine({ vars: { empty: '', name: 'a' }, translations: { page: { folder: 'C:\\', file: '{$name}.txt', both: '$0$1', upper: '{/upper "$0{$1}"}' } } });
        assert.equal(engine.Rend('{$empty {@page.folder} "{$name}.txt"} {$none ?? {@page.folder} "{$name}.txt"} {@page.both {@page.folder} {@page.file}}'), 'C:\\a.txt C:\\a.txt C:\\a.txt');
        assert.equal(engine.Rend('{@page.upper {@page.folder} $name}'), 'C:\\{A}');
    });

    test('internal characters in a value are never HTML', async () => {
        const value = '<img src=x onerror=alert(1)>'.replace(/\W/g, char => `\uFDDF${char.charCodeAt(0).toString(16)}\uFDDF`);
        const markup = '{$value}{@page.a $value}{/upper {$value}}{/upper x$value}<a href="javascript\uFDDF3a\uFDDFalert(1)">x</a><a href="{$link}">y</a>';
        const { container } = await render(h(Template, { markup, vars: { value, link: 'javascript\uFDDF3a\uFDDFalert(1)' } }),
            { translations: { page: { a: '$0{/upper $0}{/upper x$0}{/upper {$0}}{$no x$0}{@page.b x$0}{#if x$0 != 1}{@page.b $0}{#end}{$0}', b: '$0<i title="$0">x$0</i>' } } });
        assert.equal(container.querySelectorAll('img, [onerror]').length, 0);
        assert.equal(container.querySelectorAll('i').length, 2);
        assert.ok([...container.querySelectorAll('a')].every(link => !link.href.startsWith('javascript:')));
    });

    test('receive the values of other extensions and the appended texts', () => {
        ATMFEngine.extensions.Register('test-items', () => ['a', 'b', 'c']);
        ATMFEngine.extensions.Register('test-size', ([list]) => list.length);
        const engine = new ATMFEngine({ vars: { first: 'Ann', last: 'Lee' } });
        assert.equal(engine.Rend('{/test-size {/test-items}}{#if /test-items > 2 && {/test-items} == 3}!{#end}'), '3!');
        assert.equal(engine.Rend('{/test-size {$first " " $last}}{#if {$first " " $last} == "Ann Lee"}!{#end}'), '7!');
    });

    test('arguments are the real values', () => {
        const received = [];
        ATMFEngine.extensions.Register('test-values', args => { received.push(...args); });
        const product = { name: 'Tea' };
        const engine = new ATMFEngine({ vars: { product, count: 5 }, translations: { page: { title: '<b>"$0"</b>' } } });
        assert.equal(engine.__('/test-values', product, '{$count}'), '');
        engine.Rend('{/test-values $product $count {@page.title $name} "a {$count} b" $missing}', { name: '{$count}' });
        assert.deepEqual(received, [product, '{$count}', product, 5, '<b>"{$count}"</b>', 'a 5 b', '']);
        assert.equal(received[0], received[2]);

        engine.__('/test-values', null, undefined, 0, false);
        assert.deepEqual(received.slice(7), ['', '', 0, false]);
    });

    test('a value inside two extensions is not markup', () => {
        ATMFEngine.extensions.Register('test-text', ([text]) => `[${text}]`);
        const value = '<%:block_start%><%:each%><%:list:i%>{$secret}<%:block_end%>{$secret}';
        const engine = new ATMFEngine({ vars: { value, secret: 'SECRET', list: [1] } });
        const read = markup => new JSDOM(engine.Rend(markup)).window.document.body.textContent;
        assert.equal(read('{/test-text {/ucfirst $value}}'), `[${value}]`);
        assert.equal(read('{/test-text {/upper "a " {#if $secret} $value {#end}}}'), `[A ${value.toUpperCase()}]`);
    });

    test('no random values, because Next.js does not allow them in every page', t => {
        const fail = () => { throw new Error('random'); };
        t.mock.method(Math, 'random', fail);
        t.mock.method(globalThis.crypto, 'getRandomValues', fail);
        assert.equal(new ATMFEngine({ vars: { name: 'Ann' } }).Rend('{#if $name}{$name}{#end}'), 'Ann');
    });

    test('which read variables are followed too', async () => {
        ATMFEngine.extensions.Register('test-discount', ([amount], sender) => amount - sender.__('$discount'));
        const { engine, container } = await render(h(Template, { markup: '{/test-discount 10}' }), { vars: { discount: 1 } });
        assert.equal(container.textContent, '9');
        await act(() => engine.Set('$discount', 4));
        assert.equal(container.textContent, '6');
    });

    test('conditions in a text', () => {
        const engine = new ATMFEngine({ vars: { isNew: true }, translations: { page: { new: 'NEW: $0', old: 'OLD: $0' } } });
        const read = () => ['lower', 'ucfirst'].map(name => engine.Rend(`{/${name} {#if $isNew} {@page.new "<b>"} {#else} {@page.old "<"} {#end}}`));
        assert.deepEqual(read(), ['new: <b>', 'NEW: <b>']);
        engine.vars.isNew = false;
        assert.deepEqual(read(), ['old: <', 'OLD: <']);
    });

    test('settings', () => {
        const engine = new ATMFEngine();
        const date = engine.GetExtension('date');
        const format = date.Get(['config:format']);
        date.Set(['format'], 'Y');
        assert.equal(engine.__('/date', '_', 1700000000), '2023');
        date.Set(['format'], format);
    });

    test('unknown', () => {
        const engine = new ATMFEngine();
        assert.equal(engine.Rend('[{/pricee 5}]') + engine.__('/pricee', 5), '[]');
        expectMessages(/There is no extension with name "pricee"/);
    });

    test('text in itself ends', () => {
        const engine = new ATMFEngine({ translations: { page: {
            a: '{/sum {@page.a}}', b: '{/upper {@page.b}}', c: '{#if {/upper {/lower {/ucfirst {/lcfirst {@page.c}}}}} == x}y{#else}n{#end}', d: '{$no ?? "{/upper {/lower {@page.d}}}"}'
        } } });
        assert.deepEqual(['a', 'b', 'c', 'd'].map(key => engine.__('@page.' + key)), ['0', '', 'n', '']);
        assert.ok(messages.splice(0).every(message => /redundancy limit/.test(message)));
    });

    test('text in itself ends in a new process too', () => {
        // The code isn't optimized there yet, so every call needs more of the stack
        const engine = new URL('../src/atmf/react/engine.js', import.meta.url);
        for (const text of ['{/upper {@page.a}}', '{/upper {$no ?? {@page.a}}}', '{#if {@page.a} == 5}x{#end}', '{#if {/upper {@page.a}} == 5}x{#end}']) {
            const script = `import ATMFEngine from '${engine}'; new ATMFEngine({ translations: { page: { a: '${text}' } } }).Rend('{@page.a}');`;
            assert.equal(spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' }).stderr.trim(), 'ATMF redundancy limit reached!', text);
        }
    });
});

describe('Provider', () => {
    let atmf;
    const App = () => {
        atmf = useATMF();
        return `${atmf.culture} ${atmf.__('@page.title')} ${atmf.__('$name')}`;
    };
    const renderProvider = async (root, props) => act(() => root.render(h(StrictMode, null, h(ATMFProvider, props, h(App)))));

    test('has an instance of its own', async () => {
        const container = document.createElement('div');
        const root = createRoot(container);
        roots.push(root);
        const page = title => ({ translations: { page: { title } } });
        await renderProvider(root, { culture: 'en-US', vars: { name: 'Ann' }, ...page('EN') });
        assert.equal(container.textContent, 'en-US EN Ann');
        assert.notEqual(atmf.ATMF, ATMF);

        // Only the culture is followed later
        await renderProvider(root, { culture: 'bg-BG', vars: { name: 'Bob' }, ...page('BG') });
        assert.equal(container.textContent, 'bg-BG BG Ann');

        // The choice of the visitor
        files['/culture/de-DE/page.json'] = { title: 'DE' };
        await act(() => { atmf.setCulture('de-DE'); });
        await respond();
        await renderProvider(root, { culture: 'bg-BG', ...page('BG') });
        assert.equal(container.textContent, 'de-DE DE Ann');
    });

    test('HTML for another library, e.g. for the popup of a map', async () => {
        const { renderToStaticMarkup } = await import('react-dom/server');
        const Popup = () => {
            const { __ } = useATMF();
            return h('b', null, __('$tables'));
        };
        const outputs = [5, 2].map(tables => {
            ATMF.vars.tables = tables;
            return renderToStaticMarkup(h(Popup));
        });
        assert.deepEqual(outputs, ['<b>5</b>', '<b>2</b>']);
    });

    test('several instances on the same page', async () => {
        const create = title => new ATMFEngine({ translations: { page: { title } }, vars: { name: title } });
        const [first, second] = [create('1'), create('2')];
        const { container } = await render(h(Fragment, null, h(App), h(ATMFProvider, { engine: second }, h(App))), first);
        await act(() => second.Set('$name', 'x'));
        assert.equal(container.textContent, 'en-US 1 1en-US 2 x');
    });
});
