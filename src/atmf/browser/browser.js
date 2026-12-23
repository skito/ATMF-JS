// Import Engine
import ATMFEngine from '../engine/engine.js'
import ATMFPlurals from '../engine/core/plurals.js'
import { ATMFTag } from '../engine/core/tag.js'
import DateExtension from '../engine/ext/date.js'
import Strings from '../engine/ext/strings.js'
import MathOperations from '../engine/ext/math.js'

DateExtension.Register(ATMFEngine);
Strings.Register(ATMFEngine);
MathOperations.Register(ATMFEngine);

ATMFEngine.prototype._observations = [];
ATMFEngine.prototype._observedSources = new WeakMap();
ATMFEngine.prototype._mutationObserver = new MutationObserver(function (mutationsList, observer) {
    if (ATMF instanceof ATMFEngine) {
        // The removed elements are first, because filling the others may replace what is in them
        for (const mutation of mutationsList) {
            for (const node of mutation.removedNodes) {
                for (const el of AtmfMarkedElements(node)) {
                    // The elements which are only moved stay as they are
                    if (!el.isConnected && ATMF._observations.includes(el))
                        RemoveFromArr(ATMF._observations, el);
                }
            }
        }

        for (const mutation of mutationsList) {
            if (mutation.type === 'attributes') {
                if (mutation.attributeName == 'data-atmf') {
                    // The elements in the page may get the attribute later
                    if (mutation.target.isConnected && !ATMF._observations.includes(mutation.target))
                        ATMF.ObserveElement(mutation.target);
                    // Otherwise ObserveElement() has filled it a moment ago
                    else if (ATMF._observedSources.get(mutation.target) !== mutation.target.dataset.atmf)
                        ATMF._Fill(mutation.target);
                }
            }
            else if (mutation.type == 'childList') {
                // Only the top node of an inserted subtree is an addedNode,
                // so the nested elements with data-atmf have to be found inside it.
                for (const node of mutation.addedNodes) {
                    for (const el of AtmfMarkedElements(node)) {
                        // The nested ones may only come back with their parent, e.g. a dialog which is opened again
                        if (el.isConnected && !ATMF._observations.includes(el))
                            ATMF.ObserveElement(el, el != node);
                    }
                }
            }
        }
    }
});
ATMFEngine.prototype.ObserveElement = function (element, onlyChanges = false) {
    if (typeof element.dataset == 'undefined')
        return;

    var src = element.dataset.atmf || '';
    if (src == '') return;

    if (src.indexOf('{#template #inline}') >= 0) {
        var template = '';
        var topNode = element.children.length > 0 ? element.children[0] : null;
        template = topNode != null ? topNode.textContent : element.textContent;
        element.dataset.atmf = src.replaceAll('{#template #inline}', () => template); // It may contain "$&" or "$'"
    }

    this._observations.push(element);
    this._mutationObserver.observe(element, { attributes: true });
    this._observedSources.set(element, element.dataset.atmf);
    queueMicrotask(() => this._observedSources.delete(element)); // The observer is called before that
    this._Fill(element, onlyChanges);
};

