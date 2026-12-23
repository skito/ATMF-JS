'use client';
import { createElement, forwardRef, memo, useMemo } from 'react'
import { Image, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { ATMF, ATMFProvider, useEngine, useView, useContent, CreateComparison } from '../react/hooks.js'
import { ParseHTML, HasText, CollapseSpaces, blockTags, inlineTags } from './html.js'

const inputs = { Bind, HandleChange };

function useATMF(...files) {
    return useView(files, inputs);
}

// The same properties are for <TextInput>, <Switch> and everything else that works like them
function Bind(value, name, option, getHandler) {
    const handler = getHandler(name, option);
    const props = { onChangeText: handler, onValueChange: handler };
    if (typeof option != 'undefined') return { ...props, value: Array.isArray(value) ? value.includes(option) : value === option };

    // <TextInput> shows nothing when the value is a number
    return { ...props, value: ['number', 'bigint'].includes(typeof value) ? String(value) : value ?? '' };
}

function HandleChange(value, name, option, set) {
    if (typeof option == 'undefined') set(name, () => value);
    else set(name, current => {
        if (!Array.isArray(current)) return value === false ? current : option; // One of several, so it's changed only by another one
        const others = current.filter(item => item !== option);
        return value === false ? others : [...others, option];
    });
}

/* Templates */

const heading = fontSize => ({ fontSize: fontSize, fontWeight: 'bold', marginVertical: 8 });
const bold = { fontWeight: 'bold' };
const italic = { fontStyle: 'italic' };
const underlined = { textDecorationLine: 'underline' };
const crossed = { textDecorationLine: 'line-through' };
const code = { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) };
const paragraph = { marginVertical: 8 };
const defaultStyles = {
    h1: heading(28), h2: heading(24), h3: heading(20), h4: heading(17), h5: heading(15), h6: heading(13),
    p: paragraph, ul: paragraph, ol: paragraph, dl: paragraph, dd: { marginLeft: 24 }, li: { flexDirection: 'row' },
    blockquote: { marginVertical: 8, paddingLeft: 12, borderLeftWidth: 3, borderColor: '#ccc' },
    hr: { marginVertical: 8, height: 1, backgroundColor: '#ccc' }, pre: { ...paragraph, ...code }, center: { textAlign: 'center' },
    tr: { flexDirection: 'row' }, td: { flex: 1 }, th: { flex: 1, ...bold },
    b: bold, strong: bold, i: italic, em: italic, cite: italic, u: underlined, ins: underlined, s: crossed, del: crossed, strike: crossed,
    small: { fontSize: 12 }, code: code, kbd: code, samp: code, mark: { backgroundColor: 'yellow' }, a: { color: '#0a66c2', ...underlined }
};

// As in CSS, these are used by everything inside the element. In React Native only <Text> can have them.
const isTextStyle = name => /^(color|font|letterSpacing|lineHeight|listStyleType|text|writingDirection|includeFontPadding)/.test(name);
const SplitStyle = style => {
    const entries = Object.entries(style ?? {});
    return [entries.filter(([name]) => !isTextStyle(name)), entries.filter(([name]) => isTextStyle(name))].map(Object.fromEntries);
};

const GetOwn = (object, name) => object != null && Object.hasOwn(object, name) ? object[name] : undefined;

// These are only for texts, so all of them inside a template receive them
const textProperties = ['selectable', 'selectionColor', 'allowFontScaling', 'maxFontSizeMultiplier'];

// Without a component of yours they can't be shown
const unknownTags = ['audio', 'canvas', 'embed', 'iframe', 'input', 'map', 'object', 'select', 'svg', 'textarea', 'video'];

const Template = memo(forwardRef(function Template(props, ref) {
    const { name, label, markup, vars, styles, components, onLink, fallback = null, style, ...rootProps } = props;
    const engine = useEngine();
    const html = useContent({ name, label, markup, vars });
    const allNodes = useMemo(() => ParseHTML(html ?? ''), [html]);

    if (html === null) return typeof fallback == 'string' ? createElement(Text, { style: style }, fallback) : fallback;

    const { RemoveHidden, IsBlock, RenderBlocks, RenderLine } = CreateRenderer({ engine, styles, components, onLink, rootProps });
    const nodes = RemoveHidden(allNodes);
    const flatStyle = StyleSheet.flatten(style);
    if (!nodes.some(IsBlock) && nodes.some(HasText))
        return createElement(Text, { ...rootProps, ref: ref, style: flatStyle }, ...RenderLine(nodes));

    const [boxStyle, textStyle] = SplitStyle(flatStyle);
    const Box = rootProps.onPress || rootProps.onLongPress ? Pressable : View;
    return createElement(Box, { ...rootProps, ref: ref, style: boxStyle }, ...RenderBlocks(nodes, { textStyle }));
}), CreateComparison({ vars: 1, components: 1, style: 1, styles: 2 }));

