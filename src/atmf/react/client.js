'use client';
import { createElement, forwardRef, memo, useMemo } from 'react'
import { ATMF, ATMFProvider, useView, useContent, CreateComparison } from './hooks.js'

const inputs = { Bind, HandleChange };

function useATMF(...files) {
    return useView(files, inputs);
}

function Bind(value, name, option, getHandler) {
    const props = { name: name.substr(1), onChange: getHandler(name, option) };
    if (typeof option != 'undefined')
        return { ...props, value: option, checked: Array.isArray(value) ? value.includes(option) : value === option };

    if (typeof value == 'boolean') return { ...props, checked: value };
    if (value === null || typeof value == 'undefined') return { ...props, value: '', checked: false };

    // Checkboxes may have a number instead, e.g. when the data comes from PHP
    return ['0', '1'].includes(String(value)) ? { ...props, value: value, checked: value == 1 } : { ...props, value: value };
}

function HandleChange(event, name, option, set) {
    const input = typeof event?.target == 'object' ? event.target : null;
    const write = value => set(name, typeof value == 'function' ? value : () => value); // The same value is not a change
    if (typeof option == 'undefined') write(input ? ReadInput(input) : event);
    else if (input?.type == 'checkbox') set(name, current => {
        const others = (Array.isArray(current) ? current : []).filter(item => item !== option);
        return input.checked ? [...others, option] : others;
    });
    else write(option);
}

function ReadInput(input) {
    switch (input.type) {
        case 'checkbox': return input.checked;
        case 'number':
        case 'range': return input.value === '' ? null : Number(input.value);
        case 'select-multiple': return Array.from(input.selectedOptions, option => option.value);
        default: return input.value;
    }
}

const Template = memo(forwardRef(function Template({ name, label, markup, vars, as = name != null ? 'div' : 'span', fallback = null, ...props }, ref) {
    const html = useContent({ name, label, markup, vars });

    // React writes the same HTML again when the object is different
    const content = useMemo(() => ({ __html: html }), [html]);

    return html !== null
        ? createElement(as, { ...props, ref: ref, dangerouslySetInnerHTML: content })
        : createElement(as, { ...props, ref: ref }, fallback);
}), CreateComparison({ vars: 1 }));

export { ATMF, ATMFProvider, useATMF, Template };
