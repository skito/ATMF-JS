import { ATMF } from 'atmf-js/react-native';

// The translations and the templates are shared with the other demos.
// In your project just put them in the folders "culture" and "templates", next to this file.
ATMF.SetFiles({
    culture: require.context('../common/culture', true, /\.json$/),
    templates: require.context('../common/templates', true, /\.html$/)
});

// Variables can be assigned from everywhere, the components and the templates follow them
ATMF.vars = {
    fullname: 'Advanced-Template-Markup-Format',
    slogan: 'Cultural made easy!',
    steps: 10,
    color: 'red',
    isBold: false,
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
