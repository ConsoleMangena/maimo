// Reads a PDF in the browser with pdfjs-dist and rebuilds readable lines from
// the positioned text items, so clause headings survive extraction.
export async function pdfToText(file) {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages = [];

  for (let index = 1; index <= doc.numPages; index += 1) {
    const page = await doc.getPage(index);
    const content = await page.getTextContent();
    pages.push(itemsToLines(content.items));
  }

  return pages.join('\n');
}

/** Group text items into lines by their y position, then order by x. */
function itemsToLines(items = []) {
  const rows = new Map();

  for (const item of items) {
    if (!item.str) continue;
    const y = Math.round(item.transform?.[5] ?? 0);
    const x = item.transform?.[4] ?? 0;
    // Two nearby y values are the same visual line.
    const key = [...rows.keys()].find((existing) => Math.abs(existing - y) <= 2) ?? y;
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key).push({ x, text: item.str });
  }

  return [...rows.entries()]
    .sort((a, b) => b[0] - a[0]) // PDF y grows upwards
    .map(([, parts]) => parts.sort((a, b) => a.x - b.x).map((part) => part.text).join('').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}
