import type { ComponentType, ReactElement, ReactNode, RefAttributes } from 'react';
import type { ImageStyle, StyleProp, TextProps, TextStyle, ViewProps, ViewStyle } from 'react-native';
import type { ATMFFile, ATMFLoadingView, ATMFView } from '../react/index.js';

export { ATMF, ATMFEngine, ATMFProvider, trustedHTML } from '../react/index.js';
export type {
    ATMFExtension, ATMFExtensionObject, ATMFFile, ATMFFiles, ATMFFolder, ATMFOptions, ATMFPluralForms, ATMFSelector, ATMFSet,
    ATMFTranslations, TrustedHTML
} from '../react/index.js';

export interface ATMFNativeInputProps {
    value: any;
    /** For TextInput */
    onChangeText: (value: any, ...rest: any[]) => void;
    /** For Switch and checkboxes */
    onValueChange: (value: any, ...rest: any[]) => void;
}

export interface ATMFNativeBind {
    /** Connects a TextInput, a Switch or a checkbox with a variable. The switches for a list need the value of the option. */
    bind: (name: `$${string}`, option?: unknown) => ATMFNativeInputProps;
}
export type ATMFNativeView = Omit<ATMFView, 'bind'> & ATMFNativeBind;
export type ATMFNativeLoadingView = Omit<ATMFLoadingView, 'bind'> & ATMFNativeBind;

/** Connects the component to ATMF */
export function useATMF(): ATMFNativeView;
/** The same, but it also loads these files at once and "loading" tells when they are ready */
export function useATMF(...files: ATMFFile[]): ATMFNativeLoadingView;

/** Styles by tag or by class, e.g. { h1: { fontSize: 30 }, '.price': { color: 'green' } } */
export type ATMFTemplateStyles = Record<string, ViewStyle | TextStyle | ImageStyle | { listStyleType?: 'none' } | undefined>;

export interface TemplateProps extends Omit<ViewProps & TextProps, 'children' | 'style'> {
    /** Name of the template, e.g. 'header' for templates/header.html */
    name?: string | undefined;
    /** Only the part between {#label ...} and {#endlabel} */
    label?: string | undefined;
    /** Markup instead of a file, e.g. '{@page.terms $user.name}'. Give the values with "vars", never as a part of it. */
    markup?: string | undefined;
    /** Variables only for this template */
    vars?: Record<string, any> | undefined;
    /** Style of the whole template. The text styles are used by everything inside, as in CSS. */
    style?: StyleProp<TextStyle>;
    /** Styles by tag or by class, e.g. { h1: { fontSize: 30 }, '.price': { color: 'green' } } */
    styles?: ATMFTemplateStyles | undefined;
    /** Your components instead of a tag, e.g. { img: Picture }. They receive its attributes, "style" and "children". */
    components?: Record<string, ComponentType<any>> | undefined;
    /** Called when a link is pressed. By default only addresses, e-mails and phones are opened. */
    onLink?: ((href: string) => void) | undefined;
    /** Shown until everything is loaded */
    fallback?: ReactNode | undefined;
}

/** HTML from a template or from a translation, shown with native components */
export function Template(props: TemplateProps & RefAttributes<any>): ReactElement | null;
