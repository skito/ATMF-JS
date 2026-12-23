import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';

import ATMFEngine from '../src/atmf/engine/engine.js';
import DateExtension from '../src/atmf/engine/ext/date.js';
import Strings from '../src/atmf/engine/ext/strings.js';
import MathOperations from '../src/atmf/engine/ext/math.js';

DateExtension.Register(ATMFEngine);
Strings.Register(ATMFEngine);
MathOperations.Register(ATMFEngine);

const translations = {
    'page.title': 'Page title',
    'page.hello': 'Hello, $0!',
    'page.welcome': 'Welcome, {@page.hello $0}',
    'page.quoted': 'Welcome, {@page.hello "$0"}',
    'page.pair': '$0 / $1',
    'page.both': 'Both: {@page.pair $0 $1}',
    'page.part': '{#template $0 $1}',
    'page.theFox': ['the $1 fox made $0 steps', 'the $1 fox made one step'],
    'page.many': '$0$1$2$3$4$5$6$7$8$9$10',
    'page.price': 'Only $10 for $0',
    'page.escaped': 'use \\{#use @page}',
    'colors.red': 'red',
    'header/menu.home': 'Home',
    'header/footer.about': 'About'
};

const create = (vars = {}, templates = {}) => {
    const atmf = new ATMFEngine(false);
    Object.assign(atmf.vars, vars);
    Object.assign(atmf.templates, templates);
    atmf._cachedTranslations = { ...translations };
    atmf.ResolveCultureResource = () => ({});
    atmf.DiscoverTemplate = () => false;
    return atmf;
};

const rend = (markup, vars, templates) => create(vars, templates).Rend(markup);

// Runs the callback and returns the errors which would appear in the console
const captureErrors = (callback) => {
    const original = console.error;
    const errors = [];
    console.error = message => errors.push(message);
    try { callback(); }
    finally { console.error = original; }
    return errors;
};

const check = (name, expected, markup, vars, templates) =>
    test(name, () => assert.equal(rend(markup, vars, templates), expected));

describe('Variables', () => {
    check('single', '<b>x</b>', '<b>{$a}</b>', { a: 'x' });
    check('append text', 'John Smith', '{$a " " $b}', { a: 'John', b: 'Smith' });
    check('append several quoted texts', 'John Smith (Jo)', '{$a " " $b " (" $c ")"}', { a: 'John', b: 'Smith', c: 'Jo' });
    check('append quoted variable', 'JohnSmith', '{$a "$b"}', { a: 'John', b: 'Smith' });
    check('a price in quotes is not a variable', 'Price: $50, Ann', '{$a ": " "$50"}, {$missing "$b"}', { a: 'Price', b: 'Ann', 50: 'x' });
    check('nested path', 'Sofia', '{$user.address.city}', { user: { address: { city: 'Sofia' } } });
    check('key with dots', 'Ann', '{$user.name}', { 'user.name': 'Ann' });
    check('key with dots overrides the path', 'New', '{$user.name}', { user: { name: 'Old' }, 'user.name': 'New' });
    check('key which begins or ends with a dot', '5 6 7 7', '{$prices.Inc.} {$prices..net} {$prices.tea} {$prices..tea.}', { prices: { 'Inc.': 5, '.net': 6, tea: 7 } });
    check('not assigned is empty', '[]', '[{$missing}]');
    check('not assigned path is empty', '[][]', '[{$missing.name}][{$user.name}]', { user: {} });
    check('not assigned and appended', '[ x]', '[{$missing " x"}]');
    check('names of array methods are not assigned', '[][]', '[{$filter}][{$length}]');
    check('names which every object has are not assigned', '[][-][Red Bull][5]', '[{$constructor}][{$user.constructor ?? "-"}][{$driver.constructor}][{$driver.valueOf}]',
        { user: { name: 'Ann' }, driver: { constructor: 'Red Bull', valueOf: 5 } });
    check('the methods of a list are not assigned', '[name][no][0][2][price]', '[{$filters.sort ?? "name"}][{#if $filters.fill}yes{#else}no{#end}][{$filters.length}][{$list.length}][{$own.sort}]',
        { filters: [], list: ['a', 'b'], own: Object.assign([], { sort: 'price' }) });
    check('a lone dollar sign', '5$ $5', '{$price "$"} {$sign $price}', { price: 5, sign: '$' });
    check('zero is a value', '0', '{$n}', { n: 0 });
    check('false, null and NaN are empty', '[][][]', '[{$a}][{$b}][{$c}]', { a: false, b: null, c: NaN });
    check('objects without toString()', '[object Object]', '{$a}', { a: Object.create(null) });
    check('markup inside a variable', 'Long (Short)', '{$title}', { title: '{$long " (" $short ")"}', long: 'Long', short: 'Short' });
    check('value starting with $', 'Price $5', '{$label " " $price}', { label: 'Price', price: '$5' });
    check('replacement patterns are plain text', 'a $& b $$ c $1', '{$a}', { a: 'a $& b $$ c $1' });
    check('escaping', '{$a}', '\\{$a}', { a: 'x' });

    test('a backslash at the end of a value does not escape the next tag', () => {
        const folder = 'C:\\';
        const atmf = create({ folder: folder, folders: [folder, folder], file: '{$name}.txt', name: 'a' }, { file: '{$name}.txt', title: '{#use @header/menu}{@home}', 'C:\\a': 'Page' });
        Object.assign(atmf._cachedTranslations, {
            'page.both': '$0$1', 'page.marks': '{/upper "$0{$1}"} {/test-args "$0$1" "$0{$1}"} {#if "$0{$1}" == "C:\\{a}" && "$0$1" == "C:\\a"}yes{#end} {#template "$0$1"}',
            'page.greet': 'Hello{#if $0}, $0{#end}!', 'page.path': '$0{$file}', 'page.link': '{@page.path $0}',
            'page.upper': '{/upper "$0{$file}"}', 'page.args': '{/test-args "$0{/"}x" "$0{ x }" "$0" $0}',
            'page.same': '{#if "$0{$file}" == "C:\\a.txt" && "$0" == $folder}yes{#end}', 'page.next': '{@page.hello "$0{$file}"}'
        });
        ATMFEngine.extensions.Register('test-args', { Get: args => JSON.stringify(args), Set: () => false });
        const file = folder + 'a.txt';
        const expected = {
            '{$folder}{$file}': file,
            '{$folder}{$missing}{#template file}': file,
            '{$folder}{#template title}': folder + 'Home',
            '{#if $name}{$folder}{#end}{#template file}': file,
            '{#each $folders as $folder}{$folder}{#end}{#template file}': folder + file,
            '{#each $folders as $folder}{$folder}{#template file}{#end}': file + file,
            '{@page.greet $folder}': 'Hello, C:\\!',
            '{@page.path $folder} {@page.link $folder}': file + ' ' + file,
            '{/upper "{$folder}{$file}"} {/upper {@page.path $folder}}': 'C:\\A.TXT C:\\A.TXT',
            '{#if "{$folder}{$file}" == {@page.path $folder}}yes{#end}': 'yes',
            '{$folder "{$file}"} {$missing ?? $folder "{$file}"}': file + ' ' + file,
            '{#each $folders as $folder}{$folder "{$file}"}{#end}': file + file,
            '{#if {$folder "{$file}"} == "C:\\a.txt"}yes{#end}': 'yes',
            '{@page.upper $folder} {@page.same $folder} {@page.next $folder}': `C:\\A.TXT yes Hello, ${file}!`,
            '{@page.both $folder "{$name}.txt"} {@page.both $folder a}': file + ' C:\\a',
            '{@page.marks $folder a} {/upper {@page.path $folder}}': `C:\\{A} ${JSON.stringify([folder + 'a', folder + '{a}'])} yes Page C:\\A.TXT`,
            '{@page.args $folder}': JSON.stringify([folder + '"x', folder + '{ x }', folder, folder]),
            '{$folder "\\{$file}"}': 'C:\\{$file}',
            '{$folder}\\{$file} {$folder}': 'C:\\{$file} C:\\'
        };
        for (const markup in expected) assert.equal(atmf.Rend(markup), expected[markup], markup);
        assert.equal(atmf.__('@page.greet $folder'), 'Hello{#if "C:\\"}, C:\\{#end}!');
    });

    test('reading', () => {
        const atmf = create({ zero: 0, no: false });
        assert.equal(atmf.__('$missing'), null);
        assert.equal(atmf.__('$zero'), 0);
        assert.equal(atmf.__('$no'), false);
        atmf.__('$user.name', 'Ann');
        assert.equal(atmf.__('$user.name'), 'Ann');
    });

    test('parts of a value without parts are empty', () => {
        const atmf = create({ nobody: null, name: 'Ann', price: 5, list: ['a', 'b'] });
        assert.equal(atmf.Rend('[{$nobody.name}{$nobody.name.first}{$name.length}{$price.toFixed}{$list.0.x}]'), '[]');
        assert.equal(atmf.Rend('{$nobody.name ?? "guest"} {#if $nobody.name}yes{#else}no{#end} {$list.length} {$list.1}'), 'guest no 2 b');
    });

    test('the last assignment wins', () => {
        const atmf = create();
        atmf.__('$user', { name: 'Ann' });
        atmf.__('$user.name', 'Bob');
        assert.equal(atmf.Rend('{$user.name}'), 'Bob');
        atmf.__('$user', { name: 'Eve' });
        assert.equal(atmf.Rend('{$user.name}'), 'Eve');

        atmf.__('$page.title', 'Title');
        atmf.__('$page', 'home');
        assert.equal(atmf.Rend('{$page} {$page.title}'), 'home Title');
    });

    test('objects can be assigned to a path', () => {
        const atmf = create({ user: { name: 'Ann', address: { city: 'Sofia', street: 'Main' } } });
        atmf.__('$user.address', { city: 'Varna' });
        atmf.__('$cart.customer', { name: 'Eve' });
        assert.equal(atmf.Rend('{$user.name}, {$user.address.city}, [{$user.address.street}]'), 'Ann, Varna, []');
        assert.equal(atmf.Rend('{$cart.customer.name}{#if $cart.customer.name} is here{#end}'), 'Eve is here');
        assert.equal(atmf.__('$user.address.city'), 'Varna');
        atmf.__('$user.address.city', 'Burgas');
        assert.equal(atmf.Rend('{$user.address.city}'), 'Burgas');
        atmf.__('$user', { name: 'Bob', address: { city: 'Ruse' } });
        assert.equal(atmf.Rend('{$user.address.city}'), 'Ruse');
    });
});

