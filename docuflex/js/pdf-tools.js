// pdf-tools.js - Complete client-side PDF and Document Processing Engine
// Powered by pdf-lib, pdf.js, JSZip, mammoth, and docx.js.
// Handles compression, merging, splitting, conversion, organizing, editing, and text extraction.

var pageType = document.body.dataset.page;
var currentDownload = null; // { blob, filename, items }
var organizePages = [];
var organizeHistory = [];
var organizeDragIndex = -1;
var watermarkImageUrl = '';
var activePdfJsDoc = null;

if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'assets/vendor/pdf.worker.min.js';
}

function getEl(id) {
    return document.getElementById(id);
}

function filesOf(zoneId) {
    return (window.selectedFiles && window.selectedFiles[zoneId]) || [];
}

function formatFileSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

function checkedValue(name) {
    var radio = document.querySelector('input[name="' + name + '"]:checked');
    return radio ? radio.value : '';
}

function triggerDownload(blob, filename) {
    if (!blob) {
        showToast('No file ready to download.', 'error');
        return;
    }
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename || 'document.pdf';
    document.body.appendChild(a);
    a.click();
    setTimeout(function() {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }, 1200);
    showToast('Download started: ' + filename, 'success');
}

function recordHistory(file, operation, status, downloadBlob, downloadName, errorMessage) {
    try {
        var fileName = file ? file.name : (downloadName || 'document.pdf');
        var fileSize = downloadBlob ? downloadBlob.size : (file && file.size ? file.size : 0);

        if (typeof getAuthToken === 'function' && getAuthToken() && typeof apiFetch === 'function') {
            apiFetch('/api/history', {
                method: 'POST',
                body: JSON.stringify({
                    file: fileName,
                    operation: operation,
                    status: status,
                    downloadName: downloadName || '',
                    fileSize: fileSize,
                    errorMessage: errorMessage || ''
                })
            }).catch(function(apiErr) {
                console.warn('Could not sync history to server:', apiErr);
            });
            return;
        }

        var history = JSON.parse(localStorage.getItem('docuflex_history') || '[]');
        var now = new Date();
        var recordId = Date.now() + '-' + Math.random().toString(36).substr(2, 5);
        var record = {
            id: recordId,
            file: fileName,
            operation: operation,
            date: now.toISOString().split('T')[0],
            time: now.toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit'
            }),
            status: status,
            downloadName: downloadName
        };
        history.unshift(record);
        if (history.length > 50) history.pop();
        localStorage.setItem('docuflex_history', JSON.stringify(history));

        window.__docuflex_blobs = window.__docuflex_blobs || {};
        if (downloadBlob) {
            window.__docuflex_blobs[recordId] = {
                blob: downloadBlob,
                filename: downloadName
            };
        }
    } catch (err) {
        console.warn('Could not record history:', err);
    }
}

function showProcessing(text) {
    var errBox = getEl('form-error');
    if (errBox) errBox.hidden = true;
    getEl('workspace').hidden = true;
    var proc = getEl('processing');
    if (proc) {
        proc.hidden = false;
        var heading = proc.querySelector('h3');
        if (heading && text) heading.textContent = text;
    }
}

function hideProcessing() {
    var proc = getEl('processing');
    if (proc) proc.hidden = true;
}

function showError(text) {
    hideProcessing();
    getEl('workspace').hidden = false;
    var errBox = getEl('form-error');
    if (errBox) {
        errBox.textContent = text;
        errBox.hidden = false;
    }
    showToast(text, 'error');
}

function showResult(title, htmlContent, blob, filename, items) {
    hideProcessing();
    currentDownload = {
        blob: blob,
        filename: filename,
        items: items || []
    };
    var body = getEl('result-body');
    if (body) {
        var itemsListHtml = '';
        if (items && items.length > 0) {
            itemsListHtml = '<ul class="out-list">' + items.map(function(it, idx) {
                return '<li><span><i class="bi bi-file-earmark-check"></i> ' + escapeHtml(it.name) + '</span>' +
                    '<a class="download-link" data-item-idx="' + idx + '"><i class="bi bi-download"></i> Download</a></li>';
            }).join('') + '</ul>';
        }
        body.innerHTML = '<i class="bi bi-check-circle-fill big-icon" aria-hidden="true"></i>' +
            '<h2>' + escapeHtml(title) + '</h2>' +
            htmlContent + itemsListHtml;

        // Attach individual download listeners
        if (items && items.length > 0) {
            body.querySelectorAll('.download-link').forEach(function(link) {
                link.addEventListener('click', function(e) {
                    e.preventDefault();
                    var idx = Number(link.dataset.itemIdx);
                    if (items[idx] && items[idx].blob) {
                        triggerDownload(items[idx].blob, items[idx].name);
                    }
                });
            });
        }
    }

    // Update download button text with filename
    var dlBtn = document.querySelector('[data-action="download"]');
    if (dlBtn && filename) {
        dlBtn.innerHTML = '<i class="bi bi-download"></i> Download ' + (items && items.length > 1 ? 'ZIP Archive' : filename);
    }

    getEl('result').hidden = false;
    if (typeof launchConfetti === 'function') launchConfetti();
    showToast(title, 'success');
}

function resetForm() {
    document.querySelectorAll('.upload-zone').forEach(function(zone) {
        if (typeof clearFiles === 'function') clearFiles(zone.id);
    });
    if (getEl('form-error')) getEl('form-error').hidden = true;
    if (getEl('result')) getEl('result').hidden = true;
    if (getEl('processing')) getEl('processing').hidden = true;
    if (getEl('workspace')) getEl('workspace').hidden = false;
    currentDownload = null;

    if (pageType === 'organize') resetOrganize();
    if (pageType === 'edit') resetEditSettings();
    if (pageType === 'split') resetSplit();
}

function parsePageRanges(text, maxPages) {
    var indices = [];
    var parts = text.split(',');
    for (var i = 0; i < parts.length; i++) {
        var clean = parts[i].trim();
        if (!clean) continue;
        if (clean.indexOf('-') !== -1) {
            var sides = clean.split('-').map(Number);
            var start = Math.max(1, sides[0]);
            var end = Math.min(maxPages, sides[1]);
            for (var p = start; p <= end; p++) {
                if (indices.indexOf(p - 1) === -1) indices.push(p - 1);
            }
        } else {
            var num = Number(clean);
            if (num >= 1 && num <= maxPages && indices.indexOf(num - 1) === -1) {
                indices.push(num - 1);
            }
        }
    }
    indices.sort(function(a, b) {
        return a - b;
    });
    return indices;
}

function isValidPageRange(text) {
    return /^\s*\d+(\s*-\s*\d+)?(\s*,\s*\d+(\s*-\s*\d+)?)*\s*$/.test(text);
}

function rangeHasBadOrder(text) {
    var parts = text.split(',');
    for (var i = 0; i < parts.length; i++) {
        var nums = parts[i].split('-');
        if (Number(nums[0]) < 1) return true;
        if (nums.length === 2 && Number(nums[0]) > Number(nums[1])) return true;
    }
    return false;
}

