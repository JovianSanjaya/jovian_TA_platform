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
  let total = 1, uploaded = 0, phase = 'Preparing slides';
  const report = () => onProgress?.(`${phase} · ${uploaded} / ${total} uploaded`);
  const uploadSlide = async (image, index) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 90000);
      const name = `rooms/${id}/${crypto.randomUUID()}-${index + 1}.png`;
      try {
        return await upload(name, image, { access: 'public', handleUploadUrl: '/api/upload', clientPayload: JSON.stringify({ id, token }), multipart: image.size > 10 * 1024 * 1024, contentType: 'image/png', abortSignal: controller.signal });
      } catch (error) {
        if (/private store|cannot use public access/i.test(error.message)) throw new Error('The connected Blob store is Private. Connect a Public Blob store to this Vercel project.');
        if (attempt === 1) throw new Error(`Slide ${index + 1} upload failed: ${error.message}`);
      } finally {
        clearTimeout(timeout);
      }
    }
  };
  const queueUpload = async (image, index) => {
    const task = uploadSlide(image, index)
      .then(blob => { slides[index] = blob.url; uploaded++; report(); });
    task.catch(() => {});
    inFlight.add(task);
    task.finally(() => inFlight.delete(task)).catch(() => {});
    uploads.push(task);
    if (inFlight.size >= 3) { phase = 'Uploading slides'; report(); await Promise.race(inFlight); }
  };
  if (extension === 'png') await queueUpload(file, 0);
  else {
    const loadingTask = getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    try {
      const pdf = await loadingTask.promise;
      if (pdf.numPages > 200) throw new Error('This PDF has more than 200 pages.');
      total = pdf.numPages;
      for (let number = 1; number <= pdf.numPages; number++) {
        phase = `Rendering slide ${number} / ${total}`; report();
        const page = await pdf.getPage(number);
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(2.4, 4096 / Math.max(base.width, base.height));
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
        let image;
        try {
          await page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport }).promise;
          image = await canvasBlob(canvas);
        } finally {
          page.cleanup();
          canvas.width = 0; canvas.height = 0;
        }
        phase = `Prepared slide ${number} / ${total}`; report();
        await queueUpload(image, number - 1);
      }
    } finally {
      await loadingTask.destroy();
    }
  }
  phase = 'Finishing uploads'; report();
  await Promise.all(uploads);
  return api(`/api/roomSlides?id=${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-presenter-token': token }, body: JSON.stringify({ slides, title: file.name.replace(/\.[^.]+$/, '') }) });
}