describe('Language resources', () => {
    // A word after a quoted text or a nested tag is a tag only if it can be one
    check('link after a quoted text', 'Terms of use / /terms', '{@page.pair "Terms of use" /terms}');
    check('color after a quoted text', 'New one / #fff', '{@page.pair "New one" #fff}');
    check('price after a quoted text', 'In total / $50', '{@page.pair "In total" $50}');
    check('link after a nested tag', 'Ann / /users/ann', '{@page.pair {$name} /users/ann}', { name: 'Ann' });
    check('variable after a quoted text', 'Dear friend / Ann', '{@page.pair "Dear friend" $name}', { name: 'Ann' });
    check('translation after a quoted text', 'Color of / red', '{@page.pair "Color of" @colors.red}');
    check('extension after a quoted text', 'Sum of / 0', '{@page.pair "Sum of" /sum}');
    check('the same in a condition', 'yes', '{#if $a && $b}yes{#end}', { a: 1, b: 1 });
    check('missing placeholder in a variable tag', '[Ann ]', '[{$name " " $1}]', { name: 'Ann' });

    check('single', 'Page title', '{@page.title}');
    check('not found is empty', '[]', '[{@page.missing}]');
    check('plural', 'the red fox made 10 steps', '{@page.theFox 10 red}');
    check('singular', 'the red fox made one step', '{@page.theFox 1 red}');
    check('zero is plural', 'the red fox made 0 steps', '{@page.theFox 0 red}');
    check('everything which is not a number is singular', 'the red fox made one step, '.repeat(3), '{@page.theFox "5 apples" red}, {@page.theFox "" red}, {@page.theFox $missing red}, ');
    check('nested resource', 'The red fox made 10 steps', '{/ucfirst {@page.theFox 10 @colors.red}}');
    check('quoted argument', 'Hello, Ann Lee!', '{@page.hello "Ann Lee"}');
    check('two quoted arguments', 'Ann Lee / Big Apple', '{@page.pair "Ann Lee" "Big Apple"}');
    check('two nested tags', 'A / B', '{@page.pair {$a} {$b}}', { a: 'A', b: 'B' });
    check('arguments on several lines', 'a / b', '{@page.pair\n    "a"\n    "b"}');
    check('placeholders over $9', 'abcdefghijk', '{@page.many a b c d e f g h i j k}');
    check('unknown placeholders are kept', 'Only $10 for A', '{@page.price A}');
    check('placeholders inside the arguments are kept', '$1 / b', '{@page.pair $a b}', { a: '$1' });
    check('replacement patterns are plain text', 'Hello, $& $$!', '{@page.hello $a}', { a: '$& $$' });
    check('escaped tag inside a translation', 'use {#use @page}', '{@page.escaped}');
    check('use', 'Home', '{#use @header/menu}{@home}');
    check('use twice', 'Home About', '{#use @header/menu}{#use @header/footer}{@home} {@about}');
    check('use as', 'Home', '{#use @header/menu as m}{@m.home}');

    // {@page.welcome $a} is "Welcome, {@page.hello $0}", {@page.quoted $a} is "Welcome, {@page.hello "$0"}"
    for (const name of ['Ann', 'Ann Lee', 'Иван Петров', "O'Neil & Co. (EU)", '5', '', '#1234', '@ann', '$50', '$a', '/home', '-1.5']) {
        check(`argument passed to another resource: "${name}"`, `Welcome, Hello, ${name}!`, '{@page.welcome $a}', { a: name });
        check(`the same in quotes: "${name}"`, `Welcome, Hello, ${name}!`, '{@page.quoted $a}', { a: name });
    }
    check('both arguments passed to another resource', 'Both: Ann Lee / 5', '{@page.both "Ann Lee" 5}');
    check('missing argument passed to another resource', 'Both: Ann / ', '{@page.both Ann}');
    check('missing argument passed to a template', 'Row', '{@page.part row}', {}, { row: 'Row' });
    check('argument with other tags', 'Welcome, Hello, Ann (Lee)!', '{@page.welcome $a}', { a: '{$b " (" $c ")"}', b: 'Ann', c: 'Lee' });
    check('the same in quotes', 'Welcome, Hello, Ann (Lee)!', '{@page.quoted $a}', { a: '{$b " (" $c ")"}', b: 'Ann', c: 'Lee' });
    check('argument with text and tags', 'Welcome, Hello, dear Ann !', '{@page.welcome "dear {$b " "}"}', { b: 'Ann' });
    check('tag with quotes inside quotes', 'Hello, a Bc d!', '{@page.hello "a {$b "c"} d"}', { b: 'B' });
    check('operators of the conditions', 'Hello, a&&b! a|b / !c', '{@page.hello a&&b} {@page.pair a|b !c}');
    test('a list passed to an extension in a translation', () => {
        ATMFEngine.extensions.Register('test-count', ([list]) => list.length);
        const atmf = create({ list: [1, 2, 3] });
        atmf._cachedTranslations['page.count'] = '{/test-count $0}';
        assert.equal(atmf.Rend('{/test-count $list} {@page.count "{$list}"}'), '3 3');
    });

    test('the last #use of an alias is applied', () => {
        const atmf = create();
        assert.equal(atmf.Rend('{#use @header/menu as t}{@t.home}'), 'Home');
        assert.equal(atmf.Rend('{#use @header/footer as t}{@t.about}'), 'About');
    });

    test('every template uses its own files first', () => {
        const atmf = create({ list: [1, 2] }, {
            header: '{#use @header}<{@title}>',
            cart: '{#use @cart}({@title} {@total})',
            page: '{#use @header}{@title}{#template cart}{@title}',
            cards: '{#use @header}{#each $list as $i}[{@title}{#template cart}{@title}]{#end}{@title}',
            condition: '{#use @cart}{#if $list}{@title}{#template header}{@title}{#end}',
            labels: '{#label small}{#use @cart}{@title}{#endlabel}{#label big}{#use @header}{@title}{#endlabel}',
            title: '{@title}'
        });
        Object.assign(atmf._cachedTranslations, { 'header.title': 'Header', 'cart.title': 'Cart', 'cart.total': 'Total', 'page.shop': 'Shop: {@title}', '404.title': 'Not found' });
        const expected = {
            '{#template header}': '<Header>',
            '{#template cart}': '(Cart Total)',
            '{#template header}{#template cart}': '<Header>(Cart Total)',
            '{#template cart}{#template header}': '(Cart Total)<Header>',
            '{#template page}': 'Header(Cart Total)Header',
            '{#template cards}{#template cart}': '[Header(Cart Total)Header][Header(Cart Total)Header]Header(Cart Total)',
            '{#template cart}{#template cards}': '(Cart Total)[Header(Cart Total)Header][Header(Cart Total)Header]Header',
            '{#each $list as $i}{#template cart}{#template header}{#end}': '(Cart Total)<Header>(Cart Total)<Header>',
            '{#template condition}': 'Cart<Header>Cart',
            '{#template labels small} {#template labels big}': 'Cart Header',
            '{#use @cart}{#template header}{@page.shop}': '<Header>Shop: Cart',
            '{/upper {#template header}} {/upper {#template cart}}': '<HEADER> (CART TOTAL)',

            // The ones without own files use the files of the template around them
            '{#use @cart}{#template title}{#template header}{#template title}': 'Cart<Header>Cart',

            // Inside one template the first one has priority, also if its name is a number
            '{#use @header}{#use @cart}{@title} {@total}': 'Header Total',
            '{#use @header}{@title}{#use @404}{@title}': 'HeaderHeader',
            '{#use @404}{@title}{#use @header}{@title}': 'Not foundNot found'
        };
        for (let i = 0; i < 2; i++) {
            for (const markup in expected) assert.equal(atmf.Rend(markup), expected[markup], markup);
            atmf._aliases = {}; // Emptied by the site, so it's as at the start of the page
        }
    });

    test('a file with a name does not change the short keys', () => {
        const atmf = create();
        Object.assign(atmf._cachedTranslations, { 'page.text': 'Text', 'shop/cart.text': 'Cart text', 'shop/cart.total': 'Total' });
        const markup = '{#use @page}{#use @shop/cart as text}{@text} {@text.total}';
        for (let i = 0; i < 2; i++) assert.equal(atmf.Rend(markup), 'Text Total');
    });

    test('names which every object has are not translations', () => {
        const atmf = new ATMFEngine(false);
        atmf.ResolveCultureResource = path => path == 'team' ? { 'team.constructor': 'Red Bull' } : {};
        const markup = '{@constructor ?? "-"}{@page.valueOf ?? "-"}{#use @team}{@constructor}{@toString ?? "-"}';
        assert.equal(atmf.Rend(markup), '--Red Bull-');
        atmf.SetCulture('bg-BG');
        assert.equal(atmf.Rend(markup), '--Red Bull-');
    });

    test('keys without a namespace are not requested', () => {
        const atmf = create();
        const requested = [];
        atmf.ResolveCultureResource = key => { requested.push(key); return {}; };
        atmf.Rend('{#use @footer}{@about}{@page.other}');
        assert.deepEqual(requested, ['footer', 'page.other']);
    });

    test('own discovery without namespaces', () => {
        const atmf = create();
        atmf.ResolveCultureResource = () => ({ 'title': 'Title', 'save': 'Save' });
        assert.equal(atmf.Rend('{@title} {@save}'), 'Title Save');

        // {#use} with a name is only about the keys which start with this name
        atmf.SetCulture('bg-BG');
        assert.equal(atmf.Rend('{#use @header/menu as menu}{@save}'), 'Save');
        assert.equal(atmf.__('@title'), 'Title');
    });

    test('conditions with the arguments', () => {
        const atmf = create({ name: 'Ann' });
        Object.assign(atmf._cachedTranslations, {
            'page.items': '{#if $0 == 1}one item{#elseif $0>1 && $0<5}a few items{#elseif $0}$0 items{#else}nothing{#end}',
            'page.greet': 'Hello{#if $0}, $0{#end}!',
            'page.guest': '{#if !$0}guest{#else}user{#end}',
            'page.role': '{#if $0 == admin || $0 == "main editor"}all{#else}$0 only{#end}',
            'page.same': '{#if $0==$1}same{#else}different{#end}',
            'page.nick': '{$nick ?? $0} {$nick??$0}'
        });
        const read = (key, ...args) => args.map(arg => atmf.__(`@page.${key} ${arg}`)).map(text => atmf.Rend(text));
        assert.deepEqual(read('items', 0, 1, 2, '4', 5, '$missing'), ['nothing', 'one item', 'a few items', 'a few items', '5 items', 'nothing']);
        assert.deepEqual(read('greet', '$name', 'Bob', '"Ann Lee"', '$missing', '""'), ['Hello, Ann!', 'Hello, Bob!', 'Hello, Ann Lee!', 'Hello!', 'Hello!']);
        assert.deepEqual(read('guest', '$name', '$missing', '"Ann Lee"', '0'), ['user', 'guest', 'user', 'guest']);

        // The operators in a value are only a text
        assert.deepEqual(read('role', 'admin', '"main editor"', '"x || true"', '"!x"', 'true'), ['all', 'all', 'x || true only', '!x only', 'true only']);
        assert.deepEqual(read('same', '"a || b" "a || b"', '05 5', '05 "05a"', '$name Ann', '$name Bob'), ['same', 'same', 'different', 'same', 'different']);
        assert.deepEqual(read('nick', '"Ann Lee"'), ['Ann Lee Ann Lee']);
    });

    test('arguments with spaces in the tags of a translation', () => {
        const atmf = create();
        const same = (key, translation, args, expected) => {
            atmf._cachedTranslations['page.' + key] = translation;
            assert.equal(atmf.Rend(`{@page.${key} ${args.map(arg => `"${arg}"`).join(' ')}}`), expected, translation);
        };
        same('or', '{#if $nothing||$0}yes{#else}no{#end}', ['Ann Lee'], 'yes');
        same('and', '{#if $0&&$1}yes{#else}no{#end}', ['Ann Lee', 'Bob Lee'], 'yes');
        same('not', '{#if $0!="Ann Lee"}yes{#else}no{#end}', ['Ann Lee'], 'no');
        same('less', '{#if $0<$1}yes{#else}no{#end}', ['Ann Lee', 'Bob Lee'], 'yes');
        same('elseif', '{#if $nothing}{#elseif $0=="Ann Lee"}yes{#else}no{#end}', ['Ann Lee'], 'yes');
        same('default', '{@page.hello $0??guest}', ['Ann Lee'], 'Hello, Ann Lee!');
        same('text', '{@page.hello "dear $0 and all"}', ['Ann Lee'], 'Hello, dear Ann Lee and all!');
        same('brackets', 'Use { $0 } here', ['Ann Lee'], 'Use { Ann Lee } here');
        same('quotes', '{@page.hello "a { $0 } b"}', ['Ann Lee'], 'Hello, a { Ann Lee } b!');
        same('nested', '{/upper {x} $0}', ['Ann Lee'], 'ANN LEE');
        same('price', '{$missing "Total: " $0 " " "$0"}', ['$50'], 'Total: $50 $50');
    });

    test('arguments which are not given are empty in the tags of a translation', () => {
        const atmf = create({ name: 'Ann', full: 'Ann Lee', price: '$1' });
        Object.assign(atmf._cachedTranslations, {
            'page.line': '$0{#if $1}: $1{#end}{#if $3} $2 $3{#end}', 'page.all': '{@page.line $0 $1 $2 $3}', 'page.order': '{@page.line "Order" $0}', 'page.from': '{@page.line "Order" $0 "from" $1}',
            'page.prices': '{@page.pair "In total" $50}, {@page.pair "or" $2} {@page.pair "or" $1.50}{#each $0 as $item}x{#end}', 'page.text': '{@page.pair "$0" "$1"} \\{@page.pair "a" $1}', 'page.second': '{@page.line "Order" $1}',
            'page.quoted': '{$name "$0"}|{$name " " "$0" "$1"}|{$name "$50"}|{$total ?? "$0"}|{$name "Dear $0"}',
            'page.reversed': '{$name " " "$1"}, {@page.pair "Order" $1}, {$name "$1.50"}, {$name "$5"}: $0'
        });
        const expected = {
            '{@page.both $name}|{@page.both $full}': 'Both: Ann / |Both: Ann Lee / ',
            '{@page.all}|{@page.all $name}|{@page.all $full}|{@page.all $full $full}': '|Ann|Ann Lee|Ann Lee: Ann Lee',
            '{@page.order}|{@page.order $name}|{@page.order $full}|{@page.order $price}|{@page.order ""}': 'Order|Order: Ann|Order: Ann Lee|Order: $1|Order',
            '{@page.from}|{@page.from $full}|{@page.from $full $name}': 'Order|Order: Ann Lee|Order: Ann Lee from Ann',
            '{@page.prices}|{@page.prices $name}|{@page.line "Order" $1}': 'In total / $50, or / $2 or / $1.50|In total / $50, or / $2 or / $1.50|Order: $1',
            '{@page.quoted}': 'Ann|Ann |Ann$50|$0|AnnDear $0',
            '{@page.quoted $full}': 'AnnAnn Lee|Ann Ann Lee|Ann$50|Ann Lee|AnnDear Ann Lee',
            '{@page.reversed}|{@page.reversed $full}|{@page.reversed $full 5}': 'Ann , Order / , Ann$1.50, Ann$5: $0|Ann , Order / , Ann$1.50, Ann$5: Ann Lee|Ann 5, Order / 5, Ann5.50, Ann$5: Ann Lee',
            '{@page.hello}|{@page.text $full}|{@page.second $full}': 'Hello, $0!|Ann Lee / $1 {@page.pair "a" $1}|Order'
        };
        for (const markup in expected) assert.equal(atmf.Rend(markup), expected[markup], markup);
    });

    test('arguments which are not given are empty also after a tag with a default value', () => {
        const atmf = create({ title: 'Mr. ', name: 'Ann' });
        const translations = {
            '{$title {$name ?? "Guest"} "$1"}, $0': 'Mr. Ann, hello', '{$title {$none ?? "Guest"} "$1"}, $0': 'Mr. Guest, hello', '{$title {$name} "$1"}, $0': 'Mr. Ann, hello',
            '{$title "What?? " "$1"}, $0': 'Mr. What?? , hello', '{$none ?? "$1"}, $0': '$1, hello', '{$none $name ?? "$1"}, $0': 'Ann, hello'
        };
        for (const translation in translations) {
            atmf._cachedTranslations['page.letter'] = translation;
            assert.equal(atmf.Rend('{@page.letter "hello"}'), translations[translation], translation);
        }
    });

    test('the brackets around a value are only a text', () => {
        const atmf = create({ full: 'Ann Lee', price: 5, name: '$price' });
        atmf._cachedTranslations['page.brackets'] = 'Write {$0} or {$0 $1 x$1}, $1 $0 { $0 }';
        assert.equal(atmf.Rend('{@page.brackets $full "a b"}'), 'Write {Ann Lee} or {Ann Lee a b xa b}, a b Ann Lee { Ann Lee }');
        atmf._cachedTranslations['page.brackets'] = 'Write {$0}';
        assert.equal(atmf.Rend('{@page.brackets $name}'), 'Write 5');
    });

    test('internal characters in a value are only a text', () => {
        const atmf = create({ secret: 'TOP-5', names: {} });
        atmf.vars.typed = '<b>{$secret}'.replace(/\W/g, char => `\uFDDF${char.charCodeAt(0).toString(16)}\uFDDF`);
        for (const translation of ['$0', '{/upper $0}', '{/upper "$0"}', '{/upper x$0}', '{$missing x$0}', '{$missing ?? x$0 y}', '{@page.hello x$0}', '{@page.hello $0}', '{$names.$0 x$0}',
            '{#if x$0 == $secret}y{#end}', '{#if $names.$0}y{#end}', '{#if {@page.hello x$0} == 1}y{#end}', '{#if {@page.hello x$0} != 1}{@page.hello x$0}{#end}'])
        {
            atmf._cachedTranslations['page.typed'] = translation;
            assert.doesNotMatch(atmf.Rend('{@page.typed $typed}'), /[<{]|TOP-5/, translation);
        }
    });

    test('escaped tags of a translation are only a text', () => {
        const atmf = create({ full: 'Ann Lee', name: 'Ann' });
        atmf._cachedTranslations['page.help'] = 'Write \\{@page.hello $0}, \\{#if $0 == "$0"} or \\{@page.hello {@page.pair $0 {$name}}}';
        assert.equal(atmf.Rend('{@page.help $full}'), 'Write {@page.hello Ann Lee}, {#if Ann Lee == "Ann Lee"} or {@page.hello Ann Lee / Ann}');
        assert.equal(atmf.Rend('{@page.help 5}'), 'Write {@page.hello 5}, {#if 5 == "5"} or {@page.hello 5 / Ann}');
        atmf._cachedTranslations['page.help'] = 'Write \\{@page.hello {@page.pair item-$0 {$names.$0}}}';
        assert.equal(atmf.Rend('{@page.help 5}'), 'Write {@page.hello item-5 / }');
    });

    test('arguments with quotes in the tags of a translation', () => {
        const link = '<a href="/terms">terms</a>';
        const atmf = create({ link: link, text: '"a" {$name "!"} "b', quote: '"', name: 'Ann' });
        const read = (translation, arg = '$link') => {
            atmf._cachedTranslations['page.quotes'] = translation;
            return atmf.Rend(`{@page.quotes ${arg}}`);
        };
        assert.equal(read('{#if $0}Read $0{#else}Nothing{#end}'), 'Read ' + link);
        assert.equal(read('{$missing ?? $0} {$missing ?? "$0"}'), `${link} ${link}`);
        assert.equal(read('{@page.hello $0} {@page.hello "our $0"}'), `Hello, ${link}! Hello, our ${link}!`);
        assert.equal(read('{#if $0 == $link && "$0" == $link}same{#end}'), 'same');
        assert.equal(read('{/upper $0} {@page.hello $0}', '$text'), '"A" ANN! "B Hello, "a" Ann! "b!');
        assert.equal(read('{@page.hello $0} {/lower $0} {#if $0 == $quote}same{#end}', '$quote'), 'Hello, "! " same');

        ATMFEngine.extensions.Register('test-join', { Get: args => args.join('|'), Set: () => false });
        assert.equal(read('{/test-join $0 "$0" {@page.hello "$0"}} {$missing ?? "{@page.hello "$0"}"}', '$quote'), '"|"|Hello, "! Hello, "!');
        assert.equal(read('{/test-join "$0" $0}'), `${link}|${link}`);

        atmf.vars.link = '<a title="|| 1 ||">x</a>';
        assert.equal(read('{#if $0 == admin || "$0" == admin}all{#else}none{#end}'), 'none');
    });

    test('a value in the middle of a word is not an operator', () => {
        const atmf = create({ type: 'item-a', roles: { admin: 1 } });
        atmf._cachedTranslations['page.type'] = '{#if $type == item-$0}y{#elseif $roles.$0}role{#elseif $type == "item-$0"}quoted{#else}n{#end}';
        const read = value => atmf.Rend(`{@page.type "${value}"}`);
        assert.deepEqual(['a', 'b', 'admin', 'b || true', 'b||1', 'a && $type'].map(read), ['y', 'n', 'role', 'n', 'n', 'n']);
        atmf.vars.type = 'item-a b';
        assert.equal(read('a b'), 'y');

        Object.assign(atmf._cachedTranslations, { 'page.sameItem': '{#if item-$0 == item-$1}y{#else}n{#end}', 'page.file': '{@page.pair files/$0 $1}' });
        assert.equal(atmf.Rend('{@page.sameItem "a,b" "a,b"}{@page.sameItem "a,b" "a;b"}'), 'yn');
        assert.equal(atmf.Rend('{@page.file q&a "|"}'), 'files/q&a / |'); // It doesn't matter in the other tags
    });

    test('a value in a name inside a condition is not an operator', () => {
        const atmf = create({ rights: { edit: 1, 'Редакция': 1, 'edit & save': 1, 'users/edit': 1 } });
        atmf._cachedTranslations['page.right'] = '{#if {$rights.$0}}y{#else}n{#end}{#if !{$rights.$0 ?? "0"}}n{#else}y{#end}{#if "{$rights.$0}" == 1 && {/upper {$rights.$0}}}y{#else}n{#end}'
            + '{#if $rights.$0}y{#else}n{#end}{#if $rights.$0 == 1 && 1==$rights.$0}y{#else}n{#end}{#if {/upper $rights.$0}}y{#else}n{#end}';
        const read = value => {
            atmf.vars.value = value;
            return atmf.Rend('{@page.right $value}');
        };
        for (const value of ['edit', 'Редакция', 'edit & save', 'users/edit']) assert.equal(read(value), 'yyyyyy', value);
        for (const value of ['delete', '', 'x ?? 1', '??1', '?? "1"', 'x} || 1 || {$x', '" || "1', 'x" "1', 'x 1', '{$rights.edit}', '\n1'])
            assert.equal(read(value), 'nnnnnn', value);
    });

    test('the assigned ones are kept when the file is loaded', () => {
        const atmf = create();
        atmf._cachedTranslations = {};
        atmf.ResolveCultureResource = () => ({ 'page.title': 'Title', 'page.text': 'Text' });
        atmf.__('@page.title', 'Assigned');
        assert.equal(atmf.Rend('{@page.text} {@page.title}'), 'Text Assigned');
        assert.equal(atmf.Rend('{#use @page as p}{@p.title}'), 'Assigned');
    });

    test('they belong to one folder and culture', () => {
        const atmf = create();
        atmf._cachedTranslations = {};
        atmf.ResolveCultureResource = () => ({ 'page.title': `${atmf.GetCultureDiscoveryPath()}/${atmf.GetCulture()}` });
        const read = () => atmf.Rend('{@page.title}');
        assert.equal(read(), 'culture/en-US');
        atmf.SetCultureDiscoveryPath('/new/');
        assert.equal(read(), '/new/en-US');
        atmf.SetCulture('bg-BG');
        assert.equal(read(), '/new/bg-BG');
        atmf.SetCulture('');
        assert.equal(read(), '/new/bg-BG');
    });

    test('own discovery with another culture for the missing texts', () => {
        const files = { 'en-US': { 'page.title': 'Title', 'page.new': 'New' }, 'bg-BG': { 'page.title': 'Заглавие' } };
        const discover = key => {
            const atmf = create();
            atmf._cachedTranslations = {};
            atmf.ResolveCultureResource = () => {
                const culture = atmf.GetCulture();
                atmf.SetCulture('en-US');
                const fallback = files[atmf.GetCulture()];
                atmf.SetCulture(culture);
                return { ...fallback, ...files[culture] };
            };
            atmf.SetCulture('bg-BG');
            return atmf.Rend(key);
        };
        assert.equal(discover('{@page.title} {@page.new}'), 'Заглавие New');
    });
});

describe('Plurals', () => {
    // Every group begins with the name of the form and has numbers for it
    const plurals = {
        'en-US': 'one 1 -1 | other 0 2 11 21 1.5',
        'bg-BG': 'one 1 | other 0 2 21',
        'de-DE': 'one 1 | other 0 2 0.5',
        'pl-PL': 'one 1 | few 2 3 4 22 34 102 | many 0 5 11 12 14 21 25 100 112 | other 1.5 0.2',
        'ru-RU': 'one 1 21 101 | few 2 4 22 | many 0 5 11 12 14 20 111 | other 1.5',
        'cs-CZ': 'one 1 | few 2 3 4 | many 1.5 | other 0 5 22',
        'sr-Latn-RS': 'one 1 21 0.1 | few 2 24 1.2 | other 0 5 11 12',
        'cnr-ME': 'one 21 | few 2 | other 5',
        'lt-LT': 'one 1 21 | few 2 9 22 | many 1.5 | other 0 10 11 19 20',
        'lv-LV': 'zero 0 10 11 19 20 111 | one 1 21 0.1 | other 2 9 22 1.2',
        'ro-RO': 'one 1 | few 0 2 19 101 119 1.5 | other 20 100 120',
        'sl-SI': 'one 1 101 | two 2 102 | few 3 4 103 1.5 | other 0 5 11 100',
        'fr-FR': 'one 0 1 1.5 | many 1000000 | other 2 21 1000001',
        'pt-BR': 'one 0 1 1.5 | other 2',
        'pt_PT': 'one 1 | other 0 1.5 2',
        'es-ES': 'one 1 | many 2000000 | other 0 2 1.5',
        'he-IL': 'one 1 0.5 | two 2 | other 0 3 10',
        'ar-EG': 'zero 0 | one 1 | two 2 | few 3 10 103 | many 11 99 111 | other 100 102 1.5',
        'cy-GB': 'zero 0 | one 1 | two 2 | few 3 | many 6 | other 4 5 7',
        'hi-IN': 'one 0 1 0.5 | other 2 1.5',
        'da-DK': 'one 1 0.5 1.5 | other 0 2 2.5',
        'is-IS': 'one 1 21 0.1 | other 0 2 11',
        'ja-JP': 'other 0 1 2 21',
        PL: 'few 2',
        unknown: 'one 1 | other 0 2'
    };
    const createPlurals = (culture, items) => {
        const atmf = create();
        atmf.SetCulture(culture);
        atmf._cachedTranslations = { 'cart.items': items };
        return atmf;
    };
    for (const culture in plurals)
        test('the forms in ' + culture, () => {
            const groups = plurals[culture].split(' | ').map(group => group.split(' '));
            const atmf = createPlurals(culture, Object.fromEntries([...groups.map(([form]) => [form, form]), ['other', 'other']]));
            for (const [form, ...numbers] of groups)
                for (const number of numbers) {
                    assert.equal(atmf.Rend(`{@cart.items ${number}}`), form, number);
                    atmf.vars.count = Number(number);
                    assert.equal(atmf.Rend('{@cart.items $count}'), form, number);
                }
        });

    test('the values and the tags in them', () => {
        const atmf = createPlurals('pl-PL', { one: '$0 plik, $1', few: '$0 pliki, {$name}', many: '{#if $0 > 100}dużo{#else}$0 plików{#end}' });
        atmf.vars.name = 'Ann';
        assert.equal(atmf.Rend('{@cart.items 1 red}; {@cart.items 22}; {@cart.items 5}; {@cart.items 105}'), '1 plik, red; 22 pliki, Ann; 5 plików; dużo');
        assert.equal(atmf.Rend('{#use @cart as c}{@c.items 3}{#if @cart.items} yes{#end}'), '3 pliki, Ann yes');
        assert.equal(atmf.__('@cart.items 1 red'), '1 plik, red');
    });

    test('without a number it is for one, the same as in a list', () => {
        for (const items of [{ one: 'one', other: '$0 items' }, ['$0 items', 'one']]) {
            const atmf = createPlurals('en-US', items);
            assert.equal(atmf.Rend('{@cart.items},{@cart.items $missing},{@cart.items ""},{@cart.items "5 apples"}'), 'one,one,one,one');
            assert.equal(atmf.__('@cart.items'), 'one');
            assert.equal(atmf.Rend('{@cart.items "2"},{@cart.items "1.0"}'), '2 items,one');
        }
    });

    test('zero has its own text in all languages', () => {
        for (const culture of ['en-US', 'pl-PL', 'fr-FR', 'lv-LV'])
            assert.equal(createPlurals(culture, { zero: 'empty', one: 'one', other: '$0' }).Rend('{@cart.items 0}'), 'empty', culture);
    });

    test('missing forms', () => {
        const read = (culture, items) => [0, 1, 2, 5, 1.5].map(number => createPlurals(culture, items).Rend(`{@cart.items ${number}}`)).join();
        assert.equal(read('pl-PL', { one: '1', other: 'n' }), 'n,1,n,n,n');
        assert.equal(read('pl-PL', { one: '1', few: '2-4', many: 'n' }), 'n,1,2-4,n,n');
        assert.equal(read('en-US', { one: '1', few: '2-4', many: 'n' }), 'n,1,n,n,n');
        assert.equal(read('en-US', { other: 'n' }), 'n,n,n,n,n');
        assert.equal(read('pl-PL', { one: null, few: null, other: 'n' }), 'n,n,n,n,n');
        assert.equal(createPlurals('pl-PL', { one: null, other: null }).Rend('{@cart.items ?? "-"}{@cart.items 5 ?? "-"}'), '--');
    });

    test('lists stay as they were in all languages', () => {
        for (const culture in plurals) {
            const read = items => [0, 1, 2, 5, 21, 1.5].map(number => createPlurals(culture, items).Rend(`{@cart.items ${number}}`)).join();
            assert.equal(read(['$0 many', '$0 one']), '0 many,1 one,2 many,5 many,21 many,1.5 many', culture);
            assert.equal(read(['$0 many']), '0 many,1 many,2 many,5 many,21 many,1.5 many', culture);
        }
    });

    test('other objects stay as they were', () => {
        for (const items of [{ one: 'First', two: 'Second' }, { one: 'a', other: 'b', title: 'c' }, { Other: 'a' }, { other: { title: 'Other' } }, { one: ['a'], other: 'b' }, { toString: () => 'text', other: 'b' }, {}]) {
            const atmf = createPlurals('en-US', items);
            assert.equal(atmf.__('@cart.items'), items);
            assert.equal(atmf.Rend('{@cart.items 2}'), String(items));
        }
    });
});

describe('Default values', () => {
    ATMFEngine.extensions.Register('test-empty', () => '');
    ATMFEngine.extensions.Register('test-list', ([list]) => `${list.length} in ${JSON.stringify(list)}`);

    check('variable', '5', '{$missing ?? 5}');
    check('not used', 'x', '{$a ?? 5}', { a: 'x' });
    check('text in quotes', 'Dear guest', '{$missing ?? "Dear guest"}');
    check('language resource', 'Welcome', '{@welcome ?? Welcome}');
    check('language resource, not used', 'Page title, Hello, Ann!', '{@page.title ?? Welcome}, {@page.hello Ann ?? Welcome}');
    check('extension', 'No results', '{/test-empty ?? "No results"}');
    check('unknown extension', 'x', '{/missing ?? "x"}');
    check('zero is a value', '0 0', '{$a ?? 5} {$b ?? 5}', { a: 0, b: '0' });
    check('empty text, null, false, NaN and empty lists', 'e e e e e e', '{$a ?? e} {$b ?? e} {$c ?? e} {$d ?? e} {$e ?? e} {$f ?? e}', { a: '', b: null, c: false, d: NaN, e: [], f: {} });
    check('another variable', 'B', '{$missing ?? $b}', { b: 'B' });
    check('several', 'z', '{$m1 ?? @page.missing ?? /test-empty ?? "z" ?? "y"}');
    check('appended texts', 'Hello, Ann!', '{$missing ?? "Hello, " $name "!"}', { name: 'Ann' });
    check('appended texts on the left', 'Mr. Lee|Lee|guest', '{$title " " $name ?? guest}|{$missing $name ?? guest}|{$missing "" ?? guest}', { title: 'Mr.', name: 'Lee' });
    check('without spaces', '5 b c', '{$missing??5} {$missing?? "b"} {$missing ??c}');
    check('quotes escape the operator', 'x?? ??', '{$a "??"} {$missing ?? "??"}', { a: 'x' });
    check('other question marks', 'x? a ?? b', '{$a "?"} a ?? b', { a: 'x' });
    check('nested tag', 'GUEST ANN!', '{/upper {$missing ?? "guest"}} {$missing ?? {/upper $name "!"}}', { name: 'Ann' });
    check('tags in the text', 'Dear Ann', '{$missing ?? "Dear {$name}"}', { name: 'Ann' });
    check('a text with $ is not a variable', '$name $5', '{$missing ?? "$name"} {$missing ?? "$5"}', { name: 'Ann' });
    check('a list stays a list', '2 in [1,2]', '{/test-list {$missing ?? $list}}', { list: [1, 2] });
    check('in a template name', 'Home', '{#template {$view ?? home}}', {}, { home: 'Home' });
    check('in a row', '1,-,', '{#each $list as $i}{$i.x ?? "-"},{#end}', { x: 'global', list: [{ x: 1 }, {}] });
    check('empty', '[][]', '[{$missing ??}][{$missing ?? ""}]');
    check('missing values in the default', 'Dear !', '{$missing ?? "Dear " $nobody "!"}');
    check('in a default', 'y', '{$missing ?? {$missing ?? "y"}}');
    check('right after an argument', 'Hello, Ann!', '{@page.hello $name??guest}', { name: 'Ann' });
    check('a tag after a quoted text and the operator', 'x', '{@page.missing "text" ?? /missing ?? "x"}');

    test('is read only when it is needed', () => {
        const atmf = create({ a: 'A' });
        const usage = [];
        atmf._TrackUsage = tagName => usage.push(tagName);
        assert.equal(atmf.Rend('{$missing ?? $a ?? $b ?? @page.title}'), 'A');
        assert.deepEqual(usage, ['$missing', '$a']);
    });

    test('waits for the files which are still loading', () => {
        const atmf = create();
        atmf._TrackUsage = tagName => { if (tagName == '@late.title') atmf._waitingCount++; };
        assert.equal(atmf.Rend('[{@late.title ?? "Title"}][{$missing ?? @late.title ?? "Title"}][{@page.missing ?? "Title"}]'), '[][][Title]');
    });

    test('in the global selector', () => {
        const atmf = create();
        assert.equal(atmf.__('$name ?? "guest"'), 'guest');
        atmf.__('$name ?? "guest"', 'Ann');
        assert.equal(atmf.__('$name ?? "guest"'), 'Ann');
        assert.equal(atmf.vars.name, 'Ann');
    });
});

describe('Conditions', () => {
    const condition = (name, expected, expression, vars) =>
        check(name, expected, '{#if ' + expression + '}y{#else}n{#end}', vars);
    const conditions = (name, vars, expected) => test(name, () => {
        for (const [result, expressions] of Object.entries(expected))
            for (const expression of expressions)
                assert.equal(rend('{#if ' + expression + '}y{#else}n{#end}', vars), result, expression);
    });

    condition('true', 'y', '$a', { a: 1 });
    condition('not assigned', 'n', '$a');
    condition('not', 'y', '!$a', { a: 0 });
    condition('and', 'n', '$a && $b', { a: 1, b: 0 });
    condition('and, all true', 'y', '$a && $b && $c', { a: 1, b: 1, c: 1 });
    condition('or, first', 'y', '$a || $b', { a: 1, b: 0 });
    condition('or, last', 'y', '$a || $b', { a: 0, b: 1 });
    condition('or, none', 'n', '$a || $b', { a: 0, b: 0 });
    condition('or with not', 'y', '$a || !$b', { a: 0, b: 0 });
    condition('language resource', 'y', '@page.title');
    condition('missing language resource', 'n', '@page.missing');
    condition('&& before ||', 'n', '$a || $b && $c', { a: 0, b: 1, c: 0 });
    condition('&& before ||, last', 'y', '$a && $b || $c', { a: 1, b: 0, c: 1 });
    condition('without && between them', 'n', '$a $b', { a: 1, b: 0 });

    conditions('comparisons', { n: 5, text: '5', name: 'John', status: 'active', a: '10', b: '9' }, {
        y: ['$n == 5', '$n != 4', '$n > 4', '$n < 6', '$n >= 5', '$n <= 5', '$n == 5.0', '$n === 5', '$n !== 4', '$n > -1', '5 == $n', '$n==5', '$n>=5&&$n<6',
            '$text == 5', '$n == "5"', '$a > $b', '$name == "John"', '$name == John', '$status == active', '$name != "John Smith"', '$name < $status', '@page.title == "Page title"',
            '$missing == ""', '$missing == null', '$name != ""', '$n > 1 && $n < 10', '$n == 1 || $n == 5', '$n > 1 $n < 10'],
        n: ['$n == 4', '$n != 5', '$n > 5', '$n < 5', '$n >= 6', '$n <= 4', '$n !== 5', '$name == john', '$name == Joh', '$missing == 0', '$missing > 0', '$n > 1 && $n < 3', '$a < $b', '$name == "||"']
    });
    conditions('other values', { yes: true, no: false, zero: 0, name: 'Ann', list: [1, 2, 3], user: { name: 'Bob' } }, {
        y: ['true', '!false', 'TRUE', '5', '"text"', '!0', '!""', '!null', '{/sum 1}', '{/sum 1 2} == 3', '/sum == 0', '{$user.name} == Bob', '{/upper $name} == "ANN"', '{$nick ?? $name} == Ann', '{$nick ?? $name}', '!{$nick ?? ""}',
            '"{$name} {$user.name}" == "Ann Bob"', '$yes == true', '$no == false', '$yes == 1', '$no == 0', '$zero == false', '$name == true', '!$no == $yes', '!!$yes', '! $no', '/upper == ""', '$yes"text"', '"text"$yes'],
        n: ['false', '0', 'null', '""', 'word', '!true', '!5', '!"text"', '!{$name}', '!!$no', '/sum', '{/sum}', '$zero == ""', '$yes == false', '/missing', '$no"text"', '"text"$no', 'word"text"', 'word{$yes}']
    });
    conditions('zero is false also as a text', { zero: 0, text: '0', none: [], list: [0] }, {
        y: ['!{$missing ?? 0}', '{$missing ?? 1}', '!"0"', '{$list}', '"0.0"', '"-0"', '{$missing ?? "00"}'],
        n: ['{$missing ?? 0}', '{$missing ?? "0"}', '"0"', '"{$zero}"', '{$text}', '"{$text}"', '{$missing ?? $text}', '{$none}', '{$missing ?? $none}']
    });
    conditions('single names are the same as in JavaScript', { text: '0', none: [], ids: {} }, {
        y: ['$text', '$none', '$ids', '$text && $none'],
        n: ['!$text', '!$none', '$missing', '$text.length2']
    });
    conditions('lists are compared by the number of items', { none: [], list: [1, 2, 3], ids: { 7: 'a', 12: 'b' }, set: new Set([1, 2]) }, {
        y: ['$list > 2', '$list == 3', '$none == 0', '!$none == false', '$ids == 2', '$set >= 2', '$list == true', '$none == false', '2 < $list', '3 == $list', '5 > $list', '3 >= $list', '0 == $none', '"1" < $ids'],
        n: ['$none > 0', '$list > 3', '$list == "1,2,3"', '$list < "a"', '$list >= "a"', '$none == ""', '$ids > $list', '3 < $list', '4 <= $list', '0 < $none', '"a" > $list']
    });
    conditions('the empty positions of a list do not count', { ids: Object.assign([], { 5: 'a', 900: 'c' }), none: Array(3) }, {
        y: ['$ids == 2', '$ids > 1', '3 > $ids', '$none == 0', '!{$none}'],
        n: ['$ids > 2', '2 < $ids', '$none > 0', '{$none}']
    });
    test('without Buffer, as in a browser', t => {
        const { Buffer } = globalThis;
        t.after(() => { globalThis.Buffer = Buffer; });
        delete globalThis.Buffer;
        assert.equal(rend('{#each $set as $i}{$i}{#end}{#if $set == $list && $set > 1}!{#end}{$set ?? "-"}', { set: new Set(['a', 'b']), list: ['a', 'b'] }), 'ab![object Set]');
    });
    conditions('the items of the lists are compared', { list: [1, 2], same: ['1', 2], longer: [1, 2, 3] }, {
        y: ['$list == $same', '$list != $longer'],
        n: ['$list == $longer', '$longer == $list', '$list <= "a"', '$list >= "a"']
    });
    conditions('objects', { a: { id: 1, tags: ['x'] }, same: { tags: ['x'], id: 1 }, other: { id: 2, tags: ['x'] }, start: new Date(2026, 0, 1), end: new Date(2026, 0, 2), start2: new Date(2026, 0, 1), money: { __proto__: { toString: () => '10.50' } }, map: new Map([[1, 2]]), map2: new Map([[1, 3]]), x: new class { }, y: new class { } }, {
        y: ['$a == $a', '$a == $same', '$a != $other', '$start < $end', '$start == $start2', '$end >= $start', '$money == 10.5', '$money > 9', '$map != $map2', '$x == $x', '$x != $y', '$x != "text"', '$x != $a', '$a != $x'],
        n: ['$a == $other', '$a > $other', '$a < $other', '$x == $y', '$x == 5', '$x < 5', '$x == $a', '$a == $x']
    });
    test('objects which lead back to each other', () => {
        const menu = (...names) => {
            const menu = { items: [] };
            for (const name of names) menu.items.push({ name, menu });
            return menu;
        };
        const vars = { a: menu('Tea', 'Coffee'), same: menu('Tea', 'Coffee'), other: menu('Tea', 'Milk') };
        assert.equal(rend('{#if $a == $same}y{#else}n{#end}{#if $a == $other}y{#else}n{#end}{#if $a.items != $other.items}y{#else}n{#end}', vars), 'yny');
    });
    conditions('objects with a text of their own', { price: { cents: 1050, toString() { return (this.cents / 100).toFixed(2); } }, text: new String('abc'), buffer: Buffer.from('abc'), bytes: new Uint8Array(3), dictionary: Object.assign(Object.create(null), { a: 1 }) }, {
        y: ['$price > 5', '$price == "10.50"', '$text == "abc"', '$buffer == "abc"', '$buffer == $text', '$bytes == 3', '$dictionary == 1'],
        n: ['$price < 5', '$text == 3', '$buffer == 3', '$dictionary == "a"']
    });
    conditions('the keys of a map matter too', { map: new Map([['color', 'red']]), same: new Map([['color', 'red']]), other: new Map([['background', 'red']]), object: { color: 'red' } }, {
        y: ['$map == $same', '$map == $object', '$map != $other', '$map == 1'],
        n: ['$map == $other', '$map > 1']
    });
    test('long lists are counted fast in every row', () => {
        const start = performance.now();
        const items = Array.from({ length: 20000 }, (_, index) => index);
        const markup = '{#each $items as $item}{#if $items > 1 && $items != 5 && {$items ?? 0}}{$item}{#end}{#end}';
        assert.equal(rend(markup, { items }), items.join(''));
        assert.equal(rend(markup, { items: new Set(items) }), items.join(''));
        assert.ok(performance.now() - start < 2000);
    });
    class Day { // As in Day.js, Luxon and Moment
        constructor(day) { this.day = day; }
        valueOf() { return Date.UTC(2026, 0, this.day); }
    }
    class PlainDay { // As in Temporal
        constructor(day) { this.day = day; }
        valueOf() { throw new TypeError('Use compare()'); }
        toString() { return '2026-01-0' + this.day; }
    }
    conditions('dates of the libraries', { start: new Day(1), end: new Day(2), start2: new Day(1), date: new Date(Date.UTC(2026, 0, 1)), plainStart: new PlainDay(1), plainEnd: new PlainDay(2) }, {
        y: ['$start < $end', '$start == $start2', '$start != $end', '$start == $date', '$plainStart < $plainEnd', '$plainStart == "2026-01-01"'],
        n: ['$start > $end', '$plainStart > $plainEnd']
    });
    conditions('numbers', { id: '1234567890123456789', big: 12345678901234567890n, half: '.5', spaces: ' 5 ', hex: '0x10', version: '1.10', nan: NaN }, {
        y: ['$id == 1234567890123456789', '$id != 1234567890123456788', '$id > 1234567890123456788', '$big > $id', '$half == 0.5', '$spaces == 5', '1e3 == 1000', '$version == 1.1', '$version != "1.10.0"', '$nan == ""'],
        n: ['$id == 1234567890123456788', '$hex == 16', '$nan == 0', '0x10']
    });
    conditions('more numbers', { minus: '-5', big: 12345678901234567890n, price: '1234567890123456.50' }, {
        y: ['$minus > -50', '$minus == -5.0', '$big > 5', '$price > 5', '$price == 1234567890123456.5'],
        n: ['$minus < -50', '$big < 5']
    });
    conditions('without spaces and on several lines', { n: 5, a: 0, b: 1 }, {
        y: ['$n!=4', '$a||$b', '$a||$n!=4&&$b', '$n ==\n    5', '$n == 5 &&\n    $b', '$n == "5"\n  && $b'],
        n: ['$n!=5', '$a||$a', '$b&&$a||$a', '$n ==\n    4']
    });
    conditions('texts without quotes', { brand: 'AT&T', type: 'a|b', long: 'a|b&c|d', wow: 'wow!', path: 'a/b.c-d@e', dash: '-', slash: '/' }, {
        y: ['$brand == AT&T', 'AT&T==$brand', '$type == a|b', '$type != a||b', '$long == a|b&c|d', '$brand == AT&T&&$type == a|b', '$wow == wow!', '$wow!=wow', '$path == a/b.c-d@e', '$dash == -', '$slash == /'],
        n: ['$brand == AT&t', '$brand!=AT&T', '$type == b|a', '$brand == AT&&T']
    });
    test('translations from folders', () => {
        const atmf = create({ title: 'Cart' });
        atmf._cachedTranslations['shop/cart-2.title'] = 'Cart';
        for (const condition of ['@shop/cart-2.title', '@shop/cart-2.title == $title', '$title==@shop/cart-2.title&&!@shop/cart-2.text'])
            assert.equal(atmf.Rend('{#if ' + condition + '}y{#else}n{#end}'), 'y', condition);
    });
    conditions('words which only look like a tag', { color: '#fff' }, { y: ['$color == #fff', '#fff == $color'], n: ['$color == #000'] });
    conditions('tags in the values', { title: '{$long " (" $short ")"}', long: 'Long', short: 'Short' }, {
        y: ['$title == "Long (Short)"', '$title == {$title}', '/test-markup', '{/test-markup} == ""'],
        n: ['$title == "Long"', '!/test-markup', '{/test-markup}']
    });

    ATMFEngine.extensions.Register('test-markup', () => '{$missing}');
    test('operands are read only when they are needed', () => {
        const atmf = create({ a: 1, b: 0 });
        const read = condition => {
            const usage = [];
            atmf._TrackUsage = tagName => usage.push(tagName);
            atmf.Rend('{#if ' + condition + '}{#end}');
            return usage.join(' ');
        };
        assert.equal(read('$b && $c > 5'), '$b');
        assert.equal(read('$a || $c'), '$a');
        assert.equal(read('$b == 1 && $c || $a == {$d ?? 1} || $e'), '$b $a $d');
    });

    test('nothing is shown while a file in the condition is still loading', () => {
        const atmf = create({ yes: 1, no: 0, items: [1, 2] });
        var isLoading = true;
        atmf._TrackUsage = tagName => { if (isLoading && tagName == '@late.title') atmf._waitingCount++; };
        ATMFEngine.extensions.Register('test-late', (args, sender) => sender.Rend('{@late.title}'));
        const waiting = ['@late.title', '!@late.title', '@late.title == Title', '@late.title != Title', '"{@late.title}"', '!{@late.title}', '{@late.title ?? "x"} == x', '{$missing ?? @late.title ?? "x"} != x',
            '/test-late', '{/upper @late.title} == ""', '$yes && @late.title', '@late.title && $yes', '$no || @late.title', '@late.title || $no', '$no && $yes || @late.title > 5', '@late.title || @late.title'];
        const known = { '@late.title || $yes': 'a', '$yes || @late.title': 'a', '$no && @late.title': 'b', '@late.title && $no': 'b', '@late.title == Title && $no || $yes': 'a', '{$yes ?? @late.title}': 'a', '{$no ?? @late.title} == 0': 'a' };
        const read = condition => atmf.Rend(`{#if ${condition}}a{#else}b{#end}{#if $no}{#elseif ${condition}}a{#else}b{#end}`);
        for (const condition of waiting) assert.equal(read(condition), '', condition);
        for (const condition in known) assert.equal(read(condition), known[condition].repeat(2), condition);
        assert.equal(atmf.Rend('{#if @late.title}1{#elseif $yes}2{#else}3{#end}|{#if $yes}1{#elseif @late.title}2{#else}3{#end}|{#if $no}1{#elseif @late.title}2{#elseif $yes}3{#end}'), '|1|');
        assert.equal(atmf.Rend('{#each $items as $i}{#if @late.title && $i > 1}a{#else}b{#end}{#end}{#if $no}a{#else}b{#end}'), 'bb');

        isLoading = false;
        atmf.__('@late.title', 'Title');
        for (const condition of waiting) assert.match(read(condition), /^(aa|bb)$/, condition);
        assert.equal(atmf.Rend('{#if @late.title}1{#elseif $yes}2{#else}3{#end}{#each $items as $i}{#if @late.title && $i > 1}a{#else}b{#end}{#end}'), '1ba');
    });

    test('wrong syntax is an error and the condition is false', () => {
        const wrong = { "$role == 'admin'": "'", '($role)': '(', '$role = admin': '=', '$role ?? $other': '?', '$count + 1 > 5': '+', '$role == admin, $count': ',', '$role == "admin': '"',
            '$count & $role': '&', '$count | $role': '|', '$role|$count': '|', '$role &&& $count': '&' };
        for (const [condition, char] of Object.entries(wrong)) {
            const errors = captureErrors(() => assert.equal(rend(`{#if ${condition}}y{#else}n{#end}{#if $no}{#elseif ${condition}}y{#else}n{#end}`, { role: 'admin', count: 7 }), 'nn'));
            assert.deepEqual(errors, ['if', 'elseif'].map(name => `ATMF Error: Wrong condition! Unexpected ${char} in {#${name} ${condition}}`));
        }
        for (const condition of ['$role ==', '== $role', '$role == == admin', '== == admin', '$role == && $count', '$role && == admin', '$role == !', '$role <> 5', '1 < $count < 10']) {
            const errors = captureErrors(() => assert.equal(rend(`{#if ${condition}}y{#else}n{#end}`, { role: 'admin', count: 7 }), 'n'));
            assert.equal(errors.length, 1, condition);
            assert.match(errors[0], /^ATMF Error: Wrong condition! There must be a value on both sides of ==/);
        }
        for (const [condition, word] of Object.entries({ 'admin': 'admin', '$role && active': 'active', '$count - 1 > 5': '-', '$role and $count': 'and' })) {
            const errors = captureErrors(() => assert.equal(rend(`{#if ${condition}}y{#else}n{#end}`, { role: 'admin', count: 7 }), 'n'));
            assert.deepEqual(errors, ['ATMF Error: Wrong condition! Unexpected ' + word]);
        }
        assert.deepEqual(captureErrors(() => assert.equal(rend('{#if}y{#else}n{#end}{#if $role &&}y{#end}{#if || $role}y{#end}', { role: 'admin' }), 'nyy')), []);
    });

    const size = '{#if $n > 10}big{#elseif $n > 5}medium{#elseif $n > 0}small{#else}none{#end}';
    test('{#else if} is not {#elseif}', () => {
        const errors = captureErrors(() => assert.equal(rend('{#if $a}1{#else if $b}2{#end}', { b: 0 }), '2'));
        assert.deepEqual(errors, ['ATMF Error: Wrong #else syntax! Use {#elseif} for another condition']);
    });
    check('elseif', 'big medium small none', '{#each $list as $n}{#if $n != 12} {#end}{#template size}{#end}', { list: [12, 7, 3, 0] }, { size });
    check('elseif without else', '[]', '[{#if $a}1{#elseif $b}2{#end}]');
    check('elseif, only the first true one', '2', '{#if $a}1{#elseif $b}2{#elseif $b}3{#else}4{#end}', { b: 1 });
    check('elseif, nested', '2', '{#if $a}{#if $b}1{#elseif $c}2{#end}{#elseif $d}3{#end}', { a: 1, b: 0, c: 1, d: 1 });
    check('elseif, nested outer', '3', '{#if $a}{#if $b}1{#elseif $c}2{#end}{#elseif $d}3{#end}', { a: 0, b: 0, c: 1, d: 1 });
    check('elseif with #each inside', '[1][2]', '{#if $x}x{#elseif $list}{#each $list as $i}[{$i}]{#end}{#endif}', { list: [1, 2] });
    check('else after #each', 'none,3', '{#if $x}{#each $list as $i}{#if $i}{$i}{#end}{#end}{#else}none{#end},{#if $x}{#each $list as $i}{#end}{#elseif $y}2{#else}3{#end}', { list: [1, 2] });
    test('elseif is checked only if nothing is shown before it', () => {
        const atmf = create({ a: 1 });
        const usage = [];
        atmf._TrackUsage = tagName => usage.push(tagName);
        assert.equal(atmf.Rend('{#if $a}1{#elseif $b}2{#end}{#if $c}1{#elseif $a}2{#elseif $d}3{#end}'), '12');
        assert.deepEqual(usage, ['$a', '$c', '$a']);
    });

    check('without else', '', '{#if $a}y{#end}');
    check('endif', 'yb', '{#if $a}y{#endif}b', { a: 1 });
    check('nested', '2', '{#if $a}{#if $b}1{#else}2{#end}{#else}3{#end}', { a: 1, b: 0 });
    check('nested, outer else', '3', '{#if $a}{#if $b}1{#else}2{#end}{#else}3{#end}', { a: 0, b: 1 });
});

describe('Each', () => {
    const groups = [{ name: 'X', items: [1, 2] }, { name: 'Y', items: [3] }];

    check('as', '[a][b]', '{#each $list as $i}[{$i}]{#end}', { list: ['a', 'b'] });
    check('in', '[a][b]', '{#each $i in $list}[{$i}]{#end}', { list: ['a', 'b'] });
    check('zero is a value', '0,1,', '{#each $list as $i}{$i},{#end}', { list: [0, 1] });
    check('nested', 'X(1,2,)Y(3,)', '{#each $groups as $g}{$g.name}({#each $g.items as $i}{$i},{#end}){#end}', { groups });
    check('nested at start', '123', '{#each $groups as $g}{#each $g.items as $i}{$i}{#end}{#end}', { groups });
    check('with condition', 'out,in,', '{#each $list as $i}{#if $i.soldOut}out{#else}in{#end},{#end}', { list: [{ soldOut: true }, { soldOut: false }] });
    check('inside a condition', 'XY', '{#if $groups}{#each $groups as $g}{$g.name}{#end}{#end}', { groups });
    check('not an array', '[]', '[{#each $list as $i}x{#end}]', { list: 'text' });
    test('lists from another window', () => {
        const { ids, set } = runInNewContext('({ ids: { 7: "a", 12: "b" }, set: new Set(["a", "b"]) })');
        assert.equal(rend('{#each $ids as $i}[{$i}]{#end}{#each $set as $i}[{$i}]{#end}{#if $ids == 2 && $set == 2}!{#end}', { ids, set }), '[a][b][a][b]!');
    });
    check('objects without a prototype', '[a][b]', '{#each $ids as $i}[{$i}]{#end}', { ids: Object.assign(Object.create(null), { x: 'a', y: 'b' }) });
    check('objects, Set and Map', '[a][b]|[a][b]|[a][b]', '{#each $ids as $i}[{$i}]{#end}|{#each $set as $i}[{$i}]{#end}|{#each $map as $i}[{$i}]{#end}',
        { ids: { 7: 'a', 12: 'b' }, set: new Set(['a', 'b']), map: new Map([['x', 'a'], ['y', 'b']]) });
    test('own collections', () => {
        class Rows {
            constructor(...rows) { this.values = rows; }
            *[Symbol.iterator]() { yield* this.values; }
        }
        assert.equal(rend('{#each $rows as $i}[{$i}]{#end}{#if $rows == 2}!{#end}', { rows: new Rows('a', 'b') }), '[a][b]!');

        // It would be empty the next time
        const ids = new Set([1, 2]).values();
        assert.equal(rend('{#each $ids as $i}[{$i}]{#end}', { ids }), '');
        assert.deepEqual([...ids], [1, 2]);
    });
    test('wrong syntax is skipped', () => {
        const messages = [];
        const { error } = console;
        console.error = message => messages.push(message);
        for (const tag of ['#each', '#each $list', '#each $list to $i', '#each $ as $i', '#each {$nothing} as $i'])
            assert.equal(rend(`a{${tag}}[{$i}{#if $i}x{#end}]{#end}b`, { list: [1] }), 'ab');
        assert.equal(rend('a{#each {$list} as $i}[{$i}]{#end}b', { list: [1] }), 'ab');
        console.error = error;
        assert.deepEqual(messages, Array(6).fill('ATMF Error: Wrong #each syntax!'));
        assert.equal(rend('a{#each {$name} as $i}[{$i}]{#end}b', { list: [1], name: '$list' }), 'a[1]b');
    });

    check('without the empty positions', '[a][c]', '{#each $list as $i}[{$i}]{#end}', { list: Object.assign([], { 5: 'a', 900: 'c' }) });
    check('template inside', '[X][Y]', '{#each $groups as $g}{#template row}{#end}', { groups }, { row: '[{$g.name}]' });
    check('template inside a template', '[X][Y]', '{#each $groups as $g}{#template row}{#end}', { groups }, { row: '[{#template cell}]', cell: '{$g.name}' });
    check('template from a loop variable', '<p>Hi</p><img>', '{#each $blocks as $block}{#template $block.type}{#end}', { blocks: [{ type: 'text', value: 'Hi' }, { type: 'image' }] }, { text: '<p>{$block.value}</p>', image: '<img>' });
    check('label from a loop variable', '<p>Hi</p><img>', '{#each $blocks as $block}{#template blocks $block.type}{#end}', { blocks: [{ type: 'text', value: 'Hi' }, { type: 'image' }] }, { blocks: '{#label text}<p>{$block.value}</p>{#endlabel} {#label image}<img>{#endlabel}' });
    check('template with a condition as an argument', '[HAS X][NO]', '{#each $list as $i}[{/upper {#template state}}]{#end}', { list: ['x', ''] }, { state: '{#if $i}has {$i}{#else}no{#end}' });
    check('#use in a template of the row is valid in the whole row', '[Home Home][Home Home]', '{#each $list as $i}[{#template menu} {@menu.home}]{#end}', { list: [1, 2] }, { menu: '{#use @header/menu as menu}{@menu.home}' });
    test('the templates of the rows are requested even if the list is empty', () => {
        const atmf = create({ list: [] });
        const requested = [];
        atmf.GetTemplate = name => { requested.push(name); return false; };
        assert.equal(atmf.Rend('{#each $list as $i}{#template shop/row}{#template $i.type}{#if $i}{#template cell price}{#end}{#end}{#template footer}'), '');
        assert.deepEqual(requested, ['shop/row', 'cell', 'footer']);
    });
    check('hides the variables with the same name', '[Ann 1][Bob ]', '{#each $users as $user}[{$user.name " " $user.phone}]{#end}', { user: { name: 'Admin', phone: '0' }, users: [{ name: 'Ann', phone: '1' }, { name: 'Bob' }] });
    check('hides them in conditions too', 'yes,no,', '{#each $users as $user}{#if $user.phone}yes{#else}no{#end},{#end}', { user: { phone: '0' }, users: [{ phone: '1' }, {}] });
    check('other variables are available', '[a x][b x]', '{#each $list as $i}[{$i " " $other}]{#end}', { list: ['a', 'b'], other: 'x' });
});

describe('Templates', () => {
    const parts = '{#label login}Log in{#endlabel}{#label logout hidden}Log out{#endlabel}';

    check('nested', '<x>', '<{#template a}>', { v: 'x' }, { a: '{#template b}', b: '{$v}' });
    check('label', 'Log in', '{#template parts login}', {}, { parts });
    check('hidden label', 'Log out', '{#template parts logout}', {}, { parts });
    check('missing label', '', '{#template parts other}', {}, { parts });
    test('without a name', () => {
        const atmf = create({ view: '' });
        atmf.GetTemplate = name => assert.fail(`"${name}" is requested`);
        assert.equal(atmf.Rend('[{#template $view}{#template $missing login}{#template}]'), '[]');
    });
    check('hidden labels are not printed', 'Log in', '{#template parts}', {}, { parts });
    check('from a buffer', 'Log in, Log out', '{#template parts}, {#template parts logout}', {}, { parts: Buffer.from(parts) });
});

describe('Extensions', () => {
    check('upper', 'ABC', '{/upper $a c}', { a: 'ab' });
    check('lower', 'abc', '{/lower $a C}', { a: 'AB' });
    check('ucfirst', 'AbC', '{/ucfirst $a}', { a: 'abC' });
    check('lcfirst', 'aBC', '{/lcfirst $a}', { a: 'ABC' });
    check('sum', '6', '{/sum 1 $two 3}', { two: '2' });
    check('sub', '5', '{/sub 10 2 3}');
    check('multiply', '24', '{/multiply 2 3 4}');
    check('divide', '2.5', '{/divide 10 4}');
    check('math without arguments', '0010', '{/sum}{/sub}{/multiply}{/divide}');
    check('nested', '9', '{/sum {/multiply 2 3} 3}');
    check('not registered', '[]', '[{/missing}]');
    check('empty values', '[][][][]', '[{/upper $a}][{/lower {$a}}][{/ucfirst $a}][{/lcfirst $a}]');

    test('missing arguments are an empty text', () => {
        ATMFEngine.extensions.Register('test-shout', ([name, count]) => name.toUpperCase() + count);
        assert.equal(rend('{/test-shout $missing 1}{/test-shout $user.name 2}{/test-shout @page.missing 3}{/test-shout a $zero}', { user: {}, zero: 0 }), '123A0');
    });

    check('conditions between the arguments', 'TEA NEW! tea!|Tea', '{/upper Tea {#if $isNew} " " {$new} {#else} " " {$old} {#end} !} {/lower Tea {#if $old} OLD {#end} !}|{/ucfirst {#if $isNew} tea {#end}}', { isNew: true, new: 'new' });
    check('tags in the arguments', 'HELLO, ANN! ANN (LEE) Ann is here', '{/upper {@page.hello {$a}}} {/upper $title} {/ucfirst "{$a} is here"}', { a: 'ann', b: 'lee', title: '{$a " (" $b ")"}' });

    test('function', () => {
        ATMFEngine.extensions.Register('test-function', ([a, b], sender) => a + b + sender.GetCulture());
        assert.equal(rend('{/test-function 1 $two}', { two: 2 }), '12en-US');
    });

    test('custom', () => {
        let value = 'initial';
        ATMFEngine.extensions.Register('test-custom', { Get: args => value + args.join(''), Set: (args, val) => { value = val; } });
        const atmf = create({ a: 1 });
        assert.equal(atmf.Rend('{/test-custom $a "b c"}'), 'initial1b c');
        atmf.__('/test-custom', 'changed');
        assert.equal(atmf.Rend('{/test-custom}'), 'changed');
    });

    test('Set() receives the same arguments as Get()', () => {
        const settings = {};
        ATMFEngine.extensions.Register('test-setting', { Get: ([name]) => settings[name.trim()] ?? 'not set', Set: ([name], value) => { settings[name.trim()] = value; } });
        const atmf = create({ group: 'admin' });
        atmf.__('/test-setting $missing', 'light');
        atmf.__('/test-setting "theme-{$group}"', 'dark');
        assert.deepEqual(settings, { '': 'light', 'theme-admin': 'dark' });
        assert.equal(atmf.Rend('{/test-setting $missing} {/test-setting "theme-{$group}"}'), 'light dark');
    });
});

describe('Date', () => {
    const date = new Date(2024, 11, 30, 0, 5, 9); // Monday, 30 Dec 2024 00:05:09
    const format = (str, d = date) => new DateExtension().FormatString(str, d);

    test('timestamp argument', () => {
        assert.equal(rend('{/date "Y-m-d H:i:s" ' + date.getTime() / 1000 + '}'), '2024-12-30 00:05:09');
        assert.equal(rend('{/date "Y" $time}', { time: 1700000000 }), '2023');
    });

    test('current time without a timestamp', () => {
        const year = String(new Date().getFullYear());
        for (const markup of ['{/date "Y"}', '{/date "Y" _}', '{/date "Y" $missing}'])
            assert.equal(rend(markup), year);
    });

    test('wrong timestamp is empty', () => assert.equal(rend('[{/date "Y" tomorrow}]'), '[]'));

    test('formats', () => {
        assert.equal(format('D, d M Y'), 'Mon, 30 Dec 2024');
        assert.equal(format('l jS F y'), 'Monday 30th December 24');
        assert.equal(format('g:i a h A G'), '12:05 am 12 AM 0');
        assert.equal(format('N w z t L'), '1 1 364 31 1');
        assert.equal(format('\\Y\\e\\a\\r Y'), 'Year 2024');
        assert.equal(format('M', new Date(2024, 10, 1)), 'Nov');
        assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23].map(day => format('S', new Date(2024, 0, day))),
            ['st', 'nd', 'rd', 'th', 'th', 'th', 'th', 'st', 'nd', 'rd']);
    });

    test('time zone without Latin letters', () => {
        const local = new Date(date);
        local.toString = () => 'Mon Dec 30 2024 00:05:09 GMT+0200 (Източноевропейско стандартно време)';
        assert.equal(format('T', local), format('P'));
        local.toString = () => 'Mon Dec 30 2024 00:05:09 GMT+0200 (Eastern European Standard Time)';
        assert.equal(format('T', local), 'EEST');
    });

    test('ISO weeks', () => {
        assert.equal(format('o-W'), '2025-01');
        assert.equal(format('o-W', new Date(2021, 0, 3)), '2020-53');
        assert.equal(format('o-W', new Date(2024, 6, 1)), '2024-27');
    });

    test('ISO and RFC dates can be parsed back', () => {
        assert.equal(new Date(format('c')).getTime(), date.getTime());
        assert.equal(new Date(format('r')).getTime(), date.getTime());
    });

    test('default format', () => {
        const extension = new DateExtension();
        assert.equal(extension.Get(['config:format']), 'Y-m-d H:i');
        extension.Set(['format'], 'd.m.Y');
        assert.equal(extension.Get(['_', date.getTime() / 1000]), '30.12.2024');
    });
});