function CreateRenderer({ engine, styles, components, onLink, rootProps }) {
    const allTextProps = Object.fromEntries(textProperties.filter(name => name in rootProps).map(name => [name, rootProps[name]]));
    const getComponent = tag => GetOwn(components, tag);
    const getStyle = ({ tag, attributes }) => {
        const classes = attributes.class?.split(/\s+/) ?? [];
        return StyleSheet.flatten([GetOwn(defaultStyles, tag), GetOwn(styles, tag), ...classes.map(name => GetOwn(styles, '.' + name))]);
    };

    const isShown = node => {
        if (typeof node == 'string') return true;
        if ('hidden' in node.attributes) return false;
        if (getComponent(node.tag) || !unknownTags.includes(node.tag)) return true;
        engine._Report('warn', `<${node.tag}> can't be shown in React Native. Give a component for it, e.g. <Template components={{ ${node.tag}: MyComponent }} />`);
        return false;
    };
    const RemoveHidden = nodes => nodes.filter(isShown).map(node => typeof node == 'string' ? node : { ...node, children: RemoveHidden(node.children) });

    // An element with a block inside is a block too, e.g. a link around an image and a title
    const IsBlock = node => typeof node != 'string'
        && (blockTags.includes(node.tag) || getComponent(node.tag) && !inlineTags.includes(node.tag) || node.children.some(IsBlock));

    const getLinkProps = ({ href, target, rel }) => {
        if (!href) return null;
        const open = Platform.OS != 'web' ? () => OpenLink(engine, href) : undefined; // In the browser it's a real link
        const onPress = onLink ? event => { event?.preventDefault?.(); onLink(href); } : open;
        return { role: 'link', href: href, hrefAttrs: { target, rel }, onPress: onPress };
    };

    const renderImage = ({ src = '', alt, width, height }, style) => {
        if (Platform.OS != 'web' && !/^(https?|data|file|content):/i.test(src)) {
            engine._Report('warn', `The image "${src}" can't be found. Write its full address or give a component, e.g. <Template components={{ img: MyImage }} />`);
            return null;
        }
        const getSize = size => /^\d+%$/.test(size) ? size : parseFloat(size) || undefined;
        const imageStyle = { width: getSize(width), height: getSize(height), ...style };
        if ([imageStyle.height, imageStyle.aspectRatio, imageStyle.flex].every(value => value == null))
            engine._Report('warn', `The image "${src}" needs a width and a height`);
        return createElement(Image, { source: { uri: src }, alt: alt, style: imageStyle });
    };

    const renderInline = node => {
        if ('text' in node) return node.text;
        const { tag, attributes, children } = node;
        const style = getStyle(node);
        const Component = getComponent(tag);
        if (tag == 'img' && !Component) return renderImage(attributes, style);
        return Component
            ? createElement(Component, { ...attributes, style: style }, ...children.map(renderInline))
            : createElement(Text, { ...(tag == 'a' ? getLinkProps(attributes) : null), style: style }, ...children.map(renderInline));
    };
    const RenderLine = (nodes, isPre) => CollapseSpaces(nodes, isPre).map(renderInline);

    const renderBlock = (node, { textStyle: parentStyle, isPre }) => {
        const { tag, attributes, children, marker } = node;
        const style = getStyle(node);
        const [boxStyle, ownStyle] = SplitStyle(style);
        const textStyle = { ...parentStyle, ...ownStyle };
        const content = RenderBlocks(children, {
            textStyle: textStyle,
            textProps: /^h[1-6]$/.test(tag) ? { role: 'heading', 'aria-level': Number(tag.charAt(1)) } : null,
            isPre: isPre || tag == 'pre'
        });

        const Component = getComponent(tag);
        if (Component) return createElement(Component, { ...attributes, style: style }, ...content);
        switch (tag) {
            case 'img': return renderImage(attributes, boxStyle);
            case 'a': return createElement(Pressable, { ...getLinkProps(attributes), style: boxStyle }, ...content);
            case 'ul':
            case 'ol': return createElement(View, { role: 'list', style: boxStyle }, ...content);
            case 'li':
                const { listStyleType, ...markerStyle } = textStyle;
                return createElement(View, { role: 'listitem', style: boxStyle },
                    listStyleType != 'none' ? createElement(Text, { ...allTextProps, style: { ...markerStyle, marginRight: 8 } }, marker) : null,
                    createElement(View, { style: { flexGrow: 1, flexShrink: 1 } }, ...content));
            default: return createElement(View, { style: boxStyle }, ...content);
        }
    };

    // Texts can't be directly inside <View>, so everything between two blocks goes in a <Text>
    const RenderBlocks = (nodes, context) => {
        const { textStyle, textProps, isPre } = context;
        const { listStyleType, ...style } = textStyle;
        const content = [];
        var line = [];
        const endLine = () => {
            if (line.some(HasText)) content.push(createElement(Text, { ...allTextProps, ...textProps, style: style }, ...RenderLine(line, isPre)));
            else content.push(...line.filter(node => typeof node != 'string').map(node => renderBlock(node, context)));
            line = [];
        };
        for (const node of nodes) {
            if (!IsBlock(node)) {
                line.push(node);
                continue;
            }
            endLine();
            content.push(renderBlock(node, context));
        }
        endLine();
        return content;
    };

    return { RemoveHidden, IsBlock, RenderBlocks, RenderLine };
}

function OpenLink(engine, href) {
    const fail = reason => engine._Report('warn', `The link "${href}" can't be opened. ${reason}`);
    if (!/^(https?|mailto|tel|sms):/i.test(href)) return fail('Do it yourself with <Template onLink={href => ...} />');
    Linking.openURL(href).catch(error => fail(error?.message ?? error));
}

export { ATMF, ATMFProvider, useATMF, Template };