// ==========================================
// 1. COMPRESS PDF
// ==========================================
async function executePdfCompression(arrayBuffer, originalSize, level) {
    var pdfDoc = await PDFLib.PDFDocument.load(arrayBuffer, {
        ignoreEncryption: true
    });

    // 1. Strip redundant metadata and non-essential structures
    try {
        var catalog = pdfDoc.catalog;
        if (catalog && catalog.dict) {
            catalog.dict.delete(PDFLib.PDFName.of('Metadata'));
            catalog.dict.delete(PDFLib.PDFName.of('PieceInfo'));
        }
        var pages = pdfDoc.getPages();
        for (var i = 0; i < pages.length; i++) {
            if (pages[i].node) {
                pages[i].node.delete(PDFLib.PDFName.of('Thumb'));
                pages[i].node.delete(PDFLib.PDFName.of('PieceInfo'));
            }
        }
        pdfDoc.setTitle(pdfDoc.getTitle() || '');
        pdfDoc.setAuthor('');
        pdfDoc.setSubject('');
        pdfDoc.setKeywords([]);
        pdfDoc.setProducer('DocuFlex Compressor');
        pdfDoc.setCreator('DocuFlex');
    } catch (e) {}

    var optBytes = await pdfDoc.save({
        useObjectStreams: true,
        addDefaultPage: false
    });

    // If recommended mode and structural optimization achieved substantial compression (>= 15% reduction):
    if (level === 'recommended' && optBytes.length < originalSize * 0.85) {
        return new Blob([optBytes], {
            type: 'application/pdf'
        });
    }

    // 2. High-performance calibrated visual compression profiles
    var pdfjsDoc = await pdfjsLib.getDocument({
        data: arrayBuffer.slice(0)
    }).promise;

    var profiles = {
        recommended: {
            scale: 1.0,
            quality: 0.65,
            targetRatio: 0.80
        },
        high: {
            scale: 0.85,
            quality: 0.50,
            targetRatio: 0.60
        },
        maximum: {
            scale: 0.70,
            quality: 0.32,
            targetRatio: 0.40
        }
    };

    var profile = profiles[level] || profiles.recommended;
    var currentScale = profile.scale;
    var currentQuality = profile.quality;
    var bestBlob = null;

    for (var attempt = 0; attempt < 3; attempt++) {
        var newPdf = await PDFLib.PDFDocument.create();

        for (var p = 1; p <= pdfjsDoc.numPages; p++) {
            var page = await pdfjsDoc.getPage(p);
            var viewport = page.getViewport({
                scale: currentScale
            });
            var canvas = document.createElement('canvas');
            canvas.width = Math.round(viewport.width);
            canvas.height = Math.round(viewport.height);
            var ctx = canvas.getContext('2d');
            await page.render({
                canvasContext: ctx,
                viewport: viewport
            }).promise;

            var imgDataUrl = canvas.toDataURL('image/jpeg', currentQuality);
            var imgBytes = await (await fetch(imgDataUrl)).arrayBuffer();
            var embedded = await newPdf.embedJpg(imgBytes);

            var origViewport = page.getViewport({
                scale: 1.0
            });
            var newPage = newPdf.addPage([origViewport.width, origViewport.height]);
            newPage.drawImage(embedded, {
                x: 0,
                y: 0,
                width: origViewport.width,
                height: origViewport.height
            });
        }

        var newBytes = await newPdf.save({
            useObjectStreams: true
        });
        var candidateBlob = new Blob([newBytes], {
            type: 'application/pdf'
        });

        if (!bestBlob || candidateBlob.size < bestBlob.size) {
            bestBlob = candidateBlob;
        }

        // Success criteria: strictly smaller than original AND meets target ratio or subsequent attempt
        if (bestBlob.size < originalSize * profile.targetRatio || (bestBlob.size < originalSize && attempt >= 1)) {
            break;
        }

        // Downscale for next attempt
        currentScale = Math.max(0.45, currentScale - 0.15);
        currentQuality = Math.max(0.22, currentQuality - 0.12);
    }

    // Universal guarantee: Output must strictly be smaller than original file
    if (bestBlob && bestBlob.size >= originalSize) {
        var safePdf = await PDFLib.PDFDocument.create();
        for (var sp = 1; sp <= pdfjsDoc.numPages; sp++) {
            var sPage = await pdfjsDoc.getPage(sp);
            var sViewport = sPage.getViewport({
                scale: 0.52
            });
            var sCanvas = document.createElement('canvas');
            sCanvas.width = Math.round(sViewport.width);
            sCanvas.height = Math.round(sViewport.height);
            var sCtx = sCanvas.getContext('2d');
            await sPage.render({
                canvasContext: sCtx,
                viewport: sViewport
            }).promise;

            var sImgDataUrl = sCanvas.toDataURL('image/jpeg', 0.25);
            var sImgBytes = await (await fetch(sImgDataUrl)).arrayBuffer();
            var sEmbedded = await safePdf.embedJpg(sImgBytes);

            var sOrigViewport = sPage.getViewport({
                scale: 1.0
            });
            var sNewPage = safePdf.addPage([sOrigViewport.width, sOrigViewport.height]);
            sNewPage.drawImage(sEmbedded, {
                x: 0,
                y: 0,
                width: sOrigViewport.width,
                height: sOrigViewport.height
            });
        }
        var safeBytes = await safePdf.save({
            useObjectStreams: true
        });
        bestBlob = new Blob([safeBytes], {
            type: 'application/pdf'
        });
    }

    return bestBlob;
}

function setupCompress() {
    getEl('process-btn').addEventListener('click', async function() {
        var files = filesOf('main-zone');
        if (files.length === 0) {
            showError('Please choose a PDF file first.');
            return;
        }

        var file = files[0];
        var level = checkedValue('level') || 'recommended';
        showProcessing('Compressing PDF...');

        try {
            var arrayBuffer = await file.arrayBuffer();
            var originalSize = file.size;
            var baseName = file.name.replace(/\.[^/.]+$/, '');

            var compressedBlob = await executePdfCompression(arrayBuffer, originalSize, level);
            var newSize = compressedBlob ? compressedBlob.size : originalSize;

            if (newSize >= originalSize) {
                showError('The PDF is already maximally compressed and cannot be reduced further.');
                getEl('processing').hidden = true;
                getEl('workspace').hidden = false;
                return;
            }

            var savedPercent = Math.max(1, Math.round((1 - (newSize / originalSize)) * 100));
            var outFilename = baseName + '-compressed.pdf';

            var statHtml = '<div class="stat-row">' +
                '<div class="stat"><strong>' + formatFileSize(originalSize) + '</strong>Original size</div>' +
                '<div class="stat"><strong>' + formatFileSize(newSize) + '</strong>Compressed size</div>' +
                '<div class="stat"><strong>' + savedPercent + '%</strong>Size reduction</div>' +
                '</div><p class="muted">Document successfully compressed (' + (level.charAt(0).toUpperCase() + level.slice(1)) + ' mode).</p>';

            recordHistory(file, 'Compress PDF', 'Success', compressedBlob, outFilename);
            showResult('PDF Compressed Successfully', statHtml, compressedBlob, outFilename);
        } catch (err) {
            console.error(err);
            recordHistory(file, 'Compress PDF', 'Failed', null, '', err && err.message);
            showError('Failed to compress PDF: ' + (err.message || 'Unknown error'));
        }
    });
}

// ==========================================
// 2. MERGE PDF
// ==========================================
function setupMerge() {
    getEl('process-btn').addEventListener('click', async function() {
        var files = filesOf('main-zone');
        if (files.length < 2) {
            showError('Please add at least two PDF files to merge.');
            return;
        }

        showProcessing('Merging ' + files.length + ' PDF files...');

        try {
            var mergedPdf = await PDFLib.PDFDocument.create();
            var totalPages = 0;
            var fileSummaries = [];

            for (var i = 0; i < files.length; i++) {
                var bytes = await files[i].arrayBuffer();
                var pdf = await PDFLib.PDFDocument.load(bytes, {
                    ignoreEncryption: true
                });
                var count = pdf.getPageCount();
                totalPages += count;
                var copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
                copiedPages.forEach(function(page) {
                    mergedPdf.addPage(page);
                });
                fileSummaries.push('<li><span>' + (i + 1) + '. ' + escapeHtml(files[i].name) + '</span><span class="muted">' + count + ' page' + (count > 1 ? 's' : '') + '</span></li>');
            }

            var mergedBytes = await mergedPdf.save({
                useObjectStreams: true
            });
            var mergedBlob = new Blob([mergedBytes], {
                type: 'application/pdf'
            });
            var outFilename = 'merged-document.pdf';

            var html = '<div class="stat-row">' +
                '<div class="stat"><strong>' + files.length + '</strong>Documents combined</div>' +
                '<div class="stat"><strong>' + totalPages + '</strong>Total pages</div>' +
                '<div class="stat"><strong>' + formatFileSize(mergedBlob.size) + '</strong>Output size</div>' +
                '</div>' +
                '<p>Merged files order:</p><ul class="out-list">' + fileSummaries.join('') + '</ul>';

            recordHistory(files[0], 'Merge PDF', 'Success', mergedBlob, outFilename);
            showResult('PDFs Merged Successfully', html, mergedBlob, outFilename);
        } catch (err) {
            console.error(err);
            recordHistory(files[0], 'Merge PDF', 'Failed', null, '', err && err.message);
            showError('Failed to merge PDFs: ' + (err.message || 'Please check PDF integrity.'));
        }
    });
}

// ==========================================
// 3. SPLIT PDF
// ==========================================
var splitTotalPages = 0;

function resetSplit() {
    splitTotalPages = 0;
    var wrap = getEl('thumbs');
    if (wrap) wrap.innerHTML = '';
    if (getEl('thumbs-empty')) getEl('thumbs-empty').hidden = false;
}

async function renderSplitThumbs() {
    var wrap = getEl('thumbs');
    if (!wrap) return;
    wrap.innerHTML = '';
    var files = filesOf('main-zone');
    var hasFile = files.length > 0;
    getEl('thumbs-empty').hidden = hasFile;

    if (!hasFile) {
        splitTotalPages = 0;
        return;
    }

    try {
        var file = files[0];
        var arrayBuffer = await file.arrayBuffer();
        var pdfDoc = await pdfjsLib.getDocument({
            data: arrayBuffer
        }).promise;
        splitTotalPages = pdfDoc.numPages;

        var rangeInput = getEl('page-range');
        if (rangeInput && splitTotalPages > 0) {
            rangeInput.value = '1-' + Math.min(splitTotalPages, 3) + (splitTotalPages > 3 ? ', ' + splitTotalPages : '');
        }

        // Render page thumbnails (up to 20 for fast responsiveness)
        var countToRender = Math.min(splitTotalPages, 24);
        for (var n = 1; n <= countToRender; n++) {
            var card = document.createElement('div');
            card.className = 'thumb';

            var pageBox = document.createElement('div');
            pageBox.className = 'thumb-page';

            var page = await pdfDoc.getPage(n);
            var viewport = page.getViewport({
                scale: 0.22
            });
            var canvas = document.createElement('canvas');
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            await page.render({
                canvasContext: canvas.getContext('2d'),
                viewport: viewport
            }).promise;

            pageBox.appendChild(canvas);
            card.appendChild(pageBox);

            var label = document.createElement('small');
            label.textContent = 'Page ' + n;
            card.appendChild(label);
            wrap.appendChild(card);
        }

        if (splitTotalPages > 24) {
            var extra = document.createElement('div');
            extra.style.cssText = 'grid-column: 1/-1; text-align: center; color: var(--muted); font-size: 0.9rem; padding: 8px;';
            extra.textContent = '+ ' + (splitTotalPages - 24) + ' more pages in this document';
            wrap.appendChild(extra);
        }
    } catch (err) {
        console.warn('Could not render split thumbnails:', err);
    }
}

