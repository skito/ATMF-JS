import { useEffect } from 'react';
import { Template, useATMF } from 'atmf-js/react';

export default function App() {
    return (
        <>
            <Cultures />
            <Template name="header" as="header" fallback="Loading..." />
            <Form />
            <Template name="page" />
            <Clock />
        </>
    );
}

// Changes the language of the whole page, including the templates
function Cultures() {
    const { culture, setCulture } = useATMF();

    useEffect(() => {
        document.documentElement.lang = culture;
        localStorage.setItem('culture', culture);
    }, [culture]);

    return (
        <nav>
            <button disabled={culture == 'en-US'} onClick={() => setCulture('en-US')}>English (US)</button>
            <button disabled={culture == 'bg-BG'} onClick={() => setCulture('bg-BG')}>Български</button>
        </nav>
    );
}

// The inputs, the text below them and the slogan in the header template use the same variables
function Form() {
    const { __, bind } = useATMF();
    const colors = ['red', 'blue', 'orange'];

    return (
        <form onSubmit={event => event.preventDefault()}>
            <label>{__('@form.slogan')} <input {...bind('$slogan')} /></label>
            <label>{__('@form.steps')} <input type="range" min="0" max="20" {...bind('$steps')} /></label>
            <label>
                {__('@form.color')} <select {...bind('$color')}>
                    {colors.map(color => <option key={color} value={color}>{__('@colors.' + color)}</option>)}
                </select>
            </label>
            <b>{__('@page.theFox', __('$steps'), __('@colors.' + __('$color')))}</b>
        </form>
    );
}

// Everything which changes a variable changes the templates too
function Clock() {
    const { set } = useATMF();

    useEffect(() => {
        const setTime = () => set('$timeNow', new Date().toLocaleTimeString());
        const timer = setInterval(setTime, 1000);
        setTime();
        return () => clearInterval(timer);
    }, [set]);

    return <Template as="footer" markup="This is the footer. The time now is exactly {$timeNow}" />;
}
