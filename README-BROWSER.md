[Back to main document](https://github.com/skito/ATMF-JS)
# ATMF-JS / Browser environment

__Javascript support for ATMF (Advanced-Template-Markup-Format)__

![GitHub release (latest by date)](https://img.shields.io/badge/production-ready-green)
![GitHub release (latest by date)](https://img.shields.io/badge/coverage-100%25-green)

&nbsp;
 
# Setup
Simply load the ATMF browser library in your project. Then set the autodiscovery.
```html
<script type="module" src="../../src/atmf/browser/browser.js"></script>
<script>
  window.onload = function () {
      // Configure auto discovery
      ATMF.SetTemplateDiscoveryPath('../common/templates/', 'html');
      ATMF.SetCultureDiscoveryPath('../common/culture');
      ATMF.SetCulture('en-US');
  };
</script>
```
With a bundler, e.g. Vite, [install the package](https://github.com/skito/ATMF-JS#installation) and write the setup directly after the import, without ``window.onload``:
```javascript
import 'atmf-js/browser';

ATMF.SetTemplateDiscoveryPath('/templates', 'html');
ATMF.SetCultureDiscoveryPath('/culture');
ATMF.SetCulture('en-US');
```

You can now start using ATMF. You can do so by adding ``data-atmf`` attributes to your DOM elements or by using the global selector function ``__()``. Let's try something simple. Add this code.

```html
<h1 data-atmf="{$hello}"></h1>
```

Then load the page, open the browser console and type:
```javascript
__('$hello', 'Hello World!')
```

The ATMF browser library will watch all of your body DOM and will automatically evaluate ATMF markup as long as it's available in any ``data-atmf`` attribute. This includes the elements you add later, at any depth. Only ``body`` itself can't have the attribute.

The library starts with the ``load`` event of the page, so import it at the start and not later with ``import()``.

&nbsp;

# Advanced Usage
__Global selector ``__()``__

```javascript
// Assign variables
__('$fullname', 'Advanced-Template-Markup-Format');
__('$shortname', 'ATMF');
__('$pagetitle', '{$fullname " (" $shortname ")"}');
__('$slogan', 'Cultural made easy!');
__('$userData', __escape('{$crossScripting}'));


// Read them, or a translation. The result is null if there is no such value or it's not loaded yet
__('$slogan');
__('@page.theFox 10 red');


// Using ATMF native properties
ATMF.vars['slogan'] = 'Cultural made easy!';
ATMF.DiscoverTemplate('header').then(() => { /* Do something */ });

// Change the language of the open page. Every file is loaded only once, so switching back needs no new requests
ATMF.SetCulture('bg-BG');
ATMF.Rebuild();

// State management
var setTime = function () {
    __('$timeNow', __('/date "H:i:s"'));
};
setTime();
setInterval(setTime, 1000);
```

&nbsp;

# Usage Front-End (data attribute)
```html
<h1 data-atmf="{$pagetitle}"></h1>
```

__Language resources__
```html
<h1 data-atmf="{@page.title}"></h1>
<h1 data-atmf="{@page.theFox 10 red}"></h1>
```
The translations are in the ``demos/common/culture/`` folder.

__Templates and functions__
```html
<!-- Load ../common/templates/pages/header.html template -->
<!-- according to the autodiscovery function above -->
<div data-atmf="{#template pages/header}"></div> 

<!-- Inline templates -->
<div data-atmf="{#template #inline}">
 <!-- 
     Use either <textarea> or <xmp> as wrapper to bypass browser parsing
     NOTE: <xmp> is deprecated, but still supported in most browsers
 -->
 <textarea>
   <h1>{@page.title}</h1>
   {#if $someVar}
    <div>Show me in some condition</div>
   {#else}
    <div>Otherwise show me</div>
   {#end}
 </textarea>
</div>
```

__Extensions__
```html
<h1 data-atmf='Today is {/date "M d, Y"}'></h1>
```

__Conditions and default values__
```html
<b data-atmf="{#if $items > 3}{@cart.full}{#elseif $items == 0}{@cart.empty}{#end}"></b>
<b data-atmf='{$nickname ?? "Guest"}'></b>
```
ATMF arguments use double quotes, so wrap the attribute in single quotes when it contains them.

&nbsp;

# Usage Front-End (templates)
__Variables__
```html
<h1>{$pagetitle}</h1>
```

__Language resources__
```html            
<h1>{@page.title}</h1>
<h1>{@page.theFox 10 red}</h1>
<p>{@page.stock $quantity}</p>
```
The translations are in the ``demos/common/culture/`` folder.
```json
{
    "title": "ATMF demo",
    "theFox": ["the $1 fox made $0 steps", "the $1 fox made one step"],
    "stock": "{#if $0 > 5}In stock{#elseif $0 > 0}Only $0 left{#else}Sold out{#end}"
}
```
``$0``, ``$1``... are the values after the name. All tags of the templates can be used in the translations too.

__Plurals__

Write a list: the first text is for many, the second one is for a single item. Many languages need more than two. Then give the forms by name, and the right one is chosen by the rules of the language. With this file in the folder ``pl-PL``, ``{@page.files 22}`` is ``22 pliki``:
```json
{
    "files": {
        "one": "$0 plik",
        "few": "$0 pliki",
        "many": "$0 plików"
    }
}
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
- The first value chooses the form, so give the number first and not formatted. To show ``1,000`` give both, ``{@page.files 1000 "1,000"}``, and write ``$1`` in the text.
- ``other`` is shown when the right form is missing, then ``many``. One of the two is always needed, and names which aren't in the table don't work.
- ``zero`` can be added in every language for a special text, e.g. ``"zero": "No files"``. Only in Latvian it's also for 10, 11, 20 and more, so write ``$0`` there.
- Without a number the text is ``one``, the same as in a list.
- The lists work in every language as before. In English ``["$0 items", "One item"]`` is the same as ``{ "one": "One item", "other": "$0 items" }``.

__Functions - #each #if #elseif #else #end__
```html
<table style="min-width:500px" cellspacing="10">
    <tr style="font-weight:bold">
        <td>Author Name</td>
        <td>Books</td>
        <td>Sold Out</td>
    </tr>
    {#each $authors as $author}
        <tr>
            <td>
                {$author.firstName " " $author.lastName}
            </td>
            <td>
                <ul>
                {#each $author.books as $book}
                    <li>{$book}</li>
                {#end}
                </ul>
            </td>
            <td>
                {#if $author.soldOut}
                    <span style="color:red">Sold out</span>
                {#else}
                    <span style="color:green">In stock</span>
                {#end}
            </td>
        </tr>
    {#end}
</table>
```

``{#each}`` works for arrays, for objects such as ``{ "7": {...}, "12": {...} }`` and for ``Set`` and ``Map``.

__Conditions - #elseif, comparisons, ! && ||__
```html
{#if $cart.total >= 100}
    Free shipping
{#elseif $cart.total >= 50}
    Shipping: {$reducedShippingPrice}
{#else}
    Shipping: {$shippingPrice}
{#end}

{#if $user.role == "admin" || $user.role == editor}...{#end}
{#if $stock > 0 && !$discontinued}...{#end}
{#if $items > 3}...{#end} <!-- Arrays are compared by the number of items -->
{#if {/my-extension} != ""}...{#end}
```
Supported operators are ``==``, ``!=``, ``>``, ``<``, ``>=`` and ``<=``. Operands can be variables, language resources, extensions, ``{...}`` blocks, numbers, ``true``, ``false``, ``null`` and text. Use double quotes for text with spaces or special characters. ``&&`` takes precedence over ``||``. Operands without ``&&`` or ``||`` between them are joined with ``&&``.

| Without a comparison | Shows the block when |
|---|---|
| ``{#if $a}`` | the variable has a value. ``0``, ``""``, ``false``, ``null`` and not assigned variables count as empty |
| ``{#if !$a}`` | the variable is empty |
| ``{#if @page.title}`` | the translation exists |

An empty array and the text ``"0"``, e.g. from an input, count as a value there, the same as in JavaScript. Compare them instead: ``{#if $items > 0}``.

Parentheses, single quotes and calculations aren't supported there. If something is wrong in a condition, the console shows an error and the condition is false.

__Functions - #template #label #use__

| Tag | Description |
|---|---|
| ``{#template shop/footer}`` | Another template, here ``shop/footer.html`` |
| ``{#label price}`` ... ``{#endlabel}`` | Gives a name to a part of the template |
| ``{#label price hidden}`` ... ``{#endlabel}`` | The same, but the part is visible only when it's requested by name |
| ``{#template product price}`` | Only the part ``price`` of the template ``product`` |
| ``{#use @shop/cart}`` | Allows ``{@title}`` instead of ``{@shop/cart.title}`` |
| ``{#use @shop/cart as text}`` | Allows ``{@text.title}`` instead of ``{@shop/cart.title}`` |

Write ``{#use}`` in every template which needs it. If several files have the same key, the first ``{#use}`` of the template has priority. A key which none of them has is also searched in the files of the other templates on the page.

Every element is updated when you change a variable in it with ``__()``, also when the variable is used in its templates or translations. After a change of ``ATMF.vars`` call ``ATMF.Rebuild()``. The React version doesn't need it.

__Extensions__
```html
<h1>Today is {/date "M d, Y"}</h1>
```

__Default values with ??__
```html
<h1>{@page.welcome ?? Welcome}</h1>
<span>{$totalSum ?? 5}</span>
<div>{/my-extension ?? "No results"}</div>
<div>{$nickname ?? $firstName ?? "Guest"}</div>
<div>{$title ?? "Dear " $firstName}</div>
<div>{$question "??"}</div> <!-- Quotes escape the operator -->
```
The default is used when the value on the left is empty - not set, ``null``, empty text, ``false`` or empty array. Zero is a value. Everything left of ``??`` is the value, including the appended arguments. Everything right of it is the default, appended the same way. Use ``{...}`` to apply a default to a nested tag only, e.g. ``{/upper {$name ?? "guest"}}`` or ``{#template {$view ?? home}}``.

While the file with a translation is still loading, its place stays empty. The default is shown only if the file doesn't have this translation or can't be loaded. Conditions wait too: until ``{#if @page.title}`` has an answer, neither its content nor ``{#else}`` is shown.

__Escaping with backslash__
```html
<h1>\{@page.title}</h1>
```

The full demo is in the ``demos/common/templates/`` folder.

&nbsp;

# Integrated Extensions
| Extension | Example | Output |
|---|---|---|
| ``/date`` | ``{/date "M d, Y"}`` | Current date, using the [PHP date formats](https://www.php.net/manual/en/datetime.format.php) |
| | ``{/date "M d, Y" $timestamp}`` | Date of a unix timestamp (in seconds). The current date, if it has no value |
| ``/upper`` ``/lower`` | ``{/upper $name}`` | ``JOHN`` |
| ``/ucfirst`` ``/lcfirst`` | ``{/ucfirst $name}`` | ``John`` |
| ``/sum`` ``/sub`` | ``{/sum $price 5}`` | ``25`` |
| ``/multiply`` ``/divide`` | ``{/multiply $price $quantity}`` | ``60`` |

The extensions can be nested: ``{/sum {/multiply $price $quantity} 5}``

&nbsp;

# Safe Output
The values are placed in the page as they are, so they can contain HTML and even ATMF tags. Escape everything typed by your users before you assign it. ``__escape()`` takes care only of the ATMF tags, not of the HTML.
```javascript
// Both HTML and ATMF tags. The second part is for texts which look like a tag, e.g. "#1234" or "@ann".
const escapeHTML = (text) => String(text ?? '').replace(/[&<>"'{}\\]|^[$@#\/]/g, char => '&#' + char.charCodeAt(0) + ';');

__('$comment', escapeHTML(userInput));
```
- Always write quotes around the values of the attributes, e.g. ``<p title="{$comment}">``.
- A condition compares the escaped text, so ``{#if $name == "Tom & Jerry"}`` isn't true for an escaped name. Compare the original text in your code and assign the result to another variable.
- Don't use variables inside ``<script>``, ``<style>``, ``srcdoc``, attributes such as ``onclick`` or ``style``, links which start with ``javascript:`` in your template, and names of tags and attributes. Escaping doesn't help there.
- An input, an image or a frame with ``data-atmf`` takes the escaped characters as they are. Fill an input directly: ``input.value = userInput``. Write the address of an image in the ``src``: ``<figure data-atmf='<img src="{$photo}">'></figure>``.
- Use a link typed by your users only if it starts with ``https://``. Escaping doesn't stop the ``javascript:`` links.
- Don't use a value typed by your users as a part of a name, e.g. ``{$prices.$0}`` in a translation. Escaping doesn't help there: a space or ``??`` ends the name, and the rest may print another variable.
- Names of cultures and templates are a part of the address of a file. If they come from the address of the page or from your users, use only the ones you know: ``ATMF.SetCulture(['en-US', 'bg-BG'].includes(locale) ? locale : 'en-US')``.
- If your users write HTML, clean it also from ``data-atmf``, even if you show it without ATMF: ``const clean = DOMPurify.sanitize(html, { FORBID_ATTR: ['data-atmf'] })``.
- In a variable the cleaned HTML needs ``__escape()`` too, after the cleaning and not before it: ``__('$article', __escape(clean))``. In a template write this variable only between the tags, e.g. ``<article>{$article}</article>``, and never inside an attribute, also not in ``data-atmf``.

&nbsp;

# Custom Extensions
Declare your custom extensions with this interface.
```javascript
class MyCustomExtension
{    
    constructor() {
        this.str = "My custom extension";
    }
    
    Get(args) 
    {
        return this.str;
    }
    
    Set(args, value) 
    {
        this.str = value;
    }
    
    static Register(ATMFEngine) {
        ATMFEngine.extensions.Register('mycustom', new MyCustomExtension());
    }
}
```

Then in your ATMF setup code, call the register function
```javascript
window.addEventListener('load', (e) => {
    MyCustomExtension.Register(ATMFEngine);
});
```
With a bundler do it directly after the import.

Using the extension
```html
<span data-atmf="{/mycustom}"></span> <!-- OUTPUT: My custom extension -->
```

If you don't need ``Set()``, a single function is enough. It receives the arguments and the ATMF instance.
```javascript
ATMFEngine.extensions.Register('hello', ([name], atmf) => 'Hello, ' + name);
```
The arguments are ready to use: the tags inside them are already replaced. That's why everything typed by your users must be escaped before you assign it, and not in an extension. A variable without a value is an empty text and an argument which isn't written is ``undefined``.

Using with JS selector
```javascript
__('/mycustom') // Returns "My custom extension"
__('/mycustom', 'Another custom value') // Change the value
__('/mycustom') // Returns "Another custom value"
```
For a more advanced example with arguments check the date core extension inside ``src/atmf/engine/ext/date.js``

&nbsp;

# Prototyping
To make your own custom template and culture discovery you need to prototype the ATMF engine. [Learn more about it here](https://github.com/skito/ATMF-JS#prototyping).