function setupSplit() {
    document.addEventListener('filechange', function(e) {
        if (e.detail === 'main-zone') renderSplitThumbs();
    });

    if (window.location.hash === '#extract') {
        var extractRadio = getEl('mode-extract');
        if (extractRadio) extractRadio.checked = true;
    }

    var modeInputs = document.querySelectorAll('input[name="mode"]');

    function updateRangeVisibility() {
        getEl('range-field').hidden = checkedValue('mode') === 'every';
    }
    modeInputs.forEach(function(r) {
        r.addEventListener('change', updateRangeVisibility);
    });
    updateRangeVisibility();

    getEl('process-btn').addEventListener('click', async function() {
        var files = filesOf('main-zone');
        var mode = checkedValue('mode');
        var range = (getEl('page-range').value || '').trim();

        if (files.length === 0) {
            showError('Please choose a PDF file first.');
            return;
        }
        if (mode !== 'every') {
            if (!isValidPageRange(range)) {
                showError('Enter pages like 1-3, 5, 8-10 (numbers, commas and dashes only).');
                return;
            }
            if (rangeHasBadOrder(range)) {
                showError('Each range must go from a lower page to a higher page, starting at 1.');
                return;
            }
        }

        var file = files[0];
        showProcessing('Splitting PDF document...');

        try {
            var bytes = await file.arrayBuffer();
            var srcPdf = await PDFLib.PDFDocument.load(bytes, {
                ignoreEncryption: true
            });
            var totalPages = srcPdf.getPageCount();
            var baseName = file.name.replace(/\.[^/.]+$/, '');

            if (mode === 'every') {
                var zip = new JSZip();
                var items = [];

                for (var i = 0; i < totalPages; i++) {
                    var singlePdf = await PDFLib.PDFDocument.create();
                    var copied = await singlePdf.copyPages(srcPdf, [i]);
                    singlePdf.addPage(copied[0]);
                    var singleBytes = await singlePdf.save();
                    var pName = baseName + '-page-' + (i + 1) + '.pdf';
                    var pBlob = new Blob([singleBytes], {
                        type: 'application/pdf'
                    });
                    zip.file(pName, singleBytes);
                    items.push({
                        name: pName,
                        blob: pBlob
                    });
                }

                var zipBlob = await zip.generateAsync({
                    type: 'blob'
                });
                var outFilename = baseName + '-all-pages.zip';
                var summaryHtml = '<p>Generated <strong>' + totalPages + ' separate pages</strong>. Download individual files below or get the full ZIP package.</p>';

                recordHistory(file, 'Split PDF', 'Success', zipBlob, outFilename);
                showResult('PDF Split Successfully', summaryHtml, zipBlob, outFilename, items);
            } else if (mode === 'extract') {
                var indices = parsePageRanges(range, totalPages);
                if (indices.length === 0) {
                    showError('Specified page range exceeds document pages (total: ' + totalPages + ').');
                    return;
                }

                var newPdf = await PDFLib.PDFDocument.create();
                var copiedPages = await newPdf.copyPages(srcPdf, indices);
                copiedPages.forEach(function(p) {
                    newPdf.addPage(p);
                });

                var newBytes = await newPdf.save();
                var blob = new Blob([newBytes], {
                    type: 'application/pdf'
                });
                var outFilename = baseName + '-extracted-pages.pdf';

                var summaryHtml = '<div class="stat-row">' +
                    '<div class="stat"><strong>' + indices.length + '</strong>Pages extracted</div>' +
                    '<div class="stat"><strong>' + formatFileSize(blob.size) + '</strong>Output size</div>' +
                    '</div><p class="muted">Pages included: ' + escapeHtml(range) + '</p>';

                recordHistory(file, 'Extract PDF Pages', 'Success', blob, outFilename);
                showResult('Pages Extracted Successfully', summaryHtml, blob, outFilename);
            } else {
                // Range split
                var parts = range.split(',').map(function(s) {
                    return s.trim();
                }).filter(Boolean);
                if (parts.length === 1) {
                    var indices = parsePageRanges(parts[0], totalPages);
                    var newPdf = await PDFLib.PDFDocument.create();
                    var copiedPages = await newPdf.copyPages(srcPdf, indices);
                    copiedPages.forEach(function(p) {
                        newPdf.addPage(p);
                    });

                    var newBytes = await newPdf.save();
                    var blob = new Blob([newBytes], {
                        type: 'application/pdf'
                    });
                    var outFilename = baseName + '-part-(' + parts[0].replace(/\s+/g, '') + ').pdf';

                    var summaryHtml = '<p>Created split file for pages <strong>' + escapeHtml(parts[0]) + '</strong>.</p>';
                    recordHistory(file, 'Split PDF', 'Success', blob, outFilename);
                    showResult('PDF Split Successfully', summaryHtml, blob, outFilename);
                } else {
                    var zip = new JSZip();
                    var items = [];

                    for (var pIdx = 0; pIdx < parts.length; pIdx++) {
                        var indices = parsePageRanges(parts[pIdx], totalPages);
                        if (indices.length === 0) continue;
                        var partPdf = await PDFLib.PDFDocument.create();
                        var copiedPages = await partPdf.copyPages(srcPdf, indices);
                        copiedPages.forEach(function(p) {
                            partPdf.addPage(p);
                        });

                        var partBytes = await partPdf.save();
                        var partName = baseName + '-part-' + (pIdx + 1) + ' (pages ' + parts[pIdx] + ').pdf';
                        var partBlob = new Blob([partBytes], {
                            type: 'application/pdf'
                        });
                        zip.file(partName, partBytes);
                        items.push({
                            name: partName,
                            blob: partBlob
                        });
                    }

                    var zipBlob = await zip.generateAsync({
                        type: 'blob'
                    });
                    var outFilename = baseName + '-parts.zip';
                    var summaryHtml = '<p>Created <strong>' + items.length + ' split range parts</strong>. Download all as a ZIP archive or pick individual files:</p>';

                    recordHistory(file, 'Split PDF', 'Success', zipBlob, outFilename);
                    showResult('PDF Split Successfully', summaryHtml, zipBlob, outFilename, items);
                }
            }
        } catch (err) {
            console.error(err);
            recordHistory(file, 'Split PDF', 'Failed', null, '', err && err.message);
            showError('Failed to split PDF: ' + (err.message || 'Check range settings.'));
        }
    });
}

// ==========================================
// 4. CONVERT (4 Operations)
// ==========================================
var convertOps = {
    'pdf-jpg': {
        kind: 'pdf',
        multiple: false,
        title: 'PDF to JPG',
        help: 'Each PDF page becomes a JPG image.',
        output: 'JPG images'
    },
    'jpg-pdf': {
        kind: 'jpg',
        multiple: true,
        title: 'JPG to PDF',
        help: 'Choose one or more JPG images. Each image becomes a page.',
        output: 'a PDF file'
    },
    'word-pdf': {
        kind: 'word',
        multiple: false,
        title: 'Word to PDF',
        help: 'Choose a DOCX document to turn into a clean PDF.',
        output: 'a PDF file'
    },
    'pdf-word': {
        kind: 'pdf',
        multiple: false,
        title: 'PDF to Word',
        help: 'Choose a PDF to turn into an editable DOCX document.',
        output: 'a DOCX file'
    }
};
var currentOp = 'pdf-jpg';

function applyConvertOp(op) {
    if (!convertOps[op]) return;
    currentOp = op;
    var config = convertOps[op];
    if (typeof setZoneKind === 'function') setZoneKind('main-zone', config.kind, config.multiple);
    getEl('op-title').textContent = config.title;
    getEl('op-help').textContent = config.help;
    getEl('process-btn').innerHTML = '<i class="bi bi-arrow-repeat"></i> Convert ' + config.title.split(' to ')[0] + ' to ' + config.title.split(' to ')[1];
    document.querySelectorAll('[data-for]').forEach(function(group) {
        group.hidden = group.dataset.for.split(' ').indexOf(op) === -1;
    });
    getEl('form-error').hidden = true;
}

