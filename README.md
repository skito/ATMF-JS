# ATMF-JS [![Tweet](https://img.shields.io/twitter/url/http/shields.io.svg?style=social)](https://twitter.com/intent/tweet?text=Build%20complex%20localized%20%23Javascript%20web%20solutions%20with%20%23ATMF%0A%0A&url=https://github.com/skito/ATMF-JS)

__Javascript support for ATMF (Advanced-Template-Markup-Format)__

![GitHub release (latest by date)](https://img.shields.io/badge/Ecosystems-gray)
![Browser support](https://img.shields.io/badge/Browser-yellow)
![NodeJS support](https://img.shields.io/badge/NodeJS-green)
![ReactJS support](https://img.shields.io/badge/React-blue)
![React Native support](https://img.shields.io/badge/React_Native-lightblue)

![Cover](cover.png)
 
# More about ATMF
The full specification of the format is [available here](https://github.com/skito/ATMF)

# Ecosystems
The ATMF engine is written in pure Javascript and it executes in all JS ecosystems. There are several libraries which wrap the core engine, in order to handle the specifics of each environment and get the most out of ATMF. Choose your ecosystem.

- [Get started with Browser](https://github.com/skito/ATMF-JS/blob/main/README-BROWSER.md)
- [Get started with NodeJS](https://github.com/skito/ATMF-JS/blob/main/README-NODEJS.md)
- [Get started with React](https://github.com/skito/ATMF-JS/blob/main/README-REACT.md)
- [Get started with React Native and Expo](https://github.com/skito/ATMF-JS/blob/main/README-REACT.md#react-native-and-expo)

# Installation
In the browser you can load the files from ``src`` directly, there's no build step. With NodeJS or a bundler install the package:
```bash
npm install skito/ATMF-JS
```
npm 12 and newer need a permission for packages from GitHub: put ``allow-git=root`` in a file ``.npmrc`` in your project.

```javascript
import 'atmf-js/browser';                                // Browser, adds the global ATMF and __()
import ATMF from 'atmf-js/node';                         // NodeJS, adds the same globals
import { ATMF, useATMF } from 'atmf-js/react';           // React
import { ATMF, useATMF } from 'atmf-js/react-native';    // React Native and Expo
import ATMFEngine from 'atmf-js';                        // Only the engine, for your own library
```

# Demos
The demos use the same templates and translations from ``demos/common``.

- ``demos/browser`` - serve the main folder of the repository, e.g. with ``npx http-server``, and open ``/demos/browser/``
- ``demos/node`` - run ``node demos/node/app.js`` and open ``http://127.0.0.1:3000``
- ``demos/react`` - run ``npm install`` and ``npm run dev`` inside the folder
- ``demos/react-native`` - run ``npm install`` and ``npx expo start`` inside the folder, then scan the code with Expo Go or press ``w`` for the browser

# Prototyping
Depending on your environment or framework you might want to have custom discovery of templates and language resources. You can prototype the ATMF engine in order to meet your requirements.

__Template Discovery__
```javascript
ATMFEngine.prototype.DiscoverTemplate = function (name) {
    // Do the discovery and give the source to SetTemplate()
    // In NodeJS it has to be done at once. In the browser you can return a PROMISE, e.g.
    return fetch('/api/templates/' + name)
        .then(response => response.ok ? response.text() : '')
        .then(source => this.SetTemplate(name, source));
};

ATMFEngine.prototype.SetTemplateDiscoveryPath = function (path, ext = ['html', 'tpl']) {
    path = path.replace(/\/$/, "").replace(/\\$/, "");
    this._templateDiscoveryPath = path;
    this._templateDiscoveryExt = Array.isArray(ext) ? ext : [ext];
};
```

__Culture Discovery__
```javascript
ATMFEngine.prototype.ResolveCultureResource = function (keyname) {
    var translations = {};
    
    // ...
    // Do the discovery
    // Return the translations object
    // Example
    // { 'namespace/path.key1': 'value1', 'namespace/path.key2': 'value2' }
    
    return translations;
};
```

The React version has [its own way to do this](https://github.com/skito/ATMF-JS/blob/main/README-REACT.md#loading).

# Development
```bash
npm install
npm test
```