describe('Hooks for libraries', () => {
    test('usage', () => {
        ATMFEngine.extensions.Register('test-echo', { Get: args => args.join(), Set: () => false });
        const atmf = create({ a: 1, list: [{ name: 'x' }], hidden: 5 }, { card: '{$user.name}{#if $a}{@page.title}{#else}{$hidden}{#end}' });
        const usage = new Set();
        atmf._TrackUsage = tagName => usage.add(tagName);
        atmf.Rend('{#use @page as p}{#template card}{#each $list as $i}{$i.name}{#end}{/test-echo {@p.hello $b}}');
        // Loop variables are not included, they are a part of the list
        assert.deepEqual([...usage].sort(), ['#template card', '$a', '$b', '$hidden', '$list', '$user.name', '/test-echo', '@page', '@page.hello', '@page.title']);
    });

    test('usage with the names from #use', () => {
        const atmf = create();
        const names = [];
        atmf._TrackUsage = (tagName, isFile, writtenName) => names.push(isFile ? tagName : `${writtenName} ${tagName}`);
        atmf.Rend('{#use @page}{#use @header/menu as menu}{@title}{@menu.home}{@colors.red}');
        assert.deepEqual(names, ['@page', '@header/menu', '@title @page.title', '@menu.home @header/menu.home', '@colors.red @colors.red']);
    });

    test('output', () => {
        const atmf = create({ a: '<b>' });
        atmf._BuildOutput = tag => String(tag.Build(atmf)).replaceAll('<', '&lt;');
        assert.equal(atmf.Rend('<i>{$a}</i>'), '<i>&lt;b></i>');
    });

    test('extensions of an instance', () => {
        const atmf = create();
        atmf.GetExtension = name => name == 'own' ? { Get: ([a], sender) => a + (sender === atmf), Set: () => false } : ATMFEngine.prototype.GetExtension.call(atmf, name);
        assert.equal(atmf.Rend('{/own x} {/upper x} {/missing x}'), 'xtrue X ');
    });

    test('native types are not extended', () => {
        const keys = [];
        for (const key in 'ab') keys.push(key);
        assert.deepEqual(keys, ['0', '1']);
    });
});