async function convertWordDocumentToPdf(wordBytes) {
    var convResult = await mammoth.convertToHtml({
        arrayBuffer: wordBytes
    });
    var html = convResult.value || '<p>Empty document</p>';

    if (typeof window.html2canvas === 'function') {
        var container = document.createElement('div');
        container.style.position = 'fixed';
        container.style.left = '-9999px';
        container.style.top = '0';
        container.style.width = '794px';
        container.style.background = '#ffffff';
        container.style.zIndex = '-9999';
        document.body.appendChild(container);

        var style = document.createElement('style');
        style.textContent = `
      .w2p-page {
        width: 794px;
        min-height: 1123px;
        height: 1123px;
        padding: 56px 64px;
        box-sizing: border-box;
        background: #ffffff;
        color: #1e293b;
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
        font-size: 14px;
        line-height: 1.6;
        position: relative;
        overflow: hidden;
        display: flex;
        flex-direction: column;
      }
      .w2p-page h1 {
        font-size: 26px;
        font-weight: 700;
        color: #0f172a;
        margin: 0 0 16px 0;
        line-height: 1.3;
        border-bottom: 2px solid #e2e8f0;
        padding-bottom: 8px;
      }
      .w2p-page h2 {
        font-size: 20px;
        font-weight: 600;
        color: #1e293b;
        margin: 20px 0 12px 0;
        line-height: 1.35;
      }
      .w2p-page h3 {
        font-size: 16px;
        font-weight: 600;
        color: #334155;
        margin: 16px 0 8px 0;
      }
      .w2p-page p {
        margin: 0 0 12px 0;
        color: #334155;
      }
      .w2p-page strong, .w2p-page b {
        font-weight: 700;
        color: #0f172a;
      }
      .w2p-page em, .w2p-page i {
        font-style: italic;
      }
      .w2p-page u {
        text-decoration: underline;
      }
      .w2p-page s {
        text-decoration: line-through;
      }
      .w2p-page table {
        width: 100%;
        border-collapse: collapse;
        margin: 16px 0;
        font-size: 13px;
      }
      .w2p-page th, .w2p-page td {
        border: 1px solid #cbd5e1;
        padding: 8px 12px;
        text-align: left;
        vertical-align: top;
      }
      .w2p-page th {
        background: #f1f5f9;
        font-weight: 600;
        color: #1e293b;
      }
      .w2p-page tr:nth-child(even) td {
        background: #f8fafc;
      }
      .w2p-page img {
        max-width: 100%;
        max-height: 480px;
        height: auto;
        display: block;
        margin: 14px auto;
        border-radius: 4px;
        object-fit: contain;
      }
      .w2p-page ul, .w2p-page ol {
        margin: 0 0 14px 0;
        padding-left: 24px;
      }
      .w2p-page li {
        margin-bottom: 6px;
      }
      .w2p-page blockquote {
        border-left: 4px solid #25bfa0;
        padding-left: 14px;
        color: #64748b;
        margin: 12px 0;
        font-style: italic;
      }
    `;
        container.appendChild(style);

        var temp = document.createElement('div');
        temp.innerHTML = html;

        var children = Array.from(temp.children);
        if (children.length === 0) {
            var p = document.createElement('p');
            p.textContent = temp.textContent || 'Empty document';
            children = [p];
        }

        var pages = [];

        function createNewPage() {
            var page = document.createElement('div');
            page.className = 'w2p-page';
            container.appendChild(page);
            pages.push(page);
            return page;
        }

        var currentPage = createNewPage();

        for (var i = 0; i < children.length; i++) {
            var node = children[i].cloneNode(true);
            currentPage.appendChild(node);

            if (currentPage.scrollHeight > 1123 && currentPage.childNodes.length > 1) {
                currentPage.removeChild(node);
                currentPage = createNewPage();
                currentPage.appendChild(node);
            }
        }

        var pdfDoc = await PDFLib.PDFDocument.create();

        for (var pi = 0; pi < pages.length; pi++) {
            var pageDiv = pages[pi];
            var canvas = await html2canvas(pageDiv, {
                scale: 1.5,
                logging: false,
                useCORS: true,
                backgroundColor: '#ffffff'
            });

            var imgDataUrl = canvas.toDataURL('image/jpeg', 0.92);
            var imgBytes = await (await fetch(imgDataUrl)).arrayBuffer();
            var embedded = await pdfDoc.embedJpg(imgBytes);

            var pdfPage = pdfDoc.addPage([595.28, 841.89]);
            pdfPage.drawImage(embedded, {
                x: 0,
                y: 0,
                width: 595.28,
                height: 841.89
            });
        }

        if (container.parentNode) {
            container.parentNode.removeChild(container);
        }

        var pdfBytes = await pdfDoc.save();
        return new Blob([pdfBytes], {
            type: 'application/pdf'
        });
    }

    // Graceful fallback if html2canvas not available
    var newPdf = await PDFLib.PDFDocument.create();
    var fontRegular = await newPdf.embedFont(PDFLib.StandardFonts.Helvetica);
    var fontBold = await newPdf.embedFont(PDFLib.StandardFonts.HelveticaBold);

    var tempDiv = document.createElement('div');
    tempDiv.innerHTML = html;

    var pageWidth = 595.28;
    var pageHeight = 841.89;
    var margin = 48;
    var contentWidth = pageWidth - margin * 2;
    var curPage = newPdf.addPage([pageWidth, pageHeight]);
    var curY = pageHeight - margin;

    var blocks = tempDiv.querySelectorAll('h1, h2, h3, p, li, img');
    if (blocks.length === 0) blocks = [tempDiv];

    for (var b = 0; b < blocks.length; b++) {
        var blk = blocks[b];
        if (blk.tagName && blk.tagName.toLowerCase() === 'img' && blk.src && blk.src.startsWith('data:image/')) {
            try {
                var imgRes = await fetch(blk.src);
                var bBytes = await imgRes.arrayBuffer();
                var isPng = blk.src.indexOf('image/png') !== -1;
                var emb = isPng ? await newPdf.embedPng(bBytes) : await newPdf.embedJpg(bBytes);
                var iW = Math.min(contentWidth, emb.width);
                var iH = (iW / emb.width) * emb.height;
                if (curY - iH < margin) {
                    curPage = newPdf.addPage([pageWidth, pageHeight]);
                    curY = pageHeight - margin;
                }
                curPage.drawImage(emb, {
                    x: margin,
                    y: curY - iH,
                    width: iW,
                    height: iH
                });
                curY -= (iH + 12);
                continue;
            } catch (ie) {}
        }

        var tag = blk.tagName ? blk.tagName.toLowerCase() : 'p';
        var isH = tag === 'h1' || tag === 'h2' || tag === 'h3';
        var f = isH ? fontBold : fontRegular;
        var fs = tag === 'h1' ? 18 : (tag === 'h2' ? 15 : (tag === 'h3' ? 13 : 11));
        var lh = fs * 1.35;
        var txt = (blk.innerText || blk.textContent || '').trim();
        if (!txt) continue;

        var wrds = txt.split(/\s+/);
        var ln = '';
        for (var wi = 0; wi < wrds.length; wi++) {
            var tLine = ln ? ln + ' ' + wrds[wi] : wrds[wi];
            if (f.widthOfTextAtSize(tLine, fs) > contentWidth && ln) {
                if (curY - lh < margin) {
                    curPage = newPdf.addPage([pageWidth, pageHeight]);
                    curY = pageHeight - margin;
                }
                curPage.drawText(ln, {
                    x: margin,
                    y: curY,
                    size: fs,
                    font: f,
                    color: PDFLib.rgb(0.12, 0.12, 0.16)
                });
                curY -= lh;
                ln = wrds[wi];
            } else {
                ln = tLine;
            }
        }
        if (ln) {
            if (curY - lh < margin) {
                curPage = newPdf.addPage([pageWidth, pageHeight]);
                curY = pageHeight - margin;
            }
            curPage.drawText(ln, {
                x: margin,
                y: curY,
                size: fs,
                font: f,
                color: PDFLib.rgb(0.12, 0.12, 0.16)
            });
            curY -= lh;
        }
        curY -= 6;
    }

    var fbBytes = await newPdf.save();
    return new Blob([fbBytes], {
        type: 'application/pdf'
    });
}

