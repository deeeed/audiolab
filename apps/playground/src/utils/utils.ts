import * as FileSystem from 'expo-file-system/legacy'
import { Platform } from 'react-native'

export const isWeb = Platform.OS === 'web'
/**
 * Formats bytes into a human-readable format.
 *
 * @param bytes - The size in bytes.
 * @param decimals - The number of decimal places to include in the result.
 * @returns A formatted string representing the human-readable file size.
 */
export function formatBytes(bytes: number, decimals: number = 2): string {
    // Handle invalid inputs
    if (!bytes || isNaN(bytes) || bytes < 0) return '0 Bytes'

    if (bytes === 0) return '0 Bytes'

    const k = 1024
    const dm = decimals < 0 ? 0 : decimals
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB']

    try {
        const i = Math.floor(Math.log(bytes) / Math.log(k))
        
        // Check if i is within valid range
        if (i < 0 || i >= sizes.length) return '0 Bytes'
        
        return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i]
    } catch (_error) {
        return '0 Bytes'
    }
}

/**
 * Formats a duration in milliseconds to a string in the format mm:ss.
 *
 * @param {number} ms The duration in milliseconds to format.
 * @returns {string} The formatted time string in mm:ss format.
 */
export function formatDuration(ms: number): string {
    const totalSeconds = Math.floor(ms / 1000)
    const minutes = Math.floor(totalSeconds / 60)
    const seconds = totalSeconds % 60

    // Pad the minutes and seconds with leading zeros if needed
    const paddedMinutes = String(minutes).padStart(2, '0')
    const paddedSeconds = String(seconds).padStart(2, '0')

    return `${paddedMinutes}:${paddedSeconds}`
}

export const countRecordings = (count: number): string =>
    `${count} recording${count === 1 ? '' : 's'}`

const MAX_8BIT = 255
const MAX_16BIT = 32768
const MAX_24BIT = 8388608
export const normalizeValue = (
    value: number,
    amplitude: number,
    bitDepth: number
): number => {
    switch (bitDepth) {
        case 8:
            return (1 - value / MAX_8BIT) * amplitude
        case 16:
            return (1 - value / MAX_16BIT) * amplitude
        case 24:
            return (1 - value / MAX_24BIT) * amplitude
        default:
            throw new Error('Unsupported bit depth')
    }
}

export const fetchArrayBuffer = async (uri: string): Promise<ArrayBuffer> => {
    try {
        console.log(`Reading file from: ${uri}`)
        if (isWeb) {
            const response = await fetch(uri)
            const arrayBuffer = await response.arrayBuffer()
            return arrayBuffer
        } else {
            const fileUri = uri
            const fileInfo = await FileSystem.getInfoAsync(fileUri)

            if (!fileInfo.exists) {
                throw new Error(`File does not exist at ${fileUri}`)
            }

            const fileData = await FileSystem.readAsStringAsync(fileUri, {
                encoding: FileSystem.EncodingType.Base64,
            })

            const binaryString = atob(fileData)
            const len = binaryString.length
            const bytes = new Uint8Array(len)
            for (let i = 0; i < len; i++) {
                bytes[i] = binaryString.charCodeAt(i)
            }
            return bytes.buffer
        }
    } catch (error) {
        console.error(`Failed to read file from ${uri}:`, error)
        throw error
    }
}

/**
 * @returns true if the device is a mobile or tablet device, false otherwise.
 */
export const mobileTabletCheck = () => {
    // https://stackoverflow.com/questions/11381673/detecting-a-mobile-browser
    let check = false
    ;(function (a: string) {
        if (
            /(android|bb\d+|meego).+mobile|avantgo|bada\/|blackberry|blazer|compal|elaine|fennec|hiptop|iemobile|ip(hone|od)|iris|kindle|lge |maemo|midp|mmp|mobile.+firefox|netfront|opera m(ob|in)i|palm( os)?|phone|p(ixi|re)\/|plucker|pocket|psp|series(4|6)0|symbian|treo|up\.(browser|link)|vodafone|wap|windows ce|xda|xiino|android|ipad|playbook|silk/i.test(
                a
            ) ||
            /1207|6310|6590|3gso|4thp|50[1-6]i|770s|802s|a wa|abac|ac(er|oo|s-)|ai(ko|rn)|al(av|ca|co)|amoi|an(ex|ny|yw)|aptu|ar(ch|go)|as(te|us)|attw|au(di|-m|r |s )|avan|be(ck|ll|nq)|bi(lb|rd)|bl(ac|az)|br(e|v)w|bumb|bw-(n|u)|c55\/|capi|ccwa|cdm-|cell|chtm|cldc|cmd-|co(mp|nd)|craw|da(it|ll|ng)|dbte|dc-s|devi|dica|dmob|do(c|p)o|ds(12|-d)|el(49|ai)|em(l2|ul)|er(ic|k0)|esl8|ez([4-7]0|os|wa|ze)|fetc|fly(-|_)|g1 u|g560|gene|gf-5|g-mo|go(\.w|od)|gr(ad|un)|haie|hcit|hd-(m|p|t)|hei-|hi(pt|ta)|hp( i|ip)|hs-c|ht(c(-| |_|a|g|p|s|t)|tp)|hu(aw|tc)|i-(20|go|ma)|i230|iac( |-|\/)|ibro|idea|ig01|ikom|im1k|inno|ipaq|iris|ja(t|v)a|jbro|jemu|jigs|kddi|keji|kgt( |\/)|klon|kpt |kwc-|kyo(c|k)|le(no|xi)|lg( g|\/(k|l|u)|50|54|-[a-w])|libw|lynx|m1-w|m3ga|m50\/|ma(te|ui|xo)|mc(01|21|ca)|m-cr|me(rc|ri)|mi(o8|oa|ts)|mmef|mo(01|02|bi|de|do|t(-| |o|v)|zz)|mt(50|p1|v )|mwbp|mywa|n10[0-2]|n20[2-3]|n30(0|2)|n50(0|2|5)|n7(0(0|1)|10)|ne((c|m)-|on|tf|wf|wg|wt)|nok(6|i)|nzph|o2im|op(ti|wv)|oran|owg1|p800|pan(a|d|t)|pdxg|pg(13|-([1-8]|c))|phil|pire|pl(ay|uc)|pn-2|po(ck|rt|se)|prox|psio|pt-g|qa-a|qc(07|12|21|32|60|-[2-7]|i-)|qtek|r380|r600|raks|rim9|ro(ve|zo)|s55\/|sa(ge|ma|mm|ms|ny|va)|sc(01|h-|oo|p-)|sdk\/|se(c(-|0|1)|47|mc|nd|ri)|sgh-|shar|sie(-|m)|sk-0|sl(45|id)|sm(al|ar|b3|it|t5)|so(ft|ny)|sp(01|h-|v-|v )|sy(01|mb)|t2(18|50)|t6(00|10|18)|ta(gt|lk)|tcl-|tdg-|tel(i|m)|tim-|t-mo|to(pl|sh)|ts(70|m-|m3|m5)|tx-9|up(\.b|g1|si)|utst|v400|v750|veri|vi(rg|te)|vk(40|5[0-3]|-v)|vm40|voda|vulc|vx(52|53|60|61|70|80|81|83|85|98)|w3c(-| )|webc|whit|wi(g |nc|nw)|wmlb|wonu|x700|yas-|your|zeto|zte-/i.test(
                a.substr(0, 4)
            )
        )
            check = true
    })(
        navigator.userAgent ||
            navigator.vendor ||
            ('opera' in window && typeof window.opera === 'string'
                ? window.opera
                : '')
    )
    return check
}
