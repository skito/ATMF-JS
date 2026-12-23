import { useEffect } from 'react';
import { Button, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Template, useATMF } from 'atmf-js/react-native';

export default function App() {
    return (
        <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
            <Cultures />
            <Template name="header" styles={templateStyles} fallback="Loading..." />
            <Form />
            <Template name="page" styles={templateStyles} />
            <Clock />
        </ScrollView>
    );
}

// Changes the language of the whole app, including the templates
function Cultures() {
    const { culture, setCulture } = useATMF();

    return (
        <View style={styles.row}>
            <Button title="English (US)" disabled={culture == 'en-US'} onPress={() => setCulture('en-US')} />
            <Button title="Български" disabled={culture == 'bg-BG'} onPress={() => setCulture('bg-BG')} />
        </View>
    );
}

// The inputs, the text below them and the slogan in the header template use the same variables
function Form() {
    const { __, set, bind } = useATMF();
    const colors = ['red', 'blue', 'orange'];

    return (
        <View style={styles.box}>
            <Text>{__('@form.slogan')}</Text>
            <TextInput style={styles.input} {...bind('$slogan')} />

            <View style={styles.row}>
                <Text>{__('@form.steps')}: {__('$steps')}</Text>
                <Button title="-" onPress={() => set('$steps', steps => Math.max(steps - 1, 0))} />
                <Button title="+" onPress={() => set('$steps', steps => steps + 1)} />
            </View>

            <Text>{__('@form.color')}</Text>
            <View style={styles.row}>
                {colors.map(color => (
                    <Pressable key={color} role="radio" aria-checked={__('$color') == color} onPress={() => set('$color', color)}>
                        <Text style={[styles.option, __('$color') == color && styles.chosen]}>{__('@colors.' + color)}</Text>
                    </Pressable>
                ))}
            </View>

            <View style={styles.row}>
                <Text style={{ fontWeight: __('$isBold') ? 'bold' : 'normal', flexShrink: 1 }}>
                    {__('@page.theFox', __('$steps'), __('@colors.' + __('$color')))}
                </Text>
                <Switch {...bind('$isBold')} />
            </View>
        </View>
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

    return <Template style={styles.box} markup="This is the footer. The time now is exactly {$timeNow}" />;
}

const styles = StyleSheet.create({
    page: { padding: 20, paddingTop: 60, gap: 16 },
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
    box: { padding: 10, gap: 10, borderWidth: 1 },
    input: { padding: 8, borderWidth: 1, borderColor: 'gray' },
    option: { padding: 8, borderWidth: 1, borderColor: 'transparent' },
    chosen: { borderColor: 'black' }
});

// The templates have no CSS here, so their styles are by tag and by class
const templateStyles = StyleSheet.create({
    h1: { fontSize: 24 },
    td: { padding: 4 },
    ul: { marginVertical: 0 }
});