async function convertPdfToWordDocument(pdfBytes) {
    var pdfDoc = await pdfjsLib.getDocument({
        data: pdfBytes
    }).promise;
    var docxParas = [];

    for (var pNo = 1; pNo <= pdfDoc.numPages; pNo++) {
        var page = await pdfDoc.getPage(pNo);
        var viewport = page.getViewport({
            scale: 1.0
        });
        var pageWidth = viewport.width;

        if (pNo > 1 && window.docx && window.docx.PageBreak) {
            docxParas.push(new docx.Paragraph({
                children: [new docx.PageBreak()]
            }));
        }

        var textContent = await page.getTextContent();
        var items = textContent.items || [];
        var styles = textContent.styles || {};

        var hasText = items.some(function(it) {
            return it.str && it.str.trim().length > 0;
        });

        // Extract embedded images from operator list
        var pageImages = [];
        try {
            var ops = await page.getOperatorList();
            for (var i = 0; i < ops.fnArray.length; i++) {
                var fn = ops.fnArray[i];
                if (fn === pdfjsLib.OPS.paintImageXObject || fn === pdfjsLib.OPS.paintInlineImageXObject || fn === pdfjsLib.OPS.paintJpegXObject) {
                    var imgName = ops.argsArray[i][0];
                    await new Promise(function(resolve) {
                        page.objs.get(imgName, function(imgObj) {
                            if (imgObj) {
                                try {
                                    var canvas = document.createElement('canvas');
                                    var w = imgObj.width || 100;
                                    var h = imgObj.height || 100;
                                    canvas.width = w;
                                    canvas.height = h;
                                    var ctx = canvas.getContext('2d');
                                    if (imgObj.bitmap) {
                                        ctx.drawImage(imgObj.bitmap, 0, 0);
                                    } else if (imgObj.data) {
                                        var imgData = ctx.createImageData(w, h);
                                        if (imgObj.data.length === w * h * 4) {
                                            imgData.data.set(imgObj.data);
                                        } else if (imgObj.data.length === w * h * 3) {
                                            for (var si = 0, di = 0; si < imgObj.data.length; si += 3, di += 4) {
                                                imgData.data[di] = imgObj.data[si];
                                                imgData.data[di + 1] = imgObj.data[si + 1];
                                                imgData.data[di + 2] = imgObj.data[si + 2];
                                                imgData.data[di + 3] = 255;
                                            }
                                        }
                                        ctx.putImageData(imgData, 0, 0);
                                    } else {
                                        ctx.drawImage(imgObj, 0, 0);
                                    }
                                    var pngDataUrl = canvas.toDataURL('image/png');
                                    var b64Data = pngDataUrl.split(',')[1];
                                    var imgBytes = Uint8Array.from(atob(b64Data), function(c) {
                                        return c.charCodeAt(0);
                                    });
                                    pageImages.push({
                                        bytes: imgBytes,
                                        width: w,
                                        height: h
                                    });
                                } catch (e) {}
                            }
                            resolve();
                        });
                    });
                }
            }
        } catch (err) {}

        // If scanned page without selectable text, render high-res image
        if (!hasText) {
            var rCanvas = document.createElement('canvas');
            var rVp = page.getViewport({
                scale: 1.5
            });
            rCanvas.width = rVp.width;
            rCanvas.height = rVp.height;
            var rCtx = rCanvas.getContext('2d');
            await page.render({
                canvasContext: rCtx,
                viewport: rVp
            }).promise;
            var rDataUrl = rCanvas.toDataURL('image/png');
            var rBytes = Uint8Array.from(atob(rDataUrl.split(',')[1]), function(c) {
                return c.charCodeAt(0);
            });
            var dispW = Math.min(500, rVp.width / 1.5);
            var dispH = (dispW / rCanvas.width) * rCanvas.height;

            docxParas.push(new docx.Paragraph({
                children: [
                    new docx.ImageRun({
                        data: rBytes,
                        transformation: {
                            width: dispW,
                            height: dispH
                        }
                    })
                ],
                alignment: docx.AlignmentType.CENTER,
                spacing: {
                    after: 200
                }
            }));
            continue;
        }

        // Group text items into lines with ±3px Y coordinate tolerance
        var lines = [];
        items.forEach(function(it) {
            if (!it.str || !it.str.trim()) return;
            var y = Math.round(it.transform[5]);
            var x = it.transform[4];
            var fontSize = Math.round(Math.hypot(it.transform[0], it.transform[1]));

            var fontStyle = styles[it.fontName] || {};
            var fontNameStr = (fontStyle.fontFamily || it.fontName || '').toLowerCase();
            var isBold = /bold|black|heavy|semibold/i.test(fontNameStr);
            var isItalic = /italic|oblique/i.test(fontNameStr);

            var line = lines.find(function(l) {
                return Math.abs(l.y - y) <= 3;
            });
            if (!line) {
                line = {
                    y: y,
                    items: []
                };
                lines.push(line);
            }
            line.items.push({
                str: it.str,
                x: x,
                fontSize: fontSize,
                isBold: isBold,
                isItalic: isItalic
            });
        });

        lines.sort(function(a, b) {
            return b.y - a.y;
        });

        lines.forEach(function(line) {
            line.items.sort(function(a, b) {
                return a.x - b.x;
            });

            var avgSize = line.items.reduce(function(s, it) {
                return s + it.fontSize;
            }, 0) / line.items.length;
            var hasBold = line.items.some(function(it) {
                return it.isBold;
            });

            var minX = line.items[0].x;
            var maxX = line.items[line.items.length - 1].x;
            var midX = (minX + maxX) / 2;

            var alignment = docx.AlignmentType.LEFT;
            if (Math.abs(midX - (pageWidth / 2)) < 40 && minX > 50) {
                alignment = docx.AlignmentType.CENTER;
            } else if (minX > pageWidth * 0.6) {
                alignment = docx.AlignmentType.RIGHT;
            }

            var heading = undefined;
            if (avgSize >= 18) {
                heading = docx.HeadingLevel.HEADING_1;
            } else if (avgSize >= 14 || (avgSize >= 12 && hasBold && line.items.length < 10)) {
                heading = docx.HeadingLevel.HEADING_2;
            }

            var runs = [];
            for (var ri = 0; ri < line.items.length; ri++) {
                var it = line.items[ri];
                var text = (ri > 0 ? ' ' : '') + it.str.trim();
                runs.push(new docx.TextRun({
                    text: text,
                    size: Math.max(16, (it.fontSize || 11) * 2),
                    bold: it.isBold || (heading !== undefined),
                    italics: it.isItalic
                }));
            }

            if (runs.length > 0) {
                docxParas.push(new docx.Paragraph({
                    children: runs,
                    heading: heading,
                    alignment: alignment,
                    spacing: {
                        after: heading ? 180 : 80
                    }
                }));
            }
        });

        // Embed all extracted images from the page
        pageImages.forEach(function(img) {
            var dispW = Math.min(480, img.width);
            var dispH = (dispW / img.width) * img.height;
            docxParas.push(new docx.Paragraph({
                children: [
                    new docx.ImageRun({
                        data: img.bytes,
                        transformation: {
                            width: dispW,
                            height: dispH
                        }
                    })
                ],
                alignment: docx.AlignmentType.CENTER,
                spacing: {
                    before: 140,
                    after: 140
                }
            }));
        });
    }

    var doc = new docx.Document({
        sections: [{
            properties: {},
            children: docxParas
        }]
    });

    return await docx.Packer.toBlob(doc);
}

