import { upload } from '@vercel/blob/client';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

const canvasBlob = canvas => new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not render a slide')), 'image/png'));

export async function hostedUpload({ file, id, token, api }) {
  const extension = file.name.split('.').pop().toLowerCase();
  if (file.size > 80 * 1024 * 1024) throw new Error('File exceeds 80 MB.');
  if (!['pdf', 'png'].includes(extension)) throw new Error('For the online version, export PowerPoint to PDF first. PDF and PNG files are supported.');
  const pages = [];
  if (extension === 'png') pages.push(file);
  else {
    const loadingTask = getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    try {
      const pdf = await loadingTask.promise;
      if (pdf.numPages > 200) throw new Error('This PDF has more than 200 pages.');
      for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number);
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(2.4, 4096 / Math.max(base.width, base.height));
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
        await page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport }).promise;
        pages.push(await canvasBlob(canvas));
        page.cleanup();
      }
    } finally {
      await loadingTask.destroy();
    }
  }
  const slides = [];
  for (let i = 0; i < pages.length; i++) {
    const name = `rooms/${id}/${crypto.randomUUID()}-${i + 1}.png`;
    const blob = await upload(name, pages[i], { access: 'public', handleUploadUrl: '/api/upload', clientPayload: JSON.stringify({ id, token }), multipart: true, contentType: 'image/png' });
    slides.push(blob.url);
  }
  return api(`/api/roomSlides?id=${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-presenter-token': token }, body: JSON.stringify({ slides, title: file.name.replace(/\.[^.]+$/, '') }) });
}
