// The number has to be a whole one, so 2.5 isn't between 2 and 4
const isIn = (number, from, to = from) => Number.isInteger(number) && number >= from && number <= to;

// 1, 21, 31... but not 11. Then 2-4, 22-24... but not 12-14.
const isOne = number => isIn(number % 10, 1) && !isIn(number % 100, 11);
const isFew = number => isIn(number % 10, 2, 4) && !isIn(number % 100, 12, 14);
const isMillion = number => number > 0 && isIn(number % 1e6, 0);

const selectSlavic = (n, i, f) => f ? 'other' : isOne(n) ? 'one' : isFew(n) ? 'few' : 'many';
const selectSorbian = number => ({ 1: 'one', 2: 'two', 3: 'few', 4: 'few' })[number % 100] ?? 'other';

// The rules of Unicode (CLDR) for the languages which don't simply have "one" for 1 and "other" for the rest.
// JavaScript has them in Intl.PluralRules, but React Native doesn't. For 12.05: n = 12.05, i = 12, f = 5 and digits = 2.
const rules = {
    'bm bo dz hnj id ig ii in ja jbo jv jw kde kea km ko lkt lo ms my nqo osa sah ses sg su th to tpi vi wo yo yue zh': () => 'other',
    'ak bho csw guw ln mg nso pa ti wa': n => isIn(n, 0, 1) ? 'one' : 'other',
    'am as bn doi fa gu hi kn kok pcm zu': n => n <= 1 ? 'one' : 'other',
    'ff hy kab': n => n < 2 ? 'one' : 'other',
    'fr pt': n => n < 2 ? 'one' : isMillion(n) ? 'many' : 'other',
    'ca es it lld pt-pt scn vec': n => n == 1 ? 'one' : isMillion(n) ? 'many' : 'other',
    'be ru uk': selectSlavic,
    'pl': (n, i, f) => n == 1 ? 'one' : isOne(n) ? 'many' : selectSlavic(n, i, f),
    'bs cnr hr sh sr': (n, i, f) => isOne(f || i) ? 'one' : isFew(f || i) ? 'few' : 'other',
    'cs sk': (n, i, f) => f ? 'many' : n == 1 ? 'one' : isIn(n, 2, 4) ? 'few' : 'other',
    'sl': (n, i, f) => f ? 'few' : selectSorbian(n),
    'dsb hsb': (n, i, f) => selectSorbian(f || i),
    'mk': (n, i, f) => isOne(f || i) ? 'one' : 'other',
    'lt': (n, i, f) => f ? 'many' : isIn(n % 100, 11, 19) || n % 10 == 0 ? 'other' : n % 10 == 1 ? 'one' : 'few',
    'sgs': (n, i, f) => f ? 'many' : n == 2 ? 'two' : isIn(n % 100, 11, 19) || n % 10 == 0 ? 'other' : n % 10 == 1 ? 'one' : 'few',
    'lv prg': (n, i, f, digits) => {
        const number = digits == 0 || digits == 2 ? f || i : f % 10;
        return digits != 1 && isIn(number % 100, 11, 19) || digits == 0 && n % 10 == 0 ? 'zero' : number % 10 == 1 ? 'one' : 'other';
    },
    'mo ro': (n, i, f) => n == 1 ? 'one' : f || n == 0 || isIn(n % 100, 1, 19) ? 'few' : 'other',
    'is': (n, i, f) => isOne(f || i) ? 'one' : 'other',
    'da': (n, i, f) => n == 1 || f && i <= 1 ? 'one' : 'other',
    'he iw': (n, i, f) => n == 1 || f && i == 0 ? 'one' : n == 2 ? 'two' : 'other',
    'ar ars': n => ({ 0: 'zero', 1: 'one', 2: 'two' })[n] ?? (isIn(n % 100, 3, 10) ? 'few' : isIn(n % 100, 11, 99) ? 'many' : 'other'),
    'mt': n => n == 1 ? 'one' : n == 2 ? 'two' : n == 0 || isIn(n % 100, 3, 10) ? 'few' : isIn(n % 100, 11, 19) ? 'many' : 'other',
    'ga': n => n == 1 ? 'one' : n == 2 ? 'two' : isIn(n, 3, 6) ? 'few' : isIn(n, 7, 10) ? 'many' : 'other',
    'gd': n => n == 1 || n == 11 ? 'one' : n == 2 || n == 12 ? 'two' : isIn(n, 3, 19) ? 'few' : 'other',
    'cy': n => ({ 0: 'zero', 1: 'one', 2: 'two', 3: 'few', 6: 'many' })[n] ?? 'other',
    'br': n => {
        const isTeen = [1, 7, 9].includes(Math.floor(n % 100 / 10));
        const form = { 1: 'one', 2: 'two', 3: 'few', 4: 'few', 9: 'few' }[n % 10];
        return form && !isTeen ? form : isMillion(n) ? 'many' : 'other';
    },
    'gv': (n, i, f) => f ? 'many' : n % 10 == 1 ? 'one' : n % 10 == 2 ? 'two' : n % 20 == 0 ? 'few' : 'other',
    'kw': n => {
        if (n <= 1) return { 0: 'zero', 1: 'one' }[n] ?? 'other';
        const isThousand = n % 1000 == 0 && (isIn(n % 1e5, 1000, 20000) || [40000, 60000, 80000].includes(n % 1e5));
        if (isThousand || n % 1e6 == 1e5) return 'two';
        return isIn(n % 100, 0, 83) && { 1: 'many', 2: 'two', 3: 'few' }[n % 20] || 'other';
    },
    'iu naq sat se sma smi smj smn sms': n => n == 1 ? 'one' : n == 2 ? 'two' : 'other',
    'blo cv ksh': n => n == 0 ? 'zero' : n == 1 ? 'one' : 'other',
    'lag': n => n == 0 ? 'zero' : n < 2 ? 'one' : 'other',
    'shi': n => n <= 1 ? 'one' : isIn(n, 2, 10) ? 'few' : 'other',
    'si': (n, i, f) => isIn(n, 0, 1) || i == 0 && f == 1 ? 'one' : 'other',
    'tzm': n => isIn(n, 0, 1) || isIn(n, 11, 99) ? 'one' : 'other',
    'ceb fil tl': (n, i, f) => !f && isIn(n, 1, 3) || ![4, 6, 9].includes((f || i) % 10) ? 'one' : 'other'
};
const languages = new Map(Object.entries(rules).flatMap(([names, rule]) => names.split(' ').map(name => [name, rule])));

