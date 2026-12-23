//const http = require('http');
//const source = require('./index.js');
import http from 'http'
import render from './index.js'

const hostname = '127.0.0.1';
const port = 3000;

const server = http.createServer((req, res) => {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html');

    // The links in demos/common/templates/master.html
    res.end(render(req.url.includes('locale=bg-BG') ? 'bg-BG' : 'en-US'));
});

server.listen(port, hostname, () => {
    console.log(`Server running at http://${hostname}:${port}/`);
});