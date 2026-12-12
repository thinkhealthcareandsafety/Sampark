/* Sampark OCR worker: the stock Tesseract worker, plus one tweak — the English model
   ships as base64 text (eng.traineddata.txt) because some free hosts refuse .gz files. */
const nativeFetch = self.fetch.bind(self);
self.fetch = async (input, init) => {
  const url = String(input && input.url ? input.url : input);
  if (/eng\.traineddata\.gz$/.test(url)) {
    const res = await nativeFetch(url.replace(/eng\.traineddata\.gz$/, "eng.traineddata.txt"));
    if (!res.ok) return res;
    const bin = atob((await res.text()).trim());
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Response(bytes);
  }
  return nativeFetch(input, init);
};
importScripts("worker.min.js");
