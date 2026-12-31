import { StyleSheet } from 'react-native'

// React Native 0.88 no longer has `absoluteFillObject`, but react-native-paper and the design
// system still spread it. Without it their dialogs, menus and ripples lose absolute positioning.
if (!('absoluteFillObject' in StyleSheet)) {
    Object.assign(StyleSheet, { absoluteFillObject: StyleSheet.absoluteFill })
}
