const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const router = express.Router();

function findSoffice() {
  if (process.env.SOFFICE_PATH) return process.env.SOFFICE_PATH;
  const candidates = [
    'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
    'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe'
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return 'soffice';
}

function runLibreOffice(inputBuffer, inputExt, targetFormat, extraArgs = []) {
  return new Promise((resolve, reject) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'docuflex-'));
    const inputPath = path.join(tmpDir, `input.${inputExt}`);
    const outputPath = path.join(tmpDir, `input.${targetFormat}`);
    fs.writeFileSync(inputPath, inputBuffer);

    const args = ['--headless', ...extraArgs, '--convert-to', targetFormat, '--outdir', tmpDir, inputPath];
    execFile(findSoffice(), args, { timeout: 60000 }, (err) => {
      try {
        if (err) {
          if (err.code === 'ENOENT') {
            return reject(Object.assign(new Error('LibreOffice is not installed on the server.'), { status: 503 }));
          }
          return reject(err);
        }
        if (!fs.existsSync(outputPath)) {
          return reject(new Error('Converted file was not generated.'));
        }
        resolve(fs.readFileSync(outputPath));
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });
}

function createConvertHandler({ defaultExt, targetFormat, mime, extraArgs = [] }) {
  return [
    express.raw({ type: '*/*', limit: '50mb' }),
    async (req, res, next) => {
      try {
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          return res.status(400).json({ error: 'No file data received.' });
        }
        const rawName = String(req.headers['x-filename'] || `document.${defaultExt}`);
        const ext = path.extname(rawName).slice(1).toLowerCase().replace(/[^a-z0-9]/g, '') || defaultExt;
        const output = await runLibreOffice(req.body, ext, targetFormat, extraArgs);
        res.setHeader('Content-Type', mime);
        res.send(output);
      } catch (err) {
        next(err);
      }
    }
  ];
}

router.post(
  '/word-to-pdf',
  createConvertHandler({
    defaultExt: 'docx',
    targetFormat: 'pdf',
    mime: 'application/pdf'
  })
);

function runPdf2Docx(inputBuffer) {
  return new Promise((resolve, reject) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'docuflex-p2d-'));
    const inputPath = path.join(tmpDir, 'input.pdf');
    const outputPath = path.join(tmpDir, 'output.docx');
    fs.writeFileSync(inputPath, inputBuffer);

    const py = process.env.PYTHON_PATH || 'python';
    const script = 'import sys; from pdf2docx import Converter; cv=Converter(sys.argv[1]); cv.convert(sys.argv[2]); cv.close()';
    execFile(py, ['-c', script, inputPath, outputPath], { timeout: 60000 }, (err) => {
      try {
        if (err || !fs.existsSync(outputPath)) {
          return reject(err || new Error('pdf2docx did not generate output.'));
        }
        resolve(fs.readFileSync(outputPath));
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });
}

router.post(
  '/pdf-to-word',
  express.raw({ type: '*/*', limit: '50mb' }),
  async (req, res, next) => {
    try {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: 'No file data received.' });
      }
      let output;
      try {
        output = await runPdf2Docx(req.body);
      } catch {
        output = await runLibreOffice(req.body, 'pdf', 'docx', ['--infilter=writer_pdf_import']);
      }
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.send(output);
    } catch (err) {
      next(err);
    }
  }
);

module.exports = router;
