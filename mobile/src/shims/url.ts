/** Remplaçant mobile de « url » (impression : pathToFileURL). */
export const pathToFileURL = (p: string): URL => new URL("file://" + encodeURI(p.replace(/\\/g, "/")));
export const fileURLToPath = (u: string | URL): string => decodeURI(new URL(String(u)).pathname);
const URLCtor = globalThis.URL;
export { URLCtor as URL };
export default { pathToFileURL, fileURLToPath, URL: URLCtor };
