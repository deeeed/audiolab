/**
 * Internal utility function that returns the path a `file:` URI names, as Expo
 * and recording libraries return them: file:/x, file:///x or file://localhost/x,
 * with percent-encoded characters. Other paths stay as they are.
 */
export function cleanFilePath(path: string | undefined): string {
  if (!path) return '';
  const uri = /^file:(?:\/\/(?:localhost(?=\/))?)?(.*)$/is.exec(path);
  if (!uri) return path;
  // A '%' that does not start an escape stays as it is.
  const decoded = uri[1]!.replace(/(?:%[0-9a-f]{2})+/gi, (escapes) => {
    try {
      return decodeURIComponent(escapes);
    } catch {
      return escapes;
    }
  });
  return decoded.startsWith('/') ? decoded : `/${decoded}`;
}
