[Back to main document](https://github.com/skito/ATMF-JS)
# ATMF-JS / React

__Translations, templates and two-way data binding for React - with a single hook__

![React support](https://img.shields.io/badge/React-18%20and%20newer-blue)
![React Native support](https://img.shields.io/badge/React%20Native-Expo%20included-blue)
![TypeScript support](https://img.shields.io/badge/TypeScript-types%20included-blue)
![Size](https://img.shields.io/badge/size-14%20KB%20gzip-green)
![Dependencies](https://img.shields.io/badge/dependencies-none-green)

```jsx
function Welcome() {
    const { __, bind } = useATMF();

    return (
        <>
            <input {...bind('$user.name')} />
            <h1>{__('@page.hello', __('$user.name'))}</h1>
        </>
    );
}
```

The heading changes while you type. Its text comes from ``culture/en-US/page.json``, which is found and loaded automatically.

- __Translations__ are loaded when they are needed. Change the language and the whole page follows, without a reload.
- __Variables__ are shared by all components. Only the components which use a variable are rendered again when it changes.
- __Inputs__ are connected to a variable with ``bind()``, in both directions.
- __Templates__ are the same HTML files which ATMF uses in PHP, NodeJS and the browser.
- __Safe by default.__ What your visitors type is shown as text. It's never executed as HTML or as ATMF.
- __Mobile apps too.__ The same hook, translations and templates work in [React Native and Expo](#react-native-and-expo).
- __Nothing to configure.__ No build step, and no provider in the browser. It works with StrictMode, the React Compiler and [server rendering](#server-rendering).

__Content__

[Quick start](#quick-start) •
[Basics](#basics) •
[Variables](#variables) •
[Inputs](#inputs) •
[Translations](#translations) •
[Changing the culture](#changing-the-culture) •
[Templates](#templates) •
[Loading](#loading) •
[Extensions](#extensions) •
[Safe output](#safe-output) •
[Server rendering](#server-rendering) •
[React Native and Expo](#react-native-and-expo) •
[Testing](#testing) •
[Coming from the browser version](#coming-from-the-browser-version) •
[API](#api) •
[Good to know](#good-to-know)

&nbsp;

# Quick Start

__1. Install__

You need a React project. If you don't have one, create it with ``npm create vite@latest my-shop -- --template react``. Then install the library in its folder:
```bash
npm install skito/ATMF-JS
```
npm 12 and newer need a permission for packages from GitHub: put ``allow-git=root`` in a file ``.npmrc`` in your project.

__2. Add the translations__

``public/culture/en-US/page.json``
```json
{
    "title": "My shop",
    "hello": "Hello, $0!",
    "items": ["You have $0 items", "You have one item"],
    "new": "New"
}
```

``public/culture/bg-BG/page.json``
```json
{
    "title": "Моят магазин",
    "hello": "Здравей, $0!",
    "items": ["Имате $0 продукта", "Имате един продукт"],
    "new": "Ново"
}
```

__3. Add a template__

``public/templates/product.html``
```html
<h3>{$product.name} {#if $product.isNew}<sup>{@page.new}</sup>{#end}</h3>
```

__4. Use them__

``src/App.jsx``
```jsx
import { ATMF, Template, useATMF } from 'atmf-js/react';

ATMF.vars = { user: { name: 'Ann' }, count: 1 };

export default function App() {
    const { __, set, bind, culture, setCulture } = useATMF();

    return (
        <main>
            <h1>{__('@page.title')}</h1>

            <input {...bind('$user.name')} />
            <p>{__('@page.hello', __('$user.name'))}</p>

            <button onClick={() => set('$count', count => count + 1)}>+</button>
            <p>{__('@page.items', __('$count'))}</p>

            <Template name="product" vars={{ product: { name: 'Tea', isNew: true } }} />

            <select value={culture} onChange={event => setCulture(event.target.value)}>
                <option value="en-US">English</option>
                <option value="bg-BG">Български</option>
            </select>
        </main>
    );
}
```

__5. Start it__ with ``npm run dev``, type in the input, press the button and change the language.

The variables start again with their first values every time you save ``src/App.jsx``, because they are assigned in this file. In a real project assign them in ``src/main.jsx``.

There's a bigger example in [demos/react](https://github.com/skito/ATMF-JS/tree/main/demos/react). It uses the same templates and translations as the demos for the browser and NodeJS.
```bash
git clone https://github.com/skito/ATMF-JS.git
cd ATMF-JS/demos/react
npm install
npm run dev
```

&nbsp;

# Basics
The first character of a name tells what it is.

| Name | What it is | Where it comes from |
|---|---|---|
| ``$user.name`` | Variable | Your code, e.g. ``ATMF.vars.user`` |
| ``@page.title`` | Translation | The key ``title`` in ``/culture/en-US/page.json`` |
| ``#template product`` | Template | ``/templates/product.html`` |
| ``/date`` | Extension | A function, [integrated or yours](#extensions) |

This is everything you need for most of the work:

| I want to | Code |
|---|---|
| Read a variable | ``__('$user.name')`` |
| Change a variable | ``set('$user.name', 'Ann')`` |
| Change it based on the old value | ``set('$count', count => count + 1)`` |
| Connect an input to a variable | ``<input {...bind('$user.name')} />`` |
| Show a translation | ``__('@page.title')`` |
| Show a translation with values | ``__('@page.hello', name)`` |
| Show a translation with HTML inside | ``<Template markup="{@page.terms}" />`` |
| Show a template | ``<Template name="product" vars={{ product }} />`` |
| Use an extension | ``__('/date', 'd.m.Y', timestamp)`` |
| Change the language | ``setCulture('bg-BG')`` |
| Wait for the files | ``const { __, loading } = useATMF('@page', '#template product')`` |
| Do the same outside of the components | ``ATMF.__()``, ``ATMF.Set()``, ``ATMF.SetCulture()`` |

``__``, ``set``, ``bind``, ``culture``, ``setCulture`` and ``loading`` come from ``useATMF()``. __In components always use them instead of ``ATMF``__, because this is how the library knows what your component shows and when to render it again.

&nbsp;

# Variables
Variables are available everywhere: in all components, in the templates and in the rest of your code.

```jsx
import { useATMF } from 'atmf-js/react';

export default function Cart() {
    const { __, set } = useATMF();
    const items = __('$cart.items') ?? [];

    return (
        <>
            <p>{__('$user.name')} has {items.length} items</p>
            <button onClick={() => set('$cart.items', [...items, { name: 'Tea' }])}>Add tea</button>
        </>
    );
}
```

- The value can be anything - text, number, list, object. A variable without a value is ``null``.
- You don't have to declare them. ``set('$cart.total', 5)`` creates the ``cart`` if it doesn't exist.
- The numbers in a path are for lists: ``__('$cart.items.0.name')``. Assign a new list first, e.g. ``set('$cart.items', [])``.

__Outside of the components__ use ``ATMF``, for example to assign the data from your server.
```javascript
import { ATMF } from 'atmf-js/react';

const response = await fetch('/api/user');
ATMF.vars.user = await response.json();

ATMF.Set('$user.name', 'Ann'); // Only a part of it
```

__Always assign a new value.__ It's the same rule as for the state in React - changes inside a list or an object are not noticed.
```javascript
set('$items', [...items, item]);     // Right
items.push(item);                    // Wrong

ATMF.Set('$user.name', 'Ann');       // Right
ATMF.vars.user.name = 'Ann';         // Wrong
```

__When to use ``useState``?__ For everything that belongs to a single component, e.g. whether a menu is open. The variables are for what your templates and several components need.

&nbsp;

# Inputs
``bind()`` gives the input its value and saves everything typed by the visitor.

| Input | Code | The variable is |
|---|---|---|
| Text, textarea, date... | ``<input {...bind('$user.name')} />`` | Text |
| Number, range | ``<input type="number" {...bind('$user.age')} />`` | Number, ``null`` if it's empty |
| Checkbox | ``<input type="checkbox" {...bind('$agree')} />`` | ``true`` or ``false`` |
| Several checkboxes | ``<input type="checkbox" {...bind('$colors', 'red')} />`` | List of the checked, e.g. ``['red']`` |
| Radio buttons | ``<input type="radio" {...bind('$plan', 'free')} />`` | The chosen, e.g. ``'free'`` |
| Select | ``<select {...bind('$size')}>`` | The chosen option |
| Multiple select | ``<select multiple {...bind('$tags')}>`` | List. Assign ``[]`` to the variable first |
| Component of another library | ``<DatePicker {...bind('$date')} />`` | What it gives to its ``onChange`` |

Selects, ranges and colors always show something, so assign a first value to their variable, e.g. ``ATMF.vars.size = 'S'``. Otherwise it's ``null`` until the visitor changes them.

A form with labels, which are translated and follow the inputs:
```jsx
import { useATMF } from 'atmf-js/react';

export default function Profile() {
    const { __, bind } = useATMF();
    const save = event => {
        event.preventDefault();
        fetch('/api/user', { method: 'POST', body: JSON.stringify(__('$user')) });
    };

    return (
        <form onSubmit={save}>
            <label>{__('@profile.name')} <input {...bind('$user.name')} /></label>
            <label>{__('@profile.age')} <input type="number" {...bind('$user.age')} /></label>
            <button disabled={!__('$user.name')}>{__('@profile.save', __('$user.name'))}</button>
        </form>
    );
}
```

__Inputs for a list__
```jsx
{__('$items').map((item, index) => <input key={item.id} {...bind(`$items.${index}.name`)} />)}
```

__Do something more on every change__
```jsx
const name = bind('$user.name');

<input {...name} onChange={event => { name.onChange(event); hideError(); }} />
```

__Components of other libraries__ may need ``null`` instead of an empty text, or another name for the value. Write it after ``bind()``:
```jsx
<DatePicker {...bind('$date')} value={__('$date')} />                         // MUI
<DatePicker {...bind('$date')} value={undefined} selected={__('$date')} />    // react-datepicker
```

&nbsp;

# Translations
There is a folder for every culture and a file for every namespace. The namespaces can be in folders too.

| Name | File |
|---|---|
| ``@page.title`` | ``/culture/en-US/page.json`` |
| ``@shop/cart.title`` | ``/culture/en-US/shop/cart.json`` |

```json
{
    "title": "Cart",
    "hello": "Hello, $0! You have $1 new messages.",
    "items": ["$0 items", "One item"],
    "form.name": "Your name",
    "stock": "{#if $0 > 5}In stock{#elseif $0 > 0}Only $0 left{#else}Sold out{#end}",
    "terms": "Read our <a href=\"/terms\">terms</a>, {$user.name ?? guest}."
}
```

```jsx
__('@shop/cart.title')             // Cart
__('@shop/cart.hello', 'Ann', 5)   // Hello, Ann! You have 5 new messages.
__('@shop/cart.items', 5)          // 5 items
__('@shop/cart.items', 1)          // One item
__('@shop/cart.form.name')         // Your name
__('@shop/cart.stock', 3)          // Only 3 left
```

- ``$0``, ``$1``... are the values you give after the name.
- Every key has a text or [the forms of a plural](#plurals). Write ``"form.name": "..."``, but not ``"form": { "name": "..." }``.
- Variables, conditions, default values, extensions and other translations can be used inside the text, the same way as in the [templates](#templates).

### Plurals
Write a list of two texts. The first one is for many, the second one is for a single item. The second one is also shown when there's no number yet, so give the variable a first value, e.g. ``0``.
```json
{
    "items": ["$0 items", "One item"]
}
```

Many languages need more than two. Then give the forms by name, and the right one is chosen by the rules of the language. This is ``/culture/pl-PL/page.json``:
```json
{
    "files": {
        "one": "$0 plik",
        "few": "$0 pliki",
        "many": "$0 plików"
    }
}
```
```jsx
__('@page.files', 1)    // 1 plik
__('@page.files', 22)   // 22 pliki
__('@page.files', 25)   // 25 plików
```

| Languages | Forms |
|---|---|
| English, German, Bulgarian, Greek, Spanish, Italian, French | ``one``, ``other`` |
| Polish, Russian, Ukrainian | ``one``, ``few``, ``many`` |
| Czech, Slovak, Romanian, Serbian, Croatian, Lithuanian | ``one``, ``few``, ``other`` |
| Slovenian | ``one``, ``two``, ``few``, ``other`` |
| Arabic | ``zero``, ``one``, ``two``, ``few``, ``many``, ``other`` |
| Chinese, Japanese, Korean | ``other`` |

The language is the first part of the culture, e.g. ``pl`` in ``pl-PL``. The other languages, and the forms for numbers such as 1.5, are in [the list of Unicode](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html).

- Write ``$0`` in ``one`` too. It's not only for 1: in Russian it's also for 21 and 31, in French also for 0.
- The first value chooses the form, so give the number first and not formatted. To show ``1,000`` give both, ``__('@page.files', 1000, '1,000')``, and write ``$1`` in the text.
- ``other`` is shown when the right form is missing, then ``many``. One of the two is always needed, and names which aren't in the table don't work.
- ``zero`` can be added in every language for a special text, e.g. ``"zero": "No files"``. Only in Latvian it's also for 10, 11, 20 and more, so write ``$0`` there.
- Without a number the text is ``one``, the same as in a list.
- The lists work in every language as before. In English ``["$0 items", "One item"]`` is the same as ``{ "one": "One item", "other": "$0 items" }``.
- A text from the [fallback culture](#fallback-culture) uses the rules of its own language.

### HTML in a Translation
It is shown with ``Template``. React shows it as text otherwise.
```jsx
<Template markup="{@shop/cart.terms}" />
<Template markup="{@shop/cart.hello $name $count}" vars={{ name, count }} as="p" />
```

### Missing Translations
They are ``null``, so you can give a default text. The console tells you what is missing.
```jsx
<h1>{__('@page.title') ?? 'My shop'}</h1>
```
In a template write ``{@page.title ?? "My shop"}``. The default text never appears while the file is still loading.

### Fallback Culture
It is used for everything that isn't translated yet. Set it before the first render, e.g. in ``src/main.jsx``.
```javascript
import { ATMF } from 'atmf-js/react';

ATMF.SetFallbackCulture('en-US');
```

&nbsp;

# Changing the Culture
Culture means language and region, e.g. ``en-US`` or ``bg-BG``. It's simply the name of the folder with the translations. ``en-US`` is used until you set another one.

```jsx
import { useEffect } from 'react';
import { useATMF } from 'atmf-js/react';

export default function Languages() {
    const { culture, setCulture } = useATMF();

    useEffect(() => {
        document.documentElement.lang = culture;
        localStorage.setItem('culture', culture);
    }, [culture]);

    return (
        <nav>
            <button disabled={culture == 'en-US'} onClick={() => setCulture('en-US')}>English</button>
            <button disabled={culture == 'bg-BG'} onClick={() => setCulture('bg-BG')}>Български</button>
        </nav>
    );
}
```

``setCulture()`` first loads the translations of everything in use and then changes the whole page at once. The visitor never sees two languages together. If the connection is lost in the meantime, the old language stays and the next click tries again.

__Start with the language of the visitor.__ Do it before the first render, e.g. in ``src/main.jsx``.
```javascript
import { ATMF } from 'atmf-js/react';

const cultures = ['en-US', 'bg-BG'];
const preferred = [localStorage.getItem('culture'), ...navigator.languages].filter(Boolean);

// The same culture or at least the same language, because many browsers give only "bg"
const find = name => cultures.find(culture => culture == name)
    ?? cultures.find(culture => culture.split('-')[0] == name.split('-')[0]);

ATMF.SetCulture(preferred.map(find).find(Boolean) ?? cultures[0]);
```

__Show that the language is changing__ (React 19)
```jsx
const [isChanging, startTransition] = useTransition();

<button disabled={isChanging} onClick={() => startTransition(() => setCulture('bg-BG'))}>Български</button>
```

&nbsp;

# Templates
Templates are HTML files with ATMF tags. They are useful for the content which is shared with your server, comes from a CMS or is edited by people who don't write React.

``public/templates/cart.html``
```html
{#use @shop/cart as text}

<h2>{@text.title}</h2>
<ul>
    {#each $items as $item}
        <li>
            {$item.name " - " $item.price}
            {#if $item.isNew}<b>{@page.new}</b>{#else}<i>{/upper "classic"}</i>{#end}
        </li>
    {#end}
</ul>
{#template shop/footer}
```

```jsx
<Template name="cart" vars={{ items }} fallback={<p>Loading...</p>} />
```

A template can use all variables, and also the ones from ``vars``, which are only for it. It appears when everything inside is loaded - its translations and the other templates too. After that it follows the variables and the culture, like everything else.

| Property | What it does |
|---|---|
| ``name`` | Name of the file. ``shop/cart`` is ``/templates/shop/cart.html`` |
| ``label`` | Shows only the part between ``{#label price}`` and ``{#endlabel}`` |
| ``markup`` | Markup instead of a file |
| ``vars`` | Variables only for this template |
| ``as`` | The element around it. It's ``div`` for files and ``span`` for ``markup`` by default |
| ``fallback`` | Shown until the template is ready |
| All others | Go to the element, e.g. ``className``, ``style``, ``onClick`` or ``ref`` |

__Conditions and default values__
```html
{#if $cart.total >= 100 || $user.role == "vip"}
    Free shipping
{#elseif $cart.total >= 50}
    Shipping: {$reducedPrice}
{#else}
    Shipping: {$price}
{#end}

{#if $items > 0 && !$isClosed}<a href="/order">Order</a>{#end}   <!-- Lists are compared by the number of items -->
{$nickname ?? $user.name ?? "Guest"}                             <!-- The first one which isn't empty -->
```

[Here is the full list of what you can write in a template](https://github.com/skito/ATMF-JS/blob/main/README-BROWSER.md#usage-front-end-templates).

__Templates are for showing content.__ Inputs, buttons and other components belong in JSX. If you still need the clicks inside a template, catch them on the element around it:
```jsx
<Template name="menu" onClick={event => open(event.target.dataset.page)} />
```

&nbsp;

# Loading
Every file is loaded once, when something needs it for the first time. Until then the text is empty. Usually there's nothing to do about it, but you can also wait:
```jsx
import { Template, useATMF } from 'atmf-js/react';

export default function Shop() {
    const { __, loading } = useATMF('@page', '#template product');
    if (loading) return <p>Loading...</p>;

    return (
        <>
            <h1>{__('@page.title')}</h1>
            <Template name="product" vars={{ product: { name: 'Tea' } }} />
        </>
    );
}
```

__Load files before they are needed__, for example when the visitor points to a link.
```javascript
ATMF.Preload('@shop/cart', '#template product');
```
It returns a promise. It also retries the files which weren't loaded because of an error.

__Your files are in another folder__
```javascript
ATMF.SetCultureDiscoveryPath('/files/languages');
ATMF.SetTemplateDiscoveryPath('https://cdn.example.com/templates', 'tpl');

// The app isn't in the main folder of the domain (Vite)
ATMF.SetCultureDiscoveryPath(import.meta.env.BASE_URL + 'culture');
ATMF.SetTemplateDiscoveryPath(import.meta.env.BASE_URL + 'templates');
```

__They come from another place.__ Replace the function that finds them. It can return a response, a text, an object or a promise.
```javascript
// Your server
ATMF.DiscoverCulture = (culture, namespace) => fetch(`/api/translations/${culture}/${namespace}`);
ATMF.DiscoverTemplate = name => fetch(`/api/templates/${name}`);

// Files inside src, which become a part of your bundle (Vite)
const translations = import.meta.glob('./culture/**/*.json');
const templates = import.meta.glob('./templates/**/*.html', { query: '?raw' });
ATMF.DiscoverCulture = (culture, namespace) => translations[`./culture/${culture}/${namespace}.json`]?.();
ATMF.DiscoverTemplate = name => templates[`./templates/${name}.html`]?.();
```

All these settings belong in ``src/main.jsx``, before the first render.

&nbsp;

# Extensions
| Extension | Example | Output |
|---|---|---|
| ``/date`` | ``__('/date', 'M d, Y')`` | Current date, using the [PHP date formats](https://www.php.net/manual/en/datetime.format.php) |
| | ``__('/date', 'M d, Y', 1760000000)`` | ``Oct 09, 2025`` - the date of a unix timestamp (in seconds). The current date, if it has no value |
| ``/upper`` ``/lower`` | ``__('/upper', 'John')`` | ``JOHN`` |
| ``/ucfirst`` ``/lcfirst`` | ``__('/ucfirst', 'john')`` | ``John`` |
| ``/sum`` ``/sub`` | ``__('/sum', 20, 5)`` | ``25`` |
| ``/multiply`` ``/divide`` | ``__('/multiply', 20, 3)`` | ``60`` |

In the templates they are written as ``{/date "M d, Y" $timestamp}`` or ``{/upper $user.name}``.

__Your own extension__ is a function. It receives the values and the instance of ATMF. A variable without a value is an empty text and a value which isn't given is ``undefined``, so write a default with ``||``.
```javascript
import { ATMFEngine } from 'atmf-js/react';

ATMFEngine.extensions.Register('price', ([amount, currency], atmf) =>
    new Intl.NumberFormat(atmf.GetCulture(), { style: 'currency', currency: currency || 'EUR' }).format(amount)
);
```
```jsx
<b>{__('/price', 5)}</b>                                           // €5.00
<Template markup="{/price $sum USD}" vars={{ sum: 5 }} as="b" />   // $5.00
```
If it needs a variable or a translation, read it with ``atmf.__('$currency')``. This is how the page knows when to call the extension again.

The result is shown as text. For HTML return ``trustedHTML(atmf.Rend('<i>{$text}</i>', { text }))`` and show it with ``Template``, because HTML in ``{__('/price', 5)}`` is an error in React. Never write the values into the HTML yourself, because inside an extension they aren't escaped.

&nbsp;

# Safe Output
__The values are only data.__ Whatever is inside a variable, it's shown as text - in templates, in translations, in attributes and in extensions.
```jsx
const comment = '<img src=x onerror=alert(1)> {$user.password}';

<Template markup="<p>{$comment}</p>" vars={{ comment }} />   // Shows exactly these characters
```
Links which start with ``javascript:`` are turned off in ``Template``. In JSX, e.g. ``<a href={__('$website')}>``, React does the same from version 19. With React 18 show a visitor's link there only if it starts with ``https://``.

__The markup is code.__ These are your templates, your translations and the ``markup`` property. There are two rules for them:

1. Give the values with ``vars``, never write them into the markup.
```jsx
<Template markup="<b>{$name}</b>" vars={{ name }} />   // Right
<Template markup={`<b>${name}</b>`} />                 // Wrong
```
2. Always write quotes around the values of the attributes, and don't use variables inside ``<script>``, ``<style>``, ``srcdoc``, attributes such as ``onclick`` or ``style``, links which start with ``javascript:`` in your markup, and names of tags and attributes.

__HTML in a variable__, for example an article from your editor, must be marked with ``trustedHTML()``. Clean it first if it isn't written by you.
```jsx
import DOMPurify from 'dompurify';
import { ATMF, Template, trustedHTML } from 'atmf-js/react';

ATMF.vars.article = trustedHTML(DOMPurify.sanitize(html));

<Template markup="{$article}" />
```

&nbsp;

# Server Rendering
Many visitors use the same server at the same time, so everyone needs variables and a culture of their own. This is what ``ATMFProvider`` is for. Without it the library shows an error on the server, instead of mixing up your visitors.

This is a layout for Next.js. The culture is in the address, e.g. ``/en-US``. The layout has its own ``<html>``, so delete the ``layout`` and ``page`` files which a new project has directly inside ``app``.

``app/[culture]/layout.jsx``
```jsx
import { readFile } from 'node:fs/promises';
import { ATMFProvider } from 'atmf-js/react';

export const generateStaticParams = () => [{ culture: 'en-US' }, { culture: 'bg-BG' }];
export const dynamicParams = false; // Only these cultures

export default async function Layout({ children, params }) {
    const { culture } = await params;
    const { default: page } = await import(`../../public/culture/${culture}/page.json`);
    const product = await readFile('public/templates/product.html', 'utf8');

    return (
        <html lang={culture}>
            <body>
                <ATMFProvider
                    culture={culture}
                    translations={{ page }}
                    templates={{ product }}
                    vars={{ user: { name: 'Ann' } }}
                >
                    {children}
                </ATMFProvider>
            </body>
        </html>
    );
}
```

``app/[culture]/page.jsx``
```jsx
'use client';
import Link from 'next/link';
import { Template, useATMF } from 'atmf-js/react';

export default function Page() {
    const { __, bind } = useATMF();

    return (
        <main>
            <h1>{__('@page.title')}</h1>
            <input {...bind('$user.name')} />
            <p>{__('@page.hello', __('$user.name'))}</p>
            <Template name="product" vars={{ product: { name: 'Tea', isNew: true } }} />
            <Link href="/en-US">English</Link> <Link href="/bg-BG">Български</Link>
        </main>
    );
}
```

- The server renders everything you give to the provider. The files you don't give are loaded later by the browser.
- The provider follows its ``culture`` together with the ``translations``. The other properties are only for the beginning.
- Next.js creates the layout again when the culture in the address is changed, so the variables start with the values from the server.
- Without a framework give the same properties to the provider on the server and in the browser.

| Feature | With server rendering |
|---|---|
| Fallback culture | It's loaded by the browser. If you need its texts on the server, merge them: ``translations={{ page: { ...english, ...page } }}`` |
| Your own extensions | They are needed on both sides. Register them in a file without ``'use client'`` and import it in every component which uses them |
| ``trustedHTML()`` | It can't be used in the layout. Give the HTML as a text and mark it where you show it: ``<Template markup="{$article}" vars={{ article: trustedHTML(__('$article')) }} />`` |
| ``/date`` | The time and the time zone in the browser are different. Format the dates on the server and give the finished text |
| Your own functions for [loading](#loading) | If they answer at once, without a promise, they must find the same files on the server and in the browser |

__Components without ``'use client'``__ can't use hooks. There you can use ``ATMFEngine`` directly.

``app/[culture]/about/page.jsx``
```jsx
import { ATMFEngine } from 'atmf-js/react';

export default async function Page({ params }) {
    const { culture } = await params;
    const { default: page } = await import(`../../../public/culture/${culture}/page.json`);
    const { __ } = new ATMFEngine({ culture, translations: { page } });

    return <h1>{__('@page.title')}</h1>;
}
```

__Your own settings.__ Inside a provider the imported ``ATMF`` is another instance, so in the components take it from ``useATMF()``. If you need other folders, functions for loading or anything else from [Loading](#loading), create the instance once and use this component in the layout instead of ``ATMFProvider``.

``app/Providers.jsx``
```jsx
'use client';
import { useState } from 'react';
import { ATMFEngine, ATMFProvider } from 'atmf-js/react';

export default function Providers({ children, ...options }) {
    const [engine] = useState(() => {
        const engine = new ATMFEngine(options);
        engine.SetCultureDiscoveryPath('/files/languages');
        return engine;
    });

    return <ATMFProvider engine={engine}>{children}</ATMFProvider>;
}
```

&nbsp;

# React Native and Expo
The same hook works in mobile apps. Import it from ``atmf-js/react-native``. Variables, translations, cultures, extensions and loading are the same as in the rest of this guide. Only the [inputs](#native-inputs), the [templates](#native-templates) and the place of the files are different.

You need Expo SDK 53 or newer. Without Expo it's React Native 0.79 or newer.

__1. Install__
```bash
npm install skito/ATMF-JS
```
npm 12 and newer need [a permission](#quick-start) for packages from GitHub.

__2. Set up Metro__, so your HTML templates become a part of the app. Create ``metro.config.js`` if you don't have it:
```javascript
const { getDefaultConfig } = require('expo/metro-config'); // Without Expo it's '@react-native/metro-config'
const { withATMF } = require('atmf-js/metro');

module.exports = withATMF(getDefaultConfig(__dirname));
```
If you change other settings too, for example for SVG files, ``withATMF()`` must be around all of them. From now on every ``.html`` file which you import is a text. After a change in this file start with ``npx expo start --clear``.

__3. Add the translations and the templates__ in the main folder of the app. They are the same files as [for the web](#quick-start).
```
culture/en-US/page.json
culture/bg-BG/page.json
templates/product.html
atmf.js
App.js
```

``atmf.js``
```javascript
import { ATMF } from 'atmf-js/react-native';

// Everything in the two folders. New files need no changes here.
ATMF.SetFiles({
    culture: require.context('./culture', true, /\.json$/),
    templates: require.context('./templates', true, /\.html$/)
});

ATMF.vars = { user: { name: 'Ann' }, count: 1 };
```

__4. Use them__

``App.js``
```jsx
import './atmf';
import { Button, Text, TextInput, View } from 'react-native';
import { Template, useATMF } from 'atmf-js/react-native';

export default function App() {
    const { __, set, bind, setCulture } = useATMF();

    return (
        <View style={{ padding: 60 }}>
            <Text>{__('@page.title')}</Text>

            <TextInput {...bind('$user.name')} />
            <Text>{__('@page.hello', __('$user.name'))}</Text>

            <Button title="+" onPress={() => set('$count', count => count + 1)} />
            <Text>{__('@page.items', __('$count'))}</Text>

            <Template name="product" vars={{ product: { name: 'Tea', isNew: true } }} />

            <Button title="Български" onPress={() => setCulture('bg-BG')} />
        </View>
    );
}
```

The files are inside the app, so it works without a connection and there's nothing to wait for. While you are working on it, the changes in them appear at once. There's a bigger example in [demos/react-native](https://github.com/skito/ATMF-JS/tree/main/demos/react-native).

### Native inputs
``bind()`` is for ``TextInput``, ``Switch`` and all components with the same properties.

| Input | Code | The variable is |
|---|---|---|
| Text | ``<TextInput {...bind('$user.name')} />`` | Text |
| Number | ``<TextInput keyboardType="numeric" {...bind('$age')} />`` | Text, e.g. ``'30'``. Conditions compare it as a number |
| Switch | ``<Switch {...bind('$agree')} />`` | ``true`` or ``false`` |
| Checkbox (``expo-checkbox``) | ``<Checkbox {...bind('$agree')} />`` | ``true`` or ``false`` |
| Several switches | ``<Switch {...bind('$colors', 'red')} />`` | List of the chosen, e.g. ``['red']``. Assign ``[]`` to the variable first |

A switch or a checkbox needs ``true`` or ``false``. If your server sends ``1`` or ``0``, change it first, e.g. ``set('$agree', user.agree == 1)``.

All others have different properties, so write them yourself:
```jsx
<Pressable onPress={() => set('$plan', 'free')}><Text>{__('$plan') == 'free' ? '●' : '○'} Free</Text></Pressable>
<Picker selectedValue={__('$size')} onValueChange={size => set('$size', size)}>...</Picker>
<Slider value={__('$volume')} onValueChange={volume => set('$volume', volume)} />
```

### Native templates
There's no HTML in a mobile app, so ``Template`` shows the tags with native components: texts, headings, lists, tables, links and images. A template with only a text and tags like ``<b>`` can also be inside a ``<Text>``.

There's no CSS too. Give the styles by tag or by class. The text styles are used by everything inside the element, as in CSS.
```jsx
const styles = StyleSheet.create({
    h3: { fontSize: 22 },
    '.price': { color: 'green' },
    '.card': { padding: 16, borderRadius: 8, backgroundColor: 'white' }
});

<Template name="product" style={{ fontSize: 16, color: '#333' }} styles={styles} />
```

| Property | What it does |
|---|---|
| ``name`` ``label`` ``markup`` ``vars`` ``fallback`` | The same as [on the web](#templates) |
| ``style`` | Style of the whole template |
| ``styles`` | Styles by tag or by class. ``listStyleType: 'none'`` removes the dots of a list |
| ``onLink`` | Called with the address when a link is pressed |
| ``components`` | Your components instead of a tag. They receive its attributes, ``style`` and ``children`` |
| All others | Go to the element around it, e.g. ``testID``, ``onPress`` or ``ref``. ``selectable`` is for all texts inside. ``numberOfLines`` works only if the template is a single text |

__Links__ to web pages, e-mails and phones are opened by the phone. Open the screens of your app with ``onLink``:
```jsx
<Template markup="{@page.terms}" onLink={href => router.push(href)} />   // Expo Router
```

__Images__ need a full address, a width and a height: ``<img src="https://example.com/logo.png" width="80" height="40">``. For images inside your app, and for everything else which can't be shown, such as ``<svg>``, ``<video>`` or ``<input>``, give a component:
```jsx
const Logo = ({ style }) => <Image source={require('./assets/logo.png')} style={style} />;

<Template name="header" components={{ logo: Logo }} />   // <logo /> in the template
```

The attribute ``style`` in the HTML isn't used. A whole page with its own CSS is better in a ``WebView``. Get its HTML with ``ATMF.Rend()``.

### The language of the phone
```javascript
import { getLocales } from 'expo-localization';

const available = ['en-US', 'bg-BG'];
const find = ({ languageTag, languageCode }) => available.find(culture => culture == languageTag)
    ?? available.find(culture => culture.split('-')[0] == languageCode);

ATMF.SetCulture(getLocales().map(find).find(Boolean) ?? available[0]);
```
Put it at the end of ``atmf.js``. ``expo-localization`` is installed with ``npx expo install expo-localization``.

### Files from your server
The app can also load the files from your website, so you can change a text without a new version of the app. Write the full address, because a mobile app has no folders like ``/culture``:
```javascript
ATMF.SetCultureDiscoveryPath('https://example.com/culture');
ATMF.SetTemplateDiscoveryPath('https://example.com/templates');
```

### Expo Router and the web
With Expo Router put ``import '../atmf'`` in ``app/_layout.jsx``. If the app has a web version too, its pages are rendered on a server, so it needs [a provider](#server-rendering) instead of ``atmf.js``:
```jsx
import { Stack } from 'expo-router';
import { ATMFProvider } from 'atmf-js/react-native';

const files = {
    culture: require.context('../culture', true, /\.json$/),
    templates: require.context('../templates', true, /\.html$/)
};
const vars = { user: { name: 'Ann' }, count: 1 };

export default function Layout() {
    return <ATMFProvider files={files} vars={vars} fallbackCulture="en-US"><Stack /></ATMFProvider>;
}
```
Inside a provider the imported ``ATMF`` is another instance, so in the components take it from the hook: ``const { ATMF } = useATMF()``.

### Tests
Jest needs ``atmf-js`` next to the packages of React Native:
```javascript
transformIgnorePatterns: ['/node_modules/(?!(.pnpm|react-native|@react-native|expo|@expo|atmf-js))']
```
Give the texts with [``ATMFProvider``](#testing). ``require.context()`` is only in Metro, so if the tested component imports ``atmf.js``, replace it in the test:
```javascript
jest.mock('./atmf', () => ({}));
```

&nbsp;

# Testing
With ``ATMFProvider`` every test has its own variables, translations and templates. What you give to it isn't loaded from a file.
```jsx
import { render, screen } from '@testing-library/react';
import { ATMFProvider } from 'atmf-js/react';
import { expect, test } from 'vitest';
import Greeting from './Greeting.jsx';

test('greets the visitor', () => {
    render(
        <ATMFProvider vars={{ user: { name: 'Ann' } }} translations={{ page: { hello: 'Hello, $0!' } }}>
            <Greeting />
        </ATMFProvider>
    );

    expect(screen.getByRole('heading').textContent).toBe('Hello, Ann!');
});
```

Jest needs one more line in its configuration, because the library is published as ES modules:
```javascript
transformIgnorePatterns: ['/node_modules/(?!(.pnpm|atmf-js)/)']
```
Mobile apps [need a little more](#react-native-and-expo). With ``next/jest`` write ``transpilePackages: ['atmf-js']`` in ``next.config.js`` instead.

&nbsp;

# Coming from the Browser Version
The templates, the translations and the extensions are the same files. Only the way you use them in the page is different.

| Browser | React |
|---|---|
| ``<h1 data-atmf="{$title}"></h1>`` | ``<h1>{__('$title')}</h1>`` |
| ``<h1 data-atmf="{@page.title}"></h1>`` | ``<h1>{__('@page.title')}</h1>`` |
| ``<div data-atmf="{#template header}"></div>`` | ``<Template name="header" />`` |
| ``<div data-atmf="{#template #inline}">`` | ``<Template markup="..." />`` |
| ``__('$name', 'Ann')`` | ``set('$name', 'Ann')`` |
| ``__('@page.theFox 10 red')`` | ``__('@page.theFox', 10, 'red')`` |
| ``__('/date "H:i"')`` | ``__('/date', 'H:i')`` |
| ``__('/mycustom', 'Value')`` | ``ATMF.GetExtension('mycustom')?.Set([], 'Value', ATMF)``, before the first render |
| An extension returns ``'<i>' + text + '</i>'`` | It returns ``trustedHTML(atmf.Rend('<i>{$text}</i>', { text }))`` and is shown with ``Template``. [Its values aren't escaped](#extensions) |
| ``ATMF`` and ``__`` are global | ``import { ATMF, useATMF } from 'atmf-js/react'`` |
| ``ATMF.Rebuild()``, ``ATMF.ContentCallback()`` | Not needed, React takes care of it |
| ``__escape()`` | Not needed, the values are escaped when they are shown |
| The folders are set by you | ``/culture`` and ``/templates``, unless you change them |

__The values are only data here.__ A variable can't contain ATMF tags, and HTML only with [trustedHTML()](#safe-output). Instead of ``__('$pagetitle', '{$fullname " (" $shortname ")"}')`` put the same markup in a template or in a translation.

&nbsp;

# API

### useATMF(...files)
Connects a component. The files are optional, they are for ``loading``.

| Result | What it does |
|---|---|
| ``__(name, ...values)`` | Reads a variable, a translation or an extension |
| ``set(name, value)`` | Changes a variable. The value can be a function which receives the old one, or ``null`` if there isn't any |
| ``bind(name, option)`` | Properties for an input. The option is for radio buttons and lists of checkboxes |
| ``culture`` | The current culture |
| ``setCulture(culture)`` | Changes the culture. Returns a promise |
| ``loading`` | ``true`` until the given files are loaded |
| ``ATMF`` | The instance used by the component |

### &lt;Template /&gt;
All properties are [described here](#templates).

### &lt;ATMFProvider&gt;
Gives the components inside it an instance of their own.

| Property | What it is |
|---|---|
| ``culture`` | The culture, ``en-US`` by default. The provider follows it together with the ``translations`` |
| ``fallbackCulture`` | For everything that isn't translated |
| ``translations`` | Loaded translations of the culture, e.g. ``{ page: { title: 'My shop' } }`` |
| ``templates`` | Loaded templates, e.g. ``{ header: '<h1>{$title}</h1>' }`` |
| ``vars`` | Variables |
| ``files`` | Files which are a part of the app, see ``SetFiles()`` below |
| ``engine`` | Your instance instead of all these, e.g. ``new ATMFEngine({ culture: 'bg-BG' })`` |

### ATMF
The instance of all components which are not inside a provider. ``new ATMFEngine(options)`` creates another one. The options are the properties of the provider.

| Name | What it does |
|---|---|
| ``vars`` | All variables |
| ``__(name, ...values)`` | Reads a variable, a translation or an extension |
| ``Set(name, value)`` | Changes a variable |
| ``Rend(markup, vars)`` | Returns the finished HTML, e.g. for an e-mail. It doesn't wait, so load the files before that with ``Preload()`` |
| ``GetCulture()`` ``SetCulture(culture)`` | The current culture. ``SetCulture()`` returns a promise |
| ``SetFallbackCulture(culture)`` | For everything that isn't translated |
| ``SetTemplate(name, source)`` | Adds or replaces a template |
| ``Preload(...files)`` | Loads files before they are needed. Returns a promise |
| ``SetCultureDiscoveryPath(path)`` | The folder with the translations, ``/culture`` by default |
| ``SetTemplateDiscoveryPath(path, extension)`` | The folder with the templates, ``/templates`` by default |
| ``SetFiles({ culture, templates })`` | Uses files which are a part of the app, e.g. ``SetFiles({ culture: require.context('./culture', true, /\.json$/) })``. It's for Metro and webpack |
| ``DiscoverCulture(culture, namespace)`` | [Replace it](#loading) to load the translations from another place |
| ``DiscoverTemplate(name)`` | [Replace it](#loading) to load the templates from another place |

### ATMFEngine.extensions.Register(name, function)
Adds [an extension](#extensions) for all instances.

### trustedHTML(html)
Marks a value as [safe HTML](#safe-output).

### TypeScript
The types are included. Give the type of a variable when you read it:
```tsx
const user = __<User>('$user');
```
Write ``__<User | null>('$user')`` if it may not have a value yet. Names which you put together need backticks, e.g. ``__(`@colors.${color}`)``.

&nbsp;

# Good to Know
- __Use ``set()`` in events and effects__, not while a component is rendered. In effects write ``set('$user', () => user)``. It does nothing if the value is the same, so the effect can't start itself again and again.
- __File inputs__ can't be controlled by React, so ``bind()`` isn't for them. Use ``onChange={event => set('$file', event.target.files[0])}``
- __``/date`` isn't a clock.__ It's updated together with the component. For a clock, change a variable every second, like in the [demo](https://github.com/skito/ATMF-JS/blob/main/demos/react/src/App.jsx).
- __HTML for another library__, e.g. for the popup of a map, comes from ``ATMF.Rend()``. For React components use [``createRoot()`` with ``flushSync()``](https://react.dev/reference/react-dom/server/renderToString#removing-rendertostring-from-the-client-code). ``renderToString()`` is for the server. In the browser it shows the first values of a provider, not the current ones.
- __A missing file or translation__ never breaks the page. Look for warnings which start with ``ATMF`` in the console.
- __Changes in the JSON files and templates__ inside ``public`` (on the web) are visible after a reload of the page.
