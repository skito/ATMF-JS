import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ATMF } from 'atmf-js/react';
import App from './App.jsx';

ATMF.SetCulture(localStorage.getItem('culture') ?? 'en-US');

// Variables can be assigned from everywhere, the components and the templates follow them
ATMF.vars = {
    fullname: 'Advanced-Template-Markup-Format',
    slogan: 'Cultural made easy!',
    steps: 10,
    color: 'red',
    authors: [
        {
            firstName: 'William',
            lastName: 'Shakespeare',
            books: ['Hamlet', 'Macbeth', 'Romeo and Juliet', 'The Tempest'],
            soldOut: false
        },
        {
            firstName: 'William',
            lastName: 'Faulkner',
            books: ['Light in August', 'Sanctuary', 'A Fable', 'The Hamlet'],
            soldOut: false
        },
        {
            firstName: 'Paulo',
            lastName: 'Coelho',
            books: ['The Alchemist', 'Eleven Minutes', 'The Zahir', 'Adultery'],
            soldOut: true
        }
    ]
};

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