const forms = ['zero', 'one', 'two', 'few', 'many', 'other'];
const cultures = new WeakMap(); // The culture of the file with this plural

class ATMFPlurals {

    // E.g. { "one": "$0 file", "other": "$0 files" }. All other objects aren't translations, also { "one": "First", "two": "Second" }.
    static IsPlural(resource) {
        if (resource === null || typeof resource != 'object' || Array.isArray(resource)) return false;
        if (!Object.hasOwn(resource, 'other') && !Object.hasOwn(resource, 'many')) return false; // It may be a long list of data

        return Object.keys(resource).every(name => forms.includes(name) && (resource[name] === null || typeof resource[name] != 'object'));
    }

    // A text in English is still in English when the page in another language uses it for its missing translations
    static SetCulture(resource, culture) {
        if (ATMFPlurals.IsPlural(resource)) cultures.set(resource, culture);
        return resource;
    }

    static GetCulture(resource) {
        return cultures.get(resource);
    }

    // Without a number it's the text for one, the same as in the lists
    static Select(resource, number, culture) {
        const form = number === null ? 'one' : ATMFPlurals.GetForm(number, ATMFPlurals.GetCulture(resource) ?? culture);
        const names = [number === 0 ? 'zero' : form, form, 'other', 'many'];
        return resource[names.find(name => resource[name] != null)] ?? null;
    }

    // The name of the form, e.g. "few" for 22 in "pl-PL"
    static GetForm(number, culture) {
        const name = String(culture).toLowerCase().replace(/_/g, '-');
        const rule = languages.get(name) ?? languages.get(name.split('-')[0]);
        const n = Math.abs(number);
        const fraction = String(n).split('.')[1] ?? '';
        return rule ? rule(n, Math.trunc(n), parseInt(fraction) || 0, fraction.length) : n == 1 ? 'one' : 'other';
    }

};

export { ATMFPlurals as default };