function setupConvert() {
    document.addEventListener('tabchange', function(e) {
        applyConvertOp(e.detail);
    });
    applyConvertOp(window.location.hash.replace('#', '') || 'pdf-jpg');

    getEl('process-btn').addEventListener('click', async function() {
        var files = filesOf('main-zone');
        var config = convertOps[currentOp];

        if (files.length === 0) {
            showError('Please choose ' + (config.multiple ? 'at least one ' : 'a ') + fileKinds[config.kind].name + ' file first.');
            return;
        }

        showProcessing('Converting document...');

        try {
            if (currentOp === 'pdf-jpg') {
                var file = files[0];
                var baseName = file.name.replace(/\.[^/.]+$/, '');
                var arrayBuffer = await file.arrayBuffer();

                var dpiSel = (getEl('img-dpi') && getEl('img-dpi').value) || '';
                var scale = dpiSel.indexOf('300') !== -1 ? (300 / 72) : (150 / 72);

                var qualSel = (getEl('jpg-quality') && getEl('jpg-quality').value) || '';
                var quality = qualSel.indexOf('Medium') !== -1 ? 0.75 : (qualSel.indexOf('Low') !== -1 ? 0.5 : 0.9);

                var pdfDoc = await pdfjsLib.getDocument({
                    data: arrayBuffer
                }).promise;
                var images = [];
                var zip = new JSZip();

                for (var i = 1; i <= pdfDoc.numPages; i++) {
                    var page = await pdfDoc.getPage(i);
                    var viewport = page.getViewport({
                        scale: scale
                    });
                    var canvas = document.createElement('canvas');
                    canvas.width = Math.ceil(viewport.width);
                    canvas.height = Math.ceil(viewport.height);
                    var ctx = canvas.getContext('2d');
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    await page.render({
                        canvasContext: ctx,
                        viewport: viewport
                    }).promise;

                    var blob = await new Promise(function(resolve) {
                        canvas.toBlob(resolve, 'image/jpeg', quality);
                    });
                    var imgName = baseName + '-page-' + i + '.jpg';
                    images.push({
                        name: imgName,
                        blob: blob
                    });
                    zip.file(imgName, blob);
                }

                if (images.length === 1) {
                    recordHistory(file, config.title, 'Success', images[0].blob, images[0].name);
                    showResult('PDF Converted to JPG', '<p>Single page converted with crisp resolution.</p>', images[0].blob, images[0].name);
                } else {
                    var zipBlob = await zip.generateAsync({
                        type: 'blob'
                    });
                    var zipName = baseName + '-jpg-images.zip';
                    recordHistory(file, config.title, 'Success', zipBlob, zipName);
                    showResult('PDF Converted to JPG Images',
                        '<p>Converted <strong>' + images.length + ' pages</strong> into JPG images. Download ZIP archive or individual images:</p>',
                        zipBlob, zipName, images);
                }
            } else if (currentOp === 'jpg-pdf') {
                var pdfDoc = await PDFLib.PDFDocument.create();
                var pageSizeVal = (getEl('page-size') && getEl('page-size').value) || 'A4';
                var orientVal = (getEl('page-orient') && getEl('page-orient').value) || 'Portrait';

                var standardSizes = {
                    'A4': [595.28, 841.89],
                    'Letter': [612.0, 792.0]
                };

                for (var fIdx = 0; fIdx < files.length; fIdx++) {
                    var f = files[fIdx];
                    var fBytes = await f.arrayBuffer();
                    var embeddedImg = await pdfDoc.embedJpg(fBytes);

                    var imgW = embeddedImg.width;
                    var imgH = embeddedImg.height;

                    if (pageSizeVal === 'Fit to image') {
                        var page = pdfDoc.addPage([imgW, imgH]);
                        page.drawImage(embeddedImg, {
                            x: 0,
                            y: 0,
                            width: imgW,
                            height: imgH
                        });
                    } else {
                        var baseDims = standardSizes[pageSizeVal] || standardSizes['A4'];
                        var pW = orientVal === 'Landscape' ? baseDims[1] : baseDims[0];
                        var pH = orientVal === 'Landscape' ? baseDims[0] : baseDims[1];

                        var margin = 20;
                        var maxW = pW - margin * 2;
                        var maxH = pH - margin * 2;
                        var fitScale = Math.min(maxW / imgW, maxH / imgH, 1.0);
                        var drawW = imgW * fitScale;
                        var drawH = imgH * fitScale;
                        var posX = margin + (maxW - drawW) / 2;
                        var posY = margin + (maxH - drawH) / 2;

                        var page = pdfDoc.addPage([pW, pH]);
                        page.drawImage(embeddedImg, {
                            x: posX,
                            y: posY,
                            width: drawW,
                            height: drawH
                        });
                    }
                }

                var pdfBytes = await pdfDoc.save();
                var pdfBlob = new Blob([pdfBytes], {
                    type: 'application/pdf'
                });
                var outPdfName = files[0].name.replace(/\.[^/.]+$/, '') + '-converted.pdf';

                recordHistory(files[0], config.title, 'Success', pdfBlob, outPdfName);
                showResult('Images Converted to PDF',
                    '<div class="stat-row">' +
                    '<div class="stat"><strong>' + files.length + '</strong>Images converted</div>' +
                    '<div class="stat"><strong>' + formatFileSize(pdfBlob.size) + '</strong>PDF size</div>' +
                    '</div>', pdfBlob, outPdfName);
            } else if (currentOp === 'word-pdf') {
                var wordFile = files[0];
                var pdfBlob;
                try {
                    var apiBase = (typeof getApiBase === 'function') ? getApiBase() : '';
                    var convRes = await fetch(apiBase + '/api/convert/word-to-pdf', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/octet-stream',
                            'X-Filename': wordFile.name
                        },
                        body: wordFile
                    });
                    if (!convRes.ok) throw new Error('Server conversion unavailable');
                    pdfBlob = await convRes.blob();
                } catch (serverErr) {
                    var wordBytes = await wordFile.arrayBuffer();
                    pdfBlob = await convertWordDocumentToPdf(wordBytes);
                }
                var outName = wordFile.name.replace(/\.[^/.]+$/, '') + '.pdf';

                recordHistory(wordFile, 'Word to PDF', 'Success', pdfBlob, outName);
                showResult('Word Document Converted to PDF', '<p>Converted to formatted PDF document with original styles and images intact.</p>', pdfBlob, outName);
            } else if (currentOp === 'pdf-word') {
                var pdfFile = files[0];
                var docxBlob;
                try {
                    var apiBase2 = (typeof getApiBase === 'function') ? getApiBase() : '';
                    var convRes2 = await fetch(apiBase2 + '/api/convert/pdf-to-word', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/octet-stream',
                            'X-Filename': pdfFile.name
                        },
                        body: pdfFile
                    });
                    if (!convRes2.ok) throw new Error('Server conversion unavailable');
                    docxBlob = await convRes2.blob();
                } catch (serverErr2) {
                    var pdfBytes = await pdfFile.arrayBuffer();
                    docxBlob = await convertPdfToWordDocument(pdfBytes);
                }
                var outDocxName = pdfFile.name.replace(/\.[^/.]+$/, '') + '.docx';

                recordHistory(pdfFile, 'PDF to Word', 'Success', docxBlob, outDocxName);
                showResult('PDF Converted to Word (DOCX)', '<p>Created editable Word DOCX document with text formatting and images preserved.</p>', docxBlob, outDocxName);
            }
        } catch (err) {
            console.error(err);
            recordHistory(files[0], config.title, 'Failed', null, '', err && err.message);
            showError('Conversion failed: ' + (err.message || 'Please check file format.'));
        }
    });
}

// ==========================================
// 5. ORGANIZE PDF
// ==========================================
function saveOrganizeHistory() {
    organizeHistory.push(JSON.stringify(organizePages));
}

function selectedOrganizePages() {
    return organizePages.filter(function(p) {
        return p.selected;
    });
}

function resetOrganize() {
    organizePages = [];
    organizeHistory = [];
    renderOrganizePages();
}

async function loadRealOrganizePages() {
    var files = filesOf('main-zone');
    var hasFile = files.length > 0;
    getEl('organize-empty').hidden = hasFile;
    getEl('organize-tools').hidden = !hasFile;
    if (!hasFile) {
        organizePages = [];
        renderOrganizePages();
        return;
    }

    showProcessing('Generating page thumbnails...');
    try {
        var file = files[0];
        var arrayBuffer = await file.arrayBuffer();
        var pdfDoc = await pdfjsLib.getDocument({
            data: arrayBuffer
        }).promise;
        organizePages = [];
        organizeHistory = [];

        for (var i = 1; i <= pdfDoc.numPages; i++) {
            var page = await pdfDoc.getPage(i);
            var viewport = page.getViewport({
                scale: 0.22
            });
            var canvas = document.createElement('canvas');
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            await page.render({
                canvasContext: canvas.getContext('2d'),
                viewport: viewport
            }).promise;

            organizePages.push({
                label: i,
                originalIndex: i - 1,
                rotation: 0,
                selected: false,
                extract: false,
                dataUrl: canvas.toDataURL()
            });
        }

        hideProcessing();
        getEl('workspace').hidden = false;
        renderOrganizePages();
    } catch (err) {
        console.error(err);
        showError('Could not load PDF pages for organization.');
    }
}

function renderOrganizePages() {
    var grid = getEl('pages-grid');
    if (!grid) return;
    grid.innerHTML = '';
    var hasFile = filesOf('main-zone').length > 0;
    getEl('organize-empty').hidden = hasFile;
    getEl('organize-tools').hidden = !hasFile;
    if (!hasFile) return;

    organizePages.forEach(function(page, index) {
        var card = document.createElement('div');
        card.className = 'thumb' + (page.selected ? ' selected' : '') + (page.extract ? ' marked' : '');
        card.draggable = true;
        card.tabIndex = 0;
        card.setAttribute('aria-label', 'Page ' + page.label + (page.selected ? ', selected' : ''));

        var pageWrap = document.createElement('div');
        pageWrap.className = 'thumb-page';
        pageWrap.style.transform = 'rotate(' + page.rotation + 'deg)';

        if (page.dataUrl) {
            var img = document.createElement('img');
            img.src = page.dataUrl;
            img.style.cssText = 'max-width:100%;max-height:94px;object-fit:contain;display:block;margin:auto;border-radius:4px;';
            pageWrap.appendChild(img);
        } else {
            pageWrap.textContent = page.label;
        }

        card.appendChild(pageWrap);

        var small = document.createElement('small');
        small.textContent = 'Page ' + (index + 1) + (page.extract ? ' (extract)' : '');
        card.appendChild(small);

        var move = document.createElement('div');
        move.className = 'thumb-move';
        move.appendChild(makeIconButton('bi-arrow-left', 'Move page earlier', function(e) {
            e.stopPropagation();
            moveOrganizePage(index, -1);
        }));
        move.appendChild(makeIconButton('bi-arrow-right', 'Move page later', function(e) {
            e.stopPropagation();
            moveOrganizePage(index, 1);
        }));
        card.appendChild(move);

        card.addEventListener('click', function() {
            page.selected = !page.selected;
            renderOrganizePages();
        });

        card.addEventListener('dragstart', function() {
            organizeDragIndex = index;
            card.classList.add('dragging');
        });
        card.addEventListener('dragover', function(e) {
            e.preventDefault();
        });
        card.addEventListener('drop', function(e) {
            e.preventDefault();
            if (organizeDragIndex === -1 || organizeDragIndex === index) return;
            saveOrganizeHistory();
            var moved = organizePages.splice(organizeDragIndex, 1)[0];
            organizePages.splice(index, 0, moved);
            organizeDragIndex = -1;
            renderOrganizePages();
        });
        card.addEventListener('dragend', function() {
            organizeDragIndex = -1;
            renderOrganizePages();
        });

        grid.appendChild(card);
    });

    getEl('page-count').textContent = organizePages.length + ' pages, ' + selectedOrganizePages().length + ' selected';
}

function moveOrganizePage(index, direction) {
    var target = index + direction;
    if (target < 0 || target >= organizePages.length) return;
    saveOrganizeHistory();
    var temp = organizePages[index];
    organizePages[index] = organizePages[target];
    organizePages[target] = temp;
    renderOrganizePages();
}

