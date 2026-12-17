# LectureCast

A live slide viewer for classes. The presenter uploads a PDF, PPT, PPTX, or PNG file, shows a QR code, changes slides, and writes on them. A PNG becomes one slide. Students who scan the QR code see the same slide and annotations in real time. The presenter can add and delete blank papers, switch between them, and erase part of a handwritten mark. The download button exports the current slide with annotations, or the current blank paper, as a PNG. Students can use the fullscreen button to enlarge the slide or paper. Nearby slides are preloaded to reduce switching delay.

## Run

Requires Node.js 20+, `pdftoppm` (Poppler), and `soffice` (LibreOffice for PowerPoint files).

```bash
npm install
npm run build
npm start
```

Open `http://localhost:3000` on the presenter's computer and select **Start a live session**. The terminal prints a student address on your local network. Students must be on the same Wi-Fi network and able to reach that address. The QR code and copy button use that network address automatically. If the wrong network interface was selected, set `PUBLIC_BASE_URL`, for example:

```bash
PUBLIC_BASE_URL=http://192.168.1.20:3000 npm start
```

For development, run `npm run dev` for the API and `npx vite` for the frontend in another terminal, then use `http://localhost:5173`.

## Current scope

The app mirrors uploaded slides and pen annotations, rather than arbitrary desktop windows. Slides are rendered as high-resolution PNG images. Rooms and annotations are held in server memory, so restarting the server ends live sessions. Uploaded slide images remain in `uploads/`; delete that directory when they are no longer needed. For access outside the local network, host the app on a public server and set `PUBLIC_BASE_URL` to its HTTPS address.
