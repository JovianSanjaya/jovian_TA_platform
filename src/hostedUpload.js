import { upload } from '@vercel/blob/client';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

const canvasBlob = canvas => new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not render a slide')), 'image/png'));

export async function hostedUpload({ file, id, token, api, onProgress }) {
  const extension = file.name.split('.').pop().toLowerCase();
  if (file.size > 80 * 1024 * 1024) throw new Error('File exceeds 80 MB.');
  if (!['pdf', 'png'].includes(extension)) throw new Error('For the online version, export PowerPoint to PDF first. PDF and PNG files are supported.');
  const slides = [];
  const inFlight = new Set();
  const uploads = [];
  let uploaded = 0;
  const queueUpload = async (image, index, total) => {
    const name = `rooms/${id}/${crypto.randomUUID()}-${index + 1}.png`;
    const task = upload(name, image, { access: 'public', handleUploadUrl: '/api/upload', clientPayload: JSON.stringify({ id, token }), multipart: image.size > 10 * 1024 * 1024, contentType: 'image/png' })
      .then(blob => { slides[index] = blob.url; onProgress?.(`Uploaded ${++uploaded} / ${total} slides`); });
    task.catch(() => {});
    inFlight.add(task);
    task.finally(() => inFlight.delete(task)).catch(() => {});
    uploads.push(task);
    if (inFlight.size >= 3) await Promise.race(inFlight);
  };
  if (extension === 'png') await queueUpload(file, 0, 1);
  else {
    const loadingTask = getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    try {
      const pdf = await loadingTask.promise;
      if (pdf.numPages > 200) throw new Error('This PDF has more than 200 pages.');
      for (let number = 1; number <= pdf.numPages; number++) {
        onProgress?.(`Preparing slide ${number} / ${pdf.numPages}`);
        const page = await pdf.getPage(number);
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(2.4, 4096 / Math.max(base.width, base.height));
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
        await page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport }).promise;
        const image = await canvasBlob(canvas);
        page.cleanup();
        await queueUpload(image, number - 1, pdf.numPages);
      }
    } finally {
      await loadingTask.destroy();
    }
  }
  onProgress?.(`Finishing uploads ${uploaded} / ${uploads.length}`);
  await Promise.all(uploads);
  return api(`/api/roomSlides?id=${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-presenter-token': token }, body: JSON.stringify({ slides, title: file.name.replace(/\.[^.]+$/, '') }) });
}