function setupOrganize() {
    document.addEventListener('filechange', function(e) {
        if (e.detail === 'main-zone') loadRealOrganizePages();
    });

    function rotate(degrees) {
        saveOrganizeHistory();
        var targets = selectedOrganizePages().length > 0 ? selectedOrganizePages() : organizePages;
        targets.forEach(function(p) {
            p.rotation = (p.rotation + degrees + 360) % 360;
        });
        renderOrganizePages();
    }

    getEl('rotate-left').addEventListener('click', function() {
        rotate(-90);
    });
    getEl('rotate-right').addEventListener('click', function() {
        rotate(90);
    });

    getEl('select-all').addEventListener('click', function() {
        var all = selectedOrganizePages().length !== organizePages.length;
        organizePages.forEach(function(p) {
            p.selected = all;
        });
        renderOrganizePages();
    });

    getEl('delete-pages').addEventListener('click', function() {
        if (selectedOrganizePages().length === 0) {
            showToast('Select at least one page first.', 'error');
            return;
        }
        if (selectedOrganizePages().length === organizePages.length) {
            showToast('You cannot delete every page.', 'error');
            return;
        }
        saveOrganizeHistory();
        organizePages = organizePages.filter(function(p) {
            return !p.selected;
        });
        renderOrganizePages();
        showToast('Selected pages removed.', 'info');
    });

    getEl('undo').addEventListener('click', function() {
        if (organizeHistory.length === 0) {
            showToast('Nothing to undo.', 'info');
            return;
        }
        organizePages = JSON.parse(organizeHistory.pop());
        renderOrganizePages();
    });

    getEl('reset-pages').addEventListener('click', loadRealOrganizePages);

    getEl('process-btn').addEventListener('click', async function() {
        var files = filesOf('main-zone');
        if (files.length === 0) {
            showError('Please choose a PDF file first.');
            return;
        }
        if (organizePages.length === 0) {
            showError('No pages to save.');
            return;
        }

        var file = files[0];
        showProcessing('Saving organized PDF...');

        try {
            var origBytes = await file.arrayBuffer();
            var srcPdf = await PDFLib.PDFDocument.load(origBytes, {
                ignoreEncryption: true
            });
            var newPdf = await PDFLib.PDFDocument.create();

            var pagesToInclude = organizePages.some(function(p) {
                    return p.extract;
                }) ?
                organizePages.filter(function(p) {
                    return p.extract;
                }) :
                organizePages;

            for (var i = 0; i < pagesToInclude.length; i++) {
                var pInfo = pagesToInclude[i];
                var [copiedPage] = await newPdf.copyPages(srcPdf, [pInfo.originalIndex]);
                var currentAngle = copiedPage.getRotation().angle;
                copiedPage.setRotation(PDFLib.degrees((currentAngle + pInfo.rotation + 360) % 360));
                newPdf.addPage(copiedPage);
            }

            var outBytes = await newPdf.save();
            var outBlob = new Blob([outBytes], {
                type: 'application/pdf'
            });
            var outName = file.name.replace(/\.[^/.]+$/, '') + '-organized.pdf';

            var summaryHtml = '<div class="stat-row">' +
                '<div class="stat"><strong>' + pagesToInclude.length + '</strong>Total pages</div>' +
                '<div class="stat"><strong>' + formatFileSize(outBlob.size) + '</strong>File size</div>' +
                '</div><p>Pages successfully reordered, rotated and saved.</p>';

            recordHistory(file, 'Organize PDF', 'Success', outBlob, outName);
            showResult('PDF Organized Successfully', summaryHtml, outBlob, outName);
        } catch (err) {
            console.error(err);
            recordHistory(file, 'Organize PDF', 'Failed', null, '', err && err.message);
            showError('Failed to save organized PDF: ' + (err.message || 'Unknown error'));
        }
    });
}

// ==========================================
// 6. EDIT PDF (Numbers, Text Watermark, Image Watermark)
// ==========================================
function formatPageNumber(number, format) {
    if (format === 'page-of') return 'Page ' + number + ' of 8';
    if (format === 'dash') return '- ' + number + ' -';
    return String(number);
}

function updateEditPreview() {
    var numbers = getEl('overlay-number');
    var text = getEl('overlay-text');
    var image = getEl('overlay-image');
    if (!numbers || !text || !image) return;

    numbers.className = 'overlay pos-' + getEl('num-position').value;
    numbers.innerHTML = '<span style="font-size:' + getEl('num-size').value + 'px;align-self:inherit;font-weight:600"></span>';
    numbers.firstChild.textContent = formatPageNumber(Number(getEl('num-start').value) || 1, getEl('num-format').value);

    text.className = 'overlay pos-' + getEl('text-position').value;
    text.innerHTML = '<span></span>';
    text.firstChild.textContent = getEl('text-value').value;
    text.firstChild.style.cssText = 'font-size:' + getEl('text-size').value + 'px;font-weight:800;color:' + getEl('text-color').value +
        ';opacity:' + (getEl('text-opacity').value / 100) + ';transform:rotate(' + getEl('text-rotation').value + 'deg);white-space:nowrap';

    image.className = 'overlay pos-' + getEl('image-position').value;
    image.innerHTML = watermarkImageUrl ?
        '<img alt="Watermark preview" src="' + watermarkImageUrl + '" style="width:' + getEl('image-size').value + '%;opacity:' + (getEl('image-opacity').value / 100) + '">' :
        '';

    var activeTabEl = document.querySelector('.tab-btn.active');
    var activeTab = activeTabEl ? activeTabEl.dataset.tab : 'numbers';
    numbers.hidden = activeTab !== 'numbers';
    text.hidden = activeTab !== 'text';
    image.hidden = activeTab !== 'image';
}

async function renderEditDocBackground() {
    var previewBox = document.querySelector('.doc-preview');
    if (!previewBox) return;

    var oldCanvas = previewBox.querySelector('canvas.preview-bg');
    if (oldCanvas) oldCanvas.remove();

    var files = filesOf('main-zone');
    if (files.length === 0) return;

    try {
        var file = files[0];
        var bytes = await file.arrayBuffer();
        var pdfDoc = await pdfjsLib.getDocument({
            data: bytes
        }).promise;
        var page = await pdfDoc.getPage(1);
        var viewport = page.getViewport({
            scale: 0.6
        });

        var canvas = document.createElement('canvas');
        canvas.className = 'preview-bg';
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({
            canvasContext: canvas.getContext('2d'),
            viewport: viewport
        }).promise;

        previewBox.insertBefore(canvas, previewBox.firstChild);
    } catch (err) {
        console.warn('Could not render preview background:', err);
    }
}

function resetEditSettings() {
    document.querySelectorAll('.settings-form').forEach(function(f) {
        f.reset();
    });
    watermarkImageUrl = '';
    updateEditPreview();
}

