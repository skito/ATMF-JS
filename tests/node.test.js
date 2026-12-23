import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

import Engine from '../src/atmf/engine/engine.js';

const common = fileURLToPath(new URL('../demos/common', import.meta.url));
const warn = console.warn;
const warnings = [];

let ATMF;
let ownEngine;

before(async () => {
    console.warn = message => warnings.push(message);

    // Another library on top of the same engine
    ownEngine = new (class extends Engine { GetTemplate(name) { return this.templates[name] ?? false; } })(false);
    ownEngine.vars.a = 'A';

    ATMF = (await import('../src/atmf/node/atmf.js')).default;
    ATMF.SetTemplateDiscoveryPath(common + '/templates', ['html']);
    ATMF.SetCultureDiscoveryPath(common + '/culture');
    __('$pagetitle', '{$shortname " demo"}');
    __('$shortname', 'ATMF');
    __('$authors', [{ firstName: 'Paulo', lastName: 'Coelho', books: ['The Zahir'], soldOut: true }]);
});

after(() => { console.warn = warn; });

test('renders the master template', () => {
    ATMF.SetCulture('en-US');
    const output = ATMF.Rend();
    assert.match(output, /<title>ATMF demo<\/title>/);
    assert.match(output, /The red fox made 10 steps/);
    assert.match(output, /Paulo Coelho[^]*<li>The Zahir<\/li>[^]*Sold Out/);
    assert.match(output, /shorthand with <code>\{#use @keypath as \.\.\.\}<\/code>/);
});

test('changes the culture', () => {
    ATMF.SetCulture('bg-BG');
    assert.equal(__('@page.inStock'), 'В наличност');
    assert.match(ATMF.Rend(), /Червената лисица направи 10 стъпки/);
});

test('renders the given markup', () => {
    ATMF.SetCulture('en-US');
    assert.equal(ATMF.Rend('<b>{@page.books}</b>'), '<b>Books</b>');
    assert.equal(ATMF.Rend(''), '');
});

test('conditions and default values', () => {
    ATMF.SetCulture('en-US');
    ATMF.vars.total = 60;
    assert.equal(ATMF.Rend('{#if $total >= 100}big{#elseif $total >= 50}medium{#else}small{#end}'), 'medium');
    assert.equal(ATMF.Rend('{@page.books ?? "-"} {@page.nothing ?? "-"} {@nofile.title ?? "-"} {$nickname ?? "guest"}'), 'Books - - guest');
    assert.equal(__('$nickname ?? "guest"'), 'guest');
});

test('a file with translations is read again only when it is changed', t => {
    const folder = mkdtempSync(tmpdir() + '/atmf-');
    const currentFolder = process.cwd();
    t.after(() => {
        process.chdir(currentFolder);
        rmSync(folder, { recursive: true });
    });
    process.chdir(folder);
    mkdirSync('culture/en-US', { recursive: true });
    const write = translations => writeFileSync('culture/en-US/page.json', JSON.stringify(translations));
    write({ title: 'Title' });

    const atmf = new ATMFEngine(false); // With the default folder
    atmf.vars.rows = [1, 2, 3];
    const parse = t.mock.method(JSON, 'parse');
    const read = () => atmf.Rend('{@page.title}{#each $rows as $row} {@page.note ?? "-"}{@nofile.note ?? "-"}{#end}');
    assert.equal(read(), 'Title -- -- --');
    assert.equal(parse.mock.callCount(), 1);

    write({ title: 'New title', note: 'Note' });
    assert.equal(read(), 'Title Note- Note- Note-');
    atmf.SetCulture('bg-BG');
    assert.equal(read(), ' -- -- --');
    atmf.SetCulture('en-US');
    assert.equal(read(), 'New title Note- Note- Note-');
    assert.equal(parse.mock.callCount(), 3);
});

test('broken files with translations are reported and the page is still rendered', t => {
    const folder = mkdtempSync(tmpdir() + '/atmf-');
    t.after(() => rmSync(folder, { recursive: true }));
    mkdirSync(folder + '/en-US');
    const { mock } = t.mock.method(console, 'warn', () => { });
    const atmf = new ATMFEngine(false);
    atmf.SetCultureDiscoveryPath(folder);
    const read = () => atmf.Rend('<h1>{@page.title}</h1>{@page.title ?? "-"}{@empty.title ?? "-"}');

    writeFileSync(folder + '/en-US/page.json', '{ "title": ');
    writeFileSync(folder + '/en-US/empty.json', '');
    for (var i = 0; i < 2; i++) assert.equal(read(), '<h1></h1>--');
    const messages = mock.calls.map(call => call.arguments[0]);
    assert.equal(messages.length, 2);
    assert.match(messages[0], /^ATMF warning: Can't read .+\/en-US\/page\.json\. /);

    writeFileSync(folder + '/en-US/page.json', '\uFEFF{ "title": "Title" }'); // Some editors save it this way
    assert.equal(read(), '<h1>Title</h1>Title-');
    assert.equal(mock.callCount(), 2);
});

test('a culture which can not be a folder', () => {
    const atmf = new ATMFEngine(false);
    atmf.SetCultureDiscoveryPath(common + '/culture');
    const read = () => atmf.Rend('<h1>{@page.books}</h1>{@page.books ?? "-"}');
    for (const culture of ['en\0', 'x'.repeat(5000), 'en-US/page.json', 'xx']) {
        atmf.SetCulture(culture); // E.g. from the address of the page
        assert.equal(read(), '<h1></h1>-');
    }
    atmf.SetCulture('en-US');
    assert.equal(read(), '<h1>Books</h1>Books');
});

test('plurals use the rules of the language in which they are written', t => {
    const folder = mkdtempSync(tmpdir() + '/atmf-');
    t.after(() => rmSync(folder, { recursive: true }));
    for (const culture of ['en-US', 'pl-PL']) mkdirSync(`${folder}/${culture}`);
    writeFileSync(folder + '/en-US/page.json', '{ "files": { "one": "a file", "other": "$0 files" }, "days": { "one": "a day", "other": "$0 days" }, "old": ["$0 many", "one"] }');
    writeFileSync(folder + '/pl-PL/page.json', '{ "files": { "one": "$0 plik", "few": "$0 pliki", "many": "$0 plików" } }');

    // The missing translations are in English
    const atmf = new ATMFEngine(false);
    atmf.SetCultureDiscoveryPath(folder);
    const { ResolveCultureResource } = atmf;
    atmf.ResolveCultureResource = function (keyname) {
        const culture = this.GetCulture();
        const translations = ResolveCultureResource.call(this, keyname);
        this.SetCulture('en-US');
        const others = ResolveCultureResource.call(this, keyname);
        this.SetCulture(culture);
        return { ...others, ...translations };
    };
    const read = () => atmf.Rend('{@page.files 1} {@page.files 2} {@page.files 5}, {@page.days 1} {@page.days 5}, {@page.old 1} {@page.old 2}');
    atmf.SetCulture('pl-PL');
    assert.equal(read(), '1 plik 2 pliki 5 plików, a day 5 days, one 2 many');
    atmf.SetCulture('ja-JP');
    assert.equal(read(), 'a file 2 files 5 files, a day 5 days, one 2 many');
    atmf.SetCulture('en-US');
    assert.equal(read(), 'a file 2 files 5 files, a day 5 days, one 2 many');
});

test('own discovery which chooses the folder or the culture for every file', t => {
    const folder = mkdtempSync(tmpdir() + '/atmf-');
    t.after(() => rmSync(folder, { recursive: true }));
    for (const name of ['main/en-US', 'main/bg-BG', 'shop/en-US']) mkdirSync(`${folder}/${name}`, { recursive: true });
    writeFileSync(folder + '/main/en-US/page.json', '{ "title": "Title", "only": "Only English" }');
    writeFileSync(folder + '/main/bg-BG/page.json', '{ "title": "Заглавие" }');
    writeFileSync(folder + '/shop/en-US/cart.json', '{ "title": "Cart" }');
    writeFileSync(folder + '/main/en-US/legal.json', '{ "title": "Terms" }');
    const markup = '{#use @page as p}{@page.title} {@cart.title} {@p.title} {@page.only}';
    const make = () => {
        const atmf = new ATMFEngine(false);
        atmf.SetCultureDiscoveryPath(folder + '/main');
        return atmf;
    };

    // The folder by the name
    const shop = make();
    const { ResolveCultureResource } = shop;
    shop.ResolveCultureResource = function (keyname) {
        this.SetCultureDiscoveryPath(folder + (keyname.startsWith('cart') ? '/shop' : '/main'));
        return ResolveCultureResource.call(this, keyname);
    };
    for (var i = 0; i < 2; i++) assert.equal(shop.Rend(markup), 'Title Cart Title Only English');

    // Another culture for the missing keys
    const page = make();
    page.SetCulture('bg-BG');
    page.ResolveCultureResource = function (keyname) {
        const translations = ResolveCultureResource.call(this, keyname);
        this.SetCulture('en-US');
        const others = ResolveCultureResource.call(this, keyname);
        this.SetCulture('bg-BG');
        return { ...others, ...translations };
    };
    for (var i = 0; i < 2; i++) assert.equal(page.Rend(markup), 'Заглавие  Заглавие Only English');
    page.SetCulture('en-US'); // A real change
    page.ResolveCultureResource = ResolveCultureResource;
    assert.equal(page.Rend(markup), 'Title  Title Only English');

    // The culture is set only for one of the files. The next change is still a real one.
    const legal = make();
    legal.SetCulture('bg-BG');
    legal.ResolveCultureResource = function (keyname) {
        if (keyname.startsWith('legal')) this.SetCulture('en-US');
        return ResolveCultureResource.call(this, keyname);
    };
    for (var i = 0; i < 2; i++) assert.equal(legal.Rend('{@page.title} {@legal.title}'), 'Заглавие Terms');
    legal.SetCulture('en-US');
    assert.equal(legal.Rend('{@page.title}'), 'Title');

    // The folder is set at the first call
    const lazy = new ATMFEngine(false);
    lazy.ResolveCultureResource = function (keyname) {
        if (!this.isReady) this.SetCultureDiscoveryPath(folder + '/main');
        this.isReady = true;
        return ResolveCultureResource.call(this, keyname);
    };
    assert.equal(lazy.Rend('{@page.title} {@page.only}'), 'Title Only English');
});

test('{#use} is valid only for the page', () => {
    const atmf = new ATMFEngine(false);
    atmf.SetCultureDiscoveryPath(common + '/culture');
    const home = '{#use @page}{@company ?? "Default"}';
    atmf.__('@about.company', 'About us');
    assert.equal(atmf.Rend(home), 'Default');
    assert.equal(atmf.Rend('{#use @about}{@company ?? "Default"}'), 'About us');
    assert.equal(atmf.Rend(home), 'Default');

    // Assigned by code, so it's for every page
    atmf.__('#use @about');
    assert.equal(atmf.Rend(home), 'About us');
    assert.equal(atmf.__('@company'), 'About us');
});

test('renders the page template when there is no master', () => {
    const atmf = new ATMFEngine(false);
    atmf.SetTemplate('master', '');
    atmf.SetTemplate('page', '<b>{$a}</b>');
    atmf.vars.a = 1;
    assert.equal(atmf.Rend(), '<b>1</b>');
    atmf.SetTemplate('master', Buffer.from('<i>{$a}</i>{#template page}'));
    assert.equal(atmf.Rend(), '<i>1</i><b>1</b>');
});

test('there is a message when there are no templates', t => {
    const { mock } = t.mock.method(console, 'warn', () => { });
    const atmf = new ATMFEngine(false);
    atmf.SetTemplate('master', '');
    atmf.SetTemplate('page', '');
    assert.equal(atmf.Rend(), '');
    assert.deepEqual(mock.calls.map(call => call.arguments[0]), ['ATMF master or page template must be set!']);
});

test('does not break other libraries which use the same engine', () => {
    assert.equal(ownEngine.Rend('[{$a}]'), '[A]');
});

test('functions for texts from the first version', () => {
    assert.equal('a-b-c'.substr_count('-'), 2);
    assert.equal('--a-b--'.trimChars('-'), 'a-b');
    assert.equal(' a '.trimChars(), 'a');
});

test('no warnings', () => assert.deepEqual(warnings, []));