describe('Stability', () => {
    check('css', '<style>b { color: red; }</style>1', '<style>b { color: red; }</style>{$a}', { a: 1 });
    check('empty brackets', 'f() {} {} 1', 'f() {} {} {$a}', { a: 1 });
    check('lone bracket', 'x { y 1', 'x { y {$a}', { a: 1 });
    check('other characters between the arguments', 'b / d', '{@page.pair a,b c;d}');

    test('source which is not a text', () => {
        assert.equal(create({ a: 1 }).Rend(Buffer.from('<b>{$a}</b>')), '<b>1</b>');
        assert.equal(create().Rend(null), '');
    });

    test('long keys are read fast', () => {
        const category = { name: 'Books', children: [] };
        category.children.push({ parent: category });
        const start = performance.now();
        for (const end of ['.x', 'name', '.name']) {
            const key = 'children.0.parent.'.repeat(100) + end;
            assert.equal(rend(`{$category.${key}}`, { category }), end.endsWith('name') ? 'Books' : '', end);
        }
        assert.ok(performance.now() - start < 1000);
    });

    test('long words are parsed fast', () => {
        const start = performance.now();
        assert.equal(rend('{@page.hello Mr.' + 'a'.repeat(100000) + '<}'), 'Hello, $0!');
        assert.ok(performance.now() - start < 1000);
    });
    check('engine markers inside a value', '<%2%>B', '{$a}{$b}', { a: '<%2%>', b: 'B' });

    test('the marks of the blocks inside an escaped value are only a text', () => {
        const atmf = create({ yes: 1 });
        const rendEscaped = (markup, value) => {
            atmf.vars.html = atmf.__escape(value);
            return atmf.Rend(markup);
        };

        // Without the marks the rest would be another tag
        const html = '<style><<%:block_start%><%:hide%><%:block_end%>/style><<%:block_start%><%:hide%><%:block_end%>img></style>';
        for (const markup of ['{$html}', '{#if $yes}{$html}{#end}', '{/lower $html}'])
            assert.equal(rendEscaped(markup, html), html.replaceAll('<%:', '&lt;%:'), markup);

        // The start hides nothing after the value and the end shows nothing hidden
        assert.equal(rendEscaped('{$html}|{#if $yes}visible{#end}', 'a<%:block_start%>'), 'a&lt;%:block_start%>|visible');
        assert.equal(rendEscaped('{#if $no}{$html}hidden{#end}|', 'a<%:block_end%>'), '|');
        assert.equal(rendEscaped('{$html}', '<%:BLOCK_START%><%= 5 %>{$yes}'), '&lt;%:BLOCK_START%><%= 5 %>&lcub;$yes&rcub;');
    });

    describe('a value which looks like a mark of the engine is only a text', () => {
        const [end, start, show, each] = ['x<%:block_end%>', 'x<%:block_start%>', '<%:block_end%><%:block_start%><%:show%>', '<%:block_start%><%:each%><%:list:i%>{$i}<%:block_end%>'];
        const rendValue = (markup, vars, templates) => {
            const atmf = create({ yes: 1, list: ['SECRET'], ...vars }, templates);
            Object.assign(atmf._cachedTranslations, { 'page.joined': '$0$1', 'page.hidden': '[{#if $no}$0 SECRET{#end}]', 'header.title': 'Header', 'footer.title': 'Footer' });
            return atmf.Rend(markup);
        };
        const checkValue = (name, expected, markup, vars) => test(name, () => assert.equal(rendValue(markup, vars), expected));

        for (const mark of [end, show]) {
            checkValue(`in a hidden block: ${mark}`, 'public', '{#if $no}{$value} SECRET{#else}public{#end}', { value: mark });
            checkValue(`in a hidden label: ${mark}`, '', '{#label card hidden}{$value} SECRET{#endlabel}', { value: mark });
            checkValue(`in a hidden translation: ${mark}`, '[]', '{@page.hidden $value}', { value: mark });
            checkValue(`in a list, a default and an argument: ${mark}`, '|||', '{#if $no}{$list} SECRET{#end}|{#if $no}{$nick ?? $value} SECRET{#end}|{#if $no}{@page.hello $value}{/lower $value} SECRET{#end}|', { value: mark, list: [mark] });
            checkValue(`in a row: ${mark}`, '[]', '{#each $list as $item}[{#if $no}{$item} SECRET{#end}]{#end}', { list: [mark] });
        }

        // The rest of the page is still there
        checkValue('start', `${start} rest`, '{$value} rest', { value: start });
        checkValue('start in a visible block', `${start} rest|`, '{#if $yes}{$value} rest{#end}|', { value: start });
        checkValue('start of a hidden block', '<%:block_start%><%:hide%>visible|', '{$value}{#if $yes}visible{#end}|', { value: '<%:block_start%><%:hide%>' });
        checkValue('a whole loop', '<%:block_start%><%:each%><%:list:i%><%:block_end%>', '{$value}', { value: each });

        // Not a mark, until they are next to each other. Such ones aren't escaped by __escape().
        checkValue('in two values', '', '{#if $no}{$first}{$last} SECRET{#end}', { first: 'x<', last: '%:block_end%>' });
        checkValue('in two values of one tag', '', '{#if $no}{$first $last} SECRET{#end}', { first: 'x<%:blo', last: 'ck_end%>' });
        checkValue('in two arguments', `${start} rest`, '{@page.joined $first $last} rest', { first: 'x<', last: '%:block_start%>' });

        test('from an extension', () => {
            ATMFEngine.extensions.Register('test-mark', { Get: () => end, Set: () => false });
            assert.equal(rendValue('{#if $no}{/test-mark} SECRET{#end}{/test-mark}|'), end + '|');
        });

        test('a template with other files', () => {
            const templates = { header: '{#use @header}{@title}', footer: '{#use @footer}{$value}{#template title}', title: '{@title}' };
            assert.equal(rendValue('{#template header}{#template footer}', { value: '<%:scope:1%>' }, templates), 'Header<%:scope:1%>Footer');
        });

        test('every page has other marks', () => {
            const atmf = create({ value: 'x' });
            const prefixes = [atmf, atmf, create()].map(atmf => {
                atmf.Rend('{$value}');
                return atmf._marks.prefix;
            });
            assert.equal(new Set(prefixes).size, 3);
            for (const prefix of prefixes) assert.match(prefix, /^<%:[a-z]{16}:$/);

            // The letters aren't printed, also when the page has a mistake
            const output = atmf.Rend('a{#end}b{#else}c{#end}{$value "C:\\"}{#if $value}d{#end}{#end}');
            assert.equal(output, 'a<%:block_end%>b<%:block_end%>xC:\\d<%:block_end%>');
        });

        test('without random values from the browser', t => {
            const { crypto } = globalThis;
            t.after(() => Object.defineProperty(globalThis, 'crypto', { value: crypto, configurable: true, writable: true }));
            for (const value of [undefined, {}, { getRandomValues: () => {} }, { getRandomValues: () => { throw new Error('Not allowed'); } }]) {
                Object.defineProperty(globalThis, 'crypto', { value, configurable: true, writable: true });
                const atmf = create({ value: end });
                assert.match(atmf._marks.prefix, /^<%:[a-z]{16}:$/);
                assert.equal(atmf.Rend('{#if $no}{$value} SECRET{#else}public{#end}'), 'public');
            }
        });
    });

    test('conditions in the arguments of an extension', () => {
        const extensions = {
            'test-box': (args, sender) => sender.Rend('<b>' + args.join('') + '</b>'),
            'test-name': (args, sender) => sender.Rend('<b>{$name}' + args.join('') + '</b>'),
            'test-mistake': (args, sender) => sender.Rend('{#if $name}' + args.join('') + '{#end}'),
            'test-same': args => args.join(''),
            'test-digits': args => args.join('').replace(/\D/g, '')
        };
        for (const name in extensions) ATMFEngine.extensions.Register(name, { Get: extensions[name], Set: () => false });

        const vars = { name: 'Ann', phone: '0888 123', yes: 1 };
        for (const [name, before, after] of [['test-box', '<b>', '</b>'], ['test-name', '<b>Ann', '</b>'], ['test-mistake', '', ''], ['test-same', '', '']]) {
            assert.equal(rend(`{/${name} Tea {#if $no} SECRET {#end}}`, vars), `${before}Tea${after}`, name);
            assert.equal(rend(`{/${name} Tea {#if $yes} new {#else} old {#end}}|`, vars), `${before}Teanew${after}|`, name);
            assert.equal(rend(`{#if $no}{/${name} Tea {#if $yes} new {#end}} SECRET{#end}|`, vars), '|', name);
        }
        assert.equal(rend('{/test-digits {#if $phone} $phone {#end}}', vars), '0888123');
    });

    test('__escape() accepts every value', () => {
        const atmf = create();
        assert.deepEqual([null, undefined, false, NaN, 0, 5, ['{', '}'], 'C:\\'].map(value => atmf.__escape(value)), ['', '', '', '', '0', '5', '&lcub;,&rcub;', 'C:\\']);
        atmf.__('$nick', atmf.__escape(null));
        assert.equal(atmf.Rend('{$nick ?? "guest"}'), 'guest');
    });

    check('self reference', '{$self}', '{$self}', { self: '{$self}' });

    test('unclosed tag', () => {
        let output;
        const errors = captureErrors(() => { output = rend('x {$a {$b}', { b: 1 }); });
        assert.equal(output, 'x {$a 1');
        assert.match(errors[0], /Closing curly bracket expected/);
    });

    test('missing #end hides the rest, but not the next renders', () => {
        const atmf = create({ a: 1, list: [1] });
        const errors = captureErrors(() => {
            assert.equal(atmf.Rend('a{#if $a}b'), 'a');
            assert.equal(atmf.Rend('a{#each $list as $i}b'), 'a');
        });
        assert.match(errors[0], /Closing function block expected/);
        assert.equal(atmf.Rend('{$a}{#each $list as $i}[{$i}]{#end}'), '1[1]');
    });

    test('content in itself ends', () => {
        const errors = captureErrors(() => {
            assert.match(rend('{/upper $a}', { a: 'x{/upper $a}' }), /^X+$/);
            assert.match(rend('{#template a}', { list: [1] }, { a: '[{#each $list as $i}{#template a}{#end}]' }), /^\[+\]+$/);
            assert.equal(rend('{$a}', { a: '{$a}' }), '{$a}');
        });
        assert.match(errors[0], /redundancy limit reached/);
    });

    test('a condition in itself ends', () => {
        for (const condition of ['$a == ""', '{$a}', '{/upper {/lower $a}} == "{/upper x}"', '{$missing ?? {/upper $a}} == x', '{#template a}'])
            assert.deepEqual(captureErrors(() => assert.match(rend('{$a}', { a: `{#if ${condition}}y{#else}n{#end}` }, { a: '{$a}' }), /^[yn]$/)), ['ATMF redundancy limit reached!'], condition);
    });

    check('tree', 'a(b(c))(d)', '{#template node}', { node: { name: 'a', nodes: [{ name: 'b', nodes: [{ name: 'c' }] }, { name: 'd' }] } },
        { node: '{$node.name}{#each $node.nodes as $node}({#template node}){#end}' });

    test('deep tree', () => {
        const leaf = { name: 'end', nodes: [] };
        const tree = Array.from({ length: 400 }).reduce(node => ({ name: 'x', nodes: [node] }), leaf);
        const markup = '{$node.name}{#each $node.nodes as $node}{#template node}{#end}';
        assert.deepEqual(captureErrors(() => assert.equal(rend('{#template node}', { node: tree }, { node: markup }), 'x'.repeat(400) + 'end')), []);
    });

    test('a template in its own list ends', () => {
        const start = performance.now();
        const atmf = create({ items: Array.from({ length: 200 }, (_, index) => index) }, { menu: '{#each $items as $item}<li>{$item}{#template menu}</li>{#end}' });
        const errors = captureErrors(() => atmf.Rend('{#template menu}'));
        assert.ok(performance.now() - start < 2000);
        assert.deepEqual(errors, ['ATMF redundancy limit reached!']);
        atmf.vars.items = [1, 2, 3];
        assert.equal(atmf.Rend('{#each $items as $item}{$item}{#end}'), '123');
    });

    test('data without an end does not change the rest of the page', () => {
        const node = { name: 'a' }, tree = { name: 'x', nodes: [{ name: 'y' }] };
        node.nodes = [node];
        const atmf = create({ list: [node, node, tree], tree: tree }, { node: '{$node.name}{#each $node.nodes as $node}{#template node}{#end}' });
        const errors = captureErrors(() => {
            assert.match(atmf.Rend('{#each $list as $node}<p>{#template node}</p>{#end}{#each $list as $node}[{$node.name}]{#end}'), /^<p>a{20,}<\/p><p>a{20,}<\/p><p>xy<\/p>\[a\]\[a\]\[x\]$/);
        });
        assert.deepEqual(errors, ['ATMF redundancy limit reached!']);
    });

    test('failing extension does not leave loop variables behind', () => {
        ATMFEngine.extensions.Register('test-throw', { Get: () => { throw new Error('failed'); }, Set: () => false });
        const atmf = create({ list: [1] });
        assert.throws(() => atmf.Rend('{#each $list as $i}{/test-throw}{#end}'), /failed/);
        assert.equal(atmf.Rend('[{$i}]'), '[]');
    });

    test('a render which fails inside an extension does not change the conditions around it', () => {
        ATMFEngine.extensions.Register('test-fail', { Get: () => { throw new Error('failed'); }, Set: () => false });
        for (const markup of ['{#if $no}{/test-fail}{#else}{/test-fail}{#end}', '{#end}{/test-fail}', '{#if $yes}{#if $no}{/test-fail}']) {
            ATMFEngine.extensions.Register('test-safe', {
                Get: (args, sender) => { try { return sender.Rend(markup); } catch { return 'caught'; } },
                Set: () => false
            });
            assert.equal(rend('{#if $yes}{/test-safe}{#else}WRONG{#end}', { yes: 1 }), 'caught', markup);
            assert.equal(rend('{#if $no}A{#elseif {/test-safe} == caught}B{#elseif $yes}C{#else}D{#end}', { yes: 1 }), 'B', markup);
        }
    });

    test('a mark of the engine inside a value does not block the page', () => {
        const templates = { page: '<main>{#template form}</main>', form: '{#use @form as f}<h1>{@f.title}</h1>{@page.missing}' };
        for (const mark of ['<%:scope:0%>', '<%:scope:1%>', '<%:scope:99%>'])
            assert.equal(rend('{$comment}{#template page}', { comment: mark }, templates), mark + '<main><h1></h1></main>');
    });

    test('instances are independent', () => {
        const first = create({ a: 1 });
        const second = create({ a: 2 });
        assert.equal(first.Rend('{$a}') + second.Rend('{$a}'), '12');
        assert.notEqual(ATMFEngine.latestInstance, first);
    });
});
