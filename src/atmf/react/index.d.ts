import type { AllHTMLAttributes, ComponentProps, ElementType, ReactElement, ReactNode, RefAttributes } from 'react';

/** Something that can be loaded: a namespace, e.g. '@page', or a template, e.g. '#template header' */
export type ATMFFile = `@${string}` | `#template ${string}`;

/** The forms of a text for different numbers, e.g. { one: '$0 file', other: '$0 files' }. "other" or "many" is always needed. */
export interface ATMFPluralForms {
    /** For 0, in every language. In Latvian it's also for 10, 11, 20... */
    zero?: string | undefined;
    one?: string | undefined;
    two?: string | undefined;
    few?: string | undefined;
    many?: string | undefined;
    other?: string | undefined;
}

/** The texts of one language file. A list has two forms: for many and for one. */
export type ATMFTranslations = Record<string, string | string[] | ATMFPluralForms>;

export interface ATMFSelector {
    /** A translation. The values replace $0, $1... It's null when the translation is missing, so ?? 'Default' works. */
    (name: `@${string}`, ...values: unknown[]): string;
    /** The value of a variable */
    <T = any>(name: `$${string}`): T;
    /** The output of an extension */
    <T = any>(name: `/${string}`, ...args: unknown[]): T;
}

/** Changes a variable: set('$count', 5) or set('$count', count => count + 1) */
export type ATMFSet = <T = any>(name: `$${string}`, value: T | ((current: T) => T)) => void;

export interface ATMFInputProps {
    name: string;
    value?: any;
    checked?: boolean;
    onChange: (eventOrValue: any, ...rest: any[]) => void;
}

export interface ATMFView {
    /** Reads variables, translations and extensions. The component is rendered again when they change. */
    __: ATMFSelector;
    /** Changes a variable. It's always the same function. */
    set: ATMFSet;
    /** Connects an input and a variable. Radio buttons and lists of checkboxes need the value of the option. */
    bind: (name: `$${string}`, option?: unknown) => ATMFInputProps;
    /** The current culture, e.g. 'en-US' */
    culture: string;
    /** Loads the translations in use and then changes the culture. It's always the same function. */
    setCulture: (culture: string) => Promise<void>;
    /** The instance which this component works with */
    ATMF: ATMFEngine;
}

export interface ATMFLoadingView extends ATMFView {
    /** Some of the files in useATMF(...files) are not loaded yet */
    loading: boolean;
}

export interface ATMFOptions {
    /** "en-US" by default */
    culture?: string | undefined;
    /** Used for the missing files and translations */
    fallbackCulture?: string | undefined;
    /** Loaded translations of the culture by namespace, e.g. { page: { title: 'Home' } } */
    translations?: Record<string, ATMFTranslations> | undefined;
    /** Loaded templates by name, e.g. { header: '<h1>{$title}</h1>' } */
    templates?: Record<string, string> | undefined;
    vars?: Record<string, any> | undefined;
    /** Files which are a part of the app */
    files?: ATMFFiles | undefined;
}

/** All files in a folder. This is what require.context() returns. */
export interface ATMFFolder {
    (path: string): any;
    keys(): string[];
}

export interface ATMFFiles {
    /** E.g. require.context('./culture', true, /\.json$/) */
    culture?: ATMFFolder | undefined;
    /** E.g. require.context('./templates', true, /\.html$/) */
    templates?: ATMFFolder | undefined;
}

export interface ATMFExtensionObject {
    Get(args: any[], sender: ATMFEngine): unknown;
    Set(args: any[], value: any, sender: ATMFEngine): unknown;
}

export type ATMFExtension = ATMFExtensionObject | ((args: any[], sender: ATMFEngine) => unknown);

export class ATMFEngine {
    /** The extensions are shared by all instances */
    static extensions: { Register(name: string, extension: ATMFExtension): void };

    constructor(options?: ATMFOptions);

    vars: Record<string, any>;
    /** Reads a variable, a translation or the output of an extension. In components use the one from useATMF(). */
    __: ATMFSelector;
    Set: ATMFSet;

    /** Finished HTML with escaped values */
    Rend(markup: string, vars?: Record<string, any>): string;

    GetCulture(): string;
    /** Loads the translations in use and then changes the culture. The last call wins. */
    SetCulture(culture: string): Promise<void>;
    /** The culture used for the missing files and translations */
    SetFallbackCulture(culture: string): void;
    SetCultureDiscoveryPath(path: string): void;

    SetTemplate(name: string, source: string): void;
    SetTemplateDiscoveryPath(path: string, extension?: string): void;

    /** Uses files which are a part of the app, instead of loading them from a server */
    SetFiles(files: ATMFFiles): void;

    GetExtension(name: string): ATMFExtensionObject | null;

    /** Loads files before they are needed. Files which failed are requested again. */
    Preload(...files: ATMFFile[]): Promise<void>;

    /** Replace it to load the translations from another place */
    DiscoverCulture(culture: string, namespace: string): unknown;
    /** Replace it to load the templates from another place */
    DiscoverTemplate(name: string): unknown;
}

/** The default instance. It's used by all components which are not inside ATMFProvider. */
export const ATMF: ATMFEngine;

/** Connects the component to ATMF */
export function useATMF(): ATMFView;
/** The same, but it also loads these files at once and "loading" tells when they are ready */
export function useATMF(...files: ATMFFile[]): ATMFLoadingView;

/** Gives the components inside it an instance of their own. Needed for server rendering and tests. */
export function ATMFProvider(props: ({ engine: ATMFEngine } | ATMFOptions) & { children?: ReactNode }): ReactElement;

type HTMLProps = Omit<AllHTMLAttributes<HTMLElement>, 'as' | 'children' | 'dangerouslySetInnerHTML' | 'label' | 'name'>;

type TemplateOwnProps = Pick<TemplateProps, 'name' | 'label' | 'markup' | 'vars' | 'fallback'>;

export interface TemplateProps extends HTMLProps {
    /** Name of the template, e.g. 'header' for /templates/header.html */
    name?: string | undefined;
    /** Only the part between {#label ...} and {#endlabel} */
    label?: string | undefined;
    /** Markup instead of a file, e.g. '{@page.terms $user.name}'. Give the values with "vars", never as a part of it. */
    markup?: string | undefined;
    /** Variables only for this template */
    vars?: Record<string, any> | undefined;
    /** The element around the template: "div" for a file and "span" for markup by default */
    as?: ElementType | undefined;
    /** Shown until everything is loaded */
    fallback?: ReactNode | undefined;
}

/** HTML from a template or from a translation */
export function Template<Element extends ElementType = 'div'>(props: TemplateOwnProps & { as?: Element | undefined } & RefAttributes<any>
    & Omit<TemplateProps, keyof TemplateOwnProps | 'as' | keyof ComponentProps<Element>>
    & Omit<ComponentProps<Element>, keyof TemplateOwnProps | 'as' | 'ref' | 'children' | 'dangerouslySetInnerHTML'>): ReactElement | null;

export interface TrustedHTML {
    readonly html: string;
}

/** Marks a value which is printed as HTML. Never use it with something typed by a visitor. */
export function trustedHTML(html: string): TrustedHTML;
