import React from 'react'

import Constants from 'expo-constants'
import { Linking, Platform, StyleSheet, View } from 'react-native'
import { Text } from 'react-native-paper'

import { useTheme } from '@siteed/design-system'

const audioStudioVersion = Constants.expoConfig?.extra?.AUDIO_STUDIO_VERSION as string | undefined
const buildCommit = Constants.expoConfig?.extra?.BUILD_COMMIT as string | undefined

const styles = StyleSheet.create({
    container: {
        alignItems: 'center',
        flexDirection: 'row',
        gap: 8,
        justifyContent: 'center',
        paddingVertical: 4,
    },
})

/** Shows which library version and commit the web build came from. */
export const WebBuildFooter = () => {
    const { colors, fonts } = useTheme()

    if (Platform.OS !== 'web') return null

    return (
        <View
            style={[styles.container, { backgroundColor: colors.background }]}
            testID="web-build-footer"
        >
            <Text style={[fonts.bodySmall, { color: colors.text }]}>
                @siteed/audio-studio {audioStudioVersion ?? 'unknown'}
            </Text>
            {buildCommit ? (
                <Text
                    accessibilityRole="link"
                    style={[fonts.bodySmall, { color: colors.primary }]}
                    onPress={() =>
                        Linking.openURL(`https://github.com/deeeed/audiolab/commit/${buildCommit}`)
                    }
                >
                    {buildCommit.slice(0, 8)}
                </Text>
            ) : null}
        </View>
    )
}