const Rebuild = ATMFEngine.prototype.Rebuild = function (atmf) {
    if (typeof atmf == 'undefined') {
        this._RememberAssignment('*');
        for (const path of this._resolvedCultureNS) this._RequestLostCultureFile(path);
        for (var i in this._observations) ATMF._Fill(this._observations[i]);
        return;
    }

    // The elements in which it's written. When an own Rebuild() passes on a change, also the ones which use the name in their
    // templates and translations.
    const name = this._GetUsedName(atmf);
    const { _change } = this;
    if (_change) _change.isPassedOn = true;
    this._currentNames?.add('=' + name); // It may be called by an extension
    for (const element of [...this._observations]) {
        if (this._IsFilledNow(element, name)) continue;
        if (this._IsWritten(element, atmf) || _change && this._IsUsed(element, name)) ATMF._Fill(element, _change?.onlyChanges);
    }
};
// Every element remembers the files and the variables it uses, including the ones inside its templates and translations.
// This is how it's filled when they are loaded or changed.
ATMFEngine.prototype._usedNames = new WeakMap();
const isFilling = new Set(); // Instead of the names, so an element isn't filled again meanwhile
ATMFEngine.prototype._currentNames = null;
ATMFEngine.prototype._TrackUsage = function (tagName, isFile = false, writtenName = tagName) {
    // '@page' for '@page.title', '#template header', '$user.name'
    const names = [tagName.charAt(0) == '@' ? tagName.split('.')[0] : tagName];

    // A key without a namespace which isn't found yet may be in any of the files in {#use}
    if (tagName.charAt(0) == '@' && !tagName.includes('.') && !isFile)
        names.push(...Array.from(this._aliases.values(), path => '@' + path.split('.')[0]));

    // It may be assigned with the name from {#use} too, e.g. __('@title', 'Welcome') or __('@p.title', 'Welcome')
    if (writtenName != tagName) this._currentNames?.add(writtenName.split('.')[0]);

    for (const name of names) this._currentNames?.add(name);
    if (tagName.charAt(0) != '@') return;

    // {#use} asks for its file only the first time, but a site may empty the list with the files to load them again
    if (isFile && this.ResolveCultureResource == ResolveCultureResource) this.ResolveCultureResource(tagName.substr(1));

    // What isn't found yet may be in a file which is still loading or was lost with the connection
    if (typeof this._cachedTranslations[tagName.substr(1)] != 'undefined') return;
    const files = this._resolvedCultureNS.filter(path => names.includes(this._cultureFiles?.get(path)?.name));
    for (const path of files) this._RequestLostCultureFile(path);
    if (files.some(path => this._cultureFiles.get(path).isLoading)) this._waitingCount++;
};
// '@page' for '@page.title' and '#template card' for '#template {$view}'
ATMFEngine.prototype._GetUsedName = function (key) {
    const tag = ATMFTag.ParseStr(key.trim().replace(/^\{(.*)\}$/s, '$1'));
    if (tag?.name == '#template') return '#template ' + tag.BuildArgValues(this)[0];

    const name = tag?.name ?? key;
    return name.charAt(0) == '@' ? name.split('.')[0] : name;
};
// An extension may assign a variable or call Rebuild(). The elements which assign the same variable don't depend on each other.
ATMFEngine.prototype._IsFilledNow = function (element, name) {
    const names = this._usedNames.get(element);
    return names == isFilling || this._currentNames != null && names?.has('=' + name);
};
ATMFEngine.prototype._IsUsed = function (element, name) {
    if (name == '*') return true;

    const names = this._usedNames.get(element);
    if (!names) {
        // An own SetContents() may render by itself. Then only the markup is known, also the one of the templates.
        const templates = Object.keys(this.templates).filter(key => String(this.templates[key]).includes(name));
        return [name, ...templates].some(text => this._IsWritten(element, text));
    }

    // '$user.name' is changed together with '$user' and '$user.name.first', but not with '$user.email'
    const isPart = (part, whole) => part.startsWith(whole) && (part.length == whole.length || part.charAt(whole.length) == '.');
    for (const used of names)
        if (isPart(used, name) || isPart(name, used)) return true;

    return false;
};
ATMFEngine.prototype._IsWritten = function (element, atmf) {
    // The tags may be next to other text, e.g. <b>{$name}</b>
    const words = (element.dataset.atmf || '').split(/[\s.{}"!=<>?&|]+/);
    return atmf.split(/[\s.{}]+/).some(word => word != '' && word != '#template' && words.includes(word));
};
ATMFEngine.prototype._RebuildWhereUsed = function (name, onlyChanges = false, key = name) {
    if (!onlyChanges) this._RememberAssignment(name);
    this._currentNames?.add('=' + name); // An extension may assign a variable too, e.g. the number of the row
    if (this.Rebuild == Rebuild) {
        this._FillWhereUsed(name, onlyChanges);
        return;
    }

    // An own Rebuild() decides what to fill. If it doesn't call the original one, it may know only what is written in the
    // elements, so it's also called for the templates with this name.
    const { _change } = this;
    const change = this._change = { onlyChanges, isPassedOn: false };
    try {
        this.Rebuild(key);
        const templates = change.isPassedOn ? [] : Object.keys(this.templates);
        for (const template of templates)
            if (String(this.templates[template]).includes(name)) this.Rebuild('#template ' + template);
    }
    finally {
        this._change = _change;
    }
};
ATMFEngine.prototype._FillWhereUsed = function (name, onlyChanges) {
    // The elements in the page belong to ATMF. Another instance has its own variables, files and culture.
    if (ATMF instanceof ATMFEngine && ATMF != this) return;

    for (const element of [...this._observations]) {
        if (!this._IsFilledNow(element, name) && this._IsUsed(element, name)) this._Fill(element, onlyChanges);
    }
};
// The elements which are out of the page, e.g. in a closed dialog, are filled when they come back. What is typed in them
// stays there, unless a variable in them is assigned in the meantime. That's why every assignment has a number.
ATMFEngine.prototype._assignmentsCount = 0;
ATMFEngine.prototype._RememberAssignment = function (name) {
    this._assignments = this._assignments || new Map();
    this._assignments.set(name, ++this._assignmentsCount);
};
ATMFEngine.prototype._IsAssignedAfter = function (count, element) {
    for (const [name, number] of this._assignments || [])
        if (number > count && this._IsUsed(element, name)) return true;

    return false;
};
ATMFEngine.prototype._contentCallbacks = [];
ATMFEngine.prototype.ContentCallback = function(callback, context={}, permanent = false) {
    this._contentCallbacks.push({
        handler: callback,
        context: context,
        permanent: permanent
    });
};
ATMFEngine.prototype.RemoveContentCallback = function(callback) {
    var callbackHandlers = [];
    for(var callbackHandler of this._contentCallbacks)
    {
        if (callbackHandler.handler != callback)
            callbackHandlers.push(callbackHandler);
    }
    this._contentCallbacks = callbackHandlers;
};
ATMFEngine.prototype._Fill = function (element, onlyChanges = false) {
    if (this.SetContents == SetContents) {
        this.SetContents(element, onlyChanges);
        return;
    }

    // An own SetContents() gets only the element. It fills everything again, so it's called only if there is something new.
    if (onlyChanges && !this._HasChanges(element)) return;

    const { _currentNames } = this;
    this._currentNames = null;
    this._usedNames.set(element, isFilling);
    try {
        this.SetContents(element);
    }
    finally {
        this._currentNames = _currentNames;
        if (this._usedNames.get(element) == isFilling) this._usedNames.delete(element); // Without the original one
    }
};
ATMFEngine.prototype._HasChanges = function (element) {
    const last = this._lastOutputs.get(element);
    return !last || this._IsAssignedAfter(last.count, element) || this._RendElement(element) !== last.output;
};
ATMFEngine.prototype._RendElement = function (element) {
    const { _currentNames, _waitingCount } = this;
    const names = this._currentNames = new Set();
    this._usedNames.set(element, isFilling);
    try {
        return this.Rend(element.dataset.atmf || '');
    }
    finally {
        this._currentNames = _currentNames;
        this._waitingCount = _waitingCount; // An extension in another element may have filled this one
        this._usedNames.set(element, names);
    }
};
ATMFEngine.prototype._lastOutputs = new WeakMap();
const SetContents = ATMFEngine.prototype.SetContents = function (target, onlyChanges = false) {
    if (typeof target.dataset == 'undefined') return;

    const last = this._lastOutputs.get(target);
    const isAssigned = last && this._IsAssignedAfter(last.count, target); // A variable in the current content

    var output = this._RendElement(target);
    this._lastOutputs.set(target, { output: output, count: this._assignmentsCount });

    // The same content again would only remove what is typed in it and its listeners
    if (onlyChanges && last && last.output === output && !isAssigned) return;

    if (HasVisibleValue(target))
        target.value = output;
    else if (typeof target.src != 'undefined')
        target.src = output;
    else if (typeof target.innerHTML != 'undefined')
        target.innerHTML = KeepEscaped(output, target);
    else if (typeof target.innerTEXT != 'undefined')
        target.innerTEXT = output;

    // Execute content callbacks. The list is updated before that, because they may fill other elements or change the list.
    const callbacks = this._contentCallbacks;
    this._contentCallbacks = callbacks.filter(callback => callback.permanent);
    for (const callback of callbacks) {
        if (typeof callback.handler == 'function') {
            // What a permanent one assigns doesn't fill the same element again, as in an extension
            const { _currentNames } = this;
            const names = this._usedNames.get(target);
            if (callback.permanent) this._currentNames = { add: name => { if (name.charAt(0) == '=') names.add(name); } };
            try {
                callback.handler.apply(callback.context, [target, output]);
            }
            finally {
                this._currentNames = _currentNames;
            }
        }
    }

    // The default text goes if the value is empty, e.g. <p data-atmf="{$error}">Error message</p> in a template
    for (const element of target.querySelectorAll('[data-atmf=""]')) this.SetContents(element);
};
// What is known about the files of the templates. A site may empty ATMF.templates to load them again, e.g. in another language,
// or replace DiscoverTemplate() later. Then everything starts from the beginning.
ATMFEngine.prototype._GetTemplateFiles = function () {
    const { templates, DiscoverTemplate, _templateFiles } = this;
    if (_templateFiles?.templates == templates && _templateFiles.DiscoverTemplate == DiscoverTemplate) return _templateFiles;

    return this._templateFiles = {
        templates, DiscoverTemplate,
        requested: new Map(),     // By the elements, with the folder
        missing: new Set(),
        missingCounts: new Map(), // By address
        loaded: new Map()         // By name, the last content from a file or from __()
    };
};
const GetTemplate = ATMFEngine.prototype.GetTemplate = function (name) {
    this._TrackUsage('#template ' + name);
    if (typeof this.templates[name] != 'undefined')
        return this.templates[name];
    else {
        // Every folder is asked only once, also if several elements are waiting for the template or if it isn't there.
        // An own DiscoverTemplate() chooses the folders by itself, so there a missing template becomes an empty one.
        const { templates, requested, missing } = this._GetTemplateFiles();
        const isOwn = this.DiscoverTemplate != DiscoverTemplate;
        const place = this._GetTemplatePlace();
        const key = isOwn ? name : place + ' ' + name;
        if (requested.get(key) == place || missing.has(key)) return false;

        const { _lostTemplatesCount } = this;
        const end = () => { if (requested.get(key) == place) requested.delete(key); };
        requested.set(key, place);
        new Promise(resolve => {
            try {
                resolve(this.DiscoverTemplate(name));
            }
            finally {
                this._leftPlace = { url: this._GetTemplateUrl(''), place };
            }
        }).then(() => {
            end();
            if (typeof this.templates[name] == 'undefined') {
                if (this._lostTemplatesCount != _lostTemplatesCount) return; // A rebuild would only request it again
                if (!isOwn) missing.add(key);
                else if (templates == this.templates) templates[name] = '';
                else return; // The list is another one, but the template isn't there either
            }
            this._RebuildWhereUsed('#template ' + name, true);
        }, error => {
            end();
            console.warn('ATMF warning. Can\'t discover template ' + name, ...(error instanceof Error ? [error] : []));
        });
        return false;
    }
};
ATMFEngine.prototype.SetTemplateDiscoveryPath = function (path, ext = 'html') {
    path = path.replace(/\/$/, "").replace(/\\$/, "");
    this._templateDiscoveryPath = path;
    this._templateDiscoveryExt = Array.isArray(ext) ? ext : [ext];
    this._leftPlace = null;
}
ATMFEngine.prototype._GetTemplateUrl = function (name) {
    const ext = this._templateDiscoveryExt[0] || '';
    return this._templateDiscoveryPath + '/' + name + (ext != '' ? '.' + ext : '');
};
// The folder which is set by the site. An own DiscoverTemplate() may leave another one, which is only for its template.
ATMFEngine.prototype._GetTemplatePlace = function () {
    const url = this._GetTemplateUrl('');
    return url == this._leftPlace?.url ? this._leftPlace.place : url;
};
ATMFEngine.prototype._templateRequestsCount = 0;
ATMFEngine.prototype._lostTemplatesCount = 0;
const DiscoverTemplate = ATMFEngine.prototype.DiscoverTemplate = function (name) {
    const oldTemplate = this.templates[name];
    const url = this._GetTemplateUrl(name);
    const place = this._GetTemplateUrl('');

    // The answer was "404 Not Found" a moment ago. A function which waits for the template and tries again would never end.
    const { _missingTemplate } = this;
    if (_missingTemplate?.url == url) return _missingTemplate.count++ < 1000 ? Promise.resolve(name) : Promise.reject(name);
    this._missingTemplate = null;

    // It may also wait a little before it tries again, e.g. because the connection may be lost
    if (this._GetTemplateFiles().missingCounts.get(url) >= 100) return Promise.reject(name);

    const number = ++this._templateRequestsCount;
    return new Promise((resolve, reject) => {
        var request = new XMLHttpRequest();
        request.addEventListener("load", () => {
            resolve(name); // What waits for it runs after this function

            const { missing, missingCounts, loaded } = this._GetTemplateFiles();
            const template = this.templates[name];

            // A whole web page is not a template. Some servers, e.g. Vite, respond with the index page instead of "404 Not Found".
            if (request.status >= 400 || /^\s*<(!doctype|html)\b/i.test(request.responseText)) {
                console.warn('ATMF warning. Can\'t discover template at ' + url);
                missing.add(place + ' ' + name);
                missingCounts.set(url, (missingCounts.get(url) || 0) + 1);
                this._missingTemplate = { url, count: 0 };
                setTimeout(() => { this._missingTemplate = null; });

                // An own GetTemplate() requests everything which isn't there
                if (this.GetTemplate != GetTemplate && typeof template == 'undefined') this.templates[name] = '';
                return;
            }

            missing.delete(place + ' ' + name);

            // The last request wins, in any order of the answers, and also what is assigned in the meantime
            const last = loaded.get(name);
            const isLate = last?.number >= number;
            if (typeof template != 'undefined') {
                if (this.DiscoverTemplate != DiscoverTemplate || this.GetTemplate != GetTemplate) {
                    // An own function may show something until the file is there, or change what is in it
                    if (isLate) {
                        this.templates[name] = last.template;
                        return;
                    }
                }
                else if (template !== last?.template) {
                    if (template !== oldTemplate) return;
                }
                else {
                    // A folder which isn't set any more doesn't replace the current one
                    const currentPlace = this._GetTemplateUrl('');
                    if (place != currentPlace || last.place == currentPlace && isLate) return;
                }
            }

            this.SetTemplate(name, request.responseText);
            loaded.set(name, { template: this.templates[name], place, number });
        });
        for (const event of ["error", "abort"]) request.addEventListener(event, () => {
            this._lostTemplatesCount++;
            reject(name);
        });
        request.open('GET', url);
        request.send();
    });
};
// A file is requested only once, so the translations of every culture (and folder) are kept. An extension may even switch between them
// in the middle of the page, e.g. {/culture "en-US"}{@page.title}
const SetPlace = ATMFEngine.prototype._SetPlace;
ATMFEngine.prototype._SetPlace = function (folder, culture) {
    const { _place, _cachedTranslations, _assignedTranslations, _resolvedCultureNS, _aliases } = this;
    SetPlace.call(this, folder, culture);
    if (this._place == _place) return;

    const others = this._otherTranslations = this._otherTranslations || [];
    const index = others.findIndex(({ _place }) => _place.folder == folder && _place.culture == culture);
    if (index >= 0) Object.assign(this, others.splice(index, 1)[0]);
    others.push({ _place, _cachedTranslations, _assignedTranslations, _resolvedCultureNS, _aliases });
};
// An own ResolveCultureResource() may request the same file from several folders or cultures. The last one replaces the others, but
// the files of another culture are only for the missing translations. Every file waits for the ones which would replace it.
ATMFEngine.prototype._AddCultureFiles = function (translations, name) {
    // An object which the site has put there stays as it is
    const isOwnObject = Object.getPrototypeOf(translations._cachedTranslations) != null;
    if (isOwnObject) translations._cachedTranslations = { ...translations._cachedTranslations };

    const isOther = file => file.culture != translations._place.culture;
    const isUsed = ([path, file]) => file.name == name && translations._resolvedCultureNS.includes(path);
    const files = [...this._cultureFiles].filter(isUsed).map(([, file]) => file); // In the order of the requests
    files.sort((file, next) => isOther(next) - isOther(file));

    const loadingIndex = files.map(file => file.isLoading).lastIndexOf(true);
    const resources = Object.assign({}, ...files.slice(loadingIndex + 1).map(file => file.resources));
    const { _cachedTranslations, _assignedTranslations } = translations;
    for (const key in resources) {
        if (_assignedTranslations.has(key) && typeof _cachedTranslations[key] != 'undefined') continue;

        _assignedTranslations.delete(key);
        _cachedTranslations[key] = resources[key];
    }
};
const ResolveCultureResource = ATMFEngine.prototype.ResolveCultureResource = function (keyname) {

    const keynameNS = keyname.split('/');
    var path = this.GetCultureDiscoveryPath() + '/' + this.GetCulture();

    var keypath = '';
    var divider = '';
    for (const namespace of keynameNS) {
        if (namespace.indexOf('.') >= 0) {
            const nsParts = namespace.split('.');
            keypath += divider + nsParts[0];
        }
        else keypath += divider + namespace;
        divider = '/';
    }
    path += '/' + keypath;

    // A site may empty the list with the files to load them again, or add the ones which are already in its page
    const files = this._cultureFiles = this._cultureFiles || new Map();
    const isListed = [this, ...this._otherTranslations || []].some(({ _resolvedCultureNS }) => _resolvedCultureNS.includes(path));
    if (!isListed && !files.get(path)?.isLoading) files.delete(path);
    if (!files.has(path)) {
        if (isListed) return {};

        const file = { name: '@' + keypath, key: '@' + keyname, culture: this.GetCulture(), resources: {}, places: new Set() };
        files.set(path, file);

        // The culture often comes from the address of the page. It must not lead to another place, e.g. ?locale=../../api/users/7%23
        if (/[\\?#%\0-\x1F]|\.\.|^\//.test(this.GetCulture())) {
            console.warn('ATMF warning. "' + this.GetCulture() + '" is not a culture');
        }
        else {
            file.isLoading = true; // The default values wait for it, e.g. {@page.title ?? "Welcome"}
            this._RequestCultureFile(path, file);
        }
    }

    // An own ResolveCultureResource() may change the culture for a moment also later. The file is for the one which it leaves set,
    // also at the end of a loop with "await".
    if (this._isResolving || this.ResolveCultureResource == ResolveCultureResource) this._UseCultureFile(path);
    else {
        queueMicrotask(() => this._UseCultureFile(path));
        setTimeout(() => this._UseCultureFile(path));
    }

    return {};
};
ATMFEngine.prototype._UseCultureFile = function (path) {
    if (this._resolvedCultureNS.includes(path)) return;

    const file = this._cultureFiles.get(path);
    this._resolvedCultureNS.push(path);
    file.places.add(this._place);

    // It may be already loaded for another culture
    this._AddCultureFiles(this, file.name);
    if (!this._isResolving && !file.isLoading) queueMicrotask(() => this._RebuildWhereUsed(file.name, true));
};
// The default values are already there and don't wait again
ATMFEngine.prototype._RequestLostCultureFile = function (path) {
    const file = this._cultureFiles?.get(path);
    if (!file?.isLost || this._isAnswering) return;

    file.isLost = false;
    this._RequestCultureFile(path, file);
};
ATMFEngine.prototype._RequestCultureFile = function (path, file) {
    const finish = response => {
        const isWaiting = file.isLoading;
        file.isLoading = false;
        if (response === null) {
            console.warn('ATMF warning. Can\'t discover namespace at ' + path);
            if (!isWaiting) return; // It's lost again, so nothing changes
        }

        for (const key in response) file.resources[file.name.substr(1) + '.' + key] = ATMFPlurals.SetCulture(response[key], file.culture);
        for (const translations of [this, ...this._otherTranslations || []]) {
            const { _place, _resolvedCultureNS } = translations;
            const isListed = _resolvedCultureNS.includes(path);
            if (!isListed && file.places.has(_place)) _resolvedCultureNS.push(path); // The site has emptied the list meanwhile
            if (isListed || file.places.has(_place)) this._AddCultureFiles(translations, file.name);
        }

        this._isAnswering = true; // What is lost isn't requested again now, otherwise it would never end
        try {
            this._RebuildWhereUsed(file.name, true, file.key);
        }
        finally {
            this._isAnswering = false;
        }
    };

    var request = new XMLHttpRequest();
    request.addEventListener("load", () => {
        finish(request.status == 200 ? request.response : null); // It's null also if it's not a valid JSON
    });
    for (const event of ["error", "abort"]) request.addEventListener(event, () => {
        file.isLost = true;
        finish(null);
    });
    request.responseType = 'json';
    request.open('GET', path + '.json');
    request.send();
};

window.ATMFEngine = ATMFEngine;
if (typeof window.ATMF == 'undefined') {
    window.ATMF = new ATMFEngine();
    window.ATMF._globals = window;
    window.addEventListener('load', function (e) {
        window.ATMF._mutationObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-atmf'] });

        var title = window.document.head.getElementsByTagName("title")[0];
        if (typeof title != 'undefined') window.ATMF.ObserveElement(title);

        // A fixed list, because filling an element may add others to the page. The observer finds the new ones.
        for (const element of window.document.body.querySelectorAll('[data-atmf]')) {
            if (element.isConnected) window.ATMF.ObserveElement(element);
        }
        
        ATMF.Rebuild();
    });
}
else console.warn('Global name "ATMF" is already occupied. You need to initialize it manually via ATMFEngine class.');

if (typeof window.__ == 'undefined') {
    window.__ = function (key, val) {
        if (window.ATMFEngine.latestInstance != null) {
            var result = window.ATMFEngine.latestInstance.__(key, val);
            if (typeof val != 'undefined') {
                const inst = window.ATMFEngine.latestInstance;
                const name = inst._GetUsedName(key);
                if (name.startsWith('#template ')) {
                    // It's newer than the files which are still loading
                    const template = name.substr(10);
                    const { loaded } = inst._GetTemplateFiles();
                    loaded.set(template, { template: inst.templates[template], place: inst._GetTemplateUrl(''), number: inst._templateRequestsCount });
                }

                // '@page' is also for elements in which nothing changes. They stay as they are.
                inst._RebuildWhereUsed(name, name.charAt(0) != '$', key);
            }

            return result;
        }
        else console.error('No ATMF instances found.');
    };
}
else console.warn('Global name "__" for ATMF selector is already occupied. You might want to set that manually.');

if (typeof window.__escape == 'undefined') {
    window.__escape = function (str) {
        if (window.ATMFEngine.latestInstance != null)
            return window.ATMFEngine.latestInstance.__escape(str);
        else console.error('No ATMF instances found.');
    };
}
else console.warn('Global name "__escape" for ATMF escape function is already occupied. You might want to set that manually.');

// The node itself plus descendants that carry data-atmf.
function AtmfMarkedElements(node) {
    var elements = [];
    if (!node || node.nodeType !== 1) return elements;

    if (typeof node.dataset != 'undefined' && typeof node.dataset.atmf != 'undefined')
        elements.push(node);

    if (typeof node.querySelectorAll == 'function') {
        var nested = node.querySelectorAll('[data-atmf]');
        for (var i = 0; i < nested.length; i++)
            elements.push(nested[i]);
    }

    return elements;
}

function HasVisibleValue(element) {
    return typeof element.value != 'undefined' && !['BUTTON', 'LI', 'OPTION'].includes(element.tagName);
}

// The characters { } \ $ @ # / which are written as entities
const escapedTags = /&(?=([lr](cub|brace)|bsol|dollar|commat|num|sol|#0*(123|125|92|36|64|35|47)|#x0*(7b|7d|5c|24|40|23|2f))(?!\w))/gi;

// The browser decodes the value of data-atmf and then it's evaluated as markup. That's why everything escaped in it is
// escaped once more, otherwise a text such as &lt;script&gt; would become HTML.
function KeepEscaped(html, target) {
    if (!/data-atmf/i.test(html)) return html;

    // The texts may contain data-atmf="..." too, e.g. an article with an example of code. Only the browser knows for sure
    // which ones are attributes, so all of them get a number and are parsed in a document which isn't shown.
    var count = 0;
    const attributes = [];
    const copy = document.implementation.createHTMLDocument('').importNode(target, false);
    copy.innerHTML = html
        .replace(/(<\/?)noscript(?=[\s\/>])/gi, '$1noembed') // There are no scripts there, so <noscript> would have a content
        .replace(/data-atmf/gi, name => name + '-' + count++);
    const parents = [copy];
    for (const parent of parents) {
        for (const element of parent.querySelectorAll('*')) {
            for (const { name, value } of element.attributes)
                if (/^data-atmf-\d+$/.test(name)) attributes[name.substr(10)] = { element: element, value: value };

            if (element.content?.querySelectorAll) parents.push(element.content); // <template>
        }
    }

    var output = '';
    var copiedPos = 0;
    [...html.matchAll(/data-atmf/gi)].forEach(({ index }, number) => {
        const attribute = attributes[number];
        if (typeof attribute == 'undefined' || index < copiedPos) return;

        const valuePos = index + 9;
        const value = /^[\t\n\f\r ]*=[\t\n\f\r ]*("[^"]*"|'[^']*'|[^\t\n\f\r >]*)/.exec(html.substr(valuePos));
        if (value == null) return;

        // The value and the src of an element aren't HTML, so there only the ATMF tags have to stay escaped
        const isText = HasVisibleValue(attribute.element) || typeof attribute.element.src != 'undefined';
        const isHarmless = isText && !/\{[$@#\/]/.test(attribute.value);
        output += html.slice(copiedPos, valuePos) + (isHarmless ? value[0] : value[0].replace(isText ? escapedTags : /&/g, '&amp;'));
        copiedPos = valuePos + value[0].length;
    });

    return output + html.substr(copiedPos);
}

// Remove All
var RemoveFromArr = function (arr, val) {
    var i = arr.indexOf(val);
    while (i >= 0) {
        arr.splice(i, 1);
        i = arr.indexOf(val);
    }
    return arr;
};

// Not used any more, but the sites may use them
String.prototype.substr_count = function (search) {
    return this.split(search).length - 1;
};
String.prototype.trimChars = function (charlist) {
    if (typeof charlist != 'string') return this.trim();
    return this.replace(new RegExp('^[' + charlist + ']+'), '').replace(new RegExp('[' + charlist + ']+$'), '');
};