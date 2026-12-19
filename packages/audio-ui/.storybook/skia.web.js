// Replaces Skia's own Skia.web.js, which reads global.CanvasKit when a story module is imported.
// That can be before CanvasKit has loaded, so this looks it up on each use instead. The loader in
// preview.tsx waits for CanvasKit before it renders a story.
import { JsiSkApi } from '@shopify/react-native-skia/lib/module/skia/web'

export const Skia = JsiSkApi(
    new Proxy({}, { get: (_target, key) => global.CanvasKit[key] })
)