function setupEdit() {
    document.querySelectorAll('.settings-form input, .settings-form select').forEach(function(el) {
        el.addEventListener('input', updateEditPreview);
        el.addEventListener('change', updateEditPreview);
    });
    document.querySelectorAll('.settings-form').forEach(function(f) {
        f.addEventListener('submit', function(e) {
            e.preventDefault();
        });
    });

    document.addEventListener('tabchange', updateEditPreview);

    document.addEventListener('filechange', function(e) {
        if (e.detail === 'main-zone') {
            renderEditDocBackground();
        }
        if (e.detail === 'wm-zone') {
            var file = filesOf('wm-zone')[0];
            watermarkImageUrl = file ? URL.createObjectURL(file) : '';
            updateEditPreview();
        }
    });

    getEl('reset-settings').addEventListener('click', resetForm);

    getEl('process-btn').addEventListener('click', async function() {
        var files = filesOf('main-zone');
        var activeTab = document.querySelector('.tab-btn.active').dataset.tab;

        if (files.length === 0) {
            showError('Please choose a PDF file first.');
            return;
        }
        if (activeTab === 'text' && getEl('text-value').value.trim() === '') {
            showError('Please enter watermark text.');
            return;
        }
        if (activeTab === 'image' && !watermarkImageUrl) {
            showError('Please choose an image watermark file.');
            return;
        }

        var file = files[0];
        showProcessing('Applying changes to PDF...');

        try {
            var arrayBuffer = await file.arrayBuffer();
            var pdfDoc = await PDFLib.PDFDocument.load(arrayBuffer, {
                ignoreEncryption: true
            });
            var totalPages = pdfDoc.getPageCount();

            if (activeTab === 'numbers') {
                var pos = getEl('num-position').value;
                var fontSize = Number(getEl('num-size').value) || 12;
                var startNum = Number(getEl('num-start').value) || 1;
                var numFormat = getEl('num-format').value;
                var font = await pdfDoc.embedFont(PDFLib.StandardFonts.Helvetica);

                for (var i = 0; i < totalPages; i++) {
                    var p = pdfDoc.getPage(i);
                    var {
                        width,
                        height
                    } = p.getSize();
                    var currentVal = startNum + i;
                    var numText = numFormat === 'page-of' ?
                        'Page ' + currentVal + ' of ' + totalPages :
                        (numFormat === 'dash' ? '- ' + currentVal + ' -' : String(currentVal));

                    var textW = font.widthOfTextAtSize(numText, fontSize);
                    var margin = 26;
                    var x = margin;
                    var y = margin;

                    if (pos === 'br') {
                        x = width - margin - textW;
                        y = margin;
                    } else if (pos === 'bc') {
                        x = (width - textW) / 2;
                        y = margin;
                    } else if (pos === 'bl') {
                        x = margin;
                        y = margin;
                    } else if (pos === 'tr') {
                        x = width - margin - textW;
                        y = height - margin - fontSize;
                    } else if (pos === 'tc') {
                        x = (width - textW) / 2;
                        y = height - margin - fontSize;
                    } else if (pos === 'tl') {
                        x = margin;
                        y = height - margin - fontSize;
                    } else if (pos === 'c') {
                        x = (width - textW) / 2;
                        y = (height - fontSize) / 2;
                    }

                    p.drawText(numText, {
                        x: x,
                        y: y,
                        size: fontSize,
                        font: font,
                        color: PDFLib.rgb(0.2, 0.2, 0.25)
                    });
                }
            } else if (activeTab === 'text') {
                var textVal = getEl('text-value').value || 'CONFIDENTIAL';
                var fontSize = Number(getEl('text-size').value) || 28;
                var colorHex = getEl('text-color').value || '#6C4CF1';
                var opacity = (Number(getEl('text-opacity').value) || 40) / 100;
                var rotation = Number(getEl('text-rotation').value) || -30;
                var pos = getEl('text-position').value;

                var r = parseInt(colorHex.slice(1, 3), 16) / 255;
                var g = parseInt(colorHex.slice(3, 5), 16) / 255;
                var b = parseInt(colorHex.slice(5, 7), 16) / 255;

                var font = await pdfDoc.embedFont(PDFLib.StandardFonts.HelveticaBold);

                for (var i = 0; i < totalPages; i++) {
                    var p = pdfDoc.getPage(i);
                    var {
                        width,
                        height
                    } = p.getSize();
                    var textW = font.widthOfTextAtSize(textVal, fontSize);

                    var x = (width - textW) / 2;
                    var y = (height - fontSize) / 2;
                    var margin = 36;

                    if (pos === 'br') {
                        x = width - margin - textW;
                        y = margin;
                    } else if (pos === 'bc') {
                        x = (width - textW) / 2;
                        y = margin;
                    } else if (pos === 'bl') {
                        x = margin;
                        y = margin;
                    } else if (pos === 'tr') {
                        x = width - margin - textW;
                        y = height - margin - fontSize;
                    } else if (pos === 'tc') {
                        x = (width - textW) / 2;
                        y = height - margin - fontSize;
                    } else if (pos === 'tl') {
                        x = margin;
                        y = height - margin - fontSize;
                    }

                    p.drawText(textVal, {
                        x: x,
                        y: y,
                        size: fontSize,
                        font: font,
                        color: PDFLib.rgb(r, g, b),
                        opacity: opacity,
                        rotate: PDFLib.degrees(rotation)
                    });
                }
            } else if (activeTab === 'image') {
                var wmFile = filesOf('wm-zone')[0];
                var wmBytes = await wmFile.arrayBuffer();
                var isPng = wmFile.type === 'image/png' || wmFile.name.toLowerCase().endsWith('.png');
                var embeddedImg = isPng ? await pdfDoc.embedPng(wmBytes) : await pdfDoc.embedJpg(wmBytes);

                var sizePct = (Number(getEl('image-size').value) || 40) / 100;
                var opacity = (Number(getEl('image-opacity').value) || 50) / 100;
                var pos = getEl('image-position').value;

                for (var i = 0; i < totalPages; i++) {
                    var p = pdfDoc.getPage(i);
                    var {
                        width,
                        height
                    } = p.getSize();
                    var targetW = width * sizePct;
                    var targetH = (embeddedImg.height / embeddedImg.width) * targetW;

                    var x = (width - targetW) / 2;
                    var y = (height - targetH) / 2;
                    var margin = 28;

                    if (pos === 'br') {
                        x = width - margin - targetW;
                        y = margin;
                    } else if (pos === 'bc') {
                        x = (width - targetW) / 2;
                        y = margin;
                    } else if (pos === 'bl') {
                        x = margin;
                        y = margin;
                    } else if (pos === 'tr') {
                        x = width - margin - targetW;
                        y = height - margin - targetH;
                    } else if (pos === 'tc') {
                        x = (width - targetW) / 2;
                        y = height - margin - targetH;
                    } else if (pos === 'tl') {
                        x = margin;
                        y = height - margin - targetH;
                    }

                    p.drawImage(embeddedImg, {
                        x: x,
                        y: y,
                        width: targetW,
                        height: targetH,
                        opacity: opacity
                    });
                }
            }

            var editedBytes = await pdfDoc.save();
            var editedBlob = new Blob([editedBytes], {
                type: 'application/pdf'
            });
            var outName = file.name.replace(/\.[^/.]+$/, '') + '-edited.pdf';

            var summaryHtml = '<p>Applied changes across <strong>' + totalPages + ' pages</strong>.</p>';
            recordHistory(file, 'Edit PDF', 'Success', editedBlob, outName);
            showResult('PDF Edited Successfully', summaryHtml, editedBlob, outName);
        } catch (err) {
            console.error(err);
            recordHistory(file, 'Edit PDF', 'Failed', null, '', err && err.message);
            showError('Failed to apply edits: ' + (err.message || 'Unknown error'));
        }
    });

    updateEditPreview();
}

// ==========================================
// 7. EXTRACT TEXT FROM PDF
// ==========================================
function updateTextCounts() {
    var text = (getEl('extracted-text').value || '').trim();
    var words = text === '' ? 0 : text.split(/\s+/).length;
    getEl('word-count').textContent = words;
    getEl('char-count').textContent = text.length;
}

function setupExtract() {
    var output = getEl('extracted-text');
    var currentFile = null;

    document.addEventListener('filechange', function() {
        currentFile = filesOf('main-zone')[0];
        getEl('doc-info').hidden = !currentFile;
        getEl('doc-empty').hidden = !!currentFile;
        if (currentFile) {
            getEl('doc-name').textContent = currentFile.name;
            getEl('doc-size').textContent = formatFileSize(currentFile.size);
        }
    });

    getEl('process-btn').addEventListener('click', async function() {
        if (!currentFile) {
            showError('Please choose a PDF file first.');
            return;
        }

        getEl('form-error').hidden = true;
        getEl('text-loading').hidden = false;

        try {
            var arrayBuffer = await currentFile.arrayBuffer();
            var pdfDoc = await pdfjsLib.getDocument({
                data: arrayBuffer
            }).promise;
            var pagesText = [];

            for (var i = 1; i <= pdfDoc.numPages; i++) {
                var page = await pdfDoc.getPage(i);
                var textContent = await page.getTextContent();
                var pageLines = textContent.items.map(function(it) {
                    return it.str;
                }).join(' ').trim();
                if (pageLines) {
                    pagesText.push('--- Page ' + i + ' ---\n' + pageLines);
                }
            }

            getEl('text-loading').hidden = true;
            var fullExtracted = pagesText.join('\n\n');
            if (!fullExtracted.trim()) {
                fullExtracted = '(No selectable text found in this PDF. It may contain scanned images.)';
            }

            output.value = fullExtracted;
            if (getEl('sample-label')) getEl('sample-label').hidden = true;
            updateTextCounts();

            var txtBlob = new Blob([output.value], {
                type: 'text/plain;charset=utf-8'
            });
            var txtName = currentFile.name.replace(/\.[^/.]+$/, '') + '-extracted.txt';
            recordHistory(currentFile, 'Extract Text', 'Success', txtBlob, txtName);
            showToast('Text extracted from ' + pdfDoc.numPages + ' pages.', 'success');
        } catch (err) {
            console.error(err);
            getEl('text-loading').hidden = true;
            recordHistory(currentFile, 'Extract Text', 'Failed', null, '', err && err.message);
            showError('Failed to extract text: ' + (err.message || 'Unknown error'));
        }
    });

    output.addEventListener('input', updateTextCounts);

    getEl('copy-btn').addEventListener('click', function() {
        if (output.value === '') {
            showToast('There is no text to copy yet.', 'error');
            return;
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(output.value).then(function() {
                showToast('Text copied to clipboard.', 'success');
            }, function() {
                output.select();
                document.execCommand('copy');
                showToast('Text copied to clipboard.', 'success');
            });
        } else {
            output.select();
            document.execCommand('copy');
            showToast('Text copied to clipboard.', 'success');
        }
    });

    getEl('download-btn').addEventListener('click', function() {
        if (output.value === '') {
            showToast('There is no text to download yet.', 'error');
            return;
        }
        var baseName = currentFile ? currentFile.name.replace(/\.[^/.]+$/, '') : 'docuflex';
        var blob = new Blob([output.value], {
            type: 'text/plain;charset=utf-8'
        });
        triggerDownload(blob, baseName + '-extracted.txt');
    });

    getEl('reset-btn').addEventListener('click', function() {
        if (typeof clearFiles === 'function') clearFiles('main-zone');
        output.value = '';
        if (getEl('sample-label')) getEl('sample-label').hidden = true;
        updateTextCounts();
        showToast('Cleared.', 'info');
    });
}

// ==========================================
// INITIALIZATION
// ==========================================
document.addEventListener('DOMContentLoaded', function() {
    var resetButtons = document.querySelectorAll('[data-action="reset"]');
    resetButtons.forEach(function(b) {
        b.addEventListener('click', resetForm);
    });

    document.querySelectorAll('[data-action="download"]').forEach(function(b) {
        b.addEventListener('click', function() {
            if (currentDownload && currentDownload.blob) {
                triggerDownload(currentDownload.blob, currentDownload.filename);
            } else {
                showToast('No document ready to download yet. Process a file first.', 'info');
            }
        });
    });

    var setups = {
        compress: setupCompress,
        merge: setupMerge,
        split: setupSplit,
        convert: setupConvert,
        organize: setupOrganize,
        edit: setupEdit,
        extract: setupExtract
    };

    if (setups[pageType]) setups[pageType]();
});
