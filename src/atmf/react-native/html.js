// There's no HTML in React Native, so the output of the templates is read here

const voidTags = ['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'];
const hiddenTags = ['base', 'head', 'link', 'meta', 'noscript', 'script', 'style', 'template', 'title'];
const blockTags = ['address', 'article', 'aside', 'blockquote', 'body', 'caption', 'center', 'dd', 'details', 'dialog', 'div', 'dl', 'dt',
    'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'html', 'legend', 'li', 'main',
    'menu', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul'];

// They stay in the line, also when they are replaced by a component
const inlineTags = ['a', 'abbr', 'b', 'bdi', 'bdo', 'big', 'cite', 'code', 'del', 'dfn', 'em', 'font', 'i', 'img', 'ins', 'kbd', 'label', 'mark',
    'q', 's', 'samp', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'time', 'u', 'var'];

// Tags without an end, e.g. <li>One<li>Two. They are closed by the next one.
const siblings = {
    li: ['li'], dt: ['dt', 'dd'], dd: ['dt', 'dd'], option: ['option'],
    td: ['td', 'th'], th: ['td', 'th'], tr: ['td', 'th', 'tr'],
    tbody: ['td', 'th', 'tr', 'thead', 'tbody'], tfoot: ['td', 'th', 'tr', 'thead', 'tbody']
};

const entities = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", lcub: '{', rcub: '}', ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009',
    ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„', lsaquo: '‹', rsaquo: '›',
    hellip: '…', bull: '•', minus: '−', permil: '‰', trade: '™', euro: '€', numero: '№',
    larr: '←', uarr: '↑', rarr: '→', darr: '↓', harr: '↔', check: '✓', star: '☆', starf: '★', hearts: '♥',
    OElig: 'Œ', oelig: 'œ', Scaron: 'Š', scaron: 'š', Yuml: 'Ÿ', sigmaf: 'ς'
};

// These are one after another in Unicode
const addEntities = (code, names) => names.split(' ').forEach((name, index) => { entities[name] = String.fromCharCode(code + index); });
addEntities(160, 'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot '
    + 'cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute '
    + 'Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml '
    + 'aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute '
    + 'ucirc uuml yacute thorn yuml');
addEntities(913, 'Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho');
addEntities(931, 'Sigma Tau Upsilon Phi Chi Psi Omega');
addEntities(945, 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho');
addEntities(963, 'sigma tau upsilon phi chi psi omega');

const DecodeEntities = text => text.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+\d*));/gi, (entity, number, hex, name) => {
    if (name) return Object.hasOwn(entities, name) ? entities[name] : entity;
    const code = parseInt(number ?? hex, number ? 10 : 16);
    return code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : entity;
});

const ReadAttributes = text => {
    const attributes = {};
    for (const [, name, quoted, apostrophed, plain] of text.matchAll(/([^\s=\/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g))
        attributes[name.toLowerCase()] ??= DecodeEntities(quoted ?? apostrophed ?? plain ?? '');
    return attributes;
};

// Returns a list of texts and elements: { tag, attributes, children }
function ParseHTML(html) {
    const root = { tag: '', children: [] };
    const path = [root];
    const addText = text => { if (text != '') path.at(-1).children.push(DecodeEntities(text)); };
    const close = index => { if (index > 0) path.length = index; };

    // (?=(...))\1 is read only once, so broken HTML isn't slow
    const tags = /<!--[\s\S]*?(-->|$)|<[!?][^>]*>|<(\/?)(?=([a-z][^\s\/>]*))\3(?=((?:"[^"]*"|'[^']*'|[^"'>])*))\4>/gi;
    const markup = html.substr(0, html.lastIndexOf('>') + 1); // There are no tags after it
    var pos = 0;
    for (var match = tags.exec(markup); match; match = tags.exec(markup)) {
        addText(html.substring(pos, match.index));
        pos = tags.lastIndex;
        if (match[1] === '') pos = html.length; // A comment without an end
        if (!match[3]) continue;

        const tag = match[3].toLowerCase();
        if (match[2]) {
            close(path.findLastIndex(element => element.tag == tag));
            continue;
        }

        if (['script', 'style', 'title'].includes(tag)) { // What is inside isn't HTML
            const end = html.substr(pos).search(new RegExp(`</${tag}[\\s>]`, 'i'));
            pos = tags.lastIndex = end < 0 ? html.length : pos + end;
        }

        if (tag == 'pre') pos += /^\r?\n/.exec(html.substr(pos, 2))?.[0].length ?? 0; // The first line is after the tag

        if (blockTags.includes(tag) && path.at(-1).tag == 'p') path.pop();
        while (Object.hasOwn(siblings, tag) && siblings[tag].includes(path.at(-1).tag)) path.pop();

        // HTML has no <div />, but your components do, e.g. <logo />
        const isClosed = match[4].endsWith('/') && !blockTags.includes(tag) && !inlineTags.includes(tag);
        const parent = path.at(-1);
        const element = { tag: tag, attributes: ReadAttributes(isClosed ? match[4].slice(0, -1) : match[4]), children: [] };
        if (tag == 'ol') element.number = parseInt(element.attributes.start ?? 1) || 0;
        if (tag == 'li') element.marker = parent.tag == 'ol' ? `${parent.number++}.` : '•';
        if (!hiddenTags.includes(tag)) parent.children.push(element);
        if (!isClosed && !voidTags.includes(tag)) path.push(element);
    }

    addText(html.substr(pos));
    return root.children;
}

const HasText = node => typeof node == 'string' ? /[^ \t\r\n\f]/.test(node) : node.tag == 'br' || node.children.some(HasText);

// Returns the same line with the spaces which a browser shows. The texts in it are { text }.
function CollapseSpaces(nodes, isPre) {
    const parts = [];
    const copy = node => {
        if (typeof node != 'string' && node.tag != 'br') {
            if (node.tag == 'img' || node.children.length == 0 && !inlineTags.includes(node.tag)) parts.push({ text: '.' });
            return { ...node, children: node.children.map(copy) };
        }

        const part = { text: typeof node == 'string' ? node : '\n', isBreak: typeof node != 'string' };
        parts.push(part);
        return part;
    };
    const line = nodes.map(copy);

    var last = { text: '\n' };
    const trimEnd = () => { if (!isPre) last.text = last.text.replace(/ $/, ''); };
    for (const part of parts) {
        if (part.isBreak) trimEnd();
        else if (!isPre) {
            part.text = part.text.replace(/[ \t\r\n\f]+/g, ' ');
            if (/[ \n]$/.test(last.text)) part.text = part.text.replace(/^ /, '');
        }
        if (part.text != '') last = part;
    }

    // The last <br> doesn't start a new line, but a single one between two blocks is an empty line
    trimEnd();
    last.text = last.text.replace(/\n$/, '');
    if (parts.length > 0 && parts.every(part => part.text == '')) parts[0].text = ' ';
    return line;
}

export { ParseHTML, HasText, CollapseSpaces, blockTags, inlineTags };
