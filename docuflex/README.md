# DocuFlex - All-in-One Client-Side PDF & Document Toolkit

High-performance, 100% private in-browser document processing using modern HTML5, CSS3, vanilla JavaScript, and industry-standard client-side libraries (`pdf-lib`, `pdf.js`, `jszip`, `mammoth`, `docx.js`).

**Every feature is fully functional and includes instant download capabilities with zero server dependencies.**

---

## 🚀 Quick Start
1. Ensure dependencies are installed from the root folder: `npm install`.
2. Start the server: `npm start` (or `npm run dev` for auto-reload).
3. Open `http://localhost:3000` in your browser (opening HTML files directly via `file://` will prevent login and API requests from working).

---

## 🛠️ Complete Feature Implementation

### 1. Compress PDF (`compress-pdf.html`)
- **Real client-side compression**: Structural dictionary optimization, object streams, and adaptive JPEG re-encoding for high and maximum compression.
- **Dynamic stats**: Shows original file size, compressed size, and percentage saved.
- **Download**: Instant download of `<filename>-compressed.pdf`.

### 2. Merge PDF (`merge-pdf.html`)
- **Multi-document merge**: Merges 2 or more PDF documents in the exact order selected or reordered by the user.
- **Download**: Downloads `merged-document.pdf`.

### 3. Split PDF (`split-pdf.html`)
- **Real PDF thumbnails**: Renders page canvas previews directly from uploaded document.
- **Three modes**:
  - **Split by range** (e.g. `1-3, 5`): Creates separate files per range.
  - **Extract selected pages**: Combines chosen pages into one PDF.
  - **Split every page**: Extracts each page into an individual PDF bundled into a ZIP package.
- **Download**: Download as individual PDFs or bundled `.zip`.

### 4. Convert Files (`convert.html`)
- **PDF to JPG**: Converts each PDF page into high-quality JPG image; downloads as image or ZIP.
- **JPG to PDF**: Converts one or more JPG images into PDF with A4, Letter, or Fit-to-Image dimensions and portrait/landscape orientation.
- **Word to PDF**: Reads `.docx` with `mammoth.js` and renders a clean, styled PDF document.
- **PDF to Word**: Reads PDF layout with `pdf.js` and creates an editable `.docx` document using `docx.js`.

### 5. Organize PDF (`organize-pdf.html`)
- **Real visual thumbnail grid**: High-resolution page thumbnails rendered on canvas.
- **Interactive manipulations**:
  - Drag-and-drop or arrow-button reordering.
  - Rotate Left (-90°) / Rotate Right (+90°).
  - Select all, delete selected pages, extract selected pages.
  - Full Undo history stack.
- **Download**: Downloads `<filename>-organized.pdf` with all reordered pages and applied rotations.

### 6. Edit PDF (`edit-pdf.html`)
- **Live Interactive Preview**: First page rendered as live document background with dynamic overlays.
- **Three editing tools**:
  - **Page Numbers**: Customizable position (corners, center, edges), starting number, font size, and format (`1, 2, 3`, `Page 1 of N`, `- 1 -`).
  - **Text Watermark**: Custom text, font size, hex color, opacity slider, position, and rotation angle (-90° to +90°).
  - **Image Watermark**: Upload watermark image (PNG/JPG), adjust size and opacity.
- **Download**: Saves changes across all pages and downloads `<filename>-edited.pdf`.

### 7. Extract Text (`extract-text.html`)
- **Full Text Extraction**: Extracts selectable text page-by-page.
- **Word & Character Counters**: Real-time counter updates.
- **Actions**: One-click **Copy Text** to clipboard and **Download TXT** as `<filename>-extracted.txt`.

### 8. Authentication (`auth.html`)
- **Account authentication**: Register accounts, log in, and reset passwords with 6-digit email verification via the Node.js + MongoDB backend.
- **Session management**: JWT authentication with role-based access control.
- **Navigation state**: Automatically updates navbar to show active user session and Logout button.

### 9. Dashboard (`dashboard.html`)
- **Activity history**: Automatically logs every document operation conducted across all tools.
- **Summary receipts**: Download operation summaries directly from the history table.
- **Search & filter**: Filter history by status (Success/Failed) and search by filename.
- **Profile settings**: Update profile name and password directly through the API.

### 10. Admin Console (`admin.html`)
- **User management**: Live user directory with active/suspended toggling and user deletion.
- **Activity log**: Live operational logs synced with history.
- **Interactive analytics**: Dynamic 7-day, 30-day, and 90-day volume metrics chart.

---

## 🔒 Security & Privacy
- Account profiles and processing history metadata are stored in MongoDB.
- Word ↔ PDF conversions are processed on the server using LibreOffice / `pdf2docx` and temporary files are deleted immediately after each request.
